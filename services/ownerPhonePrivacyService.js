// Owner phone privacy (in2rent, Ali 2026-12-03).
// When tenants.owner_phone_privacy is on, the phone of owner records (entity_type vendor/both)
// is hidden from everyone except: admin and "sales admin" approvers (manager/supervisor roles), the user the record is assigned to, the record's manager, and the
// manager/leader of the assignee's sales team or department. Everyone else must request the number
// and gets it once after approval (sensitive_requests, request_type 'owner_number').
const db = require('../config/db');
const accessScopeService = require('./accessScopeService');

const OWNER_TYPES = new Set(['vendor', 'both', 'keeper']);
const isOwnerRow = (row) => !!row && OWNER_TYPES.has(String(row.entity_type || '').toLowerCase());

async function isEnabled(tenantId) {
  try {
    const r = await db.query('SELECT owner_phone_privacy FROM tenants WHERE id::text = $1::text', [String(tenantId)]);
    return !!(r.rows[0] && r.rows[0].owner_phone_privacy === true);
  } catch (e) {
    return false; // column not migrated yet: feature off
  }
}

// Who may see every owner number: admin and sales-admin approvers.
async function getViewerContext(user) {
  const ctx = { admin: false, approver: false, memberIds: new Set() };
  if (!user) return ctx;
  if (user.role === 'admin') { ctx.admin = true; ctx.approver = true; return ctx; }
  const role = String(user.role || '').toLowerCase();
  if (role === 'manager' || role === 'supervisor') { ctx.approver = true; return ctx; }
  try {
    const deptIds = await accessScopeService.getAccessibleDepartmentIds(user);
    if (deptIds && deptIds.length > 0) {
      const d = await db.query(
        'SELECT id::text AS uid FROM users WHERE tenant_id::text = $1::text AND department_id = ANY($2::int[])',
        [String(user.tenant_id), deptIds]
      );
      d.rows.forEach(r => ctx.memberIds.add(r.uid));
    }
  } catch (e) { /* ignore */ }
  try {
    const t = await db.query(
      `SELECT DISTINCT stm.user_id::text AS uid
         FROM sales_team_members stm
         JOIN sales_teams st ON st.id = stm.team_id AND st.tenant_id::text = stm.tenant_id::text
        WHERE st.tenant_id::text = $1::text AND st.is_active IS NOT FALSE AND stm.is_active IS NOT FALSE
          AND (st.manager_id::text = $2::text OR st.leader_id::text = $2::text)`,
      [String(user.tenant_id), String(user.id)]
    );
    t.rows.forEach(r => ctx.memberIds.add(r.uid));
  } catch (e) { /* ignore */ }
  return ctx;
}

function canSee(ctx, user, row) {
  if (!isOwnerRow(row)) return true;
  if (ctx.approver) return true;
  const uid = String(user.id);
  if (row.assigned_to != null && String(row.assigned_to) === uid) return true;
  if (row.manager_id != null && String(row.manager_id) === uid) return true;
  if (row.assigned_to != null && ctx.memberIds.has(String(row.assigned_to))) return true;
  return false;
}

const maskRow = (row) => ({ ...row, phone: null, phone_hidden: true });

// Mask a list of customer rows for this viewer. Adds my_number_request for hidden rows.
async function applyToRows(user, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  if (!rows.some(isOwnerRow)) return rows;
  if (!(await isEnabled(user.tenant_id))) return rows;
  const ctx = await getViewerContext(user);
  if (ctx.approver) return rows;
  const out = rows.map(r => (canSee(ctx, user, r) ? r : maskRow(r)));
  const hiddenIds = out.filter(r => r.phone_hidden).map(r => String(r.id));
  if (hiddenIds.length) {
    try {
      const q = await db.query(
        `SELECT DISTINCT ON (target_id) id, target_id, status, revealed_at
           FROM sensitive_requests
          WHERE tenant_id::text = $1::text AND request_type = 'owner_number' AND target_type = 'customer'
            AND requester_id = $2 AND target_id = ANY($3::text[])
          ORDER BY target_id, created_at DESC`,
        [String(user.tenant_id), user.id, hiddenIds]
      );
      const m = new Map(q.rows.map(r => [r.target_id, { id: r.id, st: r.status === 'approved' && r.revealed_at ? 'used' : r.status }]));
      out.forEach(r => { if (r.phone_hidden) { const x = m.get(String(r.id)); r.my_number_request = x ? x.st : null; r.my_number_request_id = x ? x.id : null; } });
    } catch (e) { /* table missing: no request info */ }
  }
  return out;
}

// Owners list: a limited viewer only sees owner records they may see (their own, their team's). Other owners are removed, not masked.
async function filterOwnerRows(user, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  if (!rows.some(isOwnerRow)) return rows;
  if (!(await isEnabled(user.tenant_id))) return rows;
  const ctx = await getViewerContext(user);
  if (ctx.approver) return rows;
  return rows.filter(r => canSee(ctx, user, r));
}

async function applyToRow(user, row) {
  if (!row) return row;
  const r = await applyToRows(user, [row]);
  return r[0];
}

// For updates: may this user see/replace the phone of this existing record?
async function canViewPhone(user, row) {
  if (!isOwnerRow(row)) return true;
  if (!(await isEnabled(user.tenant_id))) return true;
  const ctx = await getViewerContext(user);
  return canSee(ctx, user, row);
}

// Users who approve number requests (sales admin): admin, manager and supervisor roles.
async function getApprovers(tenantId) {
  const r = await db.query(
    `SELECT DISTINCT u.id FROM users u
      WHERE u.tenant_id::text = $1::text
        AND u.role IN ('admin','manager','supervisor')`,
    [String(tenantId)]
  );
  return r.rows.map(x => x.id);
}

async function isApprover(user) {
  const ctx = await getViewerContext(user);
  return ctx.approver;
}


// Mask phone fields on rows that merely reference a customer id (finance statement, unit deals...).
// items: array of objects; idField: key holding the customer id; phoneFields: keys to blank when that customer is a hidden owner.
async function maskByCustomerId(user, items, idField, phoneFields) {
  try {
    if (!Array.isArray(items) || items.length === 0 || !user) return items;
    if (!(await isEnabled(user.tenant_id))) return items;
    const ctx = await getViewerContext(user);
    if (ctx.approver) return items;
    const ids = [...new Set(items.map(i => i && i[idField]).filter(v => v !== null && v !== undefined && v !== '').map(String))];
    if (!ids.length) return items;
    const q = await db.query(
      `SELECT id, entity_type, assigned_to, manager_id FROM customers
        WHERE tenant_id::text = $1::text AND id::text = ANY($2::text[])`,
      [String(user.tenant_id), ids]
    );
    const hidden = new Set(q.rows.filter(r => isOwnerRow(r) && !canSee(ctx, user, r)).map(r => String(r.id)));
    if (!hidden.size) return items;
    items.forEach(i => {
      if (i && hidden.has(String(i[idField]))) { phoneFields.forEach(f => { if (f in i) i[f] = null; }); i.phone_hidden = true; }
    });
    return items;
  } catch (e) {
    console.warn('[ownerPrivacy maskByCustomerId]', e.message);
    return items;
  }
}

const last9 = (v) => String(v || '').replace(/\D/g, '').slice(-9);

// WhatsApp conversation rows: hide the phone (and a phone-like contact name) when the chat belongs to an owner the viewer may not see.
async function maskConversations(user, rows) {
  try {
    if (!Array.isArray(rows) || rows.length === 0 || !user) return rows;
    if (!(await isEnabled(user.tenant_id))) return rows;
    const ctx = await getViewerContext(user);
    if (ctx.approver) return rows;
    const ids = [...new Set(rows.map(r => r.customer_id).filter(v => v !== null && v !== undefined).map(String))];
    const tails = [...new Set(rows.map(r => last9(r.phone_number)).filter(t => t.length >= 7))];
    const q = await db.query(
      `SELECT id, phone, entity_type, assigned_to, manager_id FROM customers
        WHERE tenant_id::text = $1::text AND LOWER(COALESCE(entity_type,'')) IN ('vendor','both','keeper')
          AND (id::text = ANY($2::text[]) OR RIGHT(REGEXP_REPLACE(COALESCE(phone,''), '\\D', '', 'g'), 9) = ANY($3::text[]))`,
      [String(user.tenant_id), ids, tails]
    );
    const hiddenOwners = q.rows.filter(r => !canSee(ctx, user, r));
    if (!hiddenOwners.length) return rows;
    const hid = new Set(hiddenOwners.map(r => String(r.id)));
    const hidTails = new Set(hiddenOwners.map(r => last9(r.phone)).filter(t => t.length >= 7));
    rows.forEach(r => {
      const match = (r.customer_id != null && hid.has(String(r.customer_id))) || hidTails.has(last9(r.phone_number));
      if (!match) return;
      r.phone_number = '••••••••';
      r.phone_hidden = true;
      if (/\d{6,}/.test(String(r.contact_name || ''))) r.contact_name = r.customer_actual_name || 'مالك';
    });
    return rows;
  } catch (e) {
    console.warn('[ownerPrivacy maskConversations]', e.message);
    return rows;
  }
}


// Unit screens: expose the owner and keeper (name always; phone visible or masked + request state only when the tenant has the privacy flag on).
async function applyToUnits(user, units) {
  try {
    if (!Array.isArray(units) || !units.length || !user) return units;
    const ids = [...new Set(units.flatMap(u => u ? [u.vendor_id, u.keeper_id] : []).filter(v => v !== null && v !== undefined && v !== '').map(String))];
    if (!ids.length) return units;
    const enabled = await isEnabled(user.tenant_id);
    const q = await db.query(
      `SELECT id, name, phone, entity_type, assigned_to, manager_id FROM customers
        WHERE tenant_id::text = $1::text AND id::text = ANY($2::text[])`,
      [String(user.tenant_id), ids]
    );
    const nameById = new Map(q.rows.map(r => [String(r.id), r.name]));
    units.forEach(u => { if (u && u.keeper_id != null && nameById.has(String(u.keeper_id))) u.keeper_name = nameById.get(String(u.keeper_id)); });
    if (!enabled) return units;
    const masked = await applyToRows(user, q.rows.map(r => ({ ...r })));
    const byId = new Map(masked.map(r => [String(r.id), r]));
    units.forEach(u => {
      const r = u && u.vendor_id != null ? byId.get(String(u.vendor_id)) : null;
      if (r) {
        u.vendor_phone = r.phone || null;
        u.vendor_phone_hidden = !!r.phone_hidden;
        u.my_number_request = r.my_number_request || null;
        u.my_number_request_id = r.my_number_request_id || null;
      }
      const k = u && u.keeper_id != null ? byId.get(String(u.keeper_id)) : null;
      if (k) {
        u.keeper_phone = k.phone || null;
        u.keeper_phone_hidden = !!k.phone_hidden;
        u.keeper_my_number_request = k.my_number_request || null;
        u.keeper_my_number_request_id = k.my_number_request_id || null;
      }
    });
    return units;
  } catch (e) {
    console.warn('[ownerPrivacy applyToUnits]', e.message);
    return units;
  }
}

module.exports = { applyToUnits, getViewerContext, canSee, maskByCustomerId, maskConversations, isEnabled, applyToRows, filterOwnerRows, applyToRow, canViewPhone, getApprovers, isApprover, isOwnerRow };
