import React, { useState, useEffect } from 'react';
import { X, Sparkles, Key, Loader2, ShieldCheck } from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

const PROVIDERS = [
    { value: 'anthropic', label: 'Claude (Anthropic)', defaultModel: 'claude-sonnet-4-5' },
    { value: 'openai', label: 'GPT (OpenAI)', defaultModel: 'gpt-4o-mini' },
    { value: 'gemini', label: 'Gemini (Google)', defaultModel: 'gemini-3.8-flash' },
];

const TIERS = {
    starter: { daily_limit: 30, digest: false, alerts: false },
    pro: { daily_limit: 150, digest: true, alerts: true },
    business: { daily_limit: 500, digest: true, alerts: true },
};

const TenantAiSettingsModal = ({ tenant, onClose }) => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [provider, setProvider] = useState('anthropic');
    const [model, setModel] = useState('');
    const [apiKey, setApiKey] = useState('');
    const [hasKey, setHasKey] = useState(false);
    const [dailyLimit, setDailyLimit] = useState(50);
    const [enabled, setEnabled] = useState(false);
    const [usedToday, setUsedToday] = useState(0);
    const [tier, setTier] = useState('starter');
    const [digestOn, setDigestOn] = useState(false);
    const [alertsOn, setAlertsOn] = useState(false);

    const pickTier = (t) => {
        setTier(t);
        if (TIERS[t]) { setDailyLimit(TIERS[t].daily_limit); setDigestOn(TIERS[t].digest); setAlertsOn(TIERS[t].alerts); }
    };

    useEffect(() => {
        (async () => {
            try {
                const res = await api.get(`/admin/tenants/${tenant.id}/ai-settings`);
                const s = res.data.settings;
                if (s) {
                    setProvider(s.provider || 'anthropic');
                    setModel(s.model || '');
                    setDailyLimit(s.daily_limit ?? 50);
                    setEnabled(!!s.enabled);
                    setHasKey(!!s.has_key);
                    setTier(s.plan_tier || 'starter');
                    setDigestOn(!!s.digest_enabled);
                    setAlertsOn(!!s.alerts_enabled);
                }
                setUsedToday(res.data.used_today || 0);
            } catch (err) {
                toast.error('Failed to load AI settings');
            } finally {
                setLoading(false);
            }
        })();
    }, [tenant.id]);

    const save = async () => {
        setSaving(true);
        try {
            const payload = {
                provider,
                model: model.trim() || PROVIDERS.find(p => p.value === provider)?.defaultModel || '',
                daily_limit: Number(dailyLimit),
                enabled,
                plan_tier: tier,
                digest_enabled: digestOn,
                alerts_enabled: alertsOn,
            };
            if (apiKey.trim()) payload.api_key = apiKey.trim();
            await api.put(`/admin/tenants/${tenant.id}/ai-settings`, payload);
            toast.success('AI settings saved');
            if (apiKey.trim()) setHasKey(true);
            setApiKey('');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to save AI settings');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200" onClick={e => e.stopPropagation()} data-testid="ai-settings-modal">
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center">
                            <Sparkles size={17} className="text-white" />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-800 text-sm">AI Assistant</h3>
                            <p className="text-[11px] text-slate-400">{tenant.name}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><X size={16} /></button>
                </div>

                {loading ? (
                    <div className="flex items-center justify-center py-12 text-slate-400"><Loader2 size={22} className="animate-spin" /></div>
                ) : (
                    <div className="px-5 py-4 space-y-4">
                        <label className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3 border border-slate-200 cursor-pointer">
                            <span className="text-sm font-bold text-slate-700">Enabled for this tenant</span>
                            <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}
                                className="w-5 h-5 accent-indigo-600" data-testid="ai-enabled-toggle" />
                        </label>

                        <div>
                            <label className="text-[11px] font-bold text-slate-500 mb-1 block">Plan tier</label>
                            <select value={tier} onChange={e => pickTier(e.target.value)} data-testid="ai-tier-select"
                                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 bg-white outline-none focus:border-indigo-400">
                                <option value="starter">Starter (30 q/day, chat only)</option>
                                <option value="pro">Pro (150 q/day, digest + alerts)</option>
                                <option value="business">Business (500 q/day, digest + alerts)</option>
                                <option value="custom">Custom (set manually)</option>
                            </select>
                            <div className="flex gap-4 mt-2">
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
                                    <input type="checkbox" checked={digestOn} onChange={e => { setDigestOn(e.target.checked); setTier('custom'); }} className="accent-indigo-600" data-testid="ai-digest-toggle" /> Digest
                                </label>
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
                                    <input type="checkbox" checked={alertsOn} onChange={e => { setAlertsOn(e.target.checked); setTier('custom'); }} className="accent-indigo-600" data-testid="ai-alerts-toggle" /> Smart alerts
                                </label>
                            </div>
                        </div>

                        <div>
                            <label className="text-[11px] font-bold text-slate-500 mb-1 block">Provider</label>
                            <select value={provider} onChange={e => setProvider(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 bg-white outline-none focus:border-indigo-400">
                                {PROVIDERS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="text-[11px] font-bold text-slate-500 mb-1 block">Model (optional)</label>
                            <input value={model} onChange={e => setModel(e.target.value)}
                                placeholder={PROVIDERS.find(p => p.value === provider)?.defaultModel}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-indigo-400 font-mono" dir="ltr" />
                        </div>

                        <div>
                            <label className="text-[11px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                                <Key size={11} /> API Key {hasKey && <span className="text-emerald-600 font-bold">(saved — enter a new one to replace)</span>}
                            </label>
                            <input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)}
                                placeholder={hasKey ? '••••••••••••••••' : 'sk-...'}
                                autoComplete="new-password"
                                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-indigo-400 font-mono" dir="ltr"
                                data-testid="ai-api-key-input" />
                            <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                                <ShieldCheck size={10} /> Stored AES-256-GCM encrypted. Never returned by the API, never reaches tenant browsers.
                            </p>
                        </div>

                        <div>
                            <label className="text-[11px] font-bold text-slate-500 mb-1 block">Daily question limit (used today: {usedToday})</label>
                            <input type="number" min="1" max="1000" value={dailyLimit} onChange={e => { setDailyLimit(e.target.value); setTier('custom'); }}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-indigo-400" dir="ltr" />
                        </div>

                        <button onClick={save} disabled={saving}
                            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2"
                            data-testid="ai-settings-save">
                            {saving && <Loader2 size={15} className="animate-spin" />}
                            Save AI Settings
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default TenantAiSettingsModal;
