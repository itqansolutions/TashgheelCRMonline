const db = require('../config/db');
const bcrypt = require('bcrypt');
const { logAction, logUpdate, ACTIONS } = require('../services/loggerService');

const SYSTEM_DEFAULT_TENANT = '00000000-0000-0000-0000-000000000000';

// @desc    Get customer visibility mode for the current tenant
// @route   GET /api/tenants/my/customer-visibility
// @access  Private (Admin)
exports.getCustomerVisibility = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  try {
    const r = await db.query('SELECT customer_visibility_mode FROM tenants WHERE id::text = $1::text', [String(req.user.tenant_id)]);
    const mode = (r.rows[0] && r.rows[0].customer_visibility_mode === 'shared') ? 'shared' : 'scoped';
    res.json({ status: 'success', data: { customer_visibility_mode: mode } });
  } catch (err) {
    console.error('[getCustomerVisibility]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Set customer visibility mode ('scoped' | 'shared') for the current tenant
// @route   PUT /api/tenants/my/customer-visibility
// @access  Private (Admin) - Ali 2026-11-25: admin-controlled option, default scoped
exports.updateCustomerVisibility = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  const mode = String(req.body?.customer_visibility_mode || '').trim().toLowerCase();
  if (!['scoped', 'shared'].includes(mode)) {
    return res.status(400).json({ status: 'error', code: 'INVALID_MODE', message: "customer_visibility_mode must be 'scoped' or 'shared'." });
  }
  try {
    const r = await db.query(
      'UPDATE tenants SET customer_visibility_mode = $1 WHERE id::text = $2::text RETURNING customer_visibility_mode',
      [mode, String(req.user.tenant_id)]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    }
    try {
      await logAction({
        tenantId: req.user.tenant_id, userId: req.user.id, action: ACTIONS?.UPDATE || 'UPDATE',
        entityType: 'tenant_settings', entityId: String(req.user.tenant_id),
        details: `customer_visibility_mode set to ${mode}`
      });
    } catch (e) { /* audit logging must not block the setting change */ }
    res.json({ status: 'success', data: { customer_visibility_mode: r.rows[0].customer_visibility_mode } });
  } catch (err) {
    console.error('[updateCustomerVisibility]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};
 
// @desc    Get / set owner phone privacy for the current tenant (admin only)
exports.getOwnerPhonePrivacy = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  const privacy = require('../services/ownerPhonePrivacyService');
  res.json({ status: 'success', data: { owner_phone_privacy: await privacy.isEnabled(req.user.tenant_id) } });
};
exports.updateOwnerPhonePrivacy = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  const on = req.body?.owner_phone_privacy === true || req.body?.owner_phone_privacy === 'true';
  try {
    const r = await db.query('UPDATE tenants SET owner_phone_privacy = $1 WHERE id::text = $2::text RETURNING owner_phone_privacy', [on, String(req.user.tenant_id)]);
    if (!r.rows[0]) return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    res.json({ status: 'success', data: { owner_phone_privacy: r.rows[0].owner_phone_privacy } });
  } catch (err) {
    console.error('[updateOwnerPhonePrivacy]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Get inventory costing method for the current tenant ('average' | 'fifo')
// @route   GET /api/tenants/my/costing-method
// @access  Private (Admin)
exports.getCostingMethod = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  try {
    const method = await require('../services/costingService').getMethod(db, req.user.tenant_id);
    res.json({ status: 'success', data: { costing_method: method } });
  } catch (err) {
    console.error('[getCostingMethod]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Set inventory costing method. Applies to sales made after the change; past sales keep their recorded cost.
// @route   PUT /api/tenants/my/costing-method
// @access  Private (Admin) - Ali 2026-11-28: client chooses in settings, default weighted average
exports.updateCostingMethod = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  const method = String(req.body?.costing_method || '').trim().toLowerCase();
  if (!['average', 'fifo'].includes(method)) {
    return res.status(400).json({ status: 'error', code: 'INVALID_METHOD', message: "costing_method must be 'average' or 'fifo'." });
  }
  try {
    const r = await db.query(
      'UPDATE tenants SET costing_method = $1 WHERE id::text = $2::text RETURNING costing_method',
      [method, String(req.user.tenant_id)]
    );
    if (r.rows.length === 0) return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    try {
      await logAction({
        tenantId: req.user.tenant_id, userId: req.user.id, action: ACTIONS?.UPDATE || 'UPDATE',
        entityType: 'tenant_settings', entityId: String(req.user.tenant_id),
        details: `costing_method set to ${method}`
      });
    } catch (e) { /* audit logging must not block the setting change */ }
    res.json({ status: 'success', data: { costing_method: r.rows[0].costing_method } });
  } catch (err) {
    console.error('[updateCostingMethod]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Get / set the tenant default for selling below zero stock
// @route   GET|PUT /api/tenants/my/negative-stock
// @access  Private (Admin). A per-product override, when set, still takes precedence.
exports.getNegativeStock = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  try {
    const r = await db.query('SELECT allow_negative_stock FROM tenants WHERE id::text = $1::text', [String(req.user.tenant_id)]);
    if (r.rows.length === 0) return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    res.json({ status: 'success', data: { allow_negative_stock: !!r.rows[0].allow_negative_stock } });
  } catch (err) {
    console.error('[getNegativeStock]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

exports.updateNegativeStock = async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: 'Not authorized: admins only' });
  }
  if (typeof req.body?.allow_negative_stock !== 'boolean') {
    return res.status(400).json({ status: 'error', code: 'INVALID_VALUE', message: 'allow_negative_stock must be true or false.' });
  }
  const value = req.body.allow_negative_stock;
  try {
    const r = await db.query(
      'UPDATE tenants SET allow_negative_stock = $1 WHERE id::text = $2::text RETURNING allow_negative_stock',
      [value, String(req.user.tenant_id)]
    );
    if (r.rows.length === 0) return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    try {
      await logAction({
        tenantId: req.user.tenant_id, userId: req.user.id, action: ACTIONS?.UPDATE || 'UPDATE',
        entityType: 'tenant_settings', entityId: String(req.user.tenant_id),
        details: `allow_negative_stock set to ${value}`
      });
    } catch (e) { /* audit logging must not block the setting change */ }
    res.json({ status: 'success', data: { allow_negative_stock: !!r.rows[0].allow_negative_stock } });
  } catch (err) {
    console.error('[updateNegativeStock]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Get current user's tenant details
// @route   GET /api/tenants/my
// @access  Private
exports.getMyTenant = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const result = await db.query('SELECT * FROM tenants WHERE id::text = $1::text', [tenant_id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Tenant context missing' });
    }
    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ status: 'error', message: 'Server error fetching tenant' });
  }
};


// @desc    Get all tenants (Super Admin only)
// @route   GET /api/tenants
// @access  Private (Super Admin)
exports.getTenants = async (req, res) => {
    // Only users in System Default tenant can see all tenants
    if (req.user.tenant_id !== SYSTEM_DEFAULT_TENANT) {
        return res.status(403).json({ status: 'error', message: 'Unauthorized access to global tenant list' });
    }

    try {
        const result = await db.query('SELECT * FROM tenants ORDER BY created_at DESC');
        res.json({ status: 'success', data: result.rows });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ status: 'error', message: 'Server error' });
    }
};

// @desc    Get tenant details
// @route   GET /api/tenants/:id
// @access  Private (Admin)
exports.getTenantById = async (req, res) => {
  const { id } = req.params;
  const tenant_id = req.user.tenant_id;

  // Security check: user can only see their own tenant UNLESS they are Super Admin
  if (id !== tenant_id && tenant_id !== SYSTEM_DEFAULT_TENANT) {
    return res.status(403).json({ status: 'error', message: 'Unauthorized access to tenant data' });
  }

  try {
    const result = await db.query('SELECT * FROM tenants WHERE id::text = $1::text', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    }
    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Update tenant details
// @route   PUT /api/tenants/:id
// @access  Private (Admin)
exports.updateTenant = async (req, res) => {
  let { id } = req.params;
  const tenant_id = req.user?.tenant_id;

  if (!tenant_id) {
    return res.status(401).json({ status: 'error', message: 'Tenant context missing.' });
  }

  // Allow /api/tenants/my or missing id to update current tenant
  if (id === 'my' || !id || id === 'undefined' || id === 'null') {
    id = tenant_id;
  }

  // Security check
  if (id !== tenant_id && tenant_id !== SYSTEM_DEFAULT_TENANT) {
    return res.status(403).json({ status: 'error', message: 'Unauthorized access to tenant data' });
  }

  try {
    // 1. Get old data for audit
    const oldResult = await db.query('SELECT * FROM tenants WHERE id::text = $1::text', [id]);
    if (oldResult.rows.length === 0) {
        return res.status(404).json({ status: 'error', message: 'Tenant not found' });
    }
    const oldData = oldResult.rows[0];

    // Ensure new header columns exist
    await db.query(`
      ALTER TABLE tenants 
      ADD COLUMN IF NOT EXISTS invoice_header_title VARCHAR(255) DEFAULT 'فاتورة ضريبية',
      ADD COLUMN IF NOT EXISTS invoice_header_subtitle VARCHAR(255),
      ADD COLUMN IF NOT EXISTS quotation_header_title VARCHAR(255) DEFAULT 'عرض أسعار',
      ADD COLUMN IF NOT EXISTS quotation_header_subtitle VARCHAR(255);
    `);

    // 2. Perform Update
    let query, params;
    
    // Extract branding/financial fields
    const { 
      name, address, phone, tax_no, reg_no, logo_url, 
      currency, tax_rate, invoice_prefix, invoice_footer, terms,
      quotation_prefix, quotation_footer, quotation_terms,
      primary_color,
      invoice_header_title, invoice_header_subtitle,
      quotation_header_title, quotation_header_subtitle,
      plan, status, subscription_end
    } = req.body;

    if (tenant_id === SYSTEM_DEFAULT_TENANT) {
        // Super Admin updating either themselves or someone else
        query = `
          UPDATE tenants 
          SET name = $1, address = $2, phone = $3, tax_no = $4, reg_no = $5, logo_url = $6,
              currency = $7, tax_rate = $8, invoice_prefix = $9, invoice_footer = $10, terms = $11,
              quotation_prefix = $12, quotation_footer = $13, quotation_terms = $14,
              primary_color = $15, invoice_header_title = $16, invoice_header_subtitle = $17,
              quotation_header_title = $18, quotation_header_subtitle = $19,
              plan = $20, status = $21, subscription_end = $22
          WHERE id::text = $23::text RETURNING *`;
        
        params = [
          name || oldData.name,
          address !== undefined ? address : oldData.address,
          phone !== undefined ? phone : oldData.phone,
          tax_no !== undefined ? tax_no : oldData.tax_no,
          reg_no !== undefined ? reg_no : oldData.reg_no,
          logo_url !== undefined ? logo_url : oldData.logo_url,
          currency !== undefined ? currency : oldData.currency,
          tax_rate !== undefined ? tax_rate : oldData.tax_rate,
          invoice_prefix !== undefined ? invoice_prefix : oldData.invoice_prefix,
          invoice_footer !== undefined ? invoice_footer : oldData.invoice_footer,
          terms !== undefined ? terms : oldData.terms,
          quotation_prefix !== undefined ? quotation_prefix : oldData.quotation_prefix,
          quotation_footer !== undefined ? quotation_footer : oldData.quotation_footer,
          quotation_terms !== undefined ? quotation_terms : oldData.quotation_terms,
          primary_color !== undefined ? primary_color : oldData.primary_color,
          invoice_header_title !== undefined ? invoice_header_title : (oldData.invoice_header_title || 'فاتورة ضريبية'),
          invoice_header_subtitle !== undefined ? invoice_header_subtitle : oldData.invoice_header_subtitle,
          quotation_header_title !== undefined ? quotation_header_title : (oldData.quotation_header_title || 'عرض أسعار'),
          quotation_header_subtitle !== undefined ? quotation_header_subtitle : oldData.quotation_header_subtitle,
          plan || oldData.plan,
          status || oldData.status,
          (subscription_end && subscription_end.trim() !== "") ? subscription_end : (oldData.subscription_end || null),
          id
        ];
    } else {
        // Regular Tenant Admin updating their own profile
        query = `
          UPDATE tenants 
          SET name = $1, address = $2, phone = $3, tax_no = $4, reg_no = $5, logo_url = $6,
              currency = $7, tax_rate = $8, invoice_prefix = $9, invoice_footer = $10, terms = $11,
              quotation_prefix = $12, quotation_footer = $13, quotation_terms = $14,
              primary_color = $15, invoice_header_title = $16, invoice_header_subtitle = $17,
              quotation_header_title = $18, quotation_header_subtitle = $19
          WHERE id::text = $20::text RETURNING *`;
        
        params = [
          name || oldData.name,
          address !== undefined ? address : oldData.address,
          phone !== undefined ? phone : oldData.phone,
          tax_no !== undefined ? tax_no : oldData.tax_no,
          reg_no !== undefined ? reg_no : oldData.reg_no,
          logo_url !== undefined ? logo_url : oldData.logo_url,
          currency !== undefined ? currency : oldData.currency,
          tax_rate !== undefined ? tax_rate : oldData.tax_rate,
          invoice_prefix !== undefined ? invoice_prefix : oldData.invoice_prefix,
          invoice_footer !== undefined ? invoice_footer : oldData.invoice_footer,
          terms !== undefined ? terms : oldData.terms,
          quotation_prefix !== undefined ? quotation_prefix : oldData.quotation_prefix,
          quotation_footer !== undefined ? quotation_footer : oldData.quotation_footer,
          quotation_terms !== undefined ? quotation_terms : oldData.quotation_terms,
          primary_color !== undefined ? primary_color : oldData.primary_color,
          invoice_header_title !== undefined ? invoice_header_title : (oldData.invoice_header_title || 'فاتورة ضريبية'),
          invoice_header_subtitle !== undefined ? invoice_header_subtitle : oldData.invoice_header_subtitle,
          quotation_header_title !== undefined ? quotation_header_title : (oldData.quotation_header_title || 'عرض أسعار'),
          quotation_header_subtitle !== undefined ? quotation_header_subtitle : oldData.quotation_header_subtitle,
          id
        ];
    }

    const result = await db.query(query, params);

    // Sync subscriptions status/expires_at when Super Admin updates tenant status or subscription_end
    if (tenant_id === SYSTEM_DEFAULT_TENANT && (status !== undefined || subscription_end !== undefined)) {
      const nextTenantStatus = (status || oldData.status || 'active').toLowerCase();
      const nextSubStatus = ['suspended', 'inactive', 'disabled'].includes(nextTenantStatus) ? 'suspended' : 'active';
      const nextSubEnd = subscription_end !== undefined
        ? ((subscription_end && subscription_end.trim() !== '') ? subscription_end : null)
        : undefined;

      if (nextSubEnd !== undefined) {
        await db.query(
          `UPDATE subscriptions SET status = $1, expires_at = $2, updated_at = NOW() WHERE tenant_id::text = $3::text`,
          [nextSubStatus, nextSubEnd, id]
        );
      } else if (status !== undefined) {
        await db.query(
          `UPDATE subscriptions SET status = $1, updated_at = NOW() WHERE tenant_id::text = $2::text`,
          [nextSubStatus, id]
        );
      }
    }

    // Audit Logging
    logUpdate(req, 'Tenant', id, oldData, result.rows[0]);

    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error('TENANT UPDATE ERROR:', err);
    res.status(500).json({ status: 'error', message: `Database error: ${err.message}` });
  }
};

// @desc    Reset Tenant Admin Password (Super Admin only)
// @route   POST /api/tenants/:id/reset-admin
// @access  Private (Super Admin)
exports.resetAdminPassword = async (req, res) => {
    const { id } = req.params; // tenant_id
    const { newPassword } = req.body;

    if (req.user.tenant_id !== SYSTEM_DEFAULT_TENANT) {
        return res.status(403).json({ status: 'error', message: 'Unauthorized password override attempt blocked' });
    }

    try {
        // 1. Find the primary admin for this tenant
        const userResult = await db.query('SELECT id FROM users WHERE tenant_id::text = $1::text AND role = $2 LIMIT 1', [id, 'admin']);
        if (userResult.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'No admin user found for this tenant' });
        }
        const adminId = userResult.rows[0].id;

        // 2. Hash & Update
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(newPassword, salt);
        
        await db.query('UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [passwordHash, adminId]);

        // Audit Logging
        logAction({ req, action: ACTIONS.SECURITY_OVERRIDE, entityType: 'User', entityId: adminId, details: { description: 'SuperAdmin reset tenant admin password' } });

        res.json({ status: 'success', message: 'Tenant admin password reset successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ status: 'error', message: 'Server error during password reset' });
    }
};
