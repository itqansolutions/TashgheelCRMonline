import React, { useState, useEffect, useRef } from 'react';
import { Bot, Send, Sparkles, AlertCircle, Loader2 } from 'lucide-react';
import { Chart, registerables } from 'chart.js';
import { Bar, Line, Pie } from 'react-chartjs-2';
import api from '../services/api';

Chart.register(...registerables);

const SUGGESTIONS = [
    'كام عميل جديد اتسجل الشهر ده؟',
    'إجمالي قيمة الصفقات المفتوحة حاليا؟',
    'قارن عدد العملاء الجداد في آخر 6 شهور',
    'مين أعلى 5 موظفين عندهم صفقات مقفولة؟',
    'المهام المتأخرة عن معادها دلوقتي؟',
    'العملاء اللي محدش اتواصل معاهم من أسبوعين؟',
];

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
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-[11px]">
                <thead className="bg-slate-50">
                    <tr>{cols.map(c => <th key={c} className="px-3 py-2 text-right font-bold text-slate-500" dir="ltr">{c}</th>)}</tr>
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

const AIAssistant = () => {
    const [status, setStatus] = useState(null);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const bottomRef = useRef(null);

    useEffect(() => {
        api.get('/ai/status').then(r => setStatus(r.data)).catch(() => setStatus({ enabled: false, configured: false }));
    }, []);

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
            const res = await api.post('/ai/ask', { question: q });
            setMessages(prev => [...prev, {
                role: 'assistant',
                text: res.data.answer,
                chart: res.data.chart,
                rows: res.data.rows,
            }]);
            setStatus(prev => prev ? { ...prev, used_today: prev.used_today + 1, remaining: Math.max(0, prev.remaining - 1) } : prev);
        } catch (err) {
            const msg = err.response?.data?.message || 'حصل خطأ، جرّب تاني.';
            setMessages(prev => [...prev, { role: 'assistant', text: msg, isError: true }]);
        } finally {
            setLoading(false);
        }
    };

    if (status && !status.enabled) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8" dir="rtl">
                <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center mb-4">
                    <Bot size={32} className="text-indigo-500" />
                </div>
                <h2 className="text-xl font-bold text-slate-800 mb-2">المساعد الذكي غير مفعّل بعد</h2>
                <p className="text-slate-500 text-sm max-w-md">
                    لم يتم تفعيل الذكاء الاصطناعي لهذه الشركة. يتم التفعيل من إدارة المنصة (HUD) مع مفتاح API خاص بشركتك.
                </p>
            </div>
        );
    }

    return (
        <div className="max-w-3xl mx-auto flex flex-col h-[calc(100vh-8rem)] p-4" dir="rtl">
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-200">
                        <Sparkles size={22} className="text-white" />
                    </div>
                    <div>
                        <h1 className="text-lg font-black text-slate-800">المساعد الذكي</h1>
                        <p className="text-xs text-slate-400">اسأل عن أي حاجة في بيانات شركتك — قراءة فقط</p>
                    </div>
                </div>
                {status && (
                    <span className="text-[11px] font-bold text-slate-400 bg-slate-100 rounded-full px-3 py-1">
                        المتبقي اليوم: {status.remaining}
                    </span>
                )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pb-4">
                {messages.length === 0 && (
                    <div className="mt-6">
                        <p className="text-sm text-slate-500 mb-3 font-bold">جرّب تسأل:</p>
                        <div className="flex flex-wrap gap-2">
                            {SUGGESTIONS.map(s => (
                                <button key={s} onClick={() => ask(s)}
                                    className="text-xs bg-white border border-indigo-100 text-indigo-700 rounded-full px-3.5 py-2 hover:bg-indigo-50 hover:border-indigo-300 transition-colors shadow-2xs">
                                    {s}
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
                            {m.isError && <AlertCircle size={14} className="inline ml-1 -mt-0.5" />}
                            <span className="whitespace-pre-wrap">{m.text}</span>
                            <ChartView chart={m.chart} />
                            <RowsPreview rows={m.rows} />
                        </div>
                    </div>
                ))}

                {loading && (
                    <div className="flex justify-end">
                        <div className="bg-white border border-slate-200 rounded-2xl rounded-tr-sm px-4 py-3 text-sm text-slate-400 flex items-center gap-2">
                            <Loader2 size={15} className="animate-spin" />
                            بفكر في بياناتك...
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
                    placeholder="اكتب سؤالك هنا..."
                    className="flex-1 bg-transparent outline-none text-sm px-3 py-2 text-slate-700 placeholder:text-slate-300"
                    disabled={loading}
                />
                <button onClick={() => ask()} disabled={loading || !input.trim()}
                    className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white flex items-center justify-center transition-colors">
                    <Send size={17} className="-scale-x-100" />
                </button>
            </div>
        </div>
    );
};

export default AIAssistant;
