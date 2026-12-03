// Owner phone privacy, response-level safety net (Ali 2026-12-03).
// When the tenant flag is on and the viewer is not admin/approver, every JSON response is scanned and any phone number
// that belongs to an owner record the viewer may not see is blanked. Covers deals, invoices, quotes, reports, dashboards,
// notifications and any future screen without per-endpoint code. The one-time reveal endpoint is exempt.
const db = require('../config/db');
const privacy = require('../services/ownerPhonePrivacyService');

const CACHE_MS = 15000;
const cache = new Map(); // key tenant:user -> { at, tails:Set|null }
const last9 = (v) => String(v || '').replace(/\D/g, '').slice(-9);
const PHONE_KEY = /phone|mobile|whatsapp|msisdn|tel$/i;
const PHONE_IN_TEXT = /\+?\d[\d\s\-().]{7,}\d/g;
const MASK = '••••••••';

async function hiddenTails(user) {
  const key = `${user.tenant_id}:${user.id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.tails;
  let tails = null;
  try {
    if (await privacy.isEnabled(user.tenant_id)) {
      const ctx = await privacy.getViewerContext(user);
      if (!ctx.approver) {
        const r = await db.query(
          `SELECT id, phone, entity_type, assigned_to, manager_id FROM customers
            WHERE tenant_id::text = $1::text AND LOWER(COALESCE(entity_type,'')) IN ('vendor','both','keeper')
              AND COALESCE(phone,'') <> ''`,
          [String(user.tenant_id)]
        );
        const set = new Set();
        for (const row of r.rows) {
          if (!privacy.canSee(ctx, user, row)) {
            const t = last9(row.phone);
            if (t.length >= 7) set.add(t);
          }
        }
        tails = set.size ? set : null;
      }
    }
  } catch (e) {
    console.warn('[ownerPhoneScrub] lookup failed:', e.message);
    tails = null;
  }
  cache.set(key, { at: Date.now(), tails });
  if (cache.size > 2000) cache.clear();
  return tails;
}

function scrub(v, key, tails, depth) {
  if (depth > 14 || v === null || v === undefined) return v;
  if (typeof v === 'string') {
    if (v.length > 600) return v;
    if (key && PHONE_KEY.test(key) && tails.has(last9(v)) && /\d{7,}/.test(v.replace(/\D/g, ''))) return null;
    if (/\d{7}/.test(v.replace(/[^\d]/g, '')) && v.length >= 8) {
      return v.replace(PHONE_IN_TEXT, (m) => (tails.has(last9(m)) ? MASK : m));
    }
    return v;
  }
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = scrub(v[i], key, tails, depth + 1); return v; }
  if (typeof v === 'object' && v.constructor === Object) {
    for (const k of Object.keys(v)) v[k] = scrub(v[k], k, tails, depth + 1);
    return v;
  }
  return v;
}

module.exports = async function ownerPhoneScrub(req, res, next) {
  try {
    const user = req.user;
    if (!user || user.role === 'admin' || user.role === 'super_admin') return next();
    if (/\/sensitive-requests\/[^/]+\/reveal/.test(req.originalUrl || '')) return next();
    const tails = await hiddenTails(user);
    if (!tails) return next();
    const orig = res.json.bind(res);
    res.json = (body) => {
      try { return orig(scrub(body, null, tails, 0)); } catch (e) { return orig(body); }
    };
    next();
  } catch (e) {
    next();
  }
};
