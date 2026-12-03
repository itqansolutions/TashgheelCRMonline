import React, { useState, useEffect, useRef } from 'react';
import { Bot, Send, Sparkles, AlertCircle, Loader2, Languages, ThumbsUp, ThumbsDown, RefreshCw, Newspaper, BellRing, Trash2 } from 'lucide-react';
import { Chart, registerables } from 'chart.js';
import { Bar, Line, Pie } from 'react-chartjs-2';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

Chart.register(...registerables);

const STR = {
    ar: {
        title: 'المساعد الذكي',
        subtitle: 'اسأل عن أي حاجة في بيانات شركتك — قراءة فقط',
        remaining: 'المتبقي اليوم',
        tryAsking: 'جرّب تسأل:',
        placeholder: 'اكتب سؤالك هنا...',
        thinking: 'بفكر في بياناتك...',
        genericError: 'حصل خطأ، جرّب تاني.',
        tabChat: 'المحادثة', tabDigest: 'الملخص', tabAlerts: 'التنبيهات', clearChat: 'امسح المحادثة',
        daily: 'يومي', weekly: 'أسبوعي', generate: 'حدّث الملخص دلوقتي', noDigest: 'لسه مفيش ملخص. دوس "حدّث الملخص".',
        noAlerts: 'مفيش تنبيهات دلوقتي. كل حاجة تمام.', stats: 'الأرقام', newLeads: 'ليدز جديدة', won: 'صفقات اتقفلت', lost: 'صفقات خسرانة', wonValue: 'قيمة المقفول', openDeals: 'صفقات مفتوحة', openValue: 'قيمة المفتوح', overdue: 'مهام متأخرة', contracts: 'عقود جديدة',
        capNote: 'الملخص النصي اتخطى (الحد اليومي خلص). الأرقام متاحة.', llmNote: 'تعذّر كتابة الملخص النصي. الأرقام متاحة.',
        fbWrong: 'الإجابة غلط؟ اكتب التصحيح (اختياري)', fbSend: 'ابعت', fbThanks: 'شكرا، اتسجّل.',
        disabledTitle: 'المساعد الذكي غير مفعّل بعد',
        disabledBody: 'لم يتم تفعيل الذكاء الاصطناعي لهذه الشركة. يتم التفعيل من إدارة المنصة (HUD) مع مفتاح API خاص بشركتك.',
        suggestions: [
            'كام عميل جديد اتسجل الشهر ده؟',
            'إجمالي قيمة الصفقات المفتوحة حاليا؟',
            'قارن عدد العملاء الجداد في آخر 6 شهور',
            'مين أعلى 5 موظفين عندهم صفقات مقفولة؟',
            'المهام المتأخرة عن معادها دلوقتي؟',
            'العملاء اللي محدش اتواصل معاهم من أسبوعين؟',
        ],
    },
    en: {
        title: 'AI Assistant',
        subtitle: 'Ask anything about your company data — read-only',
        remaining: 'Remaining today',
        tryAsking: 'Try asking:',
        placeholder: 'Type your question...',
        thinking: 'Thinking through your data...',
        genericError: 'Something went wrong, try again.',
        tabChat: 'Chat', tabDigest: 'Digest', tabAlerts: 'Alerts', clearChat: 'Clear chat',
        daily: 'Daily', weekly: 'Weekly', generate: 'Refresh digest now', noDigest: 'No digest yet. Press "Refresh digest".',
        noAlerts: 'No alerts right now. All good.', stats: 'Numbers', newLeads: 'New leads', won: 'Deals won', lost: 'Deals lost', wonValue: 'Won value', openDeals: 'Open deals', openValue: 'Open value', overdue: 'Overdue tasks', contracts: 'New contracts',
        capNote: 'Text summary skipped (daily cap reached). Numbers are available.', llmNote: 'Could not write the text summary. Numbers are available.',
        fbWrong: 'Wrong answer? Write the correction (optional)', fbSend: 'Send', fbThanks: 'Thanks, saved.',
        disabledTitle: 'AI Assistant is not enabled yet',
        disabledBody: 'AI is not enabled for this company. It is activated from the platform admin (HUD) with your own API key.',
        suggestions: [
            'How many new customers this month?',
            'Total value of open deals right now?',
            'Compare new customers over the last 6 months',
            'Top 5 employees by closed deals?',
            'Which tasks are overdue now?',
            'Customers nobody contacted in two weeks?',
        ],
    },
};

const ChartView = ({ chart }) => {
    if (!chart) return null;
    const data = {
        labels: chart.labels,
        datasets: [{
            label: chart.title || '',
            data: chart.values,
            backgroundColor: ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7', '#ec4899', '#84cc16'],
            borderColor: '#6366f1',
            borderWidth: 1,
        }],
    };
    const options = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
    };
    return (
        <div className="mt-3 h-56 bg-white rounded-xl border border-slate-200 p-3" dir="ltr">
            {chart.title && <div className="text-xs font-bold text-slate-500 mb-1 text-center">{chart.title}</div>}
            <div className="h-[calc(100%-1.25rem)]">
                {chart.type === 'line' ? <Line data={data} options={options} />
                    : chart.type === 'pie' ? <Pie data={data} options={options} />
                    : <Bar data={data} options={options} />}
            </div>
        </div>
    );
};

const RowsPreview = ({ rows }) => {
    if (!rows || rows.length === 0) return null;
    const cols = Object.keys(rows[0]).slice(0, 5);
    return (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200" dir="ltr">
            <table className="min-w-full text-[11px]">
                <thead className="bg-slate-50">
                    <tr>{cols.map(c => <th key={c} className="px-3 py-2 text-left font-bold text-slate-500">{c}</th>)}</tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={i} className="border-t border-slate-100">
                            {cols.map(c => <td key={c} className="px-3 py-1.5 text-slate-700" dir="auto">{String(r[c] ?? '—')}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

const ViewTable = ({ view, rtl }) => {
    if (!view || !view.rows || view.rows.length === 0) return null;
    const more = view.total - view.shown;
    return (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200" dir={rtl ? 'rtl' : 'ltr'}>
            <table className="min-w-full text-[11px]">
                <thead className="bg-slate-50">
                    <tr>{view.columns.map((c, i) => <th key={i} className={`px-3 py-2 font-bold text-slate-500 ${rtl ? 'text-right' : 'text-left'}`}>{c}</th>)}</tr>
                </thead>
                <tbody>
                    {view.rows.map((r, i) => (
                        <tr key={i} className="border-t border-slate-100">
                            {r.map((c, j) => <td key={j} className="px-3 py-1.5 text-slate-700" dir="auto">{c}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
            {more > 0 && <div className="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-100">{rtl ? `و ${more} كمان` : `and ${more} more`}</div>}
        </div>
    );
};

const fmt = (n) => Number(n || 0).toLocaleString('en-US');

const DigestPanel = ({ s, lang, isRtl }) => {
    const [period, setPeriod] = useState('daily');
    const [digest, setDigest] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    useEffect(() => {
        setLoading(true);
        api.get('/ai/digest', { params: { period } }).then(r => setDigest(r.data.digest)).catch(() => setDigest(null)).finally(() => setLoading(false));
    }, [period]);
    const generate = async () => {
        setBusy(true); setErr('');
        try { const r = await api.post('/ai/digest/generate', { period }); setDigest(r.data.digest); }
        catch (e) { setErr(e.response?.data?.message || s.genericError); }
        finally { setBusy(false); }
    };
    const c = digest?.content;
    const st = c?.stats;
    const cur = c?.currency || '';
    const cells = st ? [
        [s.newLeads, st.new_leads], [s.won, st.deals_won], [s.lost, st.deals_lost], [`${s.wonValue} (${cur})`, fmt(st.won_value)],
        [s.openDeals, st.open_deals], [`${s.openValue} (${cur})`, fmt(st.open_value)], [s.overdue, st.overdue_tasks],
        ...(st.new_contracts !== undefined ? [[s.contracts, st.new_contracts]] : []),
    ] : [];
    return (
        <div className="flex-1 overflow-y-auto pb-4" data-testid="ai-digest-panel">
            <div className="flex items-center gap-2 mb-3">
                {['daily', 'weekly'].map(p => (
                    <button key={p} onClick={() => setPeriod(p)} className={`text-xs font-bold rounded-full px-3 py-1.5 border ${period === p ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200'}`}>{s[p]}</button>
                ))}
                <button onClick={generate} disabled={busy} className="ms-auto flex items-center gap-1.5 text-xs font-bold text-indigo-600 bg-indigo-50 border border-indigo-200 rounded-full px-3 py-1.5 disabled:opacity-50" data-testid="ai-digest-generate">
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{s.generate}
                </button>
            </div>
            {err && <p className="text-xs text-rose-600 mb-2">{err}</p>}
            {loading ? <Loader2 className="animate-spin text-slate-400" /> : !c ? <p className="text-sm text-slate-400">{s.noDigest}</p> : (
                <div className="space-y-3">
                    <div className="text-[11px] text-slate-400">{digest.period_start} · {new Date(c.generated_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</div>
                    {(c.narrative?.[lang]) ? <div className="bg-white border border-slate-200 rounded-2xl p-4 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed" data-testid="ai-digest-narrative">{c.narrative[lang]}</div>
                        : <p className="text-xs text-amber-600">{c.note === 'cap_exceeded' ? s.capNote : s.llmNote}</p>}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {cells.map(([k, v]) => (
                            <div key={k} className="bg-white border border-slate-200 rounded-xl p-3"><div className="text-[10px] text-slate-400 font-bold">{k}</div><div className="text-lg font-black text-slate-800" dir="ltr">{v}</div></div>
                        ))}
                    </div>
                    {c.alerts?.length > 0 && <div className="space-y-1.5">{c.alerts.map(a => (
                        <div key={a.type} className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2">{lang === 'ar' ? a.title_ar : a.title_en}</div>))}</div>}
                </div>
            )}
        </div>
    );
};

const AlertsPanel = ({ s, lang }) => {
    const [alerts, setAlerts] = useState(null);
    useEffect(() => { api.get('/ai/alerts').then(r => setAlerts(r.data.alerts)).catch(() => setAlerts([])); }, []);
    if (!alerts) return <Loader2 className="animate-spin text-slate-400" />;
    if (alerts.length === 0) return <p className="text-sm text-slate-500" data-testid="ai-alerts-empty">{s.noAlerts}</p>;
    return (
        <div className="flex-1 overflow-y-auto space-y-2 pb-4" data-testid="ai-alerts-panel">
            {alerts.map(a => (
                <div key={a.type} className={`rounded-2xl border p-3.5 ${a.severity === 'high' ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'}`}>
                    <div className="text-sm font-bold text-slate-800">{lang === 'ar' ? a.title_ar : a.title_en}</div>
                    {a.items?.length > 0 && <ul className="mt-1.5 text-xs text-slate-600 list-disc ps-5" dir="auto">{a.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
                </div>
            ))}
        </div>
    );
};

const FeedbackBar = ({ m, s, onSent }) => {
    const [state, setState] = useState(m.feedback || null);
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    if (!m.audit_id) return null;
    const send = async (rating, correction) => {
        try { await api.post('/ai/feedback', { audit_id: m.audit_id, rating, correction }); setState(rating); setOpen(false); onSent && onSent(); } catch { /* ignore */ }
    };
    return (
        <div className="mt-2 pt-2 border-t border-slate-100 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
                <button onClick={() => send('up')} className={`p-1 rounded ${state === 'up' ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-500'}`} data-testid="ai-thumb-up"><ThumbsUp size={14} /></button>
                <button onClick={() => setOpen(o => !o)} className={`p-1 rounded ${state === 'down' ? 'text-rose-600' : 'text-slate-300 hover:text-rose-500'}`} data-testid="ai-thumb-down"><ThumbsDown size={14} /></button>
                {state && <span className="text-[10px] text-slate-400">{s.fbThanks}</span>}
            </div>
            {open && (
                <div className="flex gap-2">
                    <input value={note} onChange={e => setNote(e.target.value)} placeholder={s.fbWrong} className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 outline-none" data-testid="ai-correction-input" />
                    <button onClick={() => send('down', note)} className="text-xs font-bold bg-rose-600 text-white rounded-lg px-3" data-testid="ai-correction-send">{s.fbSend}</button>
                </div>
            )}
        </div>
    );
};

// Persist a small tail of the chat per tenant+user in browser storage.
// Only the compact render (text + capped views) is stored, never raw rows,
// tables or charts, and phone-looking digit runs are scrubbed before saving.
const AI_CHAT_MAX = 20;
const aiChatKey = (tenantId, userId) => `ai_chat_${tenantId}_${userId}`;
const scrubPhones = (val) => typeof val === 'string' ? val.replace(/\+?\d[\d\s-]{7,}\d/g, '***') : val;
const compactMessage = (m) => ({
    role: m.role,
    text: scrubPhones(m.text),
    lang: m.lang,
    isError: m.isError,
    audit_id: m.audit_id,
    views: Array.isArray(m.views) ? m.views.map(v => ({
        title: v.title,
        columns: v.columns,
        rows: (v.rows || []).map(r => r.map(scrubPhones)),
        shown: v.shown,
        total: v.total,
    })) : undefined,
});
const loadAiChat = (key) => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr.slice(-AI_CHAT_MAX) : [];
    } catch { return []; }
};

const AIAssistant = () => {
    const { lang: appLang } = useLanguage();
    const { user } = useAuth();
    // Local assistant language: the user picks which language the assistant
    // talks in, independent of the app-wide UI language.
    const [lang, setLang] = useState(appLang === 'en' ? 'en' : 'ar');
    const s = STR[lang];
    const isRtl = lang === 'ar';

    const [status, setStatus] = useState(null);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const bottomRef = useRef(null);
    const [tab, setTab] = useState('chat');
    const chatKey = user?.tenant_id && user?.id ? aiChatKey(user.tenant_id, user.id) : null;
    const restoredRef = useRef(false);

    useEffect(() => {
        api.get('/ai/status').then(r => setStatus(r.data)).catch(() => setStatus({ enabled: false, configured: false }));
    }, []);

    // Restore the saved tail once we know who is signed in.
    useEffect(() => {
        if (!chatKey || restoredRef.current) return;
        restoredRef.current = true;
        const saved = loadAiChat(chatKey);
        if (saved.length) setMessages(saved);
    }, [chatKey]);

    // Save the compact tail on every change.
    useEffect(() => {
        if (!chatKey || !restoredRef.current) return;
        try { localStorage.setItem(chatKey, JSON.stringify(messages.slice(-AI_CHAT_MAX).map(compactMessage))); } catch { /* storage full or blocked: chat still works */ }
    }, [messages, chatKey]);

    const clearChat = () => {
        setMessages([]);
        if (chatKey) { try { localStorage.removeItem(chatKey); } catch { /* ignore */ } }
    };

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading]);

    const ask = async (question) => {
        const q = (question || input).trim();
        if (!q || loading) return;
        setInput('');
        setMessages(prev => [...prev, { role: 'user', text: q }]);
        setLoading(true);
        try {
            const res = await api.post('/ai/ask', { question: q, language: lang });
            setMessages(prev => [...prev, {
                role: 'assistant',
                text: res.data.answer,
                chart: res.data.chart,
                rows: res.data.rows,
                audit_id: res.data.audit_id,
                tables: res.data.tables,
                views: res.data.views,
                lang: res.data.lang,
            }]);
            setStatus(prev => prev ? { ...prev, used_today: prev.used_today + 1, remaining: Math.max(0, prev.remaining - 1) } : prev);
        } catch (err) {
            const msg = err.response?.data?.message || s.genericError;
            setMessages(prev => [...prev, { role: 'assistant', text: msg, isError: true }]);
        } finally {
            setLoading(false);
        }
    };

    const LangToggle = (
        <button onClick={() => setLang(l => l === 'ar' ? 'en' : 'ar')}
            className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-full px-3 py-1.5 transition-colors"
            title="Assistant language / لغة المساعد"
            data-testid="ai-lang-toggle">
            <Languages size={13} />
            {lang === 'ar' ? 'English' : 'عربي'}
        </button>
    );

    if (status && !status.enabled) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8" dir={isRtl ? 'rtl' : 'ltr'}>
                <div className="absolute top-4" style={{ insetInlineEnd: '1rem' }}>{LangToggle}</div>
                <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center mb-4">
                    <Bot size={32} className="text-indigo-500" />
                </div>
                <h2 className="text-xl font-bold text-slate-800 mb-2">{s.disabledTitle}</h2>
                <p className="text-slate-500 text-sm max-w-md">{s.disabledBody}</p>
            </div>
        );
    }

    return (
        <div className="max-w-3xl mx-auto flex flex-col h-[calc(100vh-8rem)] p-4" dir={isRtl ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-200">
                        <Sparkles size={22} className="text-white" />
                    </div>
                    <div>
                        <h1 className="text-lg font-black text-slate-800">{s.title}</h1>
                        <p className="text-xs text-slate-400">{s.subtitle}</p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    {messages.length > 0 && (
                        <button onClick={clearChat}
                            className="flex items-center gap-1.5 text-[11px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-full px-3 py-1.5 transition-colors"
                            title={s.clearChat}
                            data-testid="ai-clear-chat">
                            <Trash2 size={13} />
                            {s.clearChat}
                        </button>
                    )}
                    {LangToggle}
                    {status && (
                        <span className="text-[11px] font-bold text-slate-400 bg-slate-100 rounded-full px-3 py-1">
                            {s.remaining}: {status.remaining}
                        </span>
                    )}
                </div>
            </div>

            {(status?.features?.digest || status?.features?.alerts) && (
                <div className="flex items-center gap-2 mb-3" data-testid="ai-tabs">
                    <button onClick={() => setTab('chat')} className={`text-xs font-bold rounded-full px-3.5 py-1.5 border ${tab === 'chat' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200'}`}>{s.tabChat}</button>
                    {status.features.digest && <button onClick={() => setTab('digest')} className={`flex items-center gap-1 text-xs font-bold rounded-full px-3.5 py-1.5 border ${tab === 'digest' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200'}`} data-testid="ai-tab-digest"><Newspaper size={12} />{s.tabDigest}</button>}
                    {status.features.alerts && <button onClick={() => setTab('alerts')} className={`flex items-center gap-1 text-xs font-bold rounded-full px-3.5 py-1.5 border ${tab === 'alerts' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200'}`} data-testid="ai-tab-alerts"><BellRing size={12} />{s.tabAlerts}</button>}
                </div>
            )}
            {tab === 'digest' && <DigestPanel s={s} lang={lang} isRtl={isRtl} />}
            {tab === 'alerts' && <AlertsPanel s={s} lang={lang} />}

            {tab === 'chat' && <><div className="flex-1 overflow-y-auto space-y-4 pb-4">
                {messages.length === 0 && (
                    <div className="mt-6">
                        <p className="text-sm text-slate-500 mb-3 font-bold">{s.tryAsking}</p>
                        <div className="flex flex-wrap gap-2">
                            {(status?.suggestions?.[lang] || s.suggestions).map(q => (
                                <button key={q} onClick={() => ask(q)}
                                    className="text-xs bg-white border border-indigo-100 text-indigo-700 rounded-full px-3.5 py-2 hover:bg-indigo-50 hover:border-indigo-300 transition-colors shadow-2xs">
                                    {q}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {messages.map((m, i) => (
                    <div key={i} className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                        <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                            m.role === 'user'
                                ? 'bg-indigo-600 text-white rounded-tl-sm'
                                : `bg-white border ${m.isError ? 'border-rose-200 text-rose-600' : 'border-slate-200 text-slate-700'} rounded-tr-sm`
                        }`}>
                            {m.isError && <AlertCircle size={14} className="inline ms-1 -mt-0.5" />}
                            <span className="whitespace-pre-wrap block" dir={m.lang === 'en' ? 'ltr' : (m.lang === 'ar' ? 'rtl' : 'auto')}>{m.text}</span>
                            <ChartView chart={m.chart} />
                            {m.views
                                ? m.views.map((v, vi) => <ViewTable key={vi} view={v} rtl={m.lang !== 'en'} />)
                                : (m.tables && m.tables.length > 0 ? m.tables : [m.rows]).map((tb, ti) => <RowsPreview key={ti} rows={tb} />)}
                            {m.role === 'assistant' && !m.isError && <FeedbackBar m={m} s={s} />}
                        </div>
                    </div>
                ))}

                {loading && (
                    <div className="flex justify-end">
                        <div className="bg-white border border-slate-200 rounded-2xl rounded-tr-sm px-4 py-3 text-sm text-slate-400 flex items-center gap-2">
                            <Loader2 size={15} className="animate-spin" />
                            {s.thinking}
                        </div>
                    </div>
                )}
                <div ref={bottomRef} />
            </div>

            <div className="mt-2 flex items-center gap-2 bg-white border border-slate-200 rounded-2xl p-2 shadow-sm">
                <input
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }}
                    placeholder={s.placeholder}
                    className="flex-1 bg-transparent outline-none text-sm px-3 py-2 text-slate-700 placeholder:text-slate-300"
                    disabled={loading}
                    data-testid="ai-question-input"
                />
                <button onClick={() => ask()} disabled={loading || !input.trim()}
                    className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white flex items-center justify-center transition-colors"
                    data-testid="ai-send-button">
                    <Send size={17} className={isRtl ? '-scale-x-100' : ''} />
                </button>
            </div></>}
        </div>
    );
};

export default AIAssistant;
