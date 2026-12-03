const { resolveCollectionTreasury } = require('../services/resolveCollectionTreasury');
const { collectionSource } = require('../services/collectionSource');

// Operating expenses = expenses table + payroll payout vouchers (posted at actual payout, party employee, ref PAYROLL-...).
// Payroll never writes to the expenses table, so treasury (which counts all active payment vouchers) never double counts.
const PAYROLL_VOUCHER_FILTER = `fv.voucher_type = 'payment' AND fv.party_type = 'employee' AND fv.reference_no LIKE 'PAYROLL-%' AND COALESCE(fv.status, 'active') != 'cancelled'`;
const EXPENSES_WITH_PAYROLL = `(
    SELECT e0.id::text AS id, e0.amount, e0.category, e0.expense_date::date AS expense_date, e0.tenant_id::text AS tenant_id,
           e0.branch_id::text AS branch_id, e0.treasury_account_id
    FROM expenses e0
    UNION ALL
    SELECT 'pv-' || fv.id::text, fv.amount, 'Salaries', fv.voucher_date::date, fv.tenant_id::text, fv.branch_id::text, fv.treasury_account_id
    FROM finance_vouchers fv WHERE ${PAYROLL_VOUCHER_FILTER}
)`;
const db = require('../config/db');
const { logCreate, logUpdate, logDelete, logAction, ACTIONS, LOG_LEVELS } = require('../services/loggerService');
const notificationQueueService = require('../services/notificationQueueService');
const { normalisePhone } = require('../services/whatsappService');

// Ensure finance_vouchers table exists with multi-tenant safety
let vouchersTableReady = false;
const ensureVouchersTable = async () => {
    if (vouchersTableReady) return;
    try {
        await db.query(`
            CREATE TABLE IF NOT EXISTS finance_vouchers (
                id SERIAL PRIMARY KEY,
                voucher_number VARCHAR(100) NOT NULL,
                voucher_type VARCHAR(20) NOT NULL, -- 'receipt' (قبض) | 'payment' (صرف)
                party_type VARCHAR(50) DEFAULT 'customer', -- 'customer', 'vendor', 'employee', 'other'
                party_name VARCHAR(255) NOT NULL,
                customer_id VARCHAR(255),
                vendor_id VARCHAR(255),
                invoice_id INTEGER,
                amount DECIMAL(15, 2) NOT NULL,
                payment_method VARCHAR(50) DEFAULT 'cash', -- 'cash', 'bank_transfer', 'check', 'card'
                treasury_account VARCHAR(100) DEFAULT 'Main Cash / الخزينة الرئيسية',
                reference_no VARCHAR(100),
                notes TEXT,
                voucher_date DATE DEFAULT CURRENT_DATE,
                created_by INTEGER,
                tenant_id UUID,
                branch_id VARCHAR(255),
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_finance_vouchers_tenant_branch ON finance_vouchers(tenant_id, branch_id);
            CREATE INDEX IF NOT EXISTS idx_finance_vouchers_type ON finance_vouchers(voucher_type);
        `);

        // Safely ensure columns exist if table was created previously with older schema
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS party_type VARCHAR(50) DEFAULT 'customer';`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS party_name VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS customer_id VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS vendor_id VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS invoice_id INTEGER;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50) DEFAULT 'cash';`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS treasury_account VARCHAR(100) DEFAULT 'Main Cash / الخزينة الرئيسية';`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS reference_no VARCHAR(100);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS notes TEXT;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS voucher_date DATE DEFAULT CURRENT_DATE;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS created_by INTEGER;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS tenant_id UUID;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS installment_id VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS deal_id VARCHAR(255);`);
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS contract_id VARCHAR(255);`);
        // Treasury linkage columns (migrations 001/002) — ensure present so treasury queries never 500 on older DBs
        await db.query(`ALTER TABLE finance_vouchers ADD COLUMN IF NOT EXISTS treasury_account_id INTEGER;`);
        await db.query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS treasury_account_id INTEGER;`).catch(() => {});
        await db.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS treasury_account_id INTEGER;`).catch(() => {});
        await db.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50) DEFAULT 'cash';`).catch(() => {});

        // Create indexes safely after ensuring columns exist
        await db.query(`CREATE INDEX IF NOT EXISTS idx_finance_vouchers_status ON finance_vouchers(status);`);
        await db.query(`CREATE INDEX IF NOT EXISTS idx_finance_vouchers_installment ON finance_vouchers(installment_id);`);
        await db.query(`CREATE INDEX IF NOT EXISTS idx_finance_vouchers_deal ON finance_vouchers(deal_id);`);
        try {
            await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_vouchers_tenant_number ON finance_vouchers(tenant_id, voucher_number);`);
        } catch (idxErr) {
            console.error('❌ [CRITICAL] Failed to create unique index on finance_vouchers(tenant_id, voucher_number). Pre-existing duplicates detected:', idxErr.message);
        }

        vouchersTableReady = true;
    } catch (err) {
        console.error('[Finance] Error ensuring finance_vouchers table:', err.message);
    }
};

// Ensure invoices & invoice_items tables & columns exist with multi-tenant safety
let invoicesTableReady = false;
const ensureInvoicesTable = async () => {
    if (invoicesTableReady) return;
    try {
        const safeAlter = async (sql) => {
            try { await db.query(sql); } catch (e) {}
        };

        // 1. Invoices Table
        await db.query(`
            CREATE TABLE IF NOT EXISTS invoices (
                id SERIAL PRIMARY KEY,
                quotation_id INTEGER,
                invoice_number VARCHAR(100) NOT NULL,
                total_amount DECIMAL(15, 2) DEFAULT 0.00,
                due_date DATE,
                status VARCHAR(50) DEFAULT 'unpaid',
                tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Add missing columns to invoices safely
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS deal_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sales_order_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS unit_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS notes TEXT;`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS accounting_status VARCHAR(20) DEFAULT 'unposted';`);
        await safeAlter(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS journal_entry_id UUID;`);

        // Phase G-3: Align General CRM multi-order index
        // Drop restrictive deal-level index so Deals support multiple Sales Orders & Invoices
        await safeAlter(`DROP INDEX IF EXISTS uq_invoices_active_deal;`);
        // Enforce single active invoice per Sales Order
        await safeAlter(`
            CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_active_sales_order
            ON invoices (tenant_id, sales_order_id)
            WHERE sales_order_id IS NOT NULL AND (status IS NULL OR status != 'cancelled');
        `);

        // 2. Invoice Items Table
        await db.query(`
            CREATE TABLE IF NOT EXISTS invoice_items (
                id SERIAL PRIMARY KEY,
                invoice_id INTEGER REFERENCES invoices(id) ON DELETE CASCADE,
                product_id INTEGER,
                quantity NUMERIC DEFAULT 1,
                unit_price DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
                subtotal DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
                tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS tenant_id UUID;`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS description TEXT;`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS product_id INTEGER;`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS quantity NUMERIC DEFAULT 1;`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS unit_price DECIMAL(15, 2) DEFAULT 0.00;`);
        await safeAlter(`ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS subtotal DECIMAL(15, 2) DEFAULT 0.00;`);

        // 3. Payments Table (must exist for total_paid calculations)
        await db.query(`
            CREATE TABLE IF NOT EXISTS payments (
                id SERIAL PRIMARY KEY,
                invoice_id INTEGER,
                amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
                payment_method VARCHAR(50) DEFAULT 'cash',
                payment_date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                notes TEXT,
                tenant_id UUID,
                branch_id VARCHAR(255),
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS tenant_id UUID;`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50) DEFAULT 'cash';`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS notes TEXT;`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS voucher_id INTEGER;`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE;`);
        await safeAlter(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(255);`);
        await safeAlter(`CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);`);
        await safeAlter(`CREATE INDEX IF NOT EXISTS idx_payments_voucher ON payments(voucher_id);`);

        // 4. Expenses Table
        await db.query(`
            CREATE TABLE IF NOT EXISTS expenses (
                id SERIAL PRIMARY KEY,
                title VARCHAR(255),
                amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
                category VARCHAR(100) DEFAULT 'General',
                expense_date DATE DEFAULT CURRENT_DATE,
                recorded_by INTEGER,
                tenant_id UUID,
                branch_id VARCHAR(255),
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await safeAlter(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS tenant_id UUID;`);
        await safeAlter(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS branch_id VARCHAR(255);`);

        // 5. Dependent join tables: re_units & deals
        await db.query(`
            CREATE TABLE IF NOT EXISTS re_units (
                id SERIAL PRIMARY KEY,
                unit_number VARCHAR(100),
                project_name VARCHAR(255),
                status VARCHAR(50) DEFAULT 'Available',
                tenant_id UUID,
                branch_id VARCHAR(255),
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await db.query(`
            CREATE TABLE IF NOT EXISTS deals (
                id SERIAL PRIMARY KEY,
                title VARCHAR(255),
                value DECIMAL(15, 2) DEFAULT 0.00,
                client_id VARCHAR(255),
                unit_id VARCHAR(255),
                tenant_id UUID,
                branch_id VARCHAR(255),
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Drop legacy global UNIQUE constraint on invoices(invoice_number) that breaks multi-tenancy
        try {
            const constraints = await db.query(`
                SELECT conname 
                FROM pg_constraint 
                WHERE conrelid = 'invoices'::regclass 
                  AND contype = 'u'
                  AND conname != 'unique_invoice_per_tenant';
            `);
            for (const row of constraints.rows) {
                try {
                    await db.query(`ALTER TABLE invoices DROP CONSTRAINT IF EXISTS "${row.conname}";`);
                    console.log(`[Finance] Dropped legacy unique constraint: ${row.conname}`);
                } catch (e) {}
            }
        } catch (e) {
            console.warn('[Finance] Constraint check note:', e.message);
        }

        // Add composite index for tenant + invoice_number
        try {
            await db.query(`
                CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_tenant_number 
                ON invoices(tenant_id, invoice_number);
            `);
        } catch (e) {
            console.warn('[Finance] idx_invoices_tenant_number note:', e.message);
        }

        invoicesTableReady = true;
    } catch (err) {
        console.error('[Finance] Error ensuring invoices schema:', err.message);
    }
};

const generateInvoiceNumber = async (tenant_id, branch_id, queryClient = null) => {
    if (!queryClient) {
        await ensureInvoicesTable();
    }
    const executor = queryClient || db;
    let prefix = 'INV-';

    if (branch_id) {
        try {
            const branchRes = await executor.query(
                'SELECT invoice_prefix FROM branches WHERE id::text = $1::text AND tenant_id::text = $2::text',
                [branch_id, tenant_id]
            );
            if (branchRes.rows.length && branchRes.rows[0].invoice_prefix) {
                const p = branchRes.rows[0].invoice_prefix.trim();
                if (p) prefix = p.endsWith('-') ? p : `${p}-`;
            }
        } catch (err) {
            console.warn('[Finance] Branch invoice prefix lookup notice:', err.message);
        }
    }

    // Get the maximum sequential number for this prefix in this tenant
    let maxSeq = 0;
    try {
        const seqRes = await executor.query(
            `SELECT invoice_number FROM invoices 
             WHERE tenant_id::text = $1::text AND invoice_number LIKE $2
             ORDER BY id DESC LIMIT 100`,
            [tenant_id, `${prefix}%`]
        );
        for (const row of seqRes.rows) {
            const numPart = row.invoice_number.slice(prefix.length);
            const parsed = parseInt(numPart, 10);
            if (!isNaN(parsed) && parsed > maxSeq) {
                maxSeq = parsed;
            }
        }
    } catch (e) {
        console.warn('[Finance] seq query notice:', e.message);
    }

    let candidate = maxSeq + 1;
    let invoiceNumber = `${prefix}${String(candidate).padStart(4, '0')}`;

    // Loop check to guarantee absolute uniqueness (no duplicate key exception ever)
    let attempts = 0;
    while (attempts < 100) {
        const exists = await executor.query(
            `SELECT id FROM invoices WHERE tenant_id::text = $1::text AND invoice_number = $2 LIMIT 1`,
            [tenant_id, invoiceNumber]
        );
        if (exists.rows.length === 0) break;
        candidate++;
        invoiceNumber = `${prefix}${String(candidate).padStart(4, '0')}`;
        attempts++;
    }

    return invoiceNumber;
};

// Helper to generate Voucher Number (delegates to concurrency-safe services/voucherNumbering.js)
const { generateVoucherNumber: sharedGenerateVoucherNumber } = require('../services/voucherNumbering');
const { validateDateRange } = require('../utils/dateRange');
const generateVoucherNumber = async (tenant_id, branch_id, voucher_type, queryExecutor = null) => {
    await ensureVouchersTable();
    if (queryExecutor) {
        return sharedGenerateVoucherNumber(tenant_id, branch_id, voucher_type, queryExecutor);
    }
    const client = db.connect ? await db.connect() : await db.pool.connect();
    try {
        await client.query('BEGIN');
        const num = await sharedGenerateVoucherNumber(tenant_id, branch_id, voucher_type, client);
        await client.query('COMMIT');
        return num;
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw err;
    } finally {
        client.release();
    }
};

// @desc    Get all invoices for Branch/Tenant
// @route   GET /api/finance/invoices
exports.getInvoices = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) {
        branch_id = null;
    }

    try {
        let query = `
            SELECT 
                i.*,
                COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id::text = i.id::text AND (p.tenant_id IS NULL OR p.tenant_id::text = $1::text) AND (COALESCE(p.status, 'active') != 'cancelled')), 0) as total_paid,
                (i.total_amount - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id::text = i.id::text AND (p.tenant_id IS NULL OR p.tenant_id::text = $1::text) AND (COALESCE(p.status, 'active') != 'cancelled')), 0)) as remaining_balance,
                c.name as customer_name,
                u.unit_number, u.project_name,
                d.title as deal_title
            FROM invoices i
            LEFT JOIN deals d ON (NULLIF(i.deal_id::text, '') IS NOT NULL AND i.deal_id::text = d.id::text AND (d.tenant_id IS NULL OR d.tenant_id::text = i.tenant_id::text))
            LEFT JOIN customers c ON (
                (NULLIF(i.client_id::text, '') IS NOT NULL AND i.client_id::text = c.id::text) OR 
                (NULLIF(i.customer_id::text, '') IS NOT NULL AND i.customer_id::text = c.id::text)
            )
            LEFT JOIN re_units u ON (NULLIF(i.unit_id::text, '') IS NOT NULL AND i.unit_id::text = u.id::text)
            WHERE i.tenant_id::text = $1::text
        `;
        const params = [tenant_id];

        if (branch_id) {
            params.push(String(branch_id));
            query += ` AND (i.branch_id::text = $${params.length}::text OR i.branch_id IS NULL)`;
        }

        query += ` ORDER BY i.created_at DESC`;

        const result = await db.query(query, params);
        res.json({ status: 'success', data: result.rows });
    } catch (err) {
        console.error('getInvoices Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve invoices.' });
    }
};

// @desc    Create a new invoice
// @route   POST /api/finance/invoices
exports.createInvoice = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    const { customer_id, client_id, deal_id, unit_id, due_date, items, notes, discount_type, discount_value } = req.body;
    const effectiveClientId = customer_id || client_id;

    await ensureInvoicesTable();

    // If branch_id is still not resolved, get default/first branch for this tenant
    if (!branch_id) {
        try {
            const bRes = await db.query('SELECT id FROM branches WHERE tenant_id::text = $1::text ORDER BY id ASC LIMIT 1', [tenant_id]);
            if (bRes.rows.length > 0) {
                branch_id = bRes.rows[0].id;
            }
        } catch (e) {}
    }

    try {
        await db.query('BEGIN');

        const invoiceNumber = await generateInvoiceNumber(tenant_id, branch_id);
        const validItems = Array.isArray(items) ? items : [];

        let total_amount = 0;
        const sanitizedItems = [];

        for (const item of validItems) {
            const qty = Math.max(1, parseFloat(item.quantity) || 1);
            const unitPrice = Math.max(0, parseFloat(item.unit_price) || 0);
            const subtotal = qty * unitPrice;
            total_amount += subtotal;

            let prodId = null;
            let itemDesc = (item.description || item.name || '').trim();
            if (item.product_id && item.product_id !== '' && item.product_id !== 'null' && item.product_id !== 'Custom') {
                const parsedPid = parseInt(item.product_id, 10);
                if (!isNaN(parsedPid)) {
                    try {
                        const prodCheck = await db.query(
                            'SELECT id, name FROM products WHERE id = $1',
                            [parsedPid]
                        );
                        if (prodCheck.rows.length > 0) {
                            prodId = prodCheck.rows[0].id;
                            if (!itemDesc) itemDesc = prodCheck.rows[0].name;
                        }
                    } catch (e) {}
                }
            }

            if (!itemDesc) {
                itemDesc = prodId ? `Product #${prodId}` : 'Service / Product Item';
            }

            sanitizedItems.push({
                product_id: prodId,
                quantity: qty,
                unit_price: unitPrice,
                subtotal: subtotal,
                description: itemDesc
            });
        }

        // Sanitize client_id / customer_id directly (never discard valid customer selection)
        let sanitizedClientId = null;
        if (effectiveClientId && effectiveClientId !== '' && effectiveClientId !== 'null' && effectiveClientId !== 'undefined') {
            sanitizedClientId = String(effectiveClientId).trim();
        }

        const sanitizedDealId = (deal_id && deal_id !== '' && deal_id !== 'null' && deal_id !== 'undefined' && deal_id !== 'N/A' && deal_id !== '#N/A') ? String(deal_id).trim() : null;
        const sanitizedUnitId = (unit_id && unit_id !== '' && unit_id !== 'null' && unit_id !== 'undefined') ? String(unit_id).trim() : null;

        const disc = require('../services/discountService').computeDiscount(total_amount, discount_type, discount_value);
        total_amount = disc.net; // stored NET (after discount)

        const invRes = await db.query(`
            INSERT INTO invoices (invoice_number, total_amount, due_date, status, tenant_id, branch_id, client_id, customer_id, deal_id, unit_id, notes,
                                  discount_type, discount_value, discount_amount, subtotal_before_discount)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            RETURNING *
        `, [
            invoiceNumber, 
            total_amount, 
            due_date || null, 
            'unpaid', 
            tenant_id, 
            branch_id ? String(branch_id) : null, 
            sanitizedClientId, 
            sanitizedClientId,
            sanitizedDealId, 
            sanitizedUnitId,
            notes || null,
            disc.type, disc.value, disc.amount, disc.gross
        ]);
        
        const newInvoiceId = invRes.rows[0].id;

        for (const sItem of sanitizedItems) {
            await db.query(`
                INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price, subtotal, tenant_id, branch_id, description)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            `, [
                newInvoiceId, 
                sItem.product_id, 
                sItem.quantity, 
                sItem.unit_price, 
                sItem.subtotal, 
                tenant_id, 
                branch_id ? String(branch_id) : null, 
                sItem.description
            ]);
        }

        // Stock-tracked products leave the warehouse with the invoice (no-op for services / custom lines).
        await require('../services/invoiceStockService').deductForInvoice(db, {
            invoiceId: newInvoiceId, tenantId: tenant_id, branchId: branch_id, userId: req.user.id,
            items: sanitizedItems, warehouseId: req.body.warehouse_id || null
        });

        await db.query('COMMIT');
        logCreate(req, 'Invoice', newInvoiceId, { invoiceNumber, total_amount });

        res.status(201).json({ status: 'success', data: invRes.rows[0] });
    } catch (err) {
        await db.query('ROLLBACK');
        console.error('createInvoice Error:', err);
        if (err.status === 400) return res.status(400).json({ status: 'error', message: err.message });
        if (err.status === 409 && err.code) return res.status(409).json({ status: 'error', code: err.code, message: err.message, product_name: err.product_name, available: err.available, requested: err.requested });
        res.status(500).json({ status: 'error', message: err.message || 'Failed to create invoice.' });
    }
};

// @desc    Convert a Deal into an Invoice (One-Click Billing)
// @route   POST /api/finance/invoices/from-deal/:dealId
exports.createInvoiceFromDeal = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const branch_id = req.branchId;
    const deal_id = req.params.dealId;

    // Dedicated connection: BEGIN, the deal row lock, the pending-request check and the writes must share one transaction.
    // Schema bootstrap uses the pool and takes table-level locks: it must finish before this transaction starts touching invoices.
    try { await ensureInvoicesTable(); } catch (e) { return res.status(500).json({ status: 'error', message: e.message }); }
    const c = await db.connect();
    try {
        await c.query('BEGIN');

        const dealRes = await c.query('SELECT * FROM deals WHERE id = $1 AND tenant_id::text = $2::text AND branch_id::text = $3::text FOR UPDATE', [deal_id, tenant_id, branch_id]);
        if (dealRes.rows.length === 0) throw new Error('Deal not found or unauthorized');
        
        const deal = dealRes.rows[0];

        // Idempotency check: Return existing active invoice for this deal if one already exists
        const existingInv = await c.query(
            `SELECT * FROM invoices 
             WHERE deal_id::text = $1::text 
               AND tenant_id::text = $2::text 
               AND (status IS NULL OR status != 'cancelled')
             LIMIT 1`,
            [deal.id, tenant_id]
        );

        if (existingInv.rows.length > 0) {
            await c.query('COMMIT');
            return res.status(200).json({
                status: 'success',
                message: 'Invoice already exists for this deal',
                data: existingInv.rows[0]
            });
        }

        // A pending price-approval request blocks invoicing and closing the deal (invoice marks it won).
        {
            const dealPriceService = require('../services/dealPriceService');
            if (await dealPriceService.tablesReady(c) && await dealPriceService.hasPendingRequest(c, deal.id, tenant_id)) {
                await c.query('ROLLBACK');
                return res.status(409).json({ status: 'error', code: 'PRICE_APPROVAL_PENDING', message: 'A price approval request is pending for this deal. It cannot be invoiced or closed until the manager decides.' });
            }
        }

        const invoiceNumber = await generateInvoiceNumber(tenant_id, branch_id, c);
        const invRes = await c.query(`
            INSERT INTO invoices (invoice_number, total_amount, status, tenant_id, branch_id, deal_id, client_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
        `, [invoiceNumber, deal.value, 'unpaid', tenant_id, branch_id, deal.id, deal.customer_id || null]);
        
        const newInvoiceId = invRes.rows[0].id;

        let product_id = deal.product_id;
        await c.query(`
            INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price, subtotal, tenant_id, branch_id, description)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `, [newInvoiceId, product_id, 1, deal.value, deal.value, tenant_id, branch_id, deal.title]);

        await c.query(`UPDATE deals SET pipeline_stage = 'won' WHERE id = $1`, [deal.id]);

        // Finance records the invoice and financial transaction. Unit status is governed by Real Estate contracts/handovers.
        if (deal.unit_id && String(deal.unit_id).length > 10) {
            try {
                const payCheck = await c.query('SELECT id FROM re_payments_mvp WHERE deal_id::text = $1::text AND tenant_id::text = $2::text', [deal.id, tenant_id]);
                if (payCheck.rows.length === 0) {
                    await c.query(`
                        INSERT INTO re_payments_mvp (tenant_id, branch_id, deal_id, total_amount, status)
                        VALUES ($1, $2, $3, $4, 'Pending')
                    `, [tenant_id, branch_id, deal.id, deal.value]);
                }
            } catch (reErr) {
                console.error('[Finance Automation Warning]: Real Estate payment tracking failed:', reErr.message);
            }
        }

        await c.query('COMMIT');
        logCreate(req, 'Invoice (from Deal)', newInvoiceId, { invoiceNumber, deal_id });

        res.status(201).json({ status: 'success', data: invRes.rows[0] });
    } catch (err) {
        await c.query('ROLLBACK').catch(() => {});
        console.error('createInvoiceFromDeal Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message });
    } finally {
        c.release();
    }
};

// Internal reusable helper for payments (Atomic ACID & Concurrency Safe)
const recordPaymentInternal = async ({
    tenant_id,
    branch_id,
    invoice_id,
    amount,
    payment_method,
    notes,
    user_id,
    req,
    treasury_account_id,
    existing_voucher_id,
    client: externalClient
}) => {
    await ensureInvoicesTable();
    await ensureVouchersTable();

    // 1. Amount validation
    const payAmount = Number(amount);
    if (!['number', 'string'].includes(typeof amount) || !Number.isFinite(Number(amount)) || payAmount <= 0) {
        const err = new Error('Payment amount must be greater than zero');
        err.status = 400;
        throw err;
    }

    if (!invoice_id) {
        const err = new Error('Invoice ID is required');
        err.status = 400;
        throw err;
    }

    const client = externalClient || (db.connect ? await db.connect() : await db.pool.connect());
    const shouldManageTx = !externalClient;

    try {
        if (shouldManageTx) {
            await client.query('BEGIN');
        }

        // 2. Lock invoice row with FOR UPDATE and verify tenant scoping
        const invRes = await client.query(
            `SELECT id, total_amount, invoice_number, client_id, customer_id, branch_id, deal_id
             FROM invoices
             WHERE id = $1 AND tenant_id::text = $2::text
             FOR UPDATE`,
            [invoice_id, tenant_id]
        );

        if (invRes.rows.length === 0) {
            const err = new Error('Invoice not found or unauthorized');
            err.status = 404;
            throw err;
        }

        const invoice = invRes.rows[0];
        const invoiceTotal = parseFloat(invoice.total_amount || 0);
        const invBranchId = branch_id || invoice.branch_id || null;

        // 3. Compute currently paid amount and check for overpayment
        const paidRes = await client.query(
            `SELECT COALESCE(SUM(amount), 0) as total_paid
             FROM payments
             WHERE invoice_id = $1 AND tenant_id::text = $2::text AND (COALESCE(status, 'active') != 'cancelled')`,
            [invoice_id, tenant_id]
        );
        const currentlyPaid = parseFloat(paidRes.rows[0].total_paid || 0);
        const remainingBalance = Number(Math.max(0, invoiceTotal - currentlyPaid).toFixed(2));

        if (payAmount > (remainingBalance + 0.001)) {
            const err = new Error(`Payment amount (${payAmount}) exceeds remaining balance (${remainingBalance}). Overpayment is not allowed.`);
            err.status = 400;
            throw err;
        }

        const newTotalPaid = Number((currentlyPaid + payAmount).toFixed(2));

        // 4. Resolve & Validate Treasury Account
        const method = (payment_method || 'cash').toLowerCase();
        const treasury = await resolveCollectionTreasury(client, {
            tenant_id, branch_id: invBranchId, treasury_account_id, payment_method: method
        });
        const resolvedTreasuryId = treasury.id;

        // 5. Insert payment record
        const payRes = await client.query(`
            INSERT INTO payments (invoice_id, amount, payment_method, notes, tenant_id, branch_id, treasury_account_id, status)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
            RETURNING *
        `, [
            invoice_id,
            payAmount,
            method,
            notes || null,
            tenant_id,
            invBranchId ? String(invBranchId) : null,
            resolvedTreasuryId
        ]);
        const paymentRecord = payRes.rows[0];

        // 6. Update invoice status
        let newStatus = 'unpaid';
        if (newTotalPaid >= (invoiceTotal - 0.01)) {
            newStatus = 'paid';
        } else if (newTotalPaid > 0) {
            newStatus = 'partial';
        }

        await client.query(
            `UPDATE invoices SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND tenant_id::text = $3::text`,
            [newStatus, invoice_id, tenant_id]
        );

        // 6b. General sales track only: a lead becomes an active customer on their first fully paid invoice.
        // Real estate tenants and deal invoices are left alone (their pipeline owns the customer status).
        if (newStatus === 'paid' && !String(invoice.deal_id || '').trim()) {
            const custId = invoice.customer_id || invoice.client_id;
            if (custId) {
                let isRealEstate = true;
                try {
                    const ent = await require('../services/tenantEntitlementService').getTenantEntitlements(tenant_id);
                    isRealEstate = !!(ent && ent.modules && ent.modules.real_estate);
                } catch (_) { isRealEstate = true; }
                if (!isRealEstate) {
                    await client.query(
                        `UPDATE customers SET status = 'active', updated_at = CURRENT_TIMESTAMP
                         WHERE id::text = $1::text AND tenant_id::text = $2::text AND LOWER(COALESCE(status,'')) = 'lead'`,
                        [String(custId), String(tenant_id)]
                    );
                }
            }
        }

        // 7. Link / Generate receipt voucher
        let voucherData = null;
        if (existing_voucher_id) {
            await client.query(`UPDATE payments SET voucher_id = $1 WHERE id = $2`, [existing_voucher_id, paymentRecord.id]);
            await client.query(
                `UPDATE finance_vouchers SET treasury_account_id = COALESCE(treasury_account_id, $1) WHERE id = $2 AND tenant_id::text = $3::text`,
                [resolvedTreasuryId, existing_voucher_id, tenant_id]
            );
            paymentRecord.voucher_id = existing_voucher_id;
        } else {
            const voucherNumber = await generateVoucherNumber(tenant_id, invBranchId, 'receipt', client);

            let clientName = 'عميل';
            const targetCustId = invoice.customer_id || invoice.client_id;
            if (targetCustId) {
                const cRes = await client.query(
                    'SELECT name FROM customers WHERE id::text = $1::text AND tenant_id::text = $2::text',
                    [String(targetCustId), tenant_id]
                );
                if (cRes.rows.length > 0 && cRes.rows[0].name) {
                    clientName = cRes.rows[0].name;
                }
            }

            const vRes = await client.query(`
                INSERT INTO finance_vouchers (
                    voucher_number, voucher_type, party_type, party_name, customer_id, invoice_id,
                    amount, payment_method, treasury_account_id, notes, voucher_date, created_by, tenant_id, branch_id, status, treasury_account
                ) VALUES ($1, 'receipt', 'customer', $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE, $9, $10, $11, 'active', $12)
                RETURNING *
            `, [
                voucherNumber,
                clientName,
                targetCustId ? String(targetCustId) : null,
                invoice_id,
                payAmount,
                method,
                resolvedTreasuryId,
                notes ? `${notes} (سداد فاتورة ${invoice.invoice_number})` : `سداد فاتورة رقم ${invoice.invoice_number}`,
                user_id || null,
                tenant_id,
                invBranchId ? String(invBranchId) : null,
                treasury.name
            ]);
            voucherData = vRes.rows[0];

            await client.query(`UPDATE payments SET voucher_id = $1 WHERE id = $2`, [voucherData.id, paymentRecord.id]);
            paymentRecord.voucher_id = voucherData.id;
        }

        // Phase 3.3C: Accrue sales commission atomically with payment
        try {
            const salesCommissionService = require('../services/salesCommissionService');
            await salesCommissionService.accruePaymentCommission(paymentRecord.id, tenant_id, client);
        } catch (commErr) {
            console.warn('[recordPaymentInternal] Sales commission accrual notice:', commErr.message);
        }

        if (shouldManageTx) {
            await client.query('COMMIT');
        }

        // Post-commit side effects: audit log
        try {
            if (req) {
                logAction({ req, action: ACTIONS.PAYMENT, entityType: 'Invoice', entityId: invoice_id, details: { amount: payAmount, newStatus, method, treasury_account_id: resolvedTreasuryId } });
            }
        } catch (logErr) {
            console.warn('[recordPaymentInternal] Audit log notice:', logErr.message);
        }

        return { payment: paymentRecord, newStatus, voucher: voucherData };
    } catch (err) {
        if (shouldManageTx) {
            try { await client.query('ROLLBACK'); } catch (_) {}
        }
        throw err;
    } finally {
        if (shouldManageTx) {
            client.release();
        }
    }
};

// @desc    Register a new payment against an invoice (Partial Payment Support)
// @route   POST /api/finance/payments
exports.createPayment = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const branch_id = req.branchId || req.user?.branch_id || null;
    const { invoice_id, amount, payment_method, notes, treasury_account_id } = req.body;

    try {
        const result = await recordPaymentInternal({
            tenant_id,
            branch_id,
            invoice_id,
            amount,
            payment_method,
            notes,
            user_id: req.user.id,
            req,
            treasury_account_id
        });

        res.status(201).json({
            status: 'success',
            data: result.payment,
            voucher: result.voucher,
            invoiceStatus: result.newStatus,
            message: `Payment registered. Invoice status updated to ${result.newStatus}`
        });
    } catch (err) {
        console.error('createPayment Error:', err.message);
        const statusCode = err.status || ((err.message && (
            err.message.includes('exceeds remaining') ||
            err.message.includes('not found') ||
            err.message.includes('unauthorized') ||
            err.message.includes('treasury') ||
            err.message.includes('greater than zero') ||
            err.message.includes('positive') ||
            err.message.includes('Invalid')
        )) ? 400 : 500);
        res.status(statusCode).json({ status: 'error', message: err.message });
    }
};

// @desc    Register payment from nested route: POST /api/finance/invoices/:id/payments
exports.createInvoicePaymentDirect = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const branch_id = req.branchId || req.user?.branch_id || null;
    const invoice_id = req.params.id;
    const { amount, payment_method, notes, treasury_account_id } = req.body;

    try {
        const result = await recordPaymentInternal({
            tenant_id,
            branch_id,
            invoice_id,
            amount,
            payment_method,
            notes,
            user_id: req.user.id,
            req,
            treasury_account_id
        });

        res.status(201).json({
            status: 'success',
            data: result.payment,
            voucher: result.voucher,
            invoiceStatus: result.newStatus,
            message: `Payment registered. Invoice status updated to ${result.newStatus}`
        });
    } catch (err) {
        console.error('createInvoicePaymentDirect Error:', err.message);
        const statusCode = err.status || ((err.message && (
            err.message.includes('exceeds remaining') ||
            err.message.includes('not found') ||
            err.message.includes('unauthorized') ||
            err.message.includes('treasury') ||
            err.message.includes('greater than zero') ||
            err.message.includes('positive') ||
            err.message.includes('Invalid')
        )) ? 400 : 500);
        res.status(statusCode).json({ status: 'error', message: err.message });
    }
};

// @desc    Get Detailed Invoice for PDF Preview
// @route   GET /api/finance/invoices/:id
exports.getInvoiceDetails = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) {
        branch_id = null;
    }
    const invoice_id = req.params.id;


    try {
        let invQuery = `
            SELECT i.*, u.unit_number as unit_no, u.project_name,
                   c.name as customer_name, c.email as customer_email, c.phone as customer_phone,
                   COALESCE(p.total_paid, 0) as total_paid, 
                   (i.total_amount - COALESCE(p.total_paid, 0)) as remaining_balance 
            FROM invoices i
            LEFT JOIN (SELECT invoice_id, SUM(amount) as total_paid FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id) p ON i.id::text = p.invoice_id::text
            LEFT JOIN re_units u ON (NULLIF(i.unit_id::text, '') IS NOT NULL AND i.unit_id::text = u.id::text)
            LEFT JOIN customers c ON (
                (NULLIF(i.client_id::text, '') IS NOT NULL AND i.client_id::text = c.id::text) OR 
                (NULLIF(i.customer_id::text, '') IS NOT NULL AND i.customer_id::text = c.id::text)
            )
            WHERE i.id::text = $2::text AND i.tenant_id::text = $1::text
        `;
        const invParams = [tenant_id, invoice_id];

        if (branch_id) {
            invParams.push(String(branch_id));
            invQuery += ` AND (i.branch_id::text = $${invParams.length}::text OR i.branch_id IS NULL)`;
        }

        const invRes = await db.query(invQuery, invParams);

        if (invRes.rows.length === 0) return res.status(404).json({ status: 'error', message: 'Invoice not found' });

        const itemsRes = await db.query(`
            SELECT 
                ii.*,
                COALESCE(NULLIF(ii.description, ''), p.name, 'Service / Product Item') as item_title,
                p.name as product_name
            FROM invoice_items ii
            LEFT JOIN products p ON ii.product_id = p.id
            WHERE ii.invoice_id::text = $1::text 
            ORDER BY ii.id ASC
        `, [invoice_id]);
        const paymentsRes = await db.query("SELECT * FROM payments WHERE invoice_id::text = $1::text AND tenant_id::text = $2::text AND (COALESCE(status, 'active') != 'cancelled') ORDER BY payment_date DESC", [invoice_id, tenant_id]);
        const tenantRes = await db.query("SELECT * FROM tenants WHERE id::text = $1::text", [tenant_id]);

        // Fetch latest WhatsApp delivery status from notification_logs (without altering invoices table)
        let latestDelivery = null;
        try {
            const latestDeliveryRes = await db.query(`
                SELECT id, delivery_status, recipient_phone, sent_at, delivered_at, read_at, failed_at, error_message, created_at
                FROM notification_logs
                WHERE tenant_id::text = $1::text
                  AND (
                      (metadata->>'entity_type' = 'invoice' AND metadata->>'entity_id' = $2::text)
                      OR (event_name = 'invoice.delivery' AND (metadata->'payload'->>'invoiceId')::text = $2::text)
                  )
                ORDER BY created_at DESC
                LIMIT 1
            `, [tenant_id, invoice_id]);
            latestDelivery = latestDeliveryRes.rows[0] || null;
        } catch (delivErr) {
            console.warn('[Finance] Note: Failed to fetch latest delivery status:', delivErr.message);
        }

        res.json({
            status: 'success',
            data: {
                invoice: invRes.rows[0],
                items: itemsRes.rows,
                payments: paymentsRes.rows,
                tenant: tenantRes.rows[0] || null,
                latest_delivery: latestDelivery
            }
        });
    } catch (err) {
        console.error('getInvoiceDetails Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve invoice details.' });
    }
};

// ==========================================
// INVOICE WHATSAPP DELIVERY — Phase 3
// ==========================================

// @desc    Send invoice details to customer via WhatsApp Cloud API
// @route   POST /api/finance/invoices/:id/send-whatsapp
exports.sendInvoiceWhatsApp = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) {
        branch_id = null;
    }
    const invoice_id = req.params.id;
    const { recipient_phone, custom_message, client_action_id } = req.body || {};

    await ensureInvoicesTable();

    try {
        // 1. Fetch Invoice + Customer Details + Remaining Balance
        let invQuery = `
            SELECT i.*, 
                   c.name as customer_name, c.email as customer_email, c.phone as customer_phone,
                   COALESCE(p.total_paid, 0) as total_paid, 
                   (i.total_amount - COALESCE(p.total_paid, 0)) as remaining_balance 
            FROM invoices i
            LEFT JOIN (
                SELECT invoice_id, SUM(amount) as total_paid 
                FROM payments 
                WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') 
                GROUP BY invoice_id
            ) p ON i.id::text = p.invoice_id::text
            LEFT JOIN customers c ON (
                (NULLIF(i.client_id::text, '') IS NOT NULL AND i.client_id::text = c.id::text) OR 
                (NULLIF(i.customer_id::text, '') IS NOT NULL AND i.customer_id::text = c.id::text)
            )
            WHERE i.id::text = $2::text AND i.tenant_id::text = $1::text
        `;
        const invParams = [tenant_id, invoice_id];
        if (branch_id) {
            invParams.push(String(branch_id));
            invQuery += ` AND (i.branch_id::text = $${invParams.length}::text OR i.branch_id IS NULL)`;
        }

        const invRes = await db.query(invQuery, invParams);
        if (invRes.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Invoice not found or unauthorized' });
        }

        const invoice = invRes.rows[0];

        // 2. Resolve Target Phone
        const rawPhone = recipient_phone || invoice.customer_phone;
        if (!rawPhone || !String(rawPhone).trim()) {
            return res.status(400).json({ 
                status: 'error', 
                message: 'Customer does not have a phone number. Please specify recipient_phone.' 
            });
        }

        const normalisedPhone = normalisePhone(rawPhone);
        if (!normalisedPhone) {
            return res.status(400).json({ 
                status: 'error', 
                message: 'Invalid phone number format. Please ensure international format (+20...)' 
            });
        }

        // 3. Resolve Organization / Tenant Info for the message
        const tenantRes = await db.query("SELECT name FROM tenants WHERE id::text = $1::text", [tenant_id]);
        const orgName = tenantRes.rows[0]?.name || 'Tashgheel';

        // 4. Construct Default Message or use custom
        const customerName = invoice.customer_name || 'العميل العزيز';
        const formattedTotal = Number(invoice.total_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const formattedRemaining = Number(invoice.remaining_balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const dueDateStr = invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('ar-EG') : 'عند الاستلام';

        const defaultMsg = custom_message && custom_message.trim() ? custom_message.trim() : 
            `مرحباً ${customerName}،\n` +
            `مرفق تفاصيل الفاتورة رقم (${invoice.invoice_number}) الصادرة من ${orgName}:\n` +
            `• إجمالي الفاتورة: ${formattedTotal} ج.م\n` +
            `• المبلغ المتبقي: ${formattedRemaining} ج.م\n` +
            `• موعد الاستحقاق: ${dueDateStr}\n\n` +
            `شكراً لتعاملكم معنا.`;

        // 5. Generate Deduplication Key
        // Prevents rapid double-click submissions (within ~30s or per client_action_id)
        const actionNonce = client_action_id || `${Math.floor(Date.now() / 30000)}`;
        const deduplicationKey = `invoice.delivery:${tenant_id}:${invoice.id}:${normalisedPhone}:${actionNonce}`;

        // 6. Enqueue Notification Job
        const queueResult = await notificationQueueService.enqueueNotificationJob({
            tenantId: tenant_id,
            branchId: invoice.branch_id || branch_id,
            eventName: 'invoice.delivery',
            channel: 'whatsapp',
            recipientType: 'customer',
            recipientId: invoice.customer_id || invoice.client_id || null,
            recipientPhone: normalisedPhone,
            recipientName: customerName,
            payload: {
                invoiceId: invoice.id,
                invoiceNumber: invoice.invoice_number,
                totalAmount: invoice.total_amount,
                remainingBalance: invoice.remaining_balance,
                dueDate: invoice.due_date,
                orgName: orgName,
                customerName: customerName,
                messageText: defaultMsg
            },
            messageBody: defaultMsg,
            deduplicationKey: deduplicationKey,
            priority: 15 // High priority for manual invoice dispatch
        });

        if (!queueResult.enqueued) {
            if (queueResult.reason === 'DUPLICATE_JOB') {
                return res.status(409).json({
                    status: 'error',
                    code: 'DUPLICATE_JOB',
                    message: 'تم إرسال هذا الطلب بالفعل مؤخراً. يرجى الانتظار قليلاً قبل إعادة الإرسال.',
                    jobId: queueResult.jobId
                });
            }
            if (queueResult.reason === 'RULE_DISABLED' || queueResult.reason === 'CHANNEL_DISABLED') {
                return res.status(403).json({
                    status: 'error',
                    code: queueResult.reason,
                    message: 'إرسال الفواتير عبر واتساب معطّل حالياً من إعدادات قواعد الإشعارات الخاصة بالمؤسسة.'
                });
            }
            return res.status(400).json({
                status: 'error',
                code: queueResult.reason,
                message: `Failed to enqueue invoice delivery: ${queueResult.reason}`
            });
        }

        // 7. Update notification_logs metadata to link entity_type: 'invoice'
        if (queueResult.logId) {
            await db.query(`
                UPDATE notification_logs
                SET metadata = metadata || $1::jsonb
                WHERE id = $2
            `, [JSON.stringify({
                entity_type: 'invoice',
                entity_id: String(invoice.id),
                invoice_number: invoice.invoice_number,
                sent_by_user_id: req.user.id
            }), queueResult.logId]);
        }

        return res.json({
            status: 'success',
            message: 'تم جدولة إرسال الفاتورة عبر واتساب بنجاح',
            data: {
                jobId: queueResult.jobId,
                logId: queueResult.logId,
                recipientPhone: normalisedPhone,
                invoiceNumber: invoice.invoice_number
            }
        });

    } catch (err) {
        console.error('[Finance] sendInvoiceWhatsApp Error:', err.message);
        return res.status(500).json({
            status: 'error',
            message: err.message || 'Failed to send invoice via WhatsApp.'
        });
    }
};

// @desc    Get WhatsApp delivery history/logs for a specific invoice
// @route   GET /api/finance/invoices/:id/delivery-history
exports.getInvoiceDeliveryHistory = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const invoice_id = req.params.id;

    try {
        const historyRes = await db.query(`
            SELECT nl.id, nl.job_id, nl.recipient_phone, nl.recipient_name,
                   nl.delivery_status, nl.meta_message_id, nl.sent_at, nl.delivered_at, 
                   nl.read_at, nl.failed_at, nl.error_message, nl.message_body,
                   nl.created_at, nl.updated_at
            FROM notification_logs nl
            WHERE nl.tenant_id::text = $1::text
              AND (
                  (nl.metadata->>'entity_type' = 'invoice' AND nl.metadata->>'entity_id' = $2::text)
                  OR (nl.event_name = 'invoice.delivery' AND (nl.metadata->'payload'->>'invoiceId')::text = $2::text)
              )
            ORDER BY nl.created_at DESC
        `, [tenant_id, invoice_id]);

        return res.json({
            status: 'success',
            data: historyRes.rows
        });
    } catch (err) {
        console.error('[Finance] getInvoiceDeliveryHistory Error:', err.message);
        return res.status(500).json({
            status: 'error',
            message: err.message || 'Failed to retrieve delivery history.'
        });
    }
};

// ==========================================
// VOUCHERS MANAGEMENT (سندات القبض والصرف)
// ==========================================

// @desc    Get all Vouchers (Receipt & Payment)
// @route   GET /api/finance/vouchers
exports.getVouchers = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    const { type, party_type, start_date, end_date } = req.query;

    try {

        let query = `
            SELECT 
                v.*,
                u.name as created_by_name,
                i.invoice_number as linked_invoice_number,
                COALESCE(ta.name, v.treasury_account) AS treasury_account
            FROM finance_vouchers v
            LEFT JOIN treasury_accounts ta ON ta.id = v.treasury_account_id AND ta.tenant_id::text = v.tenant_id::text
            LEFT JOIN users u ON v.created_by = u.id
            LEFT JOIN invoices i ON v.invoice_id = i.id
            WHERE v.tenant_id::text = $1::text 
              AND ($2::text IS NULL OR v.branch_id::text = $2::text OR v.branch_id IS NULL)
              AND (COALESCE(v.status, 'active') != 'cancelled')
        `;
        const params = [tenant_id, branch_id ? String(branch_id) : null];

        if (type) {
            params.push(type);
            query += ` AND v.voucher_type = $${params.length}`;
        }
        if (party_type) {
            params.push(party_type);
            query += ` AND v.party_type = $${params.length}`;
        }
        if (start_date) {
            params.push(start_date);
            query += ` AND v.voucher_date >= $${params.length}`;
        }
        if (end_date) {
            params.push(end_date);
            query += ` AND v.voucher_date <= $${params.length}`;
        }

        query += ` ORDER BY v.voucher_date DESC, v.id DESC`;

        const result = await db.query(query, params);
        res.json({ status: 'success', data: result.rows });
    } catch (err) {
        console.error('getVouchers Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve vouchers.' });
    }
};

// @desc    Create a new Voucher (Receipt or Payment)
// @route   POST /api/finance/vouchers
exports.createVoucher = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    const {
        voucher_type, // 'receipt' or 'payment'
        party_type,   // 'customer', 'vendor', 'employee', 'other'
        party_name,
        customer_id,
        vendor_id,
        invoice_id,
        amount,
        payment_method,
        treasury_account,
        reference_no,
        notes,
        voucher_date
    } = req.body;

    if (!['receipt', 'payment'].includes(voucher_type) || !['number', 'string'].includes(typeof amount) || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        return res.status(400).json({ status: 'error', message: 'Voucher type and valid amount are required.' });
    }

    await ensureVouchersTable();
    await ensureInvoicesTable();
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');

        const treasury = await resolveCollectionTreasury(client, { tenant_id, branch_id, treasury_account_id: req.body.treasury_account_id, payment_method });
        const resolvedTreasuryId = treasury.id;
        let effectivePartyName = party_name;
        for (const [id, table] of [[customer_id, 'customers'], [vendor_id, 'vendors']]) {
            if (id) {
                const party = await client.query(`SELECT id,name FROM ${table} WHERE id::text=$1::text AND tenant_id::text=$2::text AND ($3::text IS NULL OR branch_id::text=$3::text OR branch_id IS NULL)`, [String(id), tenant_id, branch_id || null]);
                if (!party.rows.length) throw new Error('Party not found in this tenant/branch');
                effectivePartyName = party.rows[0].name;
            }
        }
        if (!effectivePartyName) effectivePartyName = voucher_type === 'receipt' ? 'عميل نقدي' : 'جهة الصرف';
        if (invoice_id) {
            if (voucher_type !== 'receipt') throw new Error('Use supplier payment action for purchase invoice settlement');
            const linked = await client.query(`SELECT client_id,customer_id FROM invoices WHERE id=$1 AND tenant_id::text=$2::text
              AND ($3::text IS NULL OR branch_id::text=$3::text OR branch_id IS NULL) FOR UPDATE`, [invoice_id,tenant_id,branch_id]);
            if (!linked.rows.length) throw new Error('Invoice not found in this tenant/branch');
            if (customer_id && ![linked.rows[0].client_id,linked.rows[0].customer_id].some(id=>String(id)===String(customer_id))) throw new Error('Invoice is not owned by selected customer');
        }

        // Match invoice-payment lock order: invoice first, voucher numbering second.
        const voucherNumber = await generateVoucherNumber(tenant_id, branch_id, voucher_type, client);
        const vRes = await client.query(`
            INSERT INTO finance_vouchers (
                voucher_number, voucher_type, party_type, party_name, customer_id, vendor_id,
                invoice_id, amount, payment_method, treasury_account, treasury_account_id, reference_no,
                notes, voucher_date, created_by, tenant_id, branch_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
            RETURNING *
        `, [
            voucherNumber,
            voucher_type,
            party_type || (voucher_type === 'receipt' ? 'customer' : 'vendor'),
            effectivePartyName,
            customer_id ? String(customer_id) : null,
            vendor_id ? String(vendor_id) : null,
            invoice_id || null,
            Number(amount),
            payment_method || 'cash',
            treasury.name,
            resolvedTreasuryId,
            reference_no || null,
            notes || null,
            voucher_date || new Date().toISOString().split('T')[0],
            req.user.id,
            tenant_id,
            branch_id ? String(branch_id) : null
        ]);

        const voucher = vRes.rows[0];

        if (voucher_type === 'receipt' && invoice_id) {
            await recordPaymentInternal({ tenant_id, branch_id, invoice_id, amount, payment_method, treasury_account_id: resolvedTreasuryId,
                notes, user_id: req.user.id, req, existing_voucher_id: voucher.id, client });
        }

        // Keep the expense mirror unlinked to treasury: the payment voucher counts the outflow.
        // The mirror is used by expense summaries and must commit or roll back with the voucher.
        if (voucher_type === 'payment' && party_type !== 'vendor') {
            await client.query(`
                    INSERT INTO expenses (title, amount, category, expense_date, recorded_by, tenant_id, branch_id)
                    VALUES ($1, $2, $3, $4, $5, $6, $7)
                `, [
                    effectivePartyName ? `سند صرف ${voucherNumber} - ${effectivePartyName}` : `سند صرف ${voucherNumber}`,
                    Number(amount),
                    notes || 'Payment Voucher / سند صرف',
                    voucher_date || new Date().toISOString().split('T')[0],
                    req.user.id,
                    tenant_id,
                    branch_id
                ]);

        }

        await client.query('COMMIT');
        logCreate(req, 'Finance Voucher', voucher.id, { voucherNumber, voucher_type, amount });

        res.status(201).json({ status: 'success', data: voucher, message: 'Voucher created successfully' });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('createVoucher Error:', err.message);
        res.status(400).json({ status: 'error', message: err.message });
    } finally {
        client.release();
    }
};

// @desc    Get Voucher Details for Printable Voucher View
// @route   GET /api/finance/vouchers/:id
exports.getVoucherDetails = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    const voucher_id = req.params.id;

    try {
        const vRes = await db.query(`
            SELECT 
                v.*,
                u.name as created_by_name,
                i.invoice_number as linked_invoice_number,
                i.total_amount as linked_invoice_total,
                t.name as tenant_name, t.logo_url, t.tax_no, t.reg_no, t.phone as tenant_phone, t.address as tenant_address, t.currency,
                b.name as branch_name, b.phone as branch_phone, b.address as branch_address,
                COALESCE(ta.name, v.treasury_account) AS treasury_account
            FROM finance_vouchers v
            LEFT JOIN treasury_accounts ta ON ta.id = v.treasury_account_id AND ta.tenant_id::text = v.tenant_id::text
            LEFT JOIN users u ON v.created_by = u.id
            LEFT JOIN invoices i ON v.invoice_id = i.id
            LEFT JOIN tenants t ON v.tenant_id::text = t.id::text
            LEFT JOIN branches b ON v.branch_id::text = b.id::text
            WHERE v.id = $1 AND v.tenant_id::text = $2::text AND ($3::text IS NULL OR v.branch_id::text = $3::text OR v.branch_id IS NULL)
        `, [voucher_id, tenant_id, branch_id ? String(branch_id) : null]);

        if (vRes.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Voucher not found or unauthorized' });
        }

        res.json({ status: 'success', data: vRes.rows[0] });
    } catch (err) {
        console.error('getVoucherDetails Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve voucher details.' });
    }
};

// @desc    Delete / Cancel Voucher (With RE Installment & Invoice Payment Reversals)
// @route   DELETE /api/finance/vouchers/:id
exports.deleteVoucher = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    const voucher_id = req.params.id;
    const { reason } = req.body || {};

    // 1. Require a non-empty cancellation reason for financial audit trail
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
        return res.status(400).json({
            status: 'error',
            message: 'A non-empty cancellation reason is required to cancel a financial voucher.'
        });
    }

    const client = db.connect ? await db.connect() : await db.pool.connect();

    try {
        await ensureVouchersTable();
        await client.query('BEGIN');

        // 2. Fetch voucher FOR UPDATE scoped to tenant
        const vRes = await client.query(
            `SELECT * FROM finance_vouchers 
             WHERE id::text = $1::text 
               AND tenant_id::text = $2::text 
               AND ($3::text IS NULL OR branch_id::text = $3::text OR branch_id IS NULL)
             FOR UPDATE`,
            [voucher_id, tenant_id, branch_id ? String(branch_id) : null]
        );

        if (vRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ status: 'error', message: 'Voucher not found' });
        }

        const voucher = vRes.rows[0];

        // 3. Prevent double cancellation
        if (voucher.status === 'cancelled') {
            await client.query('ROLLBACK');
            return res.status(400).json({ status: 'error', message: 'Voucher is already cancelled' });
        }

        // Expense mirrors have no explicit audit-safe voucher link in the current schema.
        // Never guess a historical match or restore treasury while leaving its expense active.
        if (voucher.voucher_type === 'payment' && voucher.party_type !== 'vendor') {
            await client.query('ROLLBACK');
            return res.status(409).json({ status: 'error', code: 'OPERATING_CANCELLATION_REQUIRES_LINKAGE',
                message: 'Operating payment cancellation is blocked until its expense can be reversed with an explicit audit-safe link. No balances changed.' });
        }

        const voucherAmount = parseFloat(voucher.amount) || 0;

        // 4. Mark voucher as cancelled
        await client.query(
            `UPDATE finance_vouchers 
             SET status = 'cancelled', 
                 cancelled_at = NOW(), 
                 cancelled_by = $1, 
                 cancellation_reason = $2 
             WHERE id = $3 AND tenant_id::text = $4::text`,
            [req.user.id, reason.trim(), voucher.id, tenant_id]
        );

        // 5. Reverse Real Estate linkages if receipt voucher
        if (voucher.voucher_type === 'receipt') {
            // A. If linked to an installment, reverse paid_amount with FOR UPDATE guard
            if (voucher.installment_id) {
                const instRes = await client.query(
                    `SELECT id, amount, paid_amount, due_date, status FROM re_installments 
                     WHERE id::text = $1::text AND tenant_id::text = $2::text 
                     FOR UPDATE`,
                    [String(voucher.installment_id), tenant_id]
                );

                if (instRes.rows.length > 0) {
                    const inst = instRes.rows[0];
                    const currentPaid = parseFloat(inst.paid_amount) || 0;
                    const instAmount = parseFloat(inst.amount) || 0;
                    const newPaid = Number(Math.max(0, currentPaid - voucherAmount).toFixed(2));

                    // Recompute status matching canonical Tashgheel installment workflow:
                    // 'Paid' | 'Partially Paid' | 'Overdue' (if due_date < today) | 'Pending'
                    let newStatus = 'Pending';
                    const isDuePast = inst.due_date && new Date(inst.due_date) < new Date(new Date().setHours(0,0,0,0));

                    if (newPaid >= instAmount - 0.01) {
                        newStatus = 'Paid';
                    } else if (newPaid > 0) {
                        newStatus = 'Partially Paid';
                    } else if (isDuePast) {
                        newStatus = 'Overdue';
                    } else {
                        newStatus = 'Pending';
                    }

                    await client.query(
                        `UPDATE re_installments 
                         SET paid_amount = $1,
                             status = $2,
                             paid_at = CASE WHEN $1 <= 0 THEN NULL ELSE paid_at END,
                             updated_at = NOW()
                         WHERE id = $3 AND tenant_id::text = $4::text`,
                        [newPaid, newStatus, inst.id, tenant_id]
                    );
                }
            }

            // B. If linked to deal, reverse re_payments_mvp.paid_amount
            if (voucher.deal_id) {
                await client.query(
                    `UPDATE re_payments_mvp 
                     SET paid_amount = GREATEST(0, COALESCE(paid_amount, 0) - $1),
                         updated_at = NOW()
                     WHERE deal_id::text = $2::text AND tenant_id::text = $3::text`,
                    [voucherAmount, String(voucher.deal_id), tenant_id]
                );
            }

            // C. General Template: If linked to an invoice, reverse invoice payment without hard-deletion
            if (voucher.invoice_id) {
                // Strictly look for payment explicitly linked by voucher_id (No legacy fuzzy guessing)
                const directPayRes = await client.query(
                    `SELECT id FROM payments 
                     WHERE voucher_id = $1 AND tenant_id::text = $2::text AND (COALESCE(status, 'active') != 'cancelled')
                     LIMIT 1`,
                    [voucher.id, tenant_id]
                );

                if (directPayRes.rows.length === 0) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        status: 'error',
                        message: 'Cannot cancel this invoice receipt voucher: no active payment record explicitly linked via voucher_id was found.'
                    });
                }

                const targetPaymentId = directPayRes.rows[0].id;

                // Mark payment as cancelled (Audit-safe, zero hard delete)
                await client.query(
                    `UPDATE payments 
                     SET status = 'cancelled', 
                         cancelled_at = NOW(), 
                         cancelled_by = $1 
                     WHERE id = $2 AND tenant_id::text = $3::text`,
                    [req.user.id, targetPaymentId, tenant_id]
                );

                // Phase 3.3C: Reversal or adjustment of sales commission
                try {
                    const salesCommissionService = require('../services/salesCommissionService');
                    await salesCommissionService.processPaymentCancellation(targetPaymentId, tenant_id, req.user, client);
                } catch (commCancelErr) {
                    console.warn('[cancelVoucher] Sales commission cancellation notice:', commCancelErr.message);
                }

                // Recompute invoice paid_amount and status
                const invRes = await client.query(
                    `SELECT id, total_amount FROM invoices 
                     WHERE id = $1 AND tenant_id::text = $2::text 
                     FOR UPDATE`,
                    [voucher.invoice_id, tenant_id]
                );

                if (invRes.rows.length > 0) {
                    const inv = invRes.rows[0];
                    const invTotal = parseFloat(inv.total_amount) || 0;

                    const newPaidSumRes = await client.query(
                        `SELECT COALESCE(SUM(amount), 0) as total_paid 
                         FROM payments 
                         WHERE invoice_id = $1 
                           AND tenant_id::text = $2::text 
                           AND (COALESCE(status, 'active') != 'cancelled')`,
                        [voucher.invoice_id, tenant_id]
                    );
                    const remainingPaid = parseFloat(newPaidSumRes.rows[0]?.total_paid || 0);

                    let newInvStatus = 'unpaid';
                    if (remainingPaid >= invTotal - 0.01) {
                        newInvStatus = 'paid';
                    } else if (remainingPaid > 0) {
                        newInvStatus = 'partial';
                    }

                    await client.query(
                        `UPDATE invoices SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND tenant_id::text = $3::text`,
                        [newInvStatus, voucher.invoice_id, tenant_id]
                    );
                }
            }
        } else if (voucher.voucher_type === 'payment') {
            // D. Vendor Settlement Reversal: If linked to a purchase_invoice, reverse paid_amount & status
            if (voucher.invoice_id) {
                const pinvRes = await client.query(
                    `SELECT id, total_amount, paid_amount FROM purchase_invoices 
                     WHERE id = $1 AND tenant_id::text = $2::text 
                     FOR UPDATE`,
                    [voucher.invoice_id, tenant_id]
                );

                if (pinvRes.rows.length > 0) {
                    const pinv = pinvRes.rows[0];
                    const pinvTotal = parseFloat(pinv.total_amount) || 0;
                    const currentPaid = parseFloat(pinv.paid_amount) || 0;
                    const newPaid = Number(Math.max(0, currentPaid - voucherAmount).toFixed(2));
                    const newPinvStatus = newPaid >= (pinvTotal - 0.01) ? 'paid' : (newPaid > 0 ? 'partial' : 'pending');

                    await client.query(
                        `UPDATE purchase_invoices 
                         SET paid_amount = $1, status = $2, updated_at = CURRENT_TIMESTAMP 
                         WHERE id = $3 AND tenant_id::text = $4::text`,
                        [newPaid, newPinvStatus, voucher.invoice_id, tenant_id]
                    );
                }
            }
        }

        await client.query('COMMIT');

        // Post-commit logging: isolated so logging error does not trigger rollback of committed cancel
        try {
            logAction({
                req,
                action: ACTIONS.UPDATE,
                entityType: 'Finance Voucher',
                entityId: voucher.id,
                details: { action: 'cancelled', voucher_number: voucher.voucher_number, amount: voucherAmount },
                level: LOG_LEVELS.WARN
            });
        } catch (logErr) {
            console.warn('[Finance] Cancel voucher audit log notice (non-fatal):', logErr.message);
        }

        res.json({
            status: 'success',
            message: 'Voucher cancelled successfully and balances reversed.',
            data: { id: voucher.id, status: 'cancelled' }
        });
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rbErr) {}
        console.error('deleteVoucher Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to cancel voucher: ' + err.message });
    } finally {
        client.release();
    }
};

// ==========================================
// EXPENSES & INCOME BRIDGES FOR /finance
// ==========================================

// @desc    Get Expenses under Finance
// @route   GET /api/finance/expenses
exports.getExpenses = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;

    try {
        const result = await db.query(
            `SELECT * FROM (
                SELECT e.id::text AS id, e.title::text AS title, e.amount, e.category::text AS category, e.expense_date::date AS expense_date,
                       e.payment_method::text AS payment_method, e.treasury_account_id, e.recorded_by, e.tenant_id::text AS tenant_id,
                       e.branch_id::text AS branch_id, e.created_at, 'expense' AS source FROM expenses e
                WHERE e.tenant_id::text = $1::text
                  AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
                UNION ALL
                SELECT ('pv-' || fv.id::text) AS id, ('مرتب - ' || COALESCE(fv.party_name, ''))::text AS title, fv.amount, 'Salaries'::text AS category,
                       fv.voucher_date::date AS expense_date, fv.payment_method::text AS payment_method, fv.treasury_account_id, NULL::int AS recorded_by,
                       fv.tenant_id::text AS tenant_id, fv.branch_id::text AS branch_id, fv.created_at, 'payroll' AS source
                FROM finance_vouchers fv
                WHERE fv.tenant_id::text = $1::text
                  AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                  AND ${PAYROLL_VOUCHER_FILTER}
             ) x ORDER BY expense_date DESC`,
            [tenant_id, branch_id ? String(branch_id) : null]
        );
        res.json({ status: 'success', data: result.rows });
    } catch (err) {
        console.error('getExpenses Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve expenses' });
    }
};

// @desc    Create Expense under Finance
// @route   POST /api/finance/expenses
exports.createExpense = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const branch_id = req.branchId || req.user?.branch_id || null;
    const { title, amount, category, expense_date, payment_method, treasury_account_id } = req.body;
    if (!String(title || '').trim() || !['number', 'string'].includes(typeof amount) || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return res.status(400).json({ status: 'error', message: 'Expense title and positive finite amount are required' });
    await ensureInvoicesTable();
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const treasury = await resolveCollectionTreasury(client, { tenant_id, branch_id, treasury_account_id, payment_method });
        const result = await client.query(`INSERT INTO expenses
            (title, amount, category, expense_date, payment_method, treasury_account_id, recorded_by, tenant_id, branch_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [title.trim(), Number(amount), category || 'General', expense_date || new Date().toISOString().split('T')[0], payment_method || 'cash', treasury.id, req.user.id, tenant_id, branch_id]);
        await client.query('COMMIT');
        logCreate(req, 'Expense', result.rows[0].id, result.rows[0]);
        res.status(201).json({ status: 'success', data: result.rows[0] });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(400).json({ status: 'error', message: err.message });
    } finally { client.release(); }
};

// @desc    Get Income & Payments List
// @route   GET /api/finance/income
exports.getIncome = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;

    try {
        const result = await db.query(`
            SELECT 
                p.id, p.source_type, p.voucher_number,
                p.amount,
                p.payment_method,
                p.payment_date,
                p.notes,
                i.invoice_number,
                c.name as customer_name
            FROM ${collectionSource} p
            LEFT JOIN invoices i ON p.invoice_id::text = i.id::text AND i.tenant_id::text = p.tenant_id::text
            LEFT JOIN customers c ON (
                (p.customer_id = c.id::text AND c.tenant_id::text = p.tenant_id::text) OR
                (NULLIF(i.client_id::text, '') IS NOT NULL AND i.client_id::text = c.id::text) OR 
                (NULLIF(i.customer_id::text, '') IS NOT NULL AND i.customer_id::text = c.id::text)
            )
            WHERE p.tenant_id::text = $1::text 
              AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
              AND (COALESCE(p.status, 'active') != 'cancelled')
            ORDER BY p.payment_date DESC
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        res.json({ status: 'success', data: result.rows });
    } catch (err) {
        console.error('getIncome Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve income transactions' });
    }
};

// @desc    Financial KPI Summary (Receipts, Expenses, Outstanding AR)
// @route   GET /api/finance/summary
exports.getSummary = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;

    try {
        const incomeRes = await db.query(
            `SELECT COALESCE(SUM(amount), 0) as total_income 
             FROM ${collectionSource} collections
             WHERE tenant_id::text = $1::text 
               AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
               AND (COALESCE(status, 'active') != 'cancelled')`,
            [tenant_id, branch_id ? String(branch_id) : null]
        );

        const expenseRes = await db.query(
            `SELECT COALESCE(SUM(amount), 0) as total_expenses 
             FROM ${EXPENSES_WITH_PAYROLL} ex
             WHERE tenant_id::text = $1::text 
               AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)`,
            [tenant_id, branch_id ? String(branch_id) : null]
        );

        const invRes = await db.query(`
            SELECT 
                COALESCE(SUM(total_amount), 0) as total_invoiced,
                COALESCE(SUM(CASE WHEN status != 'paid' THEN (total_amount - COALESCE(p.paid, 0)) ELSE 0 END), 0) as total_outstanding,
                COUNT(*) as count_invoices
            FROM invoices i
            LEFT JOIN (SELECT invoice_id, SUM(amount) as paid FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id) p ON i.id::text = p.invoice_id::text
            WHERE i.tenant_id::text = $1::text 
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        let receiptsCount = 0;
        let paymentsCount = 0;
        const vouchersCountRes = await db.query(`
            SELECT
                COUNT(CASE WHEN voucher_type = 'receipt' THEN 1 END) as receipts_count,
                COUNT(CASE WHEN voucher_type = 'payment' THEN 1 END) as payments_count
            FROM finance_vouchers
            WHERE tenant_id::text = $1::text
              AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
              AND (COALESCE(status, 'active') != 'cancelled')
        `, [tenant_id, branch_id ? String(branch_id) : null]);
        receiptsCount = parseInt(vouchersCountRes.rows[0]?.receipts_count || 0);
        paymentsCount = parseInt(vouchersCountRes.rows[0]?.payments_count || 0);

        const totalIncome = parseFloat(incomeRes.rows[0]?.total_income || 0);
        const totalExpenses = parseFloat(expenseRes.rows[0]?.total_expenses || 0);
        const totalInvoiced = parseFloat(invRes.rows[0]?.total_invoiced || 0);
        const totalOutstanding = parseFloat(invRes.rows[0]?.total_outstanding || 0);
        const netCashflow = totalIncome - totalExpenses;

        res.json({
            status: 'success',
            data: {
                totalIncome,
                totalExpenses,
                totalInvoiced,
                totalOutstanding,
                netCashflow,
                countInvoices: parseInt(invRes.rows[0]?.count_invoices || 0),
                receiptsCount,
                paymentsCount
            }
        });
    } catch (err) {
        console.error('getSummary Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve finance summary' });
    }
};

// ==========================================
// CUSTOMER ACCOUNTS — Phase 2
// Derived financial views. No new tables.
// Source: invoices + payments + customers
// ==========================================

// @desc    List all customers with financial activity + totals + aging summary
// @route   GET /api/finance/customers
exports.getCustomerAccounts = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    try {
        // One query: per-customer aggregation from invoices + payments + on-account vouchers
        const result = await db.query(`
            SELECT
                c.id                                                        AS customer_id,
                c.name                                                      AS customer_name,
                c.phone                                                     AS customer_phone,
                c.email                                                     AS customer_email,

                -- Totals derived from invoices
                COALESCE(SUM(i.total_amount), 0)                            AS total_invoiced,

                -- Total paid: sum of all payments linked to this customer's invoices + on-account receipts
                COALESCE(SUM(p_agg.paid), 0) + COALESCE(MAX(v_agg.on_account_paid), 0) AS total_paid,

                -- Outstanding = invoiced - total_paid (floored at 0)
                GREATEST(0, COALESCE(SUM(CASE WHEN i.status != 'paid' THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END), 0) - COALESCE(MAX(v_agg.on_account_paid), 0)) AS outstanding,

                -- Overdue = outstanding where due_date < today
                COALESCE(SUM(
                    CASE
                        WHEN i.status != 'paid'
                         AND i.due_date IS NOT NULL
                         AND i.due_date < CURRENT_DATE
                        THEN i.total_amount - COALESCE(p_agg.paid, 0)
                        ELSE 0
                    END
                ), 0) AS overdue,

                -- Last transaction = latest of invoice created_at, last payment, or last voucher
                GREATEST(
                    MAX(i.created_at),
                    MAX(p_agg.last_payment_date),
                    MAX(v_agg.last_voucher_date)
                )                                                           AS last_transaction,

                COUNT(i.id)                                                 AS invoice_count,

                COALESCE(MAX(re_agg.re_outstanding), 0)                     AS re_outstanding,

                -- Account status: 'overdue' > 'outstanding' > 'clear'
                CASE
                    WHEN COALESCE(SUM(CASE WHEN i.status != 'paid' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END), 0) > 0 THEN 'overdue'
                    WHEN GREATEST(0, COALESCE(SUM(CASE WHEN i.status != 'paid' THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END), 0) - COALESCE(MAX(v_agg.on_account_paid), 0)) > 0 THEN 'outstanding'
                    ELSE 'clear'
                END                                                         AS account_status

            FROM customers c
            LEFT JOIN invoices i ON (
                i.client_id::text = c.id::text OR i.customer_id::text = c.id::text
            )
            LEFT JOIN (
                SELECT
                    inv.client_id,
                    inv.customer_id,
                    inv.id AS invoice_id,
                    COALESCE(SUM(py.amount), 0) AS paid,
                    MAX(py.payment_date)         AS last_payment_date
                FROM invoices inv
                LEFT JOIN payments py ON py.invoice_id::text = inv.id::text
                    AND py.tenant_id::text = $1::text
                    AND (COALESCE(py.status, 'active') != 'cancelled')
                WHERE inv.tenant_id::text = $1::text
                  AND ($2::text IS NULL OR inv.branch_id::text = $2::text OR inv.branch_id IS NULL)
                GROUP BY inv.id, inv.client_id, inv.customer_id
            ) p_agg ON p_agg.invoice_id = i.id
            LEFT JOIN (
                SELECT rc.customer_id::text AS customer_id,
                       COALESCE(SUM(ri.amount), 0) AS re_total,
                       COALESCE(SUM(GREATEST(ri.amount - ri.paid_amount, 0)), 0) AS re_outstanding
                FROM re_contracts rc JOIN re_installments ri ON ri.contract_id = rc.id
                WHERE rc.tenant_id::text = $1::text AND rc.status NOT IN ('Draft', 'Cancelled')
                  AND ($2::text IS NULL OR rc.branch_id::text = $2::text OR rc.branch_id IS NULL)
                GROUP BY rc.customer_id
            ) re_agg ON re_agg.customer_id = c.id::text
            LEFT JOIN (
                SELECT
                    fv.customer_id,
                    COALESCE(SUM(fv.amount), 0) AS on_account_paid,
                    MAX(fv.voucher_date::timestamp with time zone) AS last_voucher_date
                FROM finance_vouchers fv
                WHERE fv.tenant_id::text = $1::text
                  AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                  AND fv.voucher_type = 'receipt'
                  AND fv.invoice_id IS NULL
                  AND fv.installment_id IS NULL AND fv.contract_id IS NULL AND NOT EXISTS (SELECT 1 FROM re_payments_mvp rpm WHERE rpm.deal_id::text = fv.deal_id::text AND rpm.tenant_id::text = fv.tenant_id::text)
                  AND (COALESCE(fv.status, 'active') != 'cancelled')
                GROUP BY fv.customer_id
            ) v_agg ON v_agg.customer_id::text = c.id::text

            WHERE c.tenant_id::text = $1::text
              AND (i.tenant_id::text = $1::text OR i.tenant_id IS NULL)
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)

            GROUP BY c.id, c.name, c.phone, c.email
            HAVING (COALESCE(SUM(i.total_amount), 0) > 0 OR COALESCE(MAX(v_agg.on_account_paid), 0) > 0 OR COALESCE(MAX(re_agg.re_total), 0) > 0)

            ORDER BY outstanding DESC, total_invoiced DESC
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        // On-account receipts reduce what is owed, so overdue can never exceed outstanding.
        result.rows.forEach(row => {
            const out = parseFloat(row.outstanding || 0);
            const od = Math.min(parseFloat(row.overdue || 0), out);
            row.overdue = od;
            row.account_status = od > 0 ? 'overdue' : (out > 0 ? 'outstanding' : 'clear');
        });

        // KPI totals across all customers
        const kpi = result.rows.reduce((acc, row) => {
            acc.totalReceivables   += parseFloat(row.outstanding   || 0);
            acc.totalOverdue       += parseFloat(row.overdue       || 0);
            acc.totalInvoiced      += parseFloat(row.total_invoiced || 0);
            acc.totalPaid          += parseFloat(row.total_paid     || 0);
            acc.reReceivables      += parseFloat(row.re_outstanding || 0);
            if (parseFloat(row.outstanding || 0) > 0) acc.customersWithOutstanding++;
            return acc;
        }, { totalReceivables: 0, totalOverdue: 0, totalInvoiced: 0, totalPaid: 0, reReceivables: 0, customersWithOutstanding: 0 });

        // Due this month = outstanding invoices with due_date in current calendar month
        const monthRes = await db.query(`
            SELECT COALESCE(SUM(i.total_amount - COALESCE(p_agg.paid, 0)), 0) AS due_this_month
            FROM invoices i
            LEFT JOIN (
                SELECT invoice_id, COALESCE(SUM(amount), 0) AS paid
                FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id
            ) p_agg ON p_agg.invoice_id::text = i.id::text
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              AND i.status != 'paid'
              AND date_trunc('month', i.due_date) = date_trunc('month', CURRENT_DATE)
        `, [tenant_id, branch_id ? String(branch_id) : null]);
        kpi.dueThisMonth = Math.min(parseFloat(monthRes.rows[0]?.due_this_month || 0), kpi.totalReceivables);

        res.json({ status: 'success', data: result.rows, kpi });
    } catch (err) {
        console.error('getCustomerAccounts Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve customer accounts' });
    }
};

// @desc    Customer Statement: chronological debit/credit ledger + aging
// @route   GET /api/finance/customers/:id/statement
exports.getCustomerStatement = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const customer_id = req.params.id;
    const { date_from, date_to, type } = req.query; // optional filters

    const rangeError = validateDateRange(date_from, date_to);
    if (rangeError) return res.status(400).json({ status: 'error', message: rangeError });


    try {
        // 1. Customer info
        const custRes = await db.query(
            'SELECT id, name, phone, email, address FROM customers WHERE id::text = $1::text AND tenant_id::text = $2::text',
            [customer_id, tenant_id]
        );
        if (custRes.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Customer not found' });
        }
        const customer = custRes.rows[0];
        await require('../services/ownerPhonePrivacyService').maskByCustomerId(req.user, [customer], 'id', ['phone']);

        // 2. Invoices for this customer → DEBIT entries
        let invWhere = `
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              AND (i.client_id::text = $3::text OR i.customer_id::text = $3::text)
        `;
        const invParams = [tenant_id, branch_id ? String(branch_id) : null, customer_id];

        if (date_from) { invParams.push(date_from); invWhere += ` AND i.created_at::date >= $${invParams.length}`; }
        if (date_to)   { invParams.push(date_to);   invWhere += ` AND i.created_at::date <= $${invParams.length}`; }

        const invoicesRes = await db.query(`
            SELECT
                i.created_at::date                 AS txn_date,
                'Invoice'                          AS txn_type,
                i.invoice_number                   AS reference,
                i.total_amount                     AS debit,
                0                                  AS credit,
                i.due_date,
                i.status,
                i.id                               AS source_id
            FROM invoices i
            ${invWhere}
            ${type && type !== 'all' ? `AND 'Invoice' = $${invParams.length + 1}` : ''}
            ORDER BY i.created_at ASC
        `, invParams);

        // 3. Payments for this customer's invoices (Invoice-Linked Receipts)
        let payWhere = `
            WHERE p.tenant_id::text = $1::text
              AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
              AND (i.client_id::text = $3::text OR i.customer_id::text = $3::text)
              AND (COALESCE(p.status, 'active') != 'cancelled')
        `;
        const payParams = [tenant_id, branch_id ? String(branch_id) : null, customer_id];

        if (date_from) { payParams.push(date_from); payWhere += ` AND p.payment_date::date >= $${payParams.length}`; }
        if (date_to)   { payParams.push(date_to);   payWhere += ` AND p.payment_date::date <= $${payParams.length}`; }

        const paymentsRes = await db.query(`
            SELECT
                p.payment_date::date               AS txn_date,
                'Receipt'                          AS txn_type,
                COALESCE(
                    fv.voucher_number,
                    'PMT-' || p.id::text
                )                                  AS reference,
                0                                  AS debit,
                p.amount                           AS credit,
                i.invoice_number                   AS linked_invoice,
                p.payment_method,
                p.id                               AS source_id
            FROM payments p
            JOIN invoices i ON p.invoice_id::text = i.id::text
            LEFT JOIN finance_vouchers fv ON p.voucher_id = fv.id
            ${payWhere}
            ORDER BY p.payment_date ASC
        `, payParams);

        // 3B. Phase G-4: On-Account Receipts (finance_vouchers with customer_id and NO invoice_id)
        let onAccWhere = `
            WHERE fv.tenant_id::text = $1::text
              AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
              AND fv.customer_id::text = $3::text
              AND fv.voucher_type = 'receipt'
              AND fv.invoice_id IS NULL
              AND fv.installment_id IS NULL AND fv.contract_id IS NULL AND NOT EXISTS (SELECT 1 FROM re_payments_mvp rpm WHERE rpm.deal_id::text = fv.deal_id::text AND rpm.tenant_id::text = fv.tenant_id::text)
              AND (COALESCE(fv.status, 'active') != 'cancelled')
        `;
        const onAccParams = [tenant_id, branch_id ? String(branch_id) : null, customer_id];
        if (date_from) { onAccParams.push(date_from); onAccWhere += ` AND fv.voucher_date >= $${onAccParams.length}`; }
        if (date_to)   { onAccParams.push(date_to);   onAccWhere += ` AND fv.voucher_date <= $${onAccParams.length}`; }

        const onAccVouchersRes = await db.query(`
            SELECT
                fv.voucher_date::date              AS txn_date,
                'On-Account Receipt'               AS txn_type,
                fv.voucher_number                  AS reference,
                0                                  AS debit,
                fv.amount                          AS credit,
                NULL                               AS linked_invoice,
                fv.payment_method,
                fv.id                              AS source_id
            FROM finance_vouchers fv
            ${onAccWhere}
            ORDER BY fv.voucher_date ASC
        `, onAccParams);

        // 3C. Real estate contracts of this customer (read-only): installments = debit, installment/contract receipts = credit.
        const reContractsRes = await db.query(`
            SELECT id, contract_number, deal_id FROM re_contracts
            WHERE tenant_id::text = $1::text AND customer_id::text = $3::text AND status NOT IN ('Draft', 'Cancelled')
              AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
        `, [tenant_id, branch_id ? String(branch_id) : null, customer_id]);
        let reRows = [];
        let reSummary = { total_due: 0, total_paid: 0, outstanding: 0, overdue: 0 };
        if (reContractsRes.rows.length) {
            const cIds = reContractsRes.rows.map(r => String(r.id));
            const dealIds = reContractsRes.rows.map(r => r.deal_id).filter(d => d != null).map(String);
            const cNum = Object.fromEntries(reContractsRes.rows.map(r => [String(r.id), r.contract_number]));
            const instRes = await db.query(`
                SELECT id, contract_id, installment_number, installment_type, due_date, amount, paid_amount FROM re_installments
                WHERE tenant_id::text = $1::text AND contract_id::text = ANY($2::text[])
                ORDER BY due_date ASC, installment_number ASC
            `, [tenant_id, cIds]);
            const recRes = await db.query(`
                SELECT fv.voucher_date::date AS txn_date, fv.voucher_number, fv.amount, fv.payment_method, fv.id, fv.contract_id
                FROM finance_vouchers fv
                WHERE fv.tenant_id::text = $1::text AND fv.voucher_type = 'receipt' AND fv.invoice_id IS NULL
                  AND (COALESCE(fv.status, 'active') != 'cancelled')
                  AND (fv.contract_id::text = ANY($2::text[]) OR fv.installment_id::text = ANY($3::text[]) OR fv.deal_id::text = ANY($4::text[]))
                ORDER BY fv.voucher_date ASC
            `, [tenant_id, cIds, instRes.rows.map(r => String(r.id)), dealIds]);
            const inRange = d => (!date_from || String(d).slice(0, 10) >= date_from) && (!date_to || String(d).slice(0, 10) <= date_to);
            const today = new Date().toISOString().slice(0, 10);
            instRes.rows.forEach(r => {
                const amt = parseFloat(r.amount) || 0, paid = parseFloat(r.paid_amount) || 0;
                reSummary.total_due += amt; reSummary.total_paid += paid;
                if (paid < amt && String(r.due_date).slice(0, 10) < today) reSummary.overdue += amt - paid;
                if (inRange(r.due_date)) reRows.push({ txn_date: r.due_date, txn_type: 'RE Installment', reference: `${cNum[String(r.contract_id)] || ''} #${r.installment_number}`,
                    debit: amt, credit: 0, source_id: r.id, source: 're' });
            });
            recRes.rows.forEach(r => {
                if (inRange(r.txn_date)) reRows.push({ txn_date: r.txn_date, txn_type: 'RE Receipt', reference: r.voucher_number, debit: 0,
                    credit: parseFloat(r.amount) || 0, payment_method: r.payment_method, source_id: r.id, source: 're' });
            });
            reSummary.outstanding = Math.max(0, reSummary.total_due - reSummary.total_paid);
        }

        // 4. Merge & sort chronologically, compute running balance
        const allTxns = [
            ...invoicesRes.rows.map(r => ({ ...r, debit: parseFloat(r.debit), credit: 0 })),
            ...paymentsRes.rows.map(r => ({ ...r, debit: 0, credit: parseFloat(r.credit) })),
            ...onAccVouchersRes.rows.map(r => ({ ...r, debit: 0, credit: parseFloat(r.credit) })),
            ...reRows,
        ].sort((a, b) => new Date(a.txn_date) - new Date(b.txn_date) || ((b.debit > 0 ? 1 : 0) - (a.debit > 0 ? 1 : 0)));

        let runningBalance = 0;
        const statement = allTxns.map(txn => {
            runningBalance += txn.debit - txn.credit;
            return { ...txn, balance: runningBalance };
        });

        // 5. Summary totals (always full range, ignoring date filters)
        const summaryRes = await db.query(`
            SELECT
                COALESCE(SUM(i.total_amount), 0)                            AS total_invoiced,
                COALESCE(SUM(p_agg.paid), 0)                                AS total_paid,
                COALESCE(SUM(CASE WHEN i.status != 'paid' THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END), 0) AS outstanding,
                COALESCE(SUM(
                    CASE WHEN i.status != 'paid' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE
                    THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END
                ), 0) AS overdue
            FROM invoices i
            LEFT JOIN (
                SELECT invoice_id, COALESCE(SUM(amount), 0) AS paid
                FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id
            ) p_agg ON p_agg.invoice_id::text = i.id::text
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              AND (i.client_id::text = $3::text OR i.customer_id::text = $3::text)
        `, [tenant_id, branch_id ? String(branch_id) : null, customer_id]);

        // Phase G-4: Sum total on-account receipts (no invoice link)
        const onAccSumRes = await db.query(`
            SELECT COALESCE(SUM(amount), 0) AS total_on_account
            FROM finance_vouchers
            WHERE tenant_id::text = $1::text
              AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
              AND customer_id::text = $3::text
              AND voucher_type = 'receipt'
              AND invoice_id IS NULL
              AND installment_id IS NULL AND contract_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM re_payments_mvp rpm WHERE rpm.deal_id::text = finance_vouchers.deal_id::text AND rpm.tenant_id::text = finance_vouchers.tenant_id::text)
              AND (COALESCE(status, 'active') != 'cancelled')
        `, [tenant_id, branch_id ? String(branch_id) : null, customer_id]);

        const summary = summaryRes.rows[0] || {};
        const totalOnAccount = parseFloat(onAccSumRes.rows[0]?.total_on_account || 0);
        const totalInvoiced = parseFloat(summary.total_invoiced || 0);
        const totalPaid = parseFloat(summary.total_paid || 0) + totalOnAccount;
        const outstanding = Math.max(0, parseFloat(summary.outstanding || 0) - totalOnAccount);
        const overdue = Math.min(parseFloat(summary.overdue || 0), outstanding);

        res.json({
            status: 'success',
            customer,
            summary: {
                total_invoiced:  totalInvoiced,
                total_paid:      totalPaid,
                outstanding:     outstanding,
                overdue:         overdue,
                re_total_due:    reSummary.total_due,
                re_total_paid:   reSummary.total_paid,
                re_outstanding:  reSummary.outstanding,
                re_overdue:      reSummary.overdue,
                total_balance:   outstanding + reSummary.outstanding,
            },
            statement,
        });
    } catch (err) {
        console.error('getCustomerStatement Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve customer statement' });
    }
};

// @desc    Customer Aging — 5 buckets computed from due_date
// @route   GET /api/finance/customers/:id/aging
exports.getCustomerAging = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const customer_id = req.params.id;


    try {
        const result = await db.query(`
            SELECT
                -- Remaining balance per invoice
                i.invoice_number,
                i.due_date,
                i.total_amount - COALESCE(p_agg.paid, 0) AS remaining,
                CASE
                    WHEN i.due_date IS NULL OR i.due_date >= CURRENT_DATE              THEN 'current'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 1  AND 30                  THEN '1_30'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 31 AND 60                  THEN '31_60'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 61 AND 90                  THEN '61_90'
                    ELSE '90_plus'
                END AS aging_bucket
            FROM invoices i
            LEFT JOIN (
                SELECT invoice_id, COALESCE(SUM(amount), 0) AS paid
                FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id
            ) p_agg ON p_agg.invoice_id::text = i.id::text
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              AND (i.client_id::text = $3::text OR i.customer_id::text = $3::text)
              AND i.status != 'paid'
              AND (i.total_amount - COALESCE(p_agg.paid, 0)) > 0
        `, [tenant_id, branch_id ? String(branch_id) : null, customer_id]);

        const buckets = { current: 0, '1_30': 0, '31_60': 0, '61_90': 0, '90_plus': 0 };
        for (const row of result.rows) {
            buckets[row.aging_bucket] += parseFloat(row.remaining || 0);
        }

        const total = Object.values(buckets).reduce((a, b) => a + b, 0);

        res.json({
            status: 'success',
            aging: {
                current:  buckets['current'],
                days_1_30:  buckets['1_30'],
                days_31_60: buckets['31_60'],
                days_61_90: buckets['61_90'],
                days_90_plus: buckets['90_plus'],
                total,
            },
            detail: result.rows,
        });
    } catch (err) {
        console.error('getCustomerAging Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve aging' });
    }
};

// ==========================================
// TREASURY — Phase 3
// CRM-level cash/bank account management.
// No GL. No journal entries. No treasury_transactions.
// Balance = opening_balance + SUM(payments) - SUM(expenses)
// All queries: strictly tenant + branch scoped.
// ==========================================

// @desc    List treasury accounts + computed balance for each
// @route   GET /api/finance/treasury/accounts
exports.getTreasuryAccounts = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    try {
        // Required tables are read prerequisites, never an empty-account success.
        // Get all active treasury accounts for this tenant+branch
        const accountsRes = await db.query(`
            SELECT
                ta.*,
                -- Incoming: sum of payments linked to this account + on-account receipts linked to this account
                COALESCE((
                    SELECT SUM(p.amount)
                    FROM payments p
                    WHERE p.treasury_account_id = ta.id
                      AND p.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
                      AND (COALESCE(p.status, 'active') != 'cancelled')
                      AND p.payment_date::date <= CURRENT_DATE
                ), 0) +
                COALESCE((
                    SELECT SUM(fv.amount)
                    FROM finance_vouchers fv
                    WHERE fv.treasury_account_id = ta.id
                      AND fv.voucher_type = 'receipt'
                      AND fv.invoice_id IS NULL
                      AND fv.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                      AND (COALESCE(fv.status, 'active') != 'cancelled')
                      AND fv.voucher_date::date <= CURRENT_DATE
                ), 0) AS total_incoming,

                -- Outgoing: sum of expenses + all payment vouchers linked to this account
                COALESCE((
                    SELECT SUM(e.amount)
                    FROM expenses e
                    WHERE e.treasury_account_id = ta.id
                      AND e.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
                      AND e.expense_date::date <= CURRENT_DATE
                ), 0) +
                COALESCE((
                    SELECT SUM(fv.amount)
                    FROM finance_vouchers fv
                    WHERE fv.treasury_account_id = ta.id
                      AND fv.voucher_type = 'payment'
                      AND fv.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                      AND (COALESCE(fv.status, 'active') != 'cancelled')
                      AND fv.voucher_date::date <= CURRENT_DATE
                ), 0) AS total_outgoing,

                -- This month incoming (payments + on-account receipts)
                COALESCE((
                    SELECT SUM(p.amount)
                    FROM payments p
                    WHERE p.treasury_account_id = ta.id
                      AND p.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
                      AND (COALESCE(p.status, 'active') != 'cancelled')
                      AND date_trunc('month', p.payment_date) = date_trunc('month', CURRENT_DATE)
                ), 0) +
                COALESCE((
                    SELECT SUM(fv.amount)
                    FROM finance_vouchers fv
                    WHERE fv.treasury_account_id = ta.id
                      AND fv.voucher_type = 'receipt'
                      AND fv.invoice_id IS NULL
                      AND fv.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                      AND (COALESCE(fv.status, 'active') != 'cancelled')
                      AND date_trunc('month', fv.voucher_date) = date_trunc('month', CURRENT_DATE)
                ), 0) AS month_incoming,

                -- This month outgoing (expenses + vendor payments)
                COALESCE((
                    SELECT SUM(e.amount)
                    FROM expenses e
                    WHERE e.treasury_account_id = ta.id
                      AND e.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
                      AND date_trunc('month', e.expense_date) = date_trunc('month', CURRENT_DATE)
                ), 0) +
                COALESCE((
                    SELECT SUM(fv.amount)
                    FROM finance_vouchers fv
                    WHERE fv.treasury_account_id = ta.id
                      AND fv.voucher_type = 'payment'
                      AND fv.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                      AND (COALESCE(fv.status, 'active') != 'cancelled')
                      AND date_trunc('month', fv.voucher_date) = date_trunc('month', CURRENT_DATE)
                ), 0) AS month_outgoing

            FROM treasury_accounts ta
            WHERE ta.tenant_id::text = $1::text
              AND ($2::text IS NULL OR ta.branch_id::text = $2::text OR ta.branch_id IS NULL)
              AND ta.is_active = true
            ORDER BY ta.is_default DESC, ta.type ASC, ta.name ASC
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        // Compute current_balance = opening_balance + incoming - outgoing
        const accounts = accountsRes.rows.map(acc => ({
            ...acc,
            total_incoming:  parseFloat(acc.total_incoming  || 0),
            total_outgoing:  parseFloat(acc.total_outgoing  || 0),
            month_incoming:  parseFloat(acc.month_incoming  || 0),
            month_outgoing:  parseFloat(acc.month_outgoing  || 0),
            opening_balance: parseFloat(acc.opening_balance || 0),
            current_balance:
                parseFloat(acc.opening_balance || 0) +
                parseFloat(acc.total_incoming  || 0) -
                parseFloat(acc.total_outgoing  || 0),
        }));

        // Totals across all accounts
        const totals = accounts.reduce((acc, a) => {
            acc.total_balance   += a.current_balance;
            acc.total_cash      += a.type === 'cash' ? a.current_balance : 0;
            acc.total_bank      += a.type === 'bank' ? a.current_balance : 0;
            acc.month_incoming  += a.month_incoming;
            acc.month_outgoing  += a.month_outgoing;
            return acc;
        }, { total_balance: 0, total_cash: 0, total_bank: 0, month_incoming: 0, month_outgoing: 0 });

        res.json({ status: 'success', data: accounts, totals });
    } catch (err) {
        console.error('getTreasuryAccounts Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to load treasury accounts' });
    }
};

// @desc    Create a treasury account (cashbox or bank account)
// @route   POST /api/finance/treasury/accounts
exports.createTreasuryAccount = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const { name, type, bank_name, account_number, opening_balance, is_default } = req.body;

    if (!name || !type) {
        return res.status(400).json({ status: 'error', message: 'name and type (cash|bank) are required' });
    }
    if (!['cash', 'bank'].includes(type)) {
        return res.status(400).json({ status: 'error', message: "type must be 'cash' or 'bank'" });
    }

    try {
        // Guard: table must exist before we can insert
        try { await db.query(`SELECT 1 FROM treasury_accounts LIMIT 1`); }
        catch (e) {
            if (e.message?.includes('does not exist'))
                return res.status(503).json({ status: 'error', message: 'Run migration first: node migrate.js' });
            throw e;
        }

        // If setting as default, unset any existing default of the same type in this tenant+branch
        if (is_default) {
            await db.query(`
                UPDATE treasury_accounts
                SET is_default = false
                WHERE tenant_id::text = $1::text
                  AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
                  AND type = $3
                  AND is_default = true
            `, [tenant_id, branch_id ? String(branch_id) : null, type]);
        }

        const result = await db.query(`
            INSERT INTO treasury_accounts
              (name, type, bank_name, account_number, opening_balance, is_default, tenant_id, branch_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *
        `, [
            name, type,
            bank_name        || null,
            account_number   || null,
            parseFloat(opening_balance || 0),
            is_default       || false,
            tenant_id,
            branch_id ? String(branch_id) : null,
        ]);

        logCreate(req, 'TreasuryAccount', result.rows[0].id, result.rows[0]);
        res.status(201).json({ status: 'success', data: result.rows[0] });
    } catch (err) {
        console.error('createTreasuryAccount Error:', err.message);
        if (err.message.includes('idx_treasury_one_default_per_type')) {
            return res.status(409).json({ status: 'error', message: `A default ${type} account already exists for this branch` });
        }
        res.status(500).json({ status: 'error', message: err.message || 'Failed to create treasury account' });
    }
};

// @desc    Update a treasury account (name, bank info, is_default, is_active)
// @route   PUT /api/finance/treasury/accounts/:id
// @note    opening_balance is intentionally NOT updatable through this endpoint.
exports.updateTreasuryAccount = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const account_id = req.params.id;
    const { name, bank_name, account_number, is_default, is_active } = req.body;

    try {
        // Ownership check
        const existing = await db.query(`
            SELECT * FROM treasury_accounts
            WHERE id = $1 AND tenant_id::text = $2::text
              AND ($3::text IS NULL OR branch_id::text = $3::text OR branch_id IS NULL)
        `, [account_id, tenant_id, branch_id ? String(branch_id) : null]);

        if (existing.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Treasury account not found' });
        }

        const acc = existing.rows[0];

        // If promoting to default, demote any other default of the same type
        if (is_default && !acc.is_default) {
            await db.query(`
                UPDATE treasury_accounts SET is_default = false
                WHERE tenant_id::text = $1::text
                  AND ($2::text IS NULL OR branch_id::text = $2::text OR branch_id IS NULL)
                  AND type = $3 AND is_default = true
            `, [tenant_id, branch_id ? String(branch_id) : null, acc.type]);
        }

        const result = await db.query(`
            UPDATE treasury_accounts SET
                name           = COALESCE($1, name),
                bank_name      = COALESCE($2, bank_name),
                account_number = COALESCE($3, account_number),
                is_default     = COALESCE($4, is_default),
                is_active      = COALESCE($5, is_active),
                updated_at     = CURRENT_TIMESTAMP
            WHERE id = $6 AND tenant_id::text = $7::text
            RETURNING *
        `, [name || null, bank_name || null, account_number || null, is_default ?? null, is_active ?? null, account_id, tenant_id]);

        logAction({ req, action: ACTIONS.UPDATE, entityType: 'TreasuryAccount', entityId: account_id, details: req.body });
        res.json({ status: 'success', data: result.rows[0] });
    } catch (err) {
        console.error('updateTreasuryAccount Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to update treasury account' });
    }
};

// @desc    Transaction history for a specific treasury account
//          UNION of payments (IN) + expenses (OUT) — no treasury_transactions table.
// @route   GET /api/finance/treasury/accounts/:id/transactions
exports.getTreasuryAccountTransactions = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const account_id = req.params.id;
    const { date_from, date_to } = req.query;

    const rangeError = validateDateRange(date_from, date_to);
    if (rangeError) return res.status(400).json({ status: 'error', message: rangeError });

    try {

        // Ownership check
        const accRes = await db.query(`
            SELECT * FROM treasury_accounts
            WHERE id = $1 AND tenant_id::text = $2::text
              AND ($3::text IS NULL OR branch_id::text = $3::text OR branch_id IS NULL)
              AND is_active = true
        `, [account_id, tenant_id, branch_id ? String(branch_id) : null]);

        if (accRes.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Treasury account not found' });
        }

        const acc = accRes.rows[0];

        // Build date filter fragments
        let dateFilter = '';
        const dateParams = [account_id, tenant_id, branch_id ? String(branch_id) : null];
        if (date_from) { dateParams.push(date_from); dateFilter += ` AND txn_date >= $${dateParams.length}::date`; }
        if (date_to)   { dateParams.push(date_to);   dateFilter += ` AND txn_date <= $${dateParams.length}::date`; }

        // UNION: payments = IN, expenses = OUT
        const result = await db.query(`
            SELECT * FROM (
                -- INCOMING: Customer Payments
                SELECT
                    p.id::text                                              AS source_id,
                    'Payment'                                               AS txn_type,
                    'in'                                                    AS direction,
                    p.payment_date::date                                    AS txn_date,
                    COALESCE(fv.voucher_number, 'PMT-' || p.id::text)      AS reference,
                    CONCAT('Receipt — ', COALESCE(c.name, i.invoice_number, 'N/A')) AS description,
                    p.amount                                                AS amount,
                    p.payment_method,
                    p.notes
                FROM payments p
                LEFT JOIN invoices i   ON i.id::text  = p.invoice_id::text
                LEFT JOIN customers c  ON c.id::text  = COALESCE(i.customer_id::text, i.client_id::text)
                LEFT JOIN LATERAL (
                    SELECT fv2.voucher_number
                    FROM finance_vouchers fv2
                    WHERE fv2.invoice_id = i.id
                      AND fv2.voucher_type = 'receipt'
                      AND fv2.tenant_id::text = $2::text
                      AND ABS(fv2.amount - p.amount) < 0.01
                      AND fv2.voucher_date = p.payment_date::date
                    ORDER BY fv2.id
                    LIMIT 1
                ) fv ON true
                WHERE p.treasury_account_id = $1
                  AND p.tenant_id::text = $2::text
                  AND ($3::text IS NULL OR p.branch_id::text = $3::text OR p.branch_id IS NULL)
                  AND (COALESCE(p.status, 'active') != 'cancelled')

                UNION ALL

                -- INCOMING: Customer On-Account Receipts
                SELECT
                    fv.id::text                                             AS source_id,
                    'On-Account Receipt'                                    AS txn_type,
                    'in'                                                    AS direction,
                    fv.voucher_date::date                                   AS txn_date,
                    fv.voucher_number                                       AS reference,
                    CONCAT('On-Account Receipt — ', COALESCE(c.name, fv.party_name, 'N/A')) AS description,
                    fv.amount                                               AS amount,
                    fv.payment_method,
                    fv.notes
                FROM finance_vouchers fv
                LEFT JOIN customers c ON c.id::text = fv.customer_id::text
                WHERE fv.treasury_account_id = $1
                  AND fv.voucher_type = 'receipt'
                  AND fv.invoice_id IS NULL
                  AND fv.tenant_id::text = $2::text
                  AND ($3::text IS NULL OR fv.branch_id::text = $3::text OR fv.branch_id IS NULL)
                  AND (COALESCE(fv.status, 'active') != 'cancelled')

                UNION ALL

                -- OUTGOING: Expenses
                SELECT
                    e.id::text                                              AS source_id,
                    'Expense'                                               AS txn_type,
                    'out'                                                   AS direction,
                    e.expense_date::date                                    AS txn_date,
                    'EXP-' || e.id::text                                   AS reference,
                    CONCAT(COALESCE(e.title, 'Expense'), ' — ', COALESCE(e.category, '')) AS description,
                    e.amount                                                AS amount,
                    COALESCE(e.payment_method, 'cash')                     AS payment_method,
                    NULL::text                                              AS notes
                FROM expenses e
                WHERE e.treasury_account_id = $1
                  AND e.tenant_id::text = $2::text
                  AND ($3::text IS NULL OR e.branch_id::text = $3::text OR e.branch_id IS NULL)

                UNION ALL

                -- OUTGOING: Payment Vouchers (all parties: vendor, employee, other)
                SELECT
                    fv.id::text                                             AS source_id,
                    'Payment Voucher'                                       AS txn_type,
                    'out'                                                   AS direction,
                    fv.voucher_date::date                                   AS txn_date,
                    fv.voucher_number                                       AS reference,
                    CONCAT('Payment Voucher — ', COALESCE(fv.party_name, 'N/A')) AS description,
                    fv.amount                                               AS amount,
                    COALESCE(fv.payment_method, 'cash')                     AS payment_method,
                    fv.notes
                FROM finance_vouchers fv
                WHERE fv.treasury_account_id = $1
                  AND fv.voucher_type = 'payment'
                  AND fv.tenant_id::text = $2::text
                  AND ($3::text IS NULL OR fv.branch_id::text = $3::text OR fv.branch_id IS NULL)
                  AND (COALESCE(fv.status, 'active') != 'cancelled')
            ) txns
            WHERE 1=1 ${dateFilter}
            ORDER BY txn_date DESC, direction ASC
        `, dateParams);

        // Current balance: independent of the date filter (which only limits displayed rows).
        // Uses exactly the same inclusion rules as getTreasuryAccounts (list endpoint) so both screens agree:
        //   IN : non-cancelled payments + non-cancelled on-account receipts (invoice_id IS NULL) <= CURRENT_DATE
        //   OUT: expenses + non-cancelled payment vouchers <= CURRENT_DATE
        const balRes = await db.query(`
            SELECT
                COALESCE((SELECT SUM(p.amount) FROM payments p
                          WHERE p.treasury_account_id = $1
                            AND p.tenant_id::text = $2::text
                            AND ($3::text IS NULL OR p.branch_id::text = $3::text OR p.branch_id IS NULL)
                            AND (COALESCE(p.status, 'active') != 'cancelled')
                            AND p.payment_date::date <= CURRENT_DATE), 0) +
                COALESCE((SELECT SUM(fv.amount) FROM finance_vouchers fv
                          WHERE fv.treasury_account_id = $1
                            AND fv.voucher_type = 'receipt'
                            AND fv.invoice_id IS NULL
                            AND fv.tenant_id::text = $2::text
                            AND ($3::text IS NULL OR fv.branch_id::text = $3::text OR fv.branch_id IS NULL)
                            AND (COALESCE(fv.status, 'active') != 'cancelled')
                            AND fv.voucher_date::date <= CURRENT_DATE), 0) AS total_incoming,
                COALESCE((SELECT SUM(e.amount) FROM expenses e
                          WHERE e.treasury_account_id = $1
                            AND e.tenant_id::text = $2::text
                            AND ($3::text IS NULL OR e.branch_id::text = $3::text OR e.branch_id IS NULL)
                            AND e.expense_date::date <= CURRENT_DATE), 0) +
                COALESCE((SELECT SUM(fv.amount) FROM finance_vouchers fv
                          WHERE fv.treasury_account_id = $1
                            AND fv.voucher_type = 'payment'
                            AND fv.tenant_id::text = $2::text
                            AND ($3::text IS NULL OR fv.branch_id::text = $3::text OR fv.branch_id IS NULL)
                            AND (COALESCE(fv.status, 'active') != 'cancelled')
                            AND fv.voucher_date::date <= CURRENT_DATE), 0) AS total_outgoing
        `, [account_id, tenant_id, branch_id ? String(branch_id) : null]);

        const currentBalance =
            parseFloat(acc.opening_balance || 0) +
            parseFloat(balRes.rows[0]?.total_incoming || 0) -
            parseFloat(balRes.rows[0]?.total_outgoing || 0);


        res.json({
            status: 'success',
            account: {
                ...acc,
                opening_balance: parseFloat(acc.opening_balance || 0),
                current_balance: currentBalance,
            },
            transactions: result.rows,
            count: result.rows.length,
        });
    } catch (err) {
        console.error('getTreasuryAccountTransactions Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to load transactions' });
    }
};

// ==========================================
// FINANCIAL INTELLIGENCE & REPORTS — Phase 4
// Pure Derived & Read-only views. Zero duplicate data.
// 5 Reports: Sales & Invoices, Collections, Expenses, Aging, Cash Flow
// ==========================================

// @desc    Get Financial Intelligence Reports & Analytics
// @route   GET /api/finance/reports
exports.getFinancialReports = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.query.branch_id || req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || branch_id === 'all' || !String(branch_id || '').trim()) {
        branch_id = null;
    }

    const { date_from, date_to } = req.query;

    const rangeError = validateDateRange(date_from, date_to);
    if (rangeError) return res.status(400).json({ status: 'error', message: rangeError });

    try {
        const queryParams = [tenant_id, branch_id ? String(branch_id) : null];
        let invoiceDateFilter = '';
        let paymentDateFilter = '';
        let expenseDateFilter = '';

        if (date_from) {
            queryParams.push(date_from);
            const idx = queryParams.length;
            invoiceDateFilter += ` AND i.created_at::date >= $${idx}::date`;
            paymentDateFilter += ` AND p.payment_date::date >= $${idx}::date`;
            expenseDateFilter += ` AND e.expense_date::date >= $${idx}::date`;
        }
        if (date_to) {
            queryParams.push(date_to);
            const idx = queryParams.length;
            invoiceDateFilter += ` AND i.created_at::date <= $${idx}::date`;
            paymentDateFilter += ` AND p.payment_date::date <= $${idx}::date`;
            expenseDateFilter += ` AND e.expense_date::date <= $${idx}::date`;
        }

        // 1. OVERVIEW & INVOICES (Sales, Invoiced, Paid, Outstanding, Overdue)
        const invoicesAggRes = await db.query(`
            SELECT
                COUNT(i.id)::int                                                  AS total_invoices_count,
                COALESCE(SUM(i.total_amount), 0)                                  AS total_invoiced,
                COALESCE(SUM(COALESCE(p_agg.paid, 0)), 0)                         AS total_paid,
                COALESCE(SUM(CASE WHEN i.status != 'paid' THEN i.total_amount - COALESCE(p_agg.paid, 0) ELSE 0 END), 0) AS total_outstanding,
                COALESCE(SUM(
                    CASE 
                        WHEN i.status != 'paid' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE 
                        THEN i.total_amount - COALESCE(p_agg.paid, 0) 
                        ELSE 0 
                    END
                ), 0)                                                             AS total_overdue
            FROM invoices i
            LEFT JOIN (
                SELECT invoice_id, COALESCE(SUM(amount), 0) AS paid
                FROM payments
                WHERE tenant_id::text = $1::text
                  AND (COALESCE(status, 'active') != 'cancelled')
                GROUP BY invoice_id
            ) p_agg ON p_agg.invoice_id::text = i.id::text
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              ${invoiceDateFilter}
        `, queryParams);

        const invSummary = invoicesAggRes.rows[0] || {};

        // Invoices by Status Breakdown
        const invoicesStatusRes = await db.query(`
            SELECT 
                COALESCE(i.status, 'unpaid') AS status,
                COUNT(*)::int AS count,
                COALESCE(SUM(i.total_amount), 0) AS total_amount
            FROM invoices i
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              ${invoiceDateFilter}
            GROUP BY i.status
        `, queryParams);

        // 1b. COST OF GOODS SOLD: product cost snapshotted on every stock-out at sale time (invoice / delivery note),
        //     minus the same snapshot when stock comes back (invoice deleted, sales return). Rows without a snapshot
        //     (sales made before migration 034) carry no cost and are left out, never estimated.
        const cogsDateFilter = invoiceDateFilter.replace(/i\.created_at/g, 'sm.created_at');
        const cogsRes = await db.query(`
            SELECT
                COALESCE(SUM(CASE WHEN sm.type = 'out' THEN sm.quantity * sm.unit_cost ELSE 0 END), 0)
              - COALESCE(SUM(CASE WHEN sm.type = 'in'  THEN sm.quantity * sm.unit_cost ELSE 0 END), 0) AS cogs,
                COUNT(*) FILTER (WHERE sm.type = 'out')::int AS out_rows
            FROM stock_movements sm
            WHERE sm.tenant_id::text = $1::text
              AND ($2::text IS NULL OR sm.branch_id::text = $2::text OR sm.branch_id IS NULL)
              AND sm.status = 'approved'
              AND sm.unit_cost IS NOT NULL
              AND sm.reference_type IN ('invoice', 'invoice_reversal', 'delivery_note', 'sales_return')
              ${cogsDateFilter}
        `, queryParams);
        const costOfGoodsSold = Math.max(0, parseFloat(cogsRes.rows[0]?.cogs || 0));
        const grossProfit = parseFloat(invSummary.total_invoiced || 0) - costOfGoodsSold;

        // 2. COLLECTIONS (Payments by Method, Trend, & List)
        const collectionsAggRes = await db.query(`
            SELECT
                COUNT(p.id)::int                   AS total_collections_count,
                COALESCE(SUM(p.amount), 0)         AS total_collected
            FROM ${collectionSource} p
            WHERE p.tenant_id::text = $1::text
              AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
              AND (COALESCE(p.status, 'active') != 'cancelled')
              ${paymentDateFilter}
        `, queryParams);

        const collSummary = collectionsAggRes.rows[0] || {};

        // Collections by Payment Method
        const collectionsByMethodRes = await db.query(`
            SELECT
                COALESCE(p.payment_method, 'cash') AS method,
                COUNT(*)::int                      AS count,
                COALESCE(SUM(p.amount), 0)         AS total_amount
            FROM ${collectionSource} p
            WHERE p.tenant_id::text = $1::text
              AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
              AND (COALESCE(p.status, 'active') != 'cancelled')
              ${paymentDateFilter}
            GROUP BY p.payment_method
            ORDER BY total_amount DESC
        `, queryParams);

        // Monthly / Daily Collections Trend (Last 6 Months or Filter Period)
        const collectionsTrendRes = await db.query(`
            SELECT
                TO_CHAR(p.payment_date, 'YYYY-MM') AS period,
                COUNT(*)::int                      AS count,
                COALESCE(SUM(p.amount), 0)         AS total_amount
            FROM ${collectionSource} p
            WHERE p.tenant_id::text = $1::text
              AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
              AND (COALESCE(p.status, 'active') != 'cancelled')
              ${paymentDateFilter}
            GROUP BY TO_CHAR(p.payment_date, 'YYYY-MM')
            ORDER BY period ASC
            LIMIT 12
        `, queryParams);

        // 3. EXPENSES (Total, by Category, Trend)
        const expensesAggRes = await db.query(`
            SELECT
                COUNT(e.id)::int           AS total_expenses_count,
                COALESCE(SUM(e.amount), 0) AS total_expenses
            FROM ${EXPENSES_WITH_PAYROLL} e
            WHERE e.tenant_id::text = $1::text
              AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
              ${expenseDateFilter}
        `, queryParams);

        const expSummary = expensesAggRes.rows[0] || {};

        const expensesByCategoryRes = await db.query(`
            SELECT
                COALESCE(e.category, 'General') AS category,
                COUNT(*)::int                   AS count,
                COALESCE(SUM(e.amount), 0)      AS total_amount
            FROM ${EXPENSES_WITH_PAYROLL} e
            WHERE e.tenant_id::text = $1::text
              AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
              ${expenseDateFilter}
            GROUP BY e.category
            ORDER BY total_amount DESC
        `, queryParams);

        const expensesTrendRes = await db.query(`
            SELECT
                TO_CHAR(e.expense_date, 'YYYY-MM') AS period,
                COUNT(*)::int                      AS count,
                COALESCE(SUM(e.amount), 0)         AS total_amount
            FROM ${EXPENSES_WITH_PAYROLL} e
            WHERE e.tenant_id::text = $1::text
              AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
              ${expenseDateFilter}
            GROUP BY TO_CHAR(e.expense_date, 'YYYY-MM')
            ORDER BY period ASC
            LIMIT 12
        `, queryParams);

        // 4. RECEIVABLES & AGING (Across all customers with outstanding balances)
        const agingRes = await db.query(`
            SELECT
                c.id                                                        AS customer_id,
                c.name                                                      AS customer_name,
                c.phone                                                     AS customer_phone,
                i.invoice_number,
                i.due_date,
                (i.total_amount - COALESCE(p_agg.paid, 0))                  AS remaining,
                CASE
                    WHEN i.due_date IS NULL OR i.due_date >= CURRENT_DATE             THEN 'current'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 1  AND 30                 THEN '1_30'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 31 AND 60                 THEN '31_60'
                    WHEN CURRENT_DATE - i.due_date BETWEEN 61 AND 90                 THEN '61_90'
                    ELSE '90_plus'
                END AS aging_bucket
            FROM invoices i
            JOIN customers c ON (i.client_id::text = c.id::text OR i.customer_id::text = c.id::text)
            LEFT JOIN (
                SELECT invoice_id, COALESCE(SUM(amount), 0) AS paid
                FROM payments WHERE tenant_id::text = $1::text AND (COALESCE(status, 'active') != 'cancelled') GROUP BY invoice_id
            ) p_agg ON p_agg.invoice_id::text = i.id::text
            WHERE i.tenant_id::text = $1::text
              AND ($2::text IS NULL OR i.branch_id::text = $2::text OR i.branch_id IS NULL)
              AND i.status != 'paid'
              AND (i.total_amount - COALESCE(p_agg.paid, 0)) > 0
            ORDER BY remaining DESC
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        const agingBuckets = { current: 0, days_1_30: 0, days_31_60: 0, days_61_90: 0, days_90_plus: 0, total: 0 };
        const topDebtorsMap = {};

        for (const row of agingRes.rows) {
            const rem = parseFloat(row.remaining || 0);
            agingBuckets.total += rem;
            if (row.aging_bucket === 'current') agingBuckets.current += rem;
            else if (row.aging_bucket === '1_30') agingBuckets.days_1_30 += rem;
            else if (row.aging_bucket === '31_60') agingBuckets.days_31_60 += rem;
            else if (row.aging_bucket === '61_90') agingBuckets.days_61_90 += rem;
            else agingBuckets.days_90_plus += rem;

            if (!topDebtorsMap[row.customer_id]) {
                topDebtorsMap[row.customer_id] = {
                    customer_id: row.customer_id,
                    customer_name: row.customer_name,
                    customer_phone: row.customer_phone,
                    total_outstanding: 0,
                    overdue_amount: 0,
                    invoice_count: 0,
                };
            }
            topDebtorsMap[row.customer_id].total_outstanding += rem;
            topDebtorsMap[row.customer_id].invoice_count += 1;
            if (row.aging_bucket !== 'current') {
                topDebtorsMap[row.customer_id].overdue_amount += rem;
            }
        }

        const topDebtors = Object.values(topDebtorsMap)
            .sort((a, b) => b.total_outstanding - a.total_outstanding)
            .slice(0, 15);

        // 5. PURCHASES & PAYABLES (Vendors, Purchase Invoices, Vendor Payments)
        let totalPurchases = 0;
        let totalPayables = 0;
        let totalOverduePayables = 0;
        let purchasesCount = 0;
        let totalVendorPayments = 0;

        let purchaseDateFilter = '';
        let voucherDateFilter = '';
        if (date_from) {
            purchaseDateFilter += ` AND pi.invoice_date >= $3::date`;
            voucherDateFilter  += ` AND fv.voucher_date >= $3::date`;
        }
        if (date_to) {
            purchaseDateFilter += ` AND pi.invoice_date <= $${date_from ? 4 : 3}::date`;
            voucherDateFilter  += ` AND fv.voucher_date <= $${date_from ? 4 : 3}::date`;
        }

        const pinvRes = await db.query(`
            SELECT
                COUNT(pi.id)::int                                               AS count,
                COALESCE(SUM(pi.total_amount), 0)                              AS total_purchases,
                COALESCE(SUM(CASE WHEN pi.status != 'paid' THEN pi.total_amount - COALESCE(pi.paid_amount, 0) ELSE 0 END), 0) AS total_payables,
                COALESCE(SUM(
                    CASE
                        WHEN pi.status != 'paid' AND pi.due_date IS NOT NULL AND pi.due_date < CURRENT_DATE
                        THEN pi.total_amount - COALESCE(pi.paid_amount, 0)
                        ELSE 0
                    END
                ), 0)                                                           AS total_overdue_payables
            FROM purchase_invoices pi
            WHERE pi.tenant_id::text = $1::text
              AND ($2::text IS NULL OR pi.branch_id::text = $2::text OR pi.branch_id IS NULL)
              ${purchaseDateFilter}
        `, queryParams);

        if (pinvRes.rows.length > 0) {
            purchasesCount = parseInt(pinvRes.rows[0].count || 0);
            totalPurchases = parseFloat(pinvRes.rows[0].total_purchases || 0);
            totalPayables  = parseFloat(pinvRes.rows[0].total_payables || 0);
            totalOverduePayables = parseFloat(pinvRes.rows[0].total_overdue_payables || 0);
        }

        const vpmtRes = await db.query(`
            SELECT COALESCE(SUM(amount), 0) AS total_vendor_payments
            FROM finance_vouchers fv
            WHERE fv.tenant_id::text = $1::text
              AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
              AND fv.voucher_type = 'payment'
              AND fv.party_type = 'vendor'
              ${voucherDateFilter}
        `, queryParams);

        if (vpmtRes.rows.length > 0) {
            totalVendorPayments = parseFloat(vpmtRes.rows[0].total_vendor_payments || 0);
        }

        // 6. CASH FLOW (Inflow vs Outflow, Net, and by Treasury Account)
        const totalInflow = parseFloat(collSummary.total_collected || 0);
        const operatingExpenses = parseFloat(expSummary.total_expenses || 0);
        const totalOutflow = operatingExpenses + totalVendorPayments;
        const netCashflow = totalInflow - totalOutflow;

        // Cashflow by Treasury Account (required report prerequisite)
        let treasuryCashflow = [];
        let voucherFilterForTreasury = '';
        if (date_from) voucherFilterForTreasury += ` AND fv.voucher_date >= $3::date`;
        if (date_to)   voucherFilterForTreasury += ` AND fv.voucher_date <= $${date_from ? 4 : 3}::date`;

        const taRes = await db.query(`
            SELECT
                ta.id, ta.name, ta.type, ta.bank_name,
                COALESCE((
                    SELECT SUM(p.amount) FROM ${collectionSource} p
                    WHERE p.treasury_account_id = ta.id
                      AND p.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR p.branch_id::text = $2::text OR p.branch_id IS NULL)
                      AND (COALESCE(p.status, 'active') != 'cancelled')
                      ${paymentDateFilter}
                ), 0) AS total_inflow,
                COALESCE((
                    SELECT SUM(e.amount) FROM ${EXPENSES_WITH_PAYROLL} e
                    WHERE e.treasury_account_id = ta.id
                      AND e.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR e.branch_id::text = $2::text OR e.branch_id IS NULL)
                      ${expenseDateFilter}
                ), 0) +
                COALESCE((
                    SELECT SUM(fv.amount) FROM finance_vouchers fv
                    WHERE fv.treasury_account_id = ta.id
                      AND fv.tenant_id::text = ta.tenant_id::text
                      AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                      AND fv.voucher_type = 'payment'
                      AND fv.party_type = 'vendor'
                      AND (COALESCE(fv.status, 'active') != 'cancelled')
                      ${voucherFilterForTreasury}
                ), 0) AS total_outflow
            FROM treasury_accounts ta
            WHERE ta.tenant_id::text = $1::text
              AND ($2::text IS NULL OR ta.branch_id::text = $2::text OR ta.branch_id IS NULL)
              AND ta.is_active = true
        `, queryParams);

        treasuryCashflow = taRes.rows.map(r => ({
            id: r.id,
            name: r.name,
            type: r.type,
            bank_name: r.bank_name,
            inflow: parseFloat(r.total_inflow || 0),
            outflow: parseFloat(r.total_outflow || 0),
            net: parseFloat(r.total_inflow || 0) - parseFloat(r.total_outflow || 0),
        }));

        const totalReceivables = parseFloat(invSummary.total_outstanding || 0);
        const netPosition = totalReceivables - totalPayables; // لينا ناقص علينا

        // Return Consolidated Intelligence Bundle
        res.json({
            status: 'success',
            filters: {
                date_from: date_from || null,
                date_to: date_to || null,
                branch_id: branch_id || null,
            },
            overview: {
                total_invoiced: parseFloat(invSummary.total_invoiced || 0),
                cost_of_goods_sold: costOfGoodsSold,
                gross_profit: grossProfit,
                total_collected: totalInflow,
                total_receivables: totalReceivables,
                total_overdue_receivables: parseFloat(invSummary.total_overdue || 0),
                
                total_purchases: totalPurchases,
                total_payables: totalPayables,
                total_overdue_payables: totalOverduePayables,
                net_position: netPosition, // Financial Solvency Position

                total_expenses: operatingExpenses,
                total_vendor_payments: totalVendorPayments,
                total_outflow: totalOutflow,
                net_cashflow: netCashflow,

                invoices_count: parseInt(invSummary.total_invoices_count || 0),
                collections_count: parseInt(collSummary.total_collections_count || 0),
                expenses_count: parseInt(expSummary.total_expenses_count || 0),
                purchases_count: purchasesCount,
            },
            sales: {
                summary: invSummary,
                by_status: invoicesStatusRes.rows.map(r => ({ ...r, total_amount: parseFloat(r.total_amount || 0) })),
            },
            collections: {
                total_collected: totalInflow,
                count: parseInt(collSummary.total_collections_count || 0),
                by_method: collectionsByMethodRes.rows.map(r => ({ ...r, total_amount: parseFloat(r.total_amount || 0) })),
                trend: collectionsTrendRes.rows.map(r => ({ ...r, total_amount: parseFloat(r.total_amount || 0) })),
            },
            expenses: {
                total_expenses: operatingExpenses,
                count: parseInt(expSummary.total_expenses_count || 0),
                by_category: expensesByCategoryRes.rows.map(r => ({ ...r, total_amount: parseFloat(r.total_amount || 0) })),
                trend: expensesTrendRes.rows.map(r => ({ ...r, total_amount: parseFloat(r.total_amount || 0) })),
            },
            receivables_aging: {
                buckets: agingBuckets,
                top_debtors: topDebtors,
                total_debtors_count: Object.keys(topDebtorsMap).length,
            },
            cashflow: {
                inflow: totalInflow,
                operating_expenses: operatingExpenses,
                vendor_payments: totalVendorPayments,
                outflow: totalOutflow,
                net: netCashflow,
                by_treasury_account: treasuryCashflow,
            },
        });
    } catch (err) {
        console.error('getFinancialReports Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to generate financial reports' });
    }
};

// ==========================================
// VENDOR ACCOUNTS & PAYABLES — Phase 5A
// Pure Derived & Read-only views. Zero duplicate data.
// Source: vendors + purchase_invoices + finance_vouchers
// ==========================================

// @desc    List all vendors with financial activity + totals + aging summary
// @route   GET /api/finance/vendors
exports.getVendorAccounts = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    try {
        const result = await db.query(`
            SELECT
                v.id                                                        AS vendor_id,
                v.name                                                      AS vendor_name,
                v.phone                                                     AS vendor_phone,
                v.address                                                   AS vendor_address,

                -- Totals derived from purchase_invoices
                COALESCE(pi_agg.total_purchases, 0)                         AS total_purchases,

                -- Total paid: derived directly from finance_vouchers (One single source of truth!)
                COALESCE(v_agg.total_paid, 0)                               AS total_paid,

                -- Outstanding = purchases - paid
                GREATEST(0, COALESCE(pi_agg.total_purchases, 0) - COALESCE(v_agg.total_paid, 0)) AS outstanding,

                -- Overdue derived from overdue invoices
                COALESCE(pi_agg.total_overdue, 0)                           AS overdue,

                -- Last transaction = latest purchase invoice or voucher
                GREATEST(
                    pi_agg.last_invoice_date,
                    v_agg.last_voucher_date
                )                                                           AS last_transaction,

                COALESCE(pi_agg.invoice_count, 0)                          AS invoice_count,

                -- Account status: 'overdue' > 'outstanding' > 'clear'
                CASE
                    WHEN COALESCE(pi_agg.total_overdue, 0) > 0 THEN 'overdue'
                    WHEN (COALESCE(pi_agg.total_purchases, 0) - COALESCE(v_agg.total_paid, 0)) > 0.01 THEN 'outstanding'
                    ELSE 'clear'
                END                                                         AS account_status

            FROM vendors v
            LEFT JOIN (
                SELECT
                    pi.vendor_id,
                    COUNT(pi.id)::int                                       AS invoice_count,
                    COALESCE(SUM(pi.total_amount), 0)                      AS total_purchases,
                    COALESCE(SUM(
                        CASE
                            WHEN pi.due_date IS NOT NULL AND pi.due_date < CURRENT_DATE
                            THEN pi.total_amount - COALESCE(pi.paid_amount, 0)
                            ELSE 0
                        END
                    ), 0)                                                   AS total_overdue,
                    MAX(pi.invoice_date)                                    AS last_invoice_date
                FROM purchase_invoices pi
                WHERE pi.tenant_id::text = $1::text
                  AND ($2::text IS NULL OR pi.branch_id::text = $2::text OR pi.branch_id IS NULL)
                GROUP BY pi.vendor_id
            ) pi_agg ON pi_agg.vendor_id = v.id
            LEFT JOIN (
                SELECT
                    fv.vendor_id,
                    COALESCE(SUM(fv.amount), 0)                             AS total_paid,
                    MAX(fv.voucher_date)                                    AS last_voucher_date
                FROM finance_vouchers fv
                WHERE fv.tenant_id::text = $1::text
                  AND fv.voucher_type = 'payment'
                  AND fv.party_type = 'vendor'
                  AND ($2::text IS NULL OR fv.branch_id::text = $2::text OR fv.branch_id IS NULL)
                  AND (COALESCE(fv.status, 'active') != 'cancelled')
                GROUP BY fv.vendor_id
            ) v_agg ON v_agg.vendor_id = v.id::text

            WHERE v.tenant_id::text = $1::text

            ORDER BY outstanding DESC, total_purchases DESC
        `, [tenant_id, branch_id ? String(branch_id) : null]);

        // KPI totals across all vendors
        const kpi = result.rows.reduce((acc, row) => {
            acc.totalPayables           += parseFloat(row.outstanding     || 0);
            acc.totalOverdue            += parseFloat(row.overdue         || 0);
            acc.totalPurchases          += parseFloat(row.total_purchases || 0);
            acc.totalPaid               += parseFloat(row.total_paid      || 0);
            if (parseFloat(row.outstanding || 0) > 0) acc.vendorsWithOutstanding++;
            return acc;
        }, { totalPayables: 0, totalOverdue: 0, totalPurchases: 0, totalPaid: 0, vendorsWithOutstanding: 0 });

        // Due this month = outstanding purchase invoices with due_date in current month
        const monthRes = await db.query(`
            SELECT COALESCE(SUM(pi.total_amount - COALESCE(pi.paid_amount, 0)), 0) AS due_this_month
            FROM purchase_invoices pi
            WHERE pi.tenant_id::text = $1::text
              AND ($2::text IS NULL OR pi.branch_id::text = $2::text OR pi.branch_id IS NULL)
              AND pi.status != 'paid'
              AND date_trunc('month', pi.due_date) = date_trunc('month', CURRENT_DATE)
        `, [tenant_id, branch_id ? String(branch_id) : null]);
        kpi.dueThisMonth = parseFloat(monthRes.rows[0]?.due_this_month || 0);

        res.json({ status: 'success', data: result.rows, kpi });
    } catch (err) {
        console.error('getVendorAccounts Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve vendor accounts' });
    }
};

// @desc    Vendor Aging — 5 buckets computed from due_date
// @route   GET /api/finance/vendors/:id/aging
exports.getVendorAging = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;

    const vendor_id = req.params.id;

    try {
        const result = await db.query(`
            SELECT
                pi.invoice_number,
                pi.due_date,
                pi.total_amount - COALESCE(pi.paid_amount, 0) AS remaining,
                CASE
                    WHEN pi.due_date IS NULL OR pi.due_date >= CURRENT_DATE             THEN 'current'
                    WHEN CURRENT_DATE - pi.due_date BETWEEN 1  AND 30                  THEN '1_30'
                    WHEN CURRENT_DATE - pi.due_date BETWEEN 31 AND 60                  THEN '31_60'
                    WHEN CURRENT_DATE - pi.due_date BETWEEN 61 AND 90                  THEN '61_90'
                    ELSE '90_plus'
                END AS aging_bucket
            FROM purchase_invoices pi
            WHERE pi.tenant_id::text = $1::text
              AND ($2::text IS NULL OR pi.branch_id::text = $2::text OR pi.branch_id IS NULL)
              AND pi.vendor_id = $3
              AND pi.status != 'paid'
              AND (pi.total_amount - COALESCE(pi.paid_amount, 0)) > 0
        `, [tenant_id, branch_id ? String(branch_id) : null, vendor_id]);

        const buckets = { current: 0, '1_30': 0, '31_60': 0, '61_90': 0, '90_plus': 0 };
        for (const row of result.rows) {
            buckets[row.aging_bucket] += parseFloat(row.remaining || 0);
        }

        const total = Object.values(buckets).reduce((a, b) => a + b, 0);

        res.json({
            status: 'success',
            aging: {
                current:  buckets['current'],
                days_1_30:  buckets['1_30'],
                days_31_60: buckets['31_60'],
                days_61_90: buckets['61_90'],
                days_90_plus: buckets['90_plus'],
                total,
            },
            detail: result.rows,
        });
    } catch (err) {
        console.error('getVendorAging Error:', err.message);
        res.status(500).json({ status: 'error', message: err.message || 'Failed to retrieve vendor aging' });
    }
};

exports.ensureInvoicesTable = ensureInvoicesTable;
exports.ensureVouchersTable = ensureVouchersTable;
exports.generateVoucherNumber = generateVoucherNumber;
exports.generateInvoiceNumber = generateInvoiceNumber;
exports.recordPaymentInternal = recordPaymentInternal;





// @desc    Real estate receivables: scheduled installments minus collected. Read-only, separate from sales (invoices).
// @route   GET /api/finance/re-receivables
exports.getReReceivables = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    let branch_id = req.branchId || req.user?.branch_id || null;
    if (branch_id === 'null' || branch_id === 'undefined' || !String(branch_id || '').trim()) branch_id = null;
    try {
        const result = await db.query(`
            SELECT rc.id, rc.contract_number, rc.status, rc.customer_id, c.name AS customer_name,
                   COALESCE(SUM(ri.amount), 0)                                             AS total_scheduled,
                   COALESCE(SUM(ri.paid_amount), 0)                                        AS collected,
                   COALESCE(SUM(GREATEST(ri.amount - ri.paid_amount, 0)), 0)               AS outstanding,
                   COALESCE(SUM(CASE WHEN ri.due_date < CURRENT_DATE THEN GREATEST(ri.amount - ri.paid_amount, 0) ELSE 0 END), 0) AS overdue,
                   MIN(CASE WHEN ri.paid_amount < ri.amount THEN ri.due_date END)          AS next_due_date
            FROM re_contracts rc
            JOIN re_installments ri ON ri.contract_id = rc.id
            LEFT JOIN customers c ON c.id::text = rc.customer_id::text
            WHERE rc.tenant_id::text = $1::text AND rc.status NOT IN ('Draft', 'Cancelled')
              AND ($2::text IS NULL OR rc.branch_id::text = $2::text OR rc.branch_id IS NULL)
            GROUP BY rc.id, rc.contract_number, rc.status, rc.customer_id, c.name
            ORDER BY outstanding DESC, rc.contract_number ASC
        `, [tenant_id, branch_id ? String(branch_id) : null]);
        const rows = result.rows.map(r => ({ ...r, total_scheduled: +r.total_scheduled, collected: +r.collected, outstanding: +r.outstanding, overdue: +r.overdue }));
        const totals = rows.reduce((a, r) => ({ total_scheduled: a.total_scheduled + r.total_scheduled, collected: a.collected + r.collected,
            outstanding: a.outstanding + r.outstanding, overdue: a.overdue + r.overdue, contracts: a.contracts + 1 }),
            { total_scheduled: 0, collected: 0, outstanding: 0, overdue: 0, contracts: 0 });
        res.json({ status: 'success', data: { totals, contracts: rows } });
    } catch (err) {
        console.error('getReReceivables Error:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to retrieve real estate receivables' });
    }
};
