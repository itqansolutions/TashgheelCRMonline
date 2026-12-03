/**
 * AI insights: smart alerts + daily/weekly digest.
 * Alerts and stats are fixed, hand-written, READ-ONLY queries, every one of them
 * filtered by tenant_id = $1 (no LLM-written SQL here). The digest narrative uses
 * the tenant's own AI key and counts against that tenant's daily cap.
 * In-app only: nothing is sent by email / WhatsApp / SMS.
 */
const db = require('../../config/db');
const { decrypt } = require('../../utils/encryption');
const llm = require('./llmClient');

const OPEN = `(d.pipeline_stage NOT ILIKE '%won%' AND d.pipeline_stage NOT ILIKE '%lost%' AND d.pipeline_stage NOT ILIKE '%closed%')`;
const WON = `(d.pipeline_stage ILIKE '%won%' OR (d.pipeline_stage ILIKE '%closed%' AND d.pipeline_stage NOT ILIKE '%lost%'))`;
const LOST = `(d.pipeline_stage ILIKE '%lost%')`;
const TENANT = 't.tenant_id::text = $1::text';

const one = async (sql, params) => (await db.query(sql, params)).rows;

async function getTenantInfo(tenantId) {
    const r = await one('SELECT currency, template_name FROM tenants WHERE id::text = $1::text', [tenantId]);
    return { currency: (r[0]?.currency || 'EGP').trim() || 'EGP', template: r[0]?.template_name || 'general' };
}

/** Smart alerts. Returns [{type, severity, count, title_ar, title_en, items: string[]}] */
async function computeAlerts(tenantId, template) {
    const alerts = [];
    const safe = async (fn) => { try { await fn(); } catch (e) { console.error('[AI alerts] check failed:', e.message); } };

    // 1. Leads dropping: new leads last 7d vs previous 7d.
    await safe(async () => {
        const [r] = await one(`
            SELECT count(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS cur,
                   count(*) FILTER (WHERE created_at >= NOW() - INTERVAL '14 days' AND created_at < NOW() - INTERVAL '7 days')::int AS prev
              FROM customers t WHERE ${TENANT} AND created_at >= NOW() - INTERVAL '14 days'`, [tenantId]);
        if (r.prev >= 5 && r.cur < r.prev * 0.7) {
            const pct = Math.round((1 - r.cur / r.prev) * 100);
            alerts.push({ type: 'leads_dropping', severity: 'high', count: r.cur,
                title_ar: `الليدز الجديدة نزلت ${pct}% (${r.cur} الأسبوع ده مقابل ${r.prev} الأسبوع اللي فات)`,
                title_en: `New leads dropped ${pct}% (${r.cur} this week vs ${r.prev} last week)`, items: [] });
        }
    });

    // 2. Lead sources producing leads but no deals (no ad-cost data exists, so this is "leads without conversion").
    await safe(async () => {
        const rows = await one(`
            SELECT COALESCE(NULLIF(t.meta_campaign_name, ''), NULLIF(t.source, ''), 'unknown') AS src, count(*)::int AS leads
              FROM customers t
             WHERE ${TENANT} AND t.created_at >= NOW() - INTERVAL '30 days'
               AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.tenant_id::text = t.tenant_id::text AND d.client_id::text = t.id::text)
             GROUP BY 1 HAVING count(*) >= 10 ORDER BY 2 DESC LIMIT 5`, [tenantId]);
        if (rows.length) {
            alerts.push({ type: 'source_not_converting', severity: 'medium', count: rows.length,
                title_ar: `مصادر بتجيب ليدز (10+ في 30 يوم) ومفيش ولا صفقة منها: ${rows.length}`,
                title_en: `Sources with 10+ leads in 30 days and zero deals: ${rows.length}`,
                items: rows.map(x => `${x.src}: ${x.leads}`) });
        }
    });

    // 3. Real estate: contracts about to expire (30 days).
    if (template === 'real_estate') {
        await safe(async () => {
            const rows = await one(`
                SELECT t.contract_number, t.end_date::date::text AS end_date
                  FROM re_contracts t
                 WHERE ${TENANT} AND t.end_date IS NOT NULL
                   AND t.end_date::date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
                   AND LOWER(COALESCE(t.status, '')) NOT IN ('cancelled', 'canceled', 'terminated', 'expired')
                 ORDER BY t.end_date LIMIT 50`, [tenantId]);
            if (rows.length) {
                alerts.push({ type: 'contracts_expiring', severity: 'high', count: rows.length,
                    title_ar: `${rows.length} عقد هينتهي خلال 30 يوم`, title_en: `${rows.length} contract(s) expiring within 30 days`,
                    items: rows.slice(0, 5).map(x => `${x.contract_number || '#'} (${x.end_date})`) });
            }
        });
    }

    // 4. Stalled deals: open, no update for 14+ days.
    await safe(async () => {
        const rows = await one(`
            SELECT d.title, COALESCE(d.value, 0) AS value, (CURRENT_DATE - d.updated_at::date) AS days
              FROM deals d JOIN (SELECT $1::text AS tenant_id) t ON d.tenant_id::text = t.tenant_id
             WHERE ${OPEN} AND d.updated_at < NOW() - INTERVAL '14 days'
             ORDER BY d.value DESC NULLS LAST LIMIT 50`, [tenantId]);
        if (rows.length) {
            alerts.push({ type: 'stalled_deals', severity: 'medium', count: rows.length,
                title_ar: `${rows.length} صفقة مفتوحة واقفة من أكتر من أسبوعين`, title_en: `${rows.length} open deal(s) with no update for 14+ days`,
                items: rows.slice(0, 5).map(x => `${x.title || '#'} (${x.days}d)`) });
        }
    });

    // 5. Leads with no follow-up: status lead, older than 3 days, no activity in the last 7 days.
    await safe(async () => {
        const [r] = await one(`
            SELECT count(*)::int AS c FROM customers t
             WHERE ${TENANT} AND LOWER(COALESCE(t.status, '')) = 'lead' AND t.created_at < NOW() - INTERVAL '3 days'
               AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.tenant_id::text = t.tenant_id::text
                               AND a.entity_id::text = t.id::text AND a.created_at >= NOW() - INTERVAL '7 days')`, [tenantId]);
        if (r.c > 0) {
            alerts.push({ type: 'no_follow_up', severity: 'high', count: r.c,
                title_ar: `${r.c} ليد محدش تابعه من أسبوع`, title_en: `${r.c} lead(s) with no follow-up in the last 7 days`, items: [] });
        }
    });
    return alerts;
}

/** Digest numbers for the last N days. */
async function computeStats(tenantId, template, days) {
    const p = [tenantId, days];
    const since = `NOW() - ($2::int * INTERVAL '1 day')`;
    const [leads] = await one(`SELECT count(*)::int AS c FROM customers t WHERE ${TENANT} AND t.created_at >= ${since}`, p);
    const [deals] = await one(`
        SELECT count(*) FILTER (WHERE d.created_at >= ${since})::int AS created,
               count(*) FILTER (WHERE ${WON} AND d.updated_at >= ${since})::int AS won,
               COALESCE(sum(d.value) FILTER (WHERE ${WON} AND d.updated_at >= ${since}), 0) AS won_value,
               count(*) FILTER (WHERE ${LOST} AND d.updated_at >= ${since})::int AS lost,
               count(*) FILTER (WHERE ${OPEN})::int AS open_count,
               COALESCE(sum(d.value) FILTER (WHERE ${OPEN}), 0) AS open_value
          FROM deals d WHERE d.tenant_id::text = $1::text`, p);
    const [tasks] = await one(`
        SELECT count(*)::int AS overdue FROM tasks t LEFT JOIN task_statuses ts ON t.status_id = ts.id
         WHERE ${TENANT} AND t.due_date IS NOT NULL AND t.due_date <= NOW()
           AND LOWER(COALESCE(t.status, '')) NOT IN ('completed', 'cancelled', 'closed', 'done')
           AND (ts.is_final IS NULL OR ts.is_final = FALSE)`, [tenantId]);
    const sources = await one(`
        SELECT COALESCE(NULLIF(t.source, ''), 'unknown') AS src, count(*)::int AS c FROM customers t
         WHERE ${TENANT} AND t.created_at >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 3`, p);
    const stats = {
        days, new_leads: leads.c,
        deals_created: deals.created, deals_won: deals.won, won_value: Number(deals.won_value), deals_lost: deals.lost,
        open_deals: deals.open_count, open_value: Number(deals.open_value),
        overdue_tasks: tasks.overdue, top_sources: sources,
    };
    if (template === 'real_estate') {
        const [re] = await one(`
            SELECT count(*) FILTER (WHERE t.contract_date >= CURRENT_DATE - $2::int)::int AS new_contracts,
                   COALESCE(sum(t.contract_value) FILTER (WHERE t.contract_date >= CURRENT_DATE - $2::int), 0) AS contracts_value
              FROM re_contracts t WHERE ${TENANT}`, p);
        stats.new_contracts = re.new_contracts;
        stats.contracts_value = Number(re.contracts_value);
    }
    return stats;
}

const DIGEST_SYSTEM = `You write a short business digest for a CRM company admin.
You receive JSON with period stats and current alerts. Reply with JSON only, no markdown fences:
{"ar": string, "en": string}
Each value is 4-7 short lines: what happened, what changed, what needs attention. "ar" is Egyptian Arabic, "en" is English.
Use only the numbers given. Never invent data. Write every money amount with the given currency code, never $.`;

async function usedToday(tenantId) {
    const r = await one(`SELECT count(*)::int AS c FROM ai_audit_log WHERE tenant_id = $1 AND created_at >= date_trunc('day', NOW()) AND status IN ('ok','no_sql')`, [tenantId]);
    return r[0].c;
}

async function generateDigest(tenantId, period) {
    const settings = (await one('SELECT * FROM tenant_ai_settings WHERE tenant_id = $1', [tenantId]))[0];
    if (!settings || !settings.enabled || !settings.api_key_encrypted || !settings.digest_enabled) {
        return { ok: false, code: 'DIGEST_NOT_ENABLED' };
    }
    const { currency, template } = await getTenantInfo(tenantId);
    const days = period === 'weekly' ? 7 : 1;
    const stats = await computeStats(tenantId, template, days);
    const alerts = settings.alerts_enabled ? await computeAlerts(tenantId, template) : [];
    let narrative = { ar: null, en: null };
    let note = null;

    if ((await usedToday(tenantId)) >= settings.daily_limit) {
        note = 'cap_exceeded';
    } else {
        const started = Date.now();
        try {
            const text = await llm.complete({
                provider: settings.provider, model: settings.model, apiKey: decrypt(settings.api_key_encrypted),
                system: DIGEST_SYSTEM,
                user: JSON.stringify({ period, currency, stats, alerts: alerts.map(a => ({ type: a.type, count: a.count, title: a.title_en })) }),
            });
            const m = text.replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
            const j = m ? JSON.parse(m[0]) : {};
            narrative = { ar: j.ar ? String(j.ar) : null, en: j.en ? String(j.en) : null };
            await db.query(`INSERT INTO ai_audit_log (tenant_id, question, status, duration_ms) VALUES ($1, $2, 'ok', $3)`, [tenantId, `[digest:${period}]`, Date.now() - started]);
        } catch (e) {
            note = 'llm_error';
            await db.query(`INSERT INTO ai_audit_log (tenant_id, question, status, error, duration_ms) VALUES ($1, $2, 'llm_error', $3, $4)`, [tenantId, `[digest:${period}]`, String(e.message).slice(0, 300), Date.now() - started]);
        }
    }

    const content = { currency, stats, alerts, narrative, note, generated_at: new Date().toISOString() };
    const periodStart = (await one(
        period === 'weekly' ? `SELECT date_trunc('week', (NOW() AT TIME ZONE 'Africa/Cairo'))::date::text AS d` : `SELECT (NOW() AT TIME ZONE 'Africa/Cairo')::date::text AS d`, [])).at(0).d;
    await db.query(
        `INSERT INTO ai_digests (tenant_id, period, period_start, content) VALUES ($1, $2, $3::date, $4::jsonb)
         ON CONFLICT (tenant_id, period, period_start) DO UPDATE SET content = EXCLUDED.content, created_at = NOW()`,
        [tenantId, period, periodStart, JSON.stringify(content)]);

    // In-app notification for the tenant's admins (bell in the header).
    try {
        const admins = await one(`SELECT id FROM users WHERE tenant_id::text = $1::text AND role = 'admin'`, [tenantId]);
        const title = period === 'weekly' ? 'الملخص الأسبوعي من المساعد الذكي / AI weekly digest' : 'الملخص اليومي من المساعد الذكي / AI daily digest';
        const msg = `${stats.new_leads} ليد جديد، ${stats.deals_won} صفقة اتقفلت${alerts.length ? `، ${alerts.length} تنبيه` : ''}`;
        for (const a of admins) {
            await db.query(
                `INSERT INTO system_notifications (tenant_id, user_id, type, title, message, link) VALUES ($1, $2, 'AI_DIGEST', $3, $4, '/ai')`,
                [String(tenantId), String(a.id), title, msg]);
        }
    } catch (e) { console.error('[AI digest] notify failed:', e.message); }
    return { ok: true, period, period_start: periodStart, content };
}

/** Hourly scanner: creates the daily/weekly digest once per period for opted-in tenants. */
async function scanDigests() {
    try {
        const cairoHour = Number((await one(`SELECT extract(hour FROM (NOW() AT TIME ZONE 'Africa/Cairo'))::int AS h`, []))[0].h);
        if (cairoHour < 7) return;
        const tenants = await one(`SELECT tenant_id FROM tenant_ai_settings WHERE enabled AND digest_enabled AND api_key_encrypted IS NOT NULL`, []);
        for (const t of tenants) {
            for (const period of ['daily', 'weekly']) {
                const exists = await one(
                    `SELECT 1 FROM ai_digests WHERE tenant_id = $1 AND period = $2 AND period_start = ${period === 'weekly' ? `date_trunc('week', (NOW() AT TIME ZONE 'Africa/Cairo'))::date` : `(NOW() AT TIME ZONE 'Africa/Cairo')::date`}`,
                    [t.tenant_id, period]);
                if (!exists.length) await generateDigest(t.tenant_id, period);
            }
        }
    } catch (e) { console.error('[AI digest scanner]', e.message); }
}

let timer = null;
function startDigestScanner(everyMinutes = 60) {
    if (timer) return;
    timer = setInterval(scanDigests, everyMinutes * 60 * 1000);
    setTimeout(scanDigests, 60 * 1000);
}

module.exports = { computeAlerts, computeStats, generateDigest, startDigestScanner, getTenantInfo };
