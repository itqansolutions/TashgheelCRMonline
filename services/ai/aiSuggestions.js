// One-tap suggested questions, by track (general vs real estate) and language.
const GENERAL = {
    ar: ['إيه اللي محتاج متابعة النهارده؟', 'الليدز اللي محدش كلمها من أسبوع؟', 'الصفقات الواقفة من أكتر من أسبوعين؟', 'المهام المتأخرة دلوقتي؟', 'أحسن مصادر العملاء الشهر ده؟', 'إجمالي قيمة الصفقات المفتوحة؟'],
    en: ['What needs follow-up today?', 'Leads nobody contacted in the last week?', 'Deals stalled for more than two weeks?', 'Which tasks are overdue now?', 'Best lead sources this month?', 'Total value of open deals?'],
};
const RE = {
    ar: ['إيه اللي محتاج متابعة النهارده؟', 'العقود اللي هتنتهي خلال 30 يوم؟', 'الأقساط المتأخرة دلوقتي؟', 'الوحدات المتاحة حسب المشروع؟', 'مبيعات الشهر ده مقارنة بالشهر اللي فات؟', 'الليدز اللي محدش كلمها من أسبوع؟'],
    en: ['What needs follow-up today?', 'Contracts expiring in the next 30 days?', 'Overdue installments right now?', 'Available units by project?', 'Sales this month vs last month?', 'Leads nobody contacted in the last week?'],
};
module.exports = { getSuggestions: (template) => (template === 'real_estate' ? RE : GENERAL) };
