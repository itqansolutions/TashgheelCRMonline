/**
 * HUD controller: manage per-tenant AI Assistant settings (super-admin only).
 * The API key is write-only: stored AES-256-GCM encrypted, never returned.
 */

const db = require('../config/db');
const { encrypt } = require('../utils/encryption');

const { TIERS, TIER_NAMES } = require('../services/ai/aiPlans');
const PROVIDERS = ['anthropic', 'openai', 'gemini'];

exports.getSettings = async (req, res) => {
    try {
        const { tenant_id } = req.params;
        const [settingsRes, usageRes] = await Promise.all([
            db.query('SELECT provider, model, daily_limit, enabled, api_key_encrypted, updated_at, plan_tier, digest_enabled, alerts_enabled FROM tenant_ai_settings WHERE tenant_id = $1', [tenant_id]),
            db.query(`SELECT count(*)::int AS c FROM ai_audit_log WHERE tenant_id = $1 AND created_at >= date_trunc('day', NOW())`, [tenant_id]),
        ]);
        const s = settingsRes.rows[0];
        res.json({
            status: 'success',
            settings: s ? {
                provider: s.provider,
                model: s.model,
                daily_limit: s.daily_limit,
                enabled: s.enabled,
                has_key: !!s.api_key_encrypted,
                plan_tier: s.plan_tier,
                digest_enabled: s.digest_enabled,
                alerts_enabled: s.alerts_enabled,
                updated_at: s.updated_at,
            } : null,
            used_today: usageRes.rows[0].c,
        });
    } catch (err) {
        console.error('Admin AI getSettings error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to load AI settings.' });
    }
};

exports.putSettings = async (req, res) => {
    try {
        const { tenant_id } = req.params;
        const { provider, model, daily_limit, enabled, api_key, plan_tier, digest_enabled, alerts_enabled } = req.body || {};
        if (plan_tier !== undefined && !TIER_NAMES.includes(plan_tier)) {
            return res.status(400).json({ status: 'error', message: `plan_tier must be one of: ${TIER_NAMES.join(', ')}` });
        }

        if (provider !== undefined && !PROVIDERS.includes(provider)) {
            return res.status(400).json({ status: 'error', message: `provider must be one of: ${PROVIDERS.join(', ')}` });
        }
        if (daily_limit !== undefined && (!Number.isInteger(daily_limit) || daily_limit < 1 || daily_limit > 1000)) {
            return res.status(400).json({ status: 'error', message: 'daily_limit must be an integer between 1 and 1000.' });
        }
        if (model !== undefined && String(model).length > 100) {
            return res.status(400).json({ status: 'error', message: 'model is too long.' });
        }
        if (api_key !== undefined && api_key !== null && String(api_key).trim() !== '' && String(api_key).length > 500) {
            return res.status(400).json({ status: 'error', message: 'api_key is too long.' });
        }

        const tenantCheck = await db.query('SELECT id FROM tenants WHERE id = $1', [tenant_id]);
        if (tenantCheck.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Tenant not found.' });
        }

        const encryptedKey = api_key && String(api_key).trim() !== '' ? encrypt(String(api_key).trim()) : null;

        await db.query(
            `INSERT INTO tenant_ai_settings (tenant_id, provider, model, daily_limit, enabled, api_key_encrypted, plan_tier, digest_enabled, alerts_enabled)
             VALUES ($1, COALESCE($2, 'anthropic'), COALESCE($3, ''), COALESCE($4, 50), COALESCE($5, false), $6, COALESCE($7, 'starter'), COALESCE($8, false), COALESCE($9, false))
             ON CONFLICT (tenant_id) DO UPDATE SET
               provider = COALESCE($2, tenant_ai_settings.provider),
               model = COALESCE($3, tenant_ai_settings.model),
               daily_limit = COALESCE($4, tenant_ai_settings.daily_limit),
               enabled = COALESCE($5, tenant_ai_settings.enabled),
               api_key_encrypted = COALESCE($6, tenant_ai_settings.api_key_encrypted),
               plan_tier = COALESCE($7, tenant_ai_settings.plan_tier),
               digest_enabled = COALESCE($8, tenant_ai_settings.digest_enabled),
               alerts_enabled = COALESCE($9, tenant_ai_settings.alerts_enabled),
               updated_at = NOW()`,
            [tenant_id, provider ?? null, model !== undefined ? String(model) : null, daily_limit ?? null, enabled ?? null, encryptedKey, plan_tier ?? null, typeof digest_enabled === 'boolean' ? digest_enabled : null, typeof alerts_enabled === 'boolean' ? alerts_enabled : null]
        );

        res.json({ status: 'success', message: 'AI settings saved.' });
    } catch (err) {
        console.error('Admin AI putSettings error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to save AI settings.' });
    }
};
