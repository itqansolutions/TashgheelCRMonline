/**
 * Schema description service for the AI Assistant module.
 * Builds a compact schema text (table + column names + types, with Arabic hints)
 * from information_schema, restricted to a per-track whitelist. Only tables that
 * actually have a tenant_id column are included, because every query is
 * rewritten to filter on tenant_id. Sensitive columns are hidden from the model.
 */

const { SENSITIVE_COLUMNS } = require('./sqlGuard');

// Whitelisted tables per track, with Arabic descriptions for the model.
const CORE_TABLES = {
    customers: 'العملاء والليدز: بيانات العميل (الاسم، التليفون، الإيميل، المصدر، الحالة، المسؤول assigned_to)',
    deals: 'الصفقات: العنوان، القيمة value، المرحلة، العميل customer_id، المسؤول assigned_to، تاريخ الإغلاق المتوقع',
    tasks: 'المهام: العنوان، تاريخ الاستحقاق due_date، الأولوية priority، الحالة status_id، المسؤول assigned_to، المنشئ created_by',
    task_statuses: 'حالات المهام (To Do / In Progress / Done...)',
    activities: 'الأنشطة والتفاعلات: النوع type، الموضوع، المستخدم user_id، الارتباط بالصفقة/العميل/المهمة',
    users: 'الموظفون: الاسم، الإيميل، الدور role، القسم department_id',
    departments: 'الأقسام',
    branches: 'الفروع',
    lead_sources: 'مصادر العملاء/الليدز',
    products: 'المنتجات والأصناف',
    projects: 'المشاريع',
    invoices: 'الفواتير: الرقم، العميل، الإجمالي total، الحالة، تاريخ الاستحقاق',
    invoice_items: 'بنود الفواتير',
    payments: 'المدفوعات والتحصيلات: المبلغ amount، الطريقة، التاريخ، الفاتورة',
    quotations: 'عروض الأسعار',
    expenses: 'المصروفات',
    sales_teams: 'فرق المبيعات',
    sales_team_members: 'أعضاء فرق المبيعات',
    sales_targets: 'تارجت المبيعات',
    sales_orders: 'أوامر البيع',
    sales_order_items: 'بنود أوامر البيع',
};

const RE_TABLES = {
    re_units: 'الوحدات العقارية: الكود، المشروع، النوع، المساحة، السعر، الحالة (متاحة/محجوزة/مباعة)',
    re_projects: 'المشاريع العقارية',
    re_developers: 'المطورون العقاريون',
    re_buildings: 'العمارات/المباني داخل المشاريع',
    re_phases: 'مراحل المشاريع العقارية',
    re_contracts: 'العقود: الوحدة، العميل، القيمة، تاريخ التعاقد، الحالة',
    re_installments: 'الأقساط: العقد، القيمة، تاريخ الاستحقاق، حالة السداد',
    re_payments_mvp: 'دفعات سداد الأقساط والتحصيلات',
    re_commissions: 'عمولات المبيعات العقارية',
    re_handovers: 'تسليمات الوحدات',
    re_cancellations: 'إلغاءات العقود/الحجوزات',
    re_targets: 'تارجت العقارات',
    re_unit_events: 'أحداث الوحدات (حجز/تسليم/تسعير...)',
    re_rental_occupancies: 'الإيجارات والإشغالات',
};

const CACHE_TTL_MS = 60 * 60 * 1000;
const schemaCache = new Map(); // key: tenantId -> { text, tables, expiresAt }

// Low-cardinality columns whose real stored values the model must see (spelling and case differ per tenant).
const HINT_COLUMNS = [
    ['re_units', 'status'], ['re_units', 'unit_type'], ['customers', 'status'], ['deals', 'status'],
    ['tasks', 'status'], ['tasks', 'priority'], ['invoices', 'status'], ['re_contracts', 'status'],
    ['re_installments', 'status'], ['activities', 'activity_type'],
];

async function getValueHints(db, tenantId, tables) {
    const lines = [];
    for (const [table, col] of HINT_COLUMNS) {
        if (!tables.has(table)) continue;
        try {
            const r = await db.query(
                `SELECT ${col}::text AS v, count(*)::int AS c FROM ${table} WHERE tenant_id = $1 AND ${col} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
                [tenantId]
            );
            if (r.rows.length > 0 && r.rows.length < 12) lines.push(`${table}.${col}: ` + r.rows.map(x => `'${String(x.v).replace(/'/g, '')}'`).join(', '));
        } catch { /* column missing in this deployment: skip */ }
    }
    return lines.join('\n');
}

/**
 * @returns {Promise<{text: string, tables: Set<string>}>}
 */
async function getSchemaDescription(db, tenantId, templateName) {
    const cached = schemaCache.get(tenantId);
    if (cached && cached.expiresAt > Date.now()) {
        return { text: cached.text, tables: cached.tables };
    }

    const isRealEstate = templateName === 'real_estate';
    const catalog = { ...CORE_TABLES, ...(isRealEstate ? RE_TABLES : {}) };
    const names = Object.keys(catalog);

    const res = await db.query(
        `SELECT table_name, column_name, data_type
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = ANY($1::text[])
          ORDER BY table_name, ordinal_position`,
        [names]
    );

    const byTable = new Map();
    for (const row of res.rows) {
        if (SENSITIVE_COLUMNS.test(row.column_name)) continue;
        if (!byTable.has(row.table_name)) byTable.set(row.table_name, []);
        byTable.get(row.table_name).push(row);
    }

    const parts = [];
    const tables = new Set();
    for (const [name, desc] of Object.entries(catalog)) {
        const cols = byTable.get(name);
        if (!cols || cols.length === 0) continue; // table does not exist in this deployment
        // Hard requirement: the tenant rewrite depends on a tenant_id column.
        if (!cols.some(c => c.column_name === 'tenant_id')) continue;
        tables.add(name);
        const colText = cols.map(c => `${c.column_name} ${c.data_type}`).join(', ');
        parts.push(`${name} (${desc}): ${colText}`);
    }

    let text = parts.join('\n');
    const hints = await getValueHints(db, tenantId, tables);
    if (hints) text += '\n\nActual values stored in this company\'s data (use these exact spellings; compare with LOWER(col) = LOWER(\'value\')):\n' + hints;
    schemaCache.set(tenantId, { text, tables, expiresAt: Date.now() + CACHE_TTL_MS });
    return { text, tables };
}

module.exports = { getSchemaDescription, CORE_TABLES, RE_TABLES };
