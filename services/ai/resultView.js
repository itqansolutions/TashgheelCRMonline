/**
 * Presentation helpers for AI Assistant answers: language detection, phone masking,
 * friendly column labels, readable dates, hidden technical ids, capped tables.
 */

const MASK = '•••• ••• ••••';
const PHONE_KEY = /(phone|mobile|whatsapp|tel\b|telephone|هاتف|موبايل|تليفون)/i;
const EMAIL_KEY = /e?-?mail/i;
const PHONE_VALUE = /^\+?[\d\s().-]{9,16}$/;
const ID_KEY = /^(id|uuid)$|_id$|^tenant|^created_by$|^updated_by$/i;

// Reply language follows the question itself, not the page toggle.
function detectLang(question, fallback = 'ar') {
    const s = String(question || '');
    const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
    const en = (s.match(/[A-Za-z]/g) || []).length;
    if (ar === 0 && en === 0) return fallback;
    return ar >= en ? 'ar' : 'en';
}

const LABELS = {
    title: ['العنوان', 'Title'], name: ['الاسم', 'Name'], due_date: ['موعد الاستحقاق', 'Due date'],
    priority: ['الأولوية', 'Priority'], status: ['الحالة', 'Status'], phone: ['التليفون', 'Phone'],
    created_at: ['تاريخ الإضافة', 'Added on'], updated_at: ['آخر تحديث', 'Updated'], value: ['القيمة', 'Value'],
    amount: ['المبلغ', 'Amount'], total: ['الإجمالي', 'Total'], count: ['العدد', 'Count'], email: ['الإيميل', 'Email'],
    expected_close_date: ['تاريخ الإغلاق المتوقع', 'Expected close'], next_action: ['الإجراء التالي', 'Next action'],
    unit_number: ['رقم الوحدة', 'Unit no.'], project_name: ['المشروع', 'Project'], price: ['السعر', 'Price'],
    type: ['النوع', 'Type'], role: ['الدور', 'Role'], location: ['الموقع', 'Location'], rooms: ['الغرف', 'Rooms'],
    area_sqm: ['المساحة (م²)', 'Area (m²)'], assigned_name: ['المسؤول', 'Assigned to'], assignee: ['المسؤول', 'Assigned to'],
    customer_name: ['العميل', 'Customer'], description: ['الوصف', 'Description'], notes: ['ملاحظات', 'Notes'],
    overdue: ['متأخر', 'Overdue'], days_overdue: ['أيام التأخير', 'Days overdue'], days_since: ['أيام منذ الإضافة', 'Days since added'],
    entity_type: ['النوع', 'Type'], source: ['المصدر', 'Source'], source_name: ['المصدر', 'Source'],
};
const PRIORITY = { urgent: ['عاجل', 'Urgent'], high: ['عالية', 'High'], medium: ['متوسطة', 'Medium'], normal: ['عادية', 'Normal'], low: ['منخفضة', 'Low'] };

function label(key, lang) {
    const l = LABELS[String(key).toLowerCase()];
    if (l) return lang === 'en' ? l[1] : l[0];
    const pretty = String(key).replace(/_/g, ' ').trim();
    return pretty.charAt(0).toUpperCase() + pretty.slice(1);
}

const pad = (n) => String(n).padStart(2, '0');
function fmtDate(d, lang) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    const midnightUtc = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    if (midnightUtc) return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
    try {
        const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d)
            .reduce((o, p) => { o[p.type] = p.value; return o; }, {});
        return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
    } catch { return d.toISOString().slice(0, 10); }
}

function fmtCell(key, v, lang) {
    if (v === null || v === undefined || v === '') return '—';
    if (v instanceof Date) return fmtDate(v, lang);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return fmtDate(new Date(v), lang);
    if (typeof v === 'boolean') return v ? (lang === 'en' ? 'Yes' : 'نعم') : (lang === 'en' ? 'No' : 'لا');
    if (String(key).toLowerCase().includes('priority') && PRIORITY[String(v).toLowerCase()]) return PRIORITY[String(v).toLowerCase()][lang === 'en' ? 1 : 0];
    if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
    const s = String(v);
    return s.length > 80 ? s.slice(0, 80) + '…' : s;
}

// Hide phone numbers (and emails) in every result row when `mask` is true.
function maskRows(rows, mask) {
    if (!mask || !Array.isArray(rows)) return rows;
    return rows.map(r => {
        const out = {};
        for (const [k, v] of Object.entries(r)) {
            if (v === null || v === undefined || v === '') { out[k] = v; continue; }
            if (PHONE_KEY.test(k) || EMAIL_KEY.test(k)) out[k] = MASK;
            else if (typeof v === 'string' && PHONE_VALUE.test(v.trim()) && !ID_KEY.test(k) && v.replace(/\D/g, '').length >= 9) out[k] = MASK;
            else out[k] = v;
        }
        return out;
    });
}

// One compact table: friendly headers, no technical ids, readable cells, capped rows.
function buildView(rows, lang, maxRows = 10) {
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const keys = Object.keys(rows[0]);
    let shownKeys = keys.filter(k => !ID_KEY.test(k));
    if (shownKeys.length === 0) shownKeys = keys;
    shownKeys = shownKeys.slice(0, 6);
    // A single scalar (a count) does not need a table: the sentence carries it.
    if (rows.length === 1 && shownKeys.length === 1) return null;
    return {
        columns: shownKeys.map(k => label(k, lang)),
        rows: rows.slice(0, maxRows).map(r => shownKeys.map(k => fmtCell(k, r[k], lang))),
        total: rows.length,
        shown: Math.min(rows.length, maxRows),
    };
}

module.exports = { detectLang, maskRows, buildView, MASK };
