// Owner phone privacy (in2rent, Ali 2026-12-03).
// When tenants.owner_phone_privacy is on, the phone of owner records (entity_type vendor/both)
// is hidden from everyone except: admin and "sales admin" approvers (manager/supervisor roles), the user the record is assigned to, the record's manager, and the
// manager/leader of the assignee's sales team or department. Everyone else must request the number
// and gets it once after approval (sensitive_requests, request_type 'owner_number').
const db = require('../config/db');
const accessScopeService = require('./accessScopeService');

const OWNER_TYPES = new Set(['vendor', 'both']);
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

module.exports = { isEnabled, applyToRows, applyToRow, canViewPhone, getApprovers, isApprover, isOwnerRow };
