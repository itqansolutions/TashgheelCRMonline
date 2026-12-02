/**
 * AI Assistant controller (tenant-admin only).
 * Flow: question -> LLM writes SQL from schema-only description -> guard +
 * tenant-scope rewrite -> READ ONLY execution -> LLM answers from the rows.
 * Every question is audit-logged. Daily cap per tenant.
 */

const db = require('../config/db');
const { decrypt } = require('../utils/encryption');
const llm = require('../services/ai/llmClient');
const { getSchemaDescription } = require('../services/ai/schemaService');
const { validateAndScope } = require('../services/ai/sqlGuard');

const MAX_QUESTION_LEN = 2000;
const ROWS_FOR_ANSWER = 100;
const CELL_MAX = 200;
const STATEMENT_TIMEOUT_MS = 8000;

function getTemplateName(req) {
    return req.user?.template_name || 'general';
}

async function getSettings(tenantId) {
    const res = await db.query('SELECT * FROM tenant_ai_settings WHERE tenant_id = $1', [tenantId]);
    return res.rows[0] || null;
}

async function usageToday(tenantId) {
    const res = await db.query(
        `SELECT count(*)::int AS c FROM ai_audit_log
          WHERE tenant_id = $1 AND created_at >= date_trunc('day', NOW())`,
        [tenantId]
    );
    return res.rows[0].c;
}

async function audit(tenantId, userId, question, fields) {
    try {
        await db.query(
            `INSERT INTO ai_audit_log (tenant_id, user_id, question, generated_sql, status, row_count, error, duration_ms)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [tenantId, userId, question, fields.sql || null, fields.status, fields.rowCount ?? null, (fields.error || '').slice(0, 500) || null, fields.durationMs ?? null]
        );
    } catch (err) {
        console.error('AI audit log write failed:', err.message);
    }
}

exports.getStatus = async (req, res) => {
    try {
        const settings = await getSettings(req.tenant_id);
        const used = settings ? await usageToday(req.tenant_id) : 0;
        const configured = !!(settings && settings.api_key_encrypted);
        res.json({
            status: 'success',
            enabled: !!(settings && settings.enabled && configured),
            configured,
            provider: settings?.provider || null,
            daily_limit: settings?.daily_limit || 0,
            used_today: used,
            remaining: settings ? Math.max(0, settings.daily_limit - used) : 0,
        });
    } catch (err) {
        console.error('AI status error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to load AI status.' });
    }
};

const SQL_SYSTEM = `You are a SQL generator for a multi-tenant CRM PostgreSQL database.
Output ONLY a single SELECT statement (WITH ... SELECT is allowed). Rules:
- One statement, SELECT only. Never INSERT/UPDATE/DELETE/DDL.
- Use ONLY the tables listed below. Do not use any other table.
- Do NOT add any tenant filter yourself; tenant scoping is injected automatically.
- Keep the result compact (use LIMIT 100 or less, aggregate when suitable).
- Use ISO dates. today means CURRENT_DATE.
- If the question cannot be answered from these tables, output exactly: NO_SQL

Available tables (with Arabic description):
`;

const ANSWER_SYSTEM_AR = `You are a helpful CRM data assistant. Answer in Egyptian Arabic, concise and direct.
You will receive the user's question and the SQL result rows as JSON.
Respond with JSON only, no markdown fences:
{"answer": string, "chart": {"type": "bar"|"line"|"pie", "title": string, "labels": string[], "values": number[]} | null}
- Add a chart only when it genuinely helps (comparisons, distributions, trends).
- Format money with thousands separators. If the result is empty, say there is no matching data.`;

const ANSWER_SYSTEM_EN = `You are a helpful CRM data assistant. Answer in English, concise and direct.
You will receive the user's question and the SQL result rows as JSON.
Respond with JSON only, no markdown fences:
{"answer": string, "chart": {"type": "bar"|"line"|"pie", "title": string, "labels": string[], "values": number[]} | null}
- Add a chart only when it genuinely helps (comparisons, distributions, trends).
- Format money with thousands separators. If the result is empty, say there is no matching data.`;

function trimRows(rows) {
    return rows.slice(0, ROWS_FOR_ANSWER).map(r => {
        const out = {};
        for (const [k, v] of Object.entries(r)) {
            let val = v instanceof Date ? v.toISOString() : v;
            if (typeof val === 'string' && val.length > CELL_MAX) val = val.slice(0, CELL_MAX);
            out[k] = val;
        }
        return out;
    });
}

async function runReadOnly(sql) {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query('SET TRANSACTION READ ONLY');
        await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
        const result = await client.query(sql);
        await client.query('COMMIT');
        return result.rows;
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw err;
    } finally {
        client.release();
    }
}

exports.ask = async (req, res) => {
    const startedAt = Date.now();
    const question = String(req.body?.question || '').trim();
    if (!question) {
        return res.status(400).json({ status: 'error', message: 'Question is required.' });
    }
    if (question.length > MAX_QUESTION_LEN) {
        return res.status(400).json({ status: 'error', message: 'Question is too long.' });
    }

    const tenantId = req.tenant_id;
    const userId = req.user.id;
    const lang = req.body?.language === 'en' ? 'en' : 'ar';

    try {
        const settings = await getSettings(tenantId);
        if (!settings || !settings.enabled || !settings.api_key_encrypted) {
            return res.status(403).json({ status: 'error', code: 'AI_NOT_CONFIGURED', message: 'AI assistant is not enabled for this company yet.' });
        }

        const used = await usageToday(tenantId);
        if (used >= settings.daily_limit) {
            await audit(tenantId, userId, question, { status: 'cap_exceeded' });
            return res.status(429).json({ status: 'error', code: 'AI_CAP_EXCEEDED', message: 'Daily AI question limit reached.' });
        }

        const apiKey = decrypt(settings.api_key_encrypted);
        const { text: schemaText, tables } = await getSchemaDescription(db, tenantId, getTemplateName(req));
        if (!schemaText) {
            return res.status(500).json({ status: 'error', message: 'Schema is not ready yet.' });
        }

        // Step 1: generate SQL from schema only (no data leaves for the model here).
        let sqlText;
        try {
            sqlText = await llm.complete({
                provider: settings.provider,
                model: settings.model,
                apiKey,
                system: SQL_SYSTEM + schemaText,
                user: question,
            });
        } catch (err) {
            await audit(tenantId, userId, question, { status: 'llm_error', error: err.message, durationMs: Date.now() - startedAt });
            return res.status(502).json({ status: 'error', message: 'AI provider request failed. Check the API key/model in the HUD.' });
        }

        if (/NO_SQL/i.test(sqlText) && !/select/i.test(sqlText)) {
            await audit(tenantId, userId, question, { status: 'no_sql', durationMs: Date.now() - startedAt });
            const noData = lang === 'en' ? 'I cannot answer that from the data available in the system.' : 'مقدرش أجاوب على السؤال ده من البيانات المتاحة في النظام.';
            return res.json({ status: 'success', answer: noData, chart: null, rows: [], sql: null });
        }

        // Step 2: guard + tenant-scope rewrite.
        const checked = validateAndScope(sqlText, tables, tenantId);
        if (!checked.ok) {
            await audit(tenantId, userId, question, { status: 'rejected', sql: sqlText, error: checked.reason, durationMs: Date.now() - startedAt });
            const rejected = lang === 'en' ? 'The generated query did not pass the safety checks, try rephrasing the question.' : 'الاستعلام اللي اتولد معدّاش فحص الأمان، جرّب تعيد صياغة السؤال.';
            return res.json({ status: 'success', answer: rejected, chart: null, rows: [], sql: null });
        }

        // Step 3: execute read-only.
        let rows;
        try {
            rows = await runReadOnly(checked.sql);
        } catch (err) {
            await audit(tenantId, userId, question, { status: 'db_error', sql: sqlText, error: err.message, durationMs: Date.now() - startedAt });
            const dbErr = lang === 'en' ? 'The query failed on the database. Try a simpler question or rephrase it.' : 'الاستعلام فشل على قاعدة البيانات. جرّب تبسّط السؤال أو تعيد صياغته.';
            return res.json({ status: 'success', answer: dbErr, chart: null, rows: [], sql: null });
        }

        // Step 4: answer from the rows.
        let parsed = { answer: '', chart: null };
        try {
            const answerText = await llm.complete({
                provider: settings.provider,
                model: settings.model,
                apiKey,
                system: lang === 'en' ? ANSWER_SYSTEM_EN : ANSWER_SYSTEM_AR,
                user: `Question: ${question}\nRows (${rows.length}):\n${JSON.stringify(trimRows(rows))}`,
            });
            const cleaned = answerText.replace(/```(?:json)?\s*([\s\S]*?)```/i, '$1').trim();
            const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
            parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : { answer: cleaned, chart: null };
        } catch (err) {
            // Answer step failed; still return the data in plain form.
            parsed = { answer: lang === 'en' ? `Found ${rows.length} result(s) but could not summarize them. Try again.` : `لقيت ${rows.length} نتيجة، بس مقدرتش ألخصها. جرّب تاني.`, chart: null };
        }

        await audit(tenantId, userId, question, { status: 'ok', sql: sqlText, rowCount: rows.length, durationMs: Date.now() - startedAt });

        const chart = parsed.chart && Array.isArray(parsed.chart.labels) && Array.isArray(parsed.chart.values)
            && parsed.chart.labels.length > 0 && parsed.chart.labels.length === parsed.chart.values.length
            ? parsed.chart : null;

        res.json({
            status: 'success',
            answer: String(parsed.answer || ''),
            chart,
            rows: trimRows(rows).slice(0, 8),
            sql: sqlText,
        });
    } catch (err) {
        console.error('AI ask error:', err);
        res.status(500).json({ status: 'error', message: 'AI assistant failed unexpectedly.' });
    }
};
