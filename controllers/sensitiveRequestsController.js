// Generic approval requests log. Now: request_type 'owner_number' (ask to see a hidden owner phone).
// Designed so other types (attendance, price change, deal close...) can reuse the same table later.
const db = require('../config/db');
const privacy = require('../services/ownerPhonePrivacyService');

const TYPES = new Set(['owner_number']);
const branchOf = (req) => req.branchId || req.user?.branch_id;

async function notify(tenantId, userIds, title, message, link) {
  for (const uid of userIds) {
    try {
      await db.query(
        `INSERT INTO system_notifications (tenant_id, user_id, type, title, message, link) VALUES ($1, $2, 'info', $3, $4, $5)`,
        [String(tenantId), String(uid), title, message, link]
      );
    } catch (e) { console.warn('[SensitiveRequests] notify failed:', e.message); }
  }
}

// POST /api/sensitive-requests  { type:'owner_number', customer_id, note? }
exports.create = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  const type = String(req.body?.type || 'owner_number');
  if (!TYPES.has(type)) return res.status(400).json({ status: 'error', message: 'Unsupported request type' });
  const customerId = String(req.body?.customer_id || '').trim();
  if (!customerId) return res.status(400).json({ status: 'error', message: 'customer_id is required' });
  try {
    if (!(await privacy.isEnabled(tenant_id))) {
      return res.status(400).json({ status: 'error', code: 'PRIVACY_OFF', message: 'Owner number privacy is not enabled.' });
    }
    const c = await db.query(
      `SELECT id, name, entity_type, assigned_to, manager_id FROM customers
        WHERE id::text = $1::text AND tenant_id::text = $2::text AND ($3::text IS NULL OR branch_id::text = $3::text OR branch_id IS NULL)`,
      [customerId, tenant_id, branchOf(req) || null]
    );
    const row = c.rows[0];
    if (!row || !privacy.isOwnerRow(row)) return res.status(404).json({ status: 'error', message: 'Owner not found' });
    if (await privacy.canViewPhone(req.user, row)) {
      return res.status(400).json({ status: 'error', code: 'ALREADY_VISIBLE', message: 'You can already see this number.' });
    }
    const existing = await db.query(
      `SELECT * FROM sensitive_requests WHERE tenant_id::text = $1::text AND request_type = $2 AND requester_id = $3
          AND target_type = 'customer' AND target_id = $4 AND (status = 'pending' OR (status = 'approved' AND revealed_at IS NULL))
        ORDER BY created_at DESC LIMIT 1`,
      [tenant_id, type, req.user.id, String(row.id)]
    );
    if (existing.rows[0]) return res.json({ status: 'success', data: existing.rows[0], duplicate: true });

    const ins = await db.query(
      `INSERT INTO sensitive_requests (tenant_id, request_type, requester_id, target_type, target_id, target_label, request_note)
       VALUES ($1, $2, $3, 'customer', $4, $5, $6) RETURNING *`,
      [tenant_id, type, req.user.id, String(row.id), row.name || null, req.body?.note ? String(req.body.note).slice(0, 500) : null]
    );
    const approvers = (await privacy.getApprovers(tenant_id)).filter(id => String(id) !== String(req.user.id));
    await notify(tenant_id, approvers, 'طلب رقم مالك',
      `${req.user.name || 'موظف'} طلب رقم المالك: ${row.name || ''}`, '/approvals?tab=numbers');
    res.status(201).json({ status: 'success', data: ins.rows[0] });
  } catch (err) {
    console.error('[SensitiveRequests create]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// GET /api/sensitive-requests?scope=pending|mine|all&status=&type=
exports.list = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const approver = await privacy.isApprover(req.user);
    const scope = String(req.query.scope || (approver ? 'all' : 'mine'));
    const params = [tenant_id];
    let where = `r.tenant_id::text = $1::text`;
    if (!approver || scope === 'mine') { params.push(req.user.id); where += ` AND r.requester_id = $${params.length}`; }
    if (req.query.type) { params.push(String(req.query.type)); where += ` AND r.request_type = $${params.length}`; }
    const status = req.query.status || (scope === 'pending' ? 'pending' : '');
    if (status) { params.push(String(status)); where += ` AND r.status = $${params.length}`; }
    const r = await db.query(
      `SELECT r.id, r.request_type, r.requester_id, ru.name AS requester_name, r.target_type, r.target_id, r.target_label,
              r.request_note, r.status, r.decided_by, du.name AS decided_by_name, r.decided_at, r.decision_note,
              r.revealed_at, r.created_at
         FROM sensitive_requests r
         LEFT JOIN users ru ON ru.id = r.requester_id
         LEFT JOIN users du ON du.id = r.decided_by
        WHERE ${where}
        ORDER BY (r.status = 'pending') DESC, r.created_at DESC
        LIMIT 300`,
      params
    );
    res.json({ status: 'success', data: r.rows, can_approve: approver });
  } catch (err) {
    console.error('[SensitiveRequests list]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

async function decide(req, res, decision) {
  const tenant_id = req.user.tenant_id;
  try {
    if (!(await privacy.isApprover(req.user))) {
      return res.status(403).json({ status: 'error', message: 'Only a sales admin can decide requests.' });
    }
    const note = req.body?.note ? String(req.body.note).slice(0, 500) : null;
    const u = await db.query(
      `UPDATE sensitive_requests SET status = $1, decided_by = $2, decided_at = NOW(), decision_note = $3
        WHERE id = $4 AND tenant_id::text = $5::text AND status = 'pending' RETURNING *`,
      [decision, req.user.id, note, req.params.id, tenant_id]
    );
    if (!u.rows[0]) return res.status(404).json({ status: 'error', message: 'Request not found or already decided' });
    const r = u.rows[0];
    if (decision === 'approved') {
      await notify(tenant_id, [r.requester_id], 'تمت الموافقة على طلب الرقم',
        `تمت الموافقة على طلبك لرقم المالك: ${r.target_label || ''}. افتح قائمة الملاك واضغط عرض الرقم (مرة واحدة).`, '/customers/owners');
    } else {
      await notify(tenant_id, [r.requester_id], 'تم رفض طلب الرقم',
        `تم رفض طلبك لرقم المالك: ${r.target_label || ''}.`, '/customers/owners');
    }
    res.json({ status: 'success', data: r });
  } catch (err) {
    console.error('[SensitiveRequests decide]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
}
exports.approve = (req, res) => decide(req, res, 'approved');
exports.reject = (req, res) => decide(req, res, 'rejected');

// POST /api/sensitive-requests/:id/reveal  (requester only, approved, one time)
exports.reveal = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const u = await db.query(
      `UPDATE sensitive_requests SET revealed_at = NOW()
        WHERE id = $1 AND tenant_id::text = $2::text AND requester_id = $3 AND request_type = 'owner_number'
          AND status = 'approved' AND revealed_at IS NULL RETURNING target_id, target_label`,
      [req.params.id, tenant_id, req.user.id]
    );
    if (!u.rows[0]) {
      return res.status(409).json({ status: 'error', code: 'NOT_AVAILABLE', message: 'Not approved, not yours, or the number was already shown once.' });
    }
    const c = await db.query('SELECT name, phone FROM customers WHERE id::text = $1::text AND tenant_id::text = $2::text', [u.rows[0].target_id, tenant_id]);
    res.json({ status: 'success', data: { name: c.rows[0]?.name || u.rows[0].target_label, phone: c.rows[0]?.phone || null, one_time: true } });
  } catch (err) {
    console.error('[SensitiveRequests reveal]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};
