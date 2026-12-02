/**
 * SQL guard for the AI Assistant module.
 * Validates that an LLM-generated statement is a single read-only SELECT over
 * whitelisted tables only, then rewrites every base-table reference into a
 * tenant-scoped subquery so cross-tenant access is impossible by construction.
 * The caller additionally executes the rewritten statement inside a READ ONLY
 * transaction with a statement timeout and a hard row cap.
 *
 * The analyzer is a small SQL scanner (strings/comments/parens aware), so
 * comma-joins, nested subqueries, aliases and CTEs are all handled explicitly.
 */

const FORBIDDEN_KEYWORDS = /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|call|execute|listen|notify|lock|vacuum|analyze|comment|prepare|deallocate|discard|refresh|reindex|cluster|checkpoint|into|set)\b/i;

const FORBIDDEN_FUNCTIONS = /\b(pg_sleep|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_ls_logdir|pg_stat_file|dblink|dblink_exec|lo_import|lo_export|lo_unlink|pg_terminate_backend|pg_cancel_backend|set_config|pg_advisory_lock|pg_advisory_xact_lock|nextval|setval)\b/i;

const LOCKING_CLAUSE = /\bfor\s+(update|no\s+key\s+update|share|key\s+share)\b/i;

const SENSITIVE_COLUMNS = /(password|passwd|pwd|secret|token|api_?key|credential|otp|private_?key|refresh_?token|access_?token)/i;

// Words that end a FROM clause (and are therefore never table aliases).
const CLAUSE_END = new Set([
    'where', 'group', 'order', 'limit', 'offset', 'having', 'union', 'intersect',
    'except', 'join', 'left', 'right', 'inner', 'full', 'cross', 'natural',
    'returning', 'for', 'on', 'using', 'window', 'fetch', 'lateral',
]);

const isIdentStart = c => /[A-Za-z_]/.test(c);
const isIdentChar = c => /[A-Za-z0-9_]/.test(c);

/**
 * Scan SQL and return every FROM/JOIN table reference with positions.
 * @returns {{refs: Array, commaJoin: boolean}}
 * ref: {kw, name, alias, nameStart, tailEnd} — replace [nameStart, tailEnd) to rewrite.
 */
function analyzeSql(sql, baseOffset = 0) {
    const refs = [];
    let commaJoin = false;
    const n = sql.length;
    const skipWs = (j) => { while (j < n && /\s/.test(sql[j])) j++; return j; };
    const readIdent = (j) => {
        j = skipWs(j);
        if (j >= n) return null;
        if (sql[j] === '"') {
            const k = sql.indexOf('"', j + 1);
            if (k === -1) return null;
            return { word: sql.slice(j + 1, k), start: j, end: k + 1 };
        }
        if (!isIdentStart(sql[j])) return null;
        let k = j;
        while (k < n && isIdentChar(sql[k])) k++;
        return { word: sql.slice(j, k), start: j, end: k };
    };

    let i = 0;
    while (i < n) {
        const c = sql[i];
        if (c === "'") { // string literal with '' escaping
            i++;
            while (i < n && sql[i] !== "'") i++;
            i += (sql[i] === "'" && sql[i + 1] === "'") ? 2 : 1;
            continue;
        }
        if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; continue; }
        if (c === '/' && sql[i + 1] === '*') { const e = sql.indexOf('*/', i + 2); i = e === -1 ? n : e + 2; continue; }
        if (isIdentStart(c)) {
            let j = i;
            while (j < n && isIdentChar(sql[j])) j++;
            const word = sql.slice(i, j).toLowerCase();
            if (word === 'from' || word === 'join') {
                let p = j;
                for (;;) {
                    p = skipWs(p);
                    if (sql[p] === '(') {
                        // Subquery/VALUES/derived table: recurse, then optional alias, then maybe comma.
                        let d = 0, q = p;
                        while (q < n) {
                            if (sql[q] === '(') d++;
                            else if (sql[q] === ')') { d--; if (d === 0) break; }
                            q++;
                        }
                        const inner = analyzeSql(sql.slice(p + 1, q), baseOffset + p + 1);
                        refs.push(...inner.refs);
                        if (inner.commaJoin) commaJoin = true;
                        p = q + 1;
                        const al = readIdent(p);
                        if (al && !CLAUSE_END.has(al.word.toLowerCase())) p = al.end;
                    } else {
                        const idr = readIdent(p);
                        if (!idr) break;
                        let alias = null;
                        let tail = idr.end;
                        const al = readIdent(tail);
                        if (al) {
                            const aw = al.word.toLowerCase();
                            if (aw === 'as') {
                                const al2 = readIdent(al.end);
                                if (al2 && !CLAUSE_END.has(al2.word.toLowerCase())) { alias = al2.word; tail = al2.end; }
                            } else if (!CLAUSE_END.has(aw)) {
                                alias = al.word; tail = al.end;
                            }
                        }
                        refs.push({
                            kw: word,
                            name: idr.word.toLowerCase(),
                            alias,
                            nameStart: baseOffset + idr.start,
                            tailEnd: baseOffset + tail,
                        });
                        p = tail;
                    }
                    p = skipWs(p);
                    if (sql[p] === ',') { commaJoin = true; p++; continue; }
                    break;
                }
                i = p;
                continue;
            }
            i = j;
            continue;
        }
        i++;
    }
    return { refs, commaJoin };
}

/**
 * Validate and tenant-scope an LLM-generated SQL statement.
 * @param {string} rawSql
 * @param {Set<string>} allowedTables lowercase whitelisted table names
 * @param {string} tenantId tenant UUID
 * @returns {{ok: true, sql: string} | {ok: false, reason: string}}
 */
function validateAndScope(rawSql, allowedTables, tenantId) {
    if (!rawSql || typeof rawSql !== 'string') {
        return { ok: false, reason: 'Empty statement.' };
    }
    let sql = rawSql.trim();
    const fence = sql.match(/```(?:sql)?\s*([\s\S]*?)```/i);
    if (fence) sql = fence[1].trim();
    sql = sql.replace(/;+\s*$/, '');
    if (sql.includes(';')) {
        return { ok: false, reason: 'Multiple statements are not allowed.' };
    }
    if (!/^(select|with)\b/i.test(sql)) {
        return { ok: false, reason: 'Only SELECT statements are allowed.' };
    }
    if (FORBIDDEN_KEYWORDS.test(sql)) {
        return { ok: false, reason: 'Statement contains a forbidden keyword (read-only only).' };
    }
    if (FORBIDDEN_FUNCTIONS.test(sql)) {
        return { ok: false, reason: 'Statement contains a forbidden function.' };
    }
    if (LOCKING_CLAUSE.test(sql)) {
        return { ok: false, reason: 'Locking clauses are not allowed.' };
    }
    if (SENSITIVE_COLUMNS.test(sql)) {
        return { ok: false, reason: 'Statement references a restricted column.' };
    }

    // CTE names (WITH x AS (...), y AS (...) SELECT ...) are derived from
    // already-scoped tables, so they pass as references without rewrite.
    const cteNames = new Set();
    for (const m of sql.matchAll(/\bwith\s+(?:recursive\s+)?"?([a-zA-Z_]\w*)"?\s+as\s*\(/gi)) cteNames.add(m[1].toLowerCase());
    for (const m of sql.matchAll(/,\s*"?([a-zA-Z_]\w*)"?\s+as\s*\(/gi)) cteNames.add(m[1].toLowerCase());

    const { refs, commaJoin } = analyzeSql(sql);
    if (refs.length === 0) {
        return { ok: false, reason: 'Statement must read from at least one allowed table.' };
    }
    for (const ref of refs) {
        if (!allowedTables.has(ref.name) && !cteNames.has(ref.name)) {
            return { ok: false, reason: `Table "${ref.name}" is not allowed.` };
        }
    }
    if (commaJoin) {
        return { ok: false, reason: 'Comma-separated table lists are not supported; use explicit JOINs.' };
    }

    // Rewrite from the end so earlier positions stay valid.
    let scoped = sql;
    const sorted = [...refs].filter(r => allowedTables.has(r.name)).sort((a, b) => b.nameStart - a.nameStart);
    for (const ref of sorted) {
        const alias = ref.alias || ref.name;
        const replacement = `(SELECT * FROM ${ref.name} WHERE tenant_id::text = '${tenantId}') AS ${alias}`;
        scoped = scoped.slice(0, ref.nameStart) + replacement + scoped.slice(ref.tailEnd);
    }

    const wrapped = `SELECT * FROM (\n${scoped}\n) AS ai_result LIMIT 500`;
    return { ok: true, sql: wrapped };
}

module.exports = { validateAndScope, analyzeSql, SENSITIVE_COLUMNS };
