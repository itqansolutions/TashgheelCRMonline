import React, { useState, useEffect, useRef } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import {
  Building, ShieldCheck, RefreshCw, Key, CheckCircle2,
  AlertTriangle, XCircle, ArrowRight, ExternalLink,
  DownloadCloud, UploadCloud, Globe, Lock, Clock, History,
  Trash2, Play, Users, Check, Activity, Power
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

// Blocking progress overlay shown while properties / leads are being imported.
const PfImportOverlay = ({ run, elapsed }) => {
  if (!run) return null;
  return (
    <div
      role="alertdialog"
      aria-busy="true"
      aria-live="polite"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
      }}
    >
      <div style={{
        background: 'white', borderRadius: '16px', padding: '28px 26px', width: '100%', maxWidth: '460px',
        boxShadow: '0 24px 60px rgba(15, 23, 42, 0.32)', textAlign: 'center'
      }}>
        <style>{'@keyframes pfSpin{to{transform:rotate(360deg)}}'}</style>
        <div
          aria-hidden="true"
          style={{
            width: '46px', height: '46px', margin: '0 auto 16px', borderRadius: '50%',
            border: '4px solid #dbeafe', borderTopColor: '#2563eb', animation: 'pfSpin 0.9s linear infinite'
          }}
        />
        <h3 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>{run.title}</h3>
        <p style={{ margin: '0 0 12px', fontSize: '13px', lineHeight: 1.7, color: '#334155' }}>{run.stage}</p>
        <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
          {elapsed} ثانية / sec · لا تقفل الصفحة قبل ما يخلص / Keep this page open until it finishes
        </p>
      </div>
    </div>
  );
};

const PropertyFinderSettings = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [photoProgress,setPhotoProgress]=useState(null),[copyingPhotos,setCopyingPhotos]=useState(false);
  const photoStop=useRef(false),photoContext=useRef(null);
  photoContext.current={token:localStorage.getItem('token'),tenant:user?.tenant_id,branch:localStorage.getItem('branch_id')};
  useEffect(()=>()=>{photoStop.current=true},[]);
  const continueStoredPhotos=async()=>{
    if(!window.confirm('استكمال حفظ صور الإعلانات داخل النظام فقط. حد المساحة المؤقت ملغي، وقد تزيد تكلفة التخزين. حتى 20 صورة للوحدة و5 MiB للصورة. لن يعاد استيراد الإعلانات أو تعديل الصفقات. متابعة؟ / Continue private photo copies with metered storage, no temporary tenant quota?'))return;
    const initial={...photoContext.current};
    const sameContext=()=>{const c=photoContext.current;return c.token===initial.token&&c.tenant===initial.tenant&&c.branch===initial.branch&&localStorage.getItem('token')===initial.token&&localStorage.getItem('branch_id')===initial.branch};
    photoStop.current=false;setCopyingPhotos(true);
    const key='pf-photo-cursor:'+user?.tenant_id;let cursor=sessionStorage.getItem(key)||'',saved=0,issues=0,pendingTotal=0;
    try{while(!photoStop.current){if(!sameContext())throw Error('Account or branch changed; continuation stopped.');const res=await api.post('/propertyfinder/photos/continue',{confirmed:true,cursor},{assertRequestContext:sameContext});if(!sameContext())throw Error('Account or branch changed; continuation stopped.');const r=res.data?.data;if(!r)throw Error('Missing photo progress');if(r.done){sessionStorage.removeItem(key);setPhotoProgress({done:true,saved,issues,pending:pendingTotal});break;}saved+=r.photos?.saved||0;issues+=(r.photos?.errors?.length||0);if(!r.retry)pendingTotal+=r.photos?.pending||0;cursor=r.cursor;sessionStorage.setItem(key,cursor);setPhotoProgress({cursor,listing:r.listingId,saved,issues,pending:pendingTotal+(r.retry?(r.photos?.pending||0):0),done:false});if(issues){photoStop.current=true;}}}
    catch(e){setPhotoProgress(p=>({...p,error:e.response?.data?.message||'Photo continuation stopped. Saved photos are retained.'}));}
    finally{setCopyingPhotos(false);}
  };

  const [saving, setSaving] = useState(false);
  const [savingSync, setSavingSync] = useState(false);
  const [testing, setTesting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncingLeads, setSyncingLeads] = useState(false);
  const [activeTab, setActiveTab] = useState('settings'); // 'settings' | 'logs'

  // Settings State
  const [settings, setSettings] = useState({
    environment: 'sandbox',
    country_code: 'EG',
    is_enabled: false,
    is_connected: false,
    listing_sync_enabled: true,
    lead_sync_enabled: true,
    auto_publish: false,
    has_credentials: false,
    api_key_masked: '',
    api_secret_masked: '',
    webhook_status: 'unregistered',
    last_sync_at: null,
    last_sync_status: 'never_run',
    last_error_message: null
  });

  // Edit fields
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');
  const [environment, setEnvironment] = useState('sandbox');
  const [listingSync, setListingSync] = useState(true);
  const [leadSync, setLeadSync] = useState(true);
  const [isEnabled, setIsEnabled] = useState(false);

  // Unsaved sync settings indicator
  const hasUnsavedSyncSettings =
    isEnabled !== Boolean(settings.is_enabled) ||
    listingSync !== Boolean(settings.listing_sync_enabled) ||
    leadSync !== Boolean(settings.lead_sync_enabled);

  // Logs state
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Import/run progress (blocking overlay) + last run result summary
  const [pfRun, setPfRun] = useState(null);
  const [pfElapsed, setPfElapsed] = useState(0);
  const [pfResult, setPfResult] = useState(null);

  useEffect(() => {
    if (!pfRun) { setPfElapsed(0); return undefined; }
    setPfElapsed(0);
    const timer = setInterval(() => {
      setPfElapsed(Math.max(0, Math.round((Date.now() - pfRun.startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [pfRun]);

  // Inbound Webhook URL
  const webhookUrl = `${window.location.origin}/api/propertyfinder/webhook?tenant_id=${user?.tenant_id || ''}`;

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await api.get('/propertyfinder/settings');
      const data = res.data?.data || {};
      setSettings(data);
      setEnvironment(data.environment || 'sandbox');
      setListingSync(data.listing_sync_enabled ?? true);
      setLeadSync(data.lead_sync_enabled ?? true);
      setIsEnabled(Boolean(data.is_enabled));
      setApiKeyInput(data.api_key_masked || '');
      setApiSecretInput(data.api_secret_masked || '');
    } catch (err) {
      toast.error('Failed to load Property Finder settings.');
    } finally {
      setLoading(false);
    }
  };

  const fetchLogs = async () => {
    try {
      setLoadingLogs(true);
      const res = await api.get('/propertyfinder/logs?limit=50');
      setLogs(res.data?.data || []);
    } catch (err) {
      toast.error('Failed to load integration logs.');
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await api.put('/propertyfinder/settings', {
        api_key: apiKeyInput,
        api_secret: apiSecretInput,
        environment,
        country_code: 'EG',
        is_enabled: isEnabled,
        listing_sync_enabled: listingSync,
        lead_sync_enabled: leadSync
      });
      toast.success('Property Finder credentials saved successfully.');
      fetchSettings();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save credentials.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSyncSettings = async () => {
    try {
      setSavingSync(true);
      await api.put('/propertyfinder/settings', {
        is_enabled: isEnabled,
        listing_sync_enabled: listingSync,
        lead_sync_enabled: leadSync
      });
      toast.success('Integration settings saved successfully.');
      fetchSettings();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save integration settings.');
    } finally {
      setSavingSync(false);
    }
  };

  const handleTestConnection = async () => {
    try {
      setTesting(true);
      const res = await api.post('/propertyfinder/test-connection');
      if (res.data?.data?.success) {
        toast.success('Connection verified successfully with Property Finder API!');
      } else {
        toast.error(res.data?.data?.message || 'Connection test failed.');
      }
      fetchSettings();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Connection test failed.');
      fetchSettings();
    } finally {
      setTesting(false);
    }
  };

  const handleImportListings = async () => {
    if(!window.confirm('سيتم استيراد الإعلانات المنشورة وغير المنشورة دون الأرشيف، مع الحفاظ على حالة النشر، وحفظ نسخ خاصة من صور حسابكم داخل قاعدة البيانات: حتى 20 صورة للوحدة، 5 MiB للصورة، بدون حد المساحة المؤقت للمؤسسة. قد تزيد تكلفة التخزين والنسخ الاحتياطي. الصور غير متاحة في رابط العميل. هل تؤكد امتلاك حق نسخ الصور وتوافق على الحفظ بهذه الحدود؟\nImport published and non-published listings, excluding archives, preserving publication state. Store private photo copies in the existing database: 20 photos/unit, 5 MiB/photo, No temporary tenant storage quota. Storage/backup costs may increase. Photos stay out of the customer link. Confirm copy rights and storage?'))return;
    const importContext={...photoContext.current};
    const sameImportContext=()=>{const c=photoContext.current;return c.token===importContext.token&&c.tenant===importContext.tenant&&c.branch===importContext.branch&&localStorage.getItem('token')===importContext.token&&localStorage.getItem('branch_id')===importContext.branch};
    const startedAt = Date.now();
    setImporting(true);
    setPfResult(null);
    setPfRun({
      title: 'استيراد العقارات / Importing properties',
      stage: 'جاري قراءة الإعلانات من Property Finder وإنشاء/تحديث الوحدات... / Reading listings from Property Finder and creating/updating units...',
      startedAt
    });
    try {
      const res = await api.post('/propertyfinder/sync/import',{copyPhotos:true},{assertRequestContext:sameImportContext});
      if(!sameImportContext())throw Error('Import context changed.');
      sessionStorage.removeItem('pf-photo-cursor:'+importContext.tenant);
      const stats = res.data?.data || {};
      const photos=stats.photos||[];
      const saved=photos.reduce((n,p)=>n+(p.saved||0),0),issues=photos.reduce((n,p)=>n+(p.pending||0)+(p.errors?.length||0),0);
      setPfResult({
        ok: true,
        title: 'العقارات / Properties',
        lines: [
          `العقارات: ${stats.created || 0} جديد، ${stats.linkedExisting || 0} مربوط بوحدة موجودة، ${stats.updated || 0} محدّث. / Properties: ${stats.created || 0} created, ${stats.linkedExisting || 0} linked, ${stats.updated || 0} updated.`,
          `الصور: ${saved} محفوظة، ${issues} معلقة أو فاشلة. / Photos: ${saved} saved, ${issues} pending or failed.`,
          `المدة: ${Math.round((Date.now() - startedAt) / 1000)} ثانية / Duration: ${Math.round((Date.now() - startedAt) / 1000)}s`
        ]
      });
      toast.success(
        `Import finished: ${stats.created || 0} created, ${stats.linkedExisting || 0} linked, ${stats.updated || 0} updated.`
      );
      if(issues)toast.error(`Photos: ${saved} saved, ${issues} pending/failed. Open integration logs for details.`);
      else toast.success(`Photos: ${saved} saved locally. Existing copies retained.`);
      fetchSettings();
    } catch (err) {
      setPfResult({ ok: false, title: 'العقارات / Properties', lines: [err.response?.data?.message || err.message || 'Import failed.'] });
      toast.error(err.response?.data?.message || 'Import failed.');
    } finally {
      setImporting(false);
      setPfRun(null);
    }
  };

  const handleSyncLeads = async () => {
    if (!window.confirm('سيتم أولاً استيراد/تحديث كل العقارات من Property Finder، وبعدها فقط يتم جلب الليدز والديلز وربطها بالعقارات. قد يستغرق ده دقايق حسب عدد الإعلانات. متابعة؟\nAll properties are imported/refreshed first; only then are leads and deals pulled and linked to their properties. This can take a few minutes on large accounts. Continue?')) return;
    const startedAt = Date.now();
    let step = 1;
    setSyncingLeads(true);
    setPfResult(null);
    setPfRun({
      title: 'مزامنة الليدز والديلز / Syncing leads & deals',
      stage: '1/2 · جاري التأكد من وجود كل العقارات... / Step 1/2 · Making sure every property exists...',
      startedAt
    });
    try {
      // Step 1: properties first. Without this a lead's listing cannot resolve to a unit
      // and its deal opens with no property attached.
      const importRes = await api.post('/propertyfinder/sync/import', { copyPhotos: false });
      const listingStats = importRes.data?.data || {};
      step = 2;
      setPfRun(r => (r ? {
        ...r,
        stage: '2/2 · جاري استيراد الليدز والديلز وربطها بالعقارات... / Step 2/2 · Importing leads & deals and linking them to properties...'
      } : r));
      const res = await api.post('/propertyfinder/sync/leads', { ensureListings: false });
      const s = res.data?.data || {};
      const errors = (s.errors || []).length;
      const lines = [
        `العقارات أولاً: ${listingStats.created || 0} جديد، ${listingStats.linkedExisting || 0} مربوط، ${listingStats.updated || 0} محدّث. / Properties first: ${listingStats.created || 0} created, ${listingStats.linkedExisting || 0} linked, ${listingStats.updated || 0} updated.`,
        `الليدز: ${s.created || 0} جديد، ${s.dealsCreated || 0} ديل جديد، ${s.duplicates || 0} مكرر، ${errors} خطأ. / Leads: ${s.created || 0} new, ${s.dealsCreated || 0} new deals, ${s.duplicates || 0} already imported, ${errors} errors.`
      ];
      if (s.unlinkedLeads) lines.push(`⚠ ${s.unlinkedLeads} ليد من غير عقار مربوط (إعلان مش موجود أو بدون ريفرنس). / ${s.unlinkedLeads} leads without a linked property (listing missing or without a reference).`);
      if (errors) lines.push('افتح تبويب الـ Logs لتفاصيل الأخطاء. / Open the Logs tab for error details.');
      lines.push(`المدة: ${Math.round((Date.now() - startedAt) / 1000)} ثانية / Duration: ${Math.round((Date.now() - startedAt) / 1000)}s`);
      setPfResult({ ok: !errors && !s.unlinkedLeads, title: 'الليدز والديلز / Leads & deals', lines });
      toast.success(`Lead sync: ${s.created || 0} new, ${s.dealsCreated || 0} deals, ${s.duplicates || 0} already imported.`);
      fetchSettings();
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Sync failed.';
      setPfResult({
        ok: false,
        title: 'الليدز والديلز / Leads & deals',
        lines: [
          step === 1
            ? `لم يتم جلب الليدز: استيراد العقارات لم يكتمل. / Leads were NOT imported: the property import did not complete.`
            : `العقارات اتأكدت، لكن جلب الليدز فشل. / Properties were ensured, but the lead sync failed.`,
          message
        ]
      });
      toast.error(message);
    } finally {
      setSyncingLeads(false);
      setPfRun(null);
    }
  };


  const handleDisconnect = async () => {
    if (!window.confirm('Are you sure you want to disconnect Property Finder? Your existing local properties and leads will remain intact.')) {
      return;
    }
    try {
      await api.post('/propertyfinder/disconnect');
      toast.success('Account disconnected safely.');
      setApiKeyInput('');
      setApiSecretInput('');
      fetchSettings();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to disconnect account.');
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    toast.success('Webhook callback URL copied to clipboard!');
  };

  return (
    <div className="property-finder-page" style={{ padding: '24px', maxWidth: '1200px', margin: '0 auto' }}>
      <PfImportOverlay run={pfRun} elapsed={pfElapsed} />
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ background: '#0284c7', color: 'white', padding: '10px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Building size={24} />
            </div>
            <div>
              <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0, color: '#0f172a' }}>
                Property Finder Integration
              </h1>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
                Multi-tenant bidirectional property synchronization & lead ingestion for Egypt (EG)
              </p>
            </div>
          </div>
        </div>

        {/* Status Badges */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Active / Inactive Badge (Persisted Server State Only) */}
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '6px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 600,
            background: settings.is_enabled ? '#eff6ff' : '#f8fafc',
            color: settings.is_enabled ? '#1d4ed8' : '#64748b',
            border: `1px solid ${settings.is_enabled ? '#bfdbfe' : '#cbd5e1'}`
          }}>
            {settings.is_enabled ? <Activity size={14} color="#2563eb" /> : <Power size={14} color="#64748b" />}
            {settings.is_enabled ? 'Active' : 'Inactive'}
          </span>

          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '6px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 600,
            background: settings.is_connected ? '#ecfdf5' : '#fef2f2',
            color: settings.is_connected ? '#059669' : '#dc2626',
            border: `1px solid ${settings.is_connected ? '#a7f3d0' : '#fecaca'}`
          }}>
            {settings.is_connected ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
            {settings.is_connected ? 'Connected' : 'Not Connected'}
          </span>

          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '6px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 600,
            background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1'
          }}>
            <Globe size={14} />
            {settings.environment === 'production' ? 'Production' : 'Sandbox'} · EG
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', marginBottom: '24px' }}>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          style={{
            padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer',
            fontSize: '14px', fontWeight: 600, borderBottom: activeTab === 'settings' ? '2px solid #0284c7' : '2px solid transparent',
            color: activeTab === 'settings' ? '#0284c7' : '#64748b'
          }}
        >
          Integration Settings
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('logs'); fetchLogs(); }}
          style={{
            padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer',
            fontSize: '14px', fontWeight: 600, borderBottom: activeTab === 'logs' ? '2px solid #0284c7' : '2px solid transparent',
            color: activeTab === 'logs' ? '#0284c7' : '#64748b'
          }}
        >
          Activity & Audit Logs
        </button>
      </div>

      {activeTab === 'settings' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))', gap: '24px' }}>
          {/* Card 1: Connection & Credentials */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: '8px', color: '#1e293b' }}>
              <Key size={18} color="#0284c7" /> API Credentials & Gateway
            </h3>

            <form onSubmit={handleSave}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Target Environment
                </label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
                >
                  <option value="sandbox">Sandbox (Testing / Pre-Production)</option>
                  <option value="production">Production (Official Live Egypt Portal)</option>
                </select>
                <small style={{ color: '#64748b', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  Use Sandbox for verifying OAuth token handshake and property schema mapping.
                </small>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  API Key
                </label>
                <input
                  type="text"
                  placeholder="Enter Property Finder API Key"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px', fontFamily: 'monospace' }}
                />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  API Secret
                </label>
                <input
                  type="password"
                  placeholder={settings.has_credentials ? '•••••••••••••••• (Leave blank to keep existing)' : 'Enter Property Finder API Secret'}
                  value={apiSecretInput}
                  onChange={(e) => setApiSecretInput(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px', fontFamily: 'monospace' }}
                />
                <small style={{ color: '#059669', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  🔒 Encrypted at rest using AES-256-GCM. Never returned in browser responses.
                </small>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    padding: '10px 20px', borderRadius: '8px', border: 'none', background: '#0284c7',
                    color: 'white', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <ShieldCheck size={16} /> {saving ? 'Saving...' : 'Save Credentials'}
                </button>

                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing || !settings.has_credentials}
                  style={{
                    padding: '10px 18px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc',
                    color: '#1e293b', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <RefreshCw size={16} className={testing ? 'animate-spin' : ''} /> {testing ? 'Testing...' : 'Test Connection'}
                </button>

                {settings.is_connected && (
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    style={{
                      padding: '10px 18px', borderRadius: '8px', border: '1px solid #fee2e2', background: '#fef2f2',
                      color: '#dc2626', fontWeight: 600, fontSize: '13px', cursor: 'pointer', marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px'
                    }}
                  >
                    <Trash2 size={16} /> Disconnect
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Card 2: Synchronization Preferences */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#1e293b' }}>
                <RefreshCw size={18} color="#0284c7" /> Synchronization Controls
              </h3>
              <span style={{
                fontSize: '11px', fontWeight: 600, padding: '4px 8px', borderRadius: '6px',
                background: settings.is_enabled ? '#eff6ff' : '#f1f5f9',
                color: settings.is_enabled ? '#2563eb' : '#64748b',
                border: `1px solid ${settings.is_enabled ? '#bfdbfe' : '#e2e8f0'}`
              }}>
                Saved State: {settings.is_enabled ? 'Active' : 'Inactive'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div>
                  <strong style={{ fontSize: '13px', color: '#1e293b', display: 'block' }}>Integration Enabled</strong>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>Activate communication with Property Finder</span>
                </div>
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div>
                  <strong style={{ fontSize: '13px', color: '#1e293b', display: 'block' }}>Listing Synchronization</strong>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>Allow importing and publishing property listings</span>
                </div>
                <input
                  type="checkbox"
                  checked={listingSync}
                  onChange={(e) => setListingSync(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div>
                  <strong style={{ fontSize: '13px', color: '#1e293b', display: 'block' }}>Lead Ingestion</strong>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>Capture incoming client inquiries into CRM pipeline</span>
                </div>
                <input
                  type="checkbox"
                  checked={leadSync}
                  onChange={(e) => setLeadSync(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
              </div>
            </div>

            {/* Dedicated Save Button for Sync & Enablement Settings */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleSaveSyncSettings}
                disabled={savingSync}
                style={{
                  padding: '10px 20px', borderRadius: '8px', border: 'none', background: '#0284c7',
                  color: 'white', fontWeight: 600, fontSize: '13px', cursor: savingSync ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <CheckCircle2 size={16} /> {savingSync ? 'Saving Settings...' : 'Save Integration Settings'}
              </button>

              {hasUnsavedSyncSettings && (
                <span style={{
                  fontSize: '12px', color: '#b45309', background: '#fffbeb',
                  border: '1px solid #fef3c7', padding: '6px 10px', borderRadius: '6px',
                  display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500
                }}>
                  <AlertTriangle size={14} /> Unsaved settings changes (click Save to apply)
                </span>
              )}
            </div>

            {/* Quick Actions / Manual Operations */}
            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '16px' }}>
              <h4 style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>
                Manual Operations
              </h4>

              {/* Informative banners when actions are disabled */}
              {!settings.is_enabled ? (
                <div style={{
                  padding: '10px 14px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a',
                  color: '#92400e', fontSize: '12px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px'
                }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>
                    Integration is currently <strong>Inactive</strong>. Turn on <strong>Integration Enabled</strong> above and click <strong>Save Integration Settings</strong> before running manual operations.
                  </span>
                </div>
              ) : !settings.is_connected ? (
                <div style={{
                  padding: '10px 14px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0',
                  color: '#475569', fontSize: '12px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px'
                }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>
                    Connection not verified. Click <strong>Test Connection</strong> to verify your credentials with Property Finder before syncing.
                  </span>
                </div>
              ) : null}

              <p style={{fontSize:13,color:"#1d4ed8",fontWeight:700}}>تم إلغاء حد مساحة الصور المؤقت. / Temporary photo storage quota removed.</p>
              <div role="status" style={{padding:12,marginBottom:12,background:'#eff6ff',borderRadius:8}}>
                <button type="button" style={{padding:"10px 18px",borderRadius:8,border:"none",background:copyingPhotos?"#94a3b8":"#2563eb",color:"white",fontWeight:600,cursor:copyingPhotos?"not-allowed":"pointer",maxWidth:"100%"}} disabled={copyingPhotos} onClick={continueStoredPhotos}>استكمال الصور فقط / Continue photos only</button>
                {copyingPhotos&&<button type="button" style={{padding:"8px 12px",marginTop:8,borderRadius:8,border:"1px solid #cbd5e1",background:"white",color:"#334155"}} onClick={()=>{photoStop.current=true}}>إيقاف بعد الدفعة الحالية / Stop</button>}
                {photoProgress&&<p>{photoProgress.done?'اكتمل المرور على الإعلانات / Listing scan complete':'جاري الحفظ / Saving'}: {photoProgress.saved||0} صور جديدة / new photos. {photoProgress.issues||0} أخطاء / errors. {photoProgress.pending||0} صور لم تُحفظ بسبب الحدود / photos not copied due to limits. {photoProgress.error||''}</p>}
                <small>الحفظ على دفعات متتابعة؛ الصور المحفوظة لا تتكرر. صور تتجاوز 20 للوحدة تبقى معلقة. يمكن الإيقاف والرجوع للاستكمال. / Sequential batches, stored photos deduplicated; max20 per unit. Stop and resume available.</small>
              </div>
              <p style={{fontSize:12,color:'#475569'}}>حفظ صور Property Finder: نسخ خاصة داخل قاعدة البيانات، بحد 20 صورة للوحدة و5 MiB للصورة وبدون حد المساحة المؤقت للمؤسسة. لا تشملها روابط معرض العميل. / Private stored photos, not customer gallery links. Limits apply; failures are reported, not hidden.</p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleImportListings}
                  disabled={importing || syncingLeads || !settings.is_enabled || !settings.is_connected}
                  title={!settings.is_enabled ? 'Enable integration and save settings first' : (!settings.is_connected ? 'Verify connection first' : 'Import Listings from PF')}
                  style={{
                    padding: '10px 18px', borderRadius: '8px', border: 'none',
                    background: (!settings.is_enabled || !settings.is_connected) ? '#94a3b8' : '#059669',
                    color: 'white', fontWeight: 600, fontSize: '13px',
                    cursor: (!settings.is_enabled || !settings.is_connected || importing || syncingLeads) ? 'not-allowed' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px',
                    opacity: (!settings.is_enabled || !settings.is_connected) ? 0.7 : 1
                  }}
                >
                  <DownloadCloud size={16} /> {importing ? 'Importing Listings...' : 'Import Listings from PF'}
                </button>

                <button
                  type="button"
                  onClick={handleSyncLeads}
                  disabled={importing || syncingLeads || !settings.is_enabled || !settings.is_connected}
                  title={!settings.is_enabled ? 'Enable integration and save settings first' : (!settings.is_connected ? 'Verify connection first' : 'Sync Leads from PF (imports all properties first)')}
                  style={{
                    padding: '10px 18px', borderRadius: '8px', border: 'none',
                    background: (!settings.is_enabled || !settings.is_connected) ? '#94a3b8' : '#0284c7',
                    color: 'white', fontWeight: 600, fontSize: '13px',
                    cursor: (!settings.is_enabled || !settings.is_connected || importing || syncingLeads) ? 'not-allowed' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px',
                    opacity: (!settings.is_enabled || !settings.is_connected) ? 0.7 : 1
                  }}
                >
                  <DownloadCloud size={16} /> {syncingLeads ? 'Syncing Leads...' : 'Sync Leads from PF'}
                </button>
              </div>

              <p style={{ fontSize: 12, color: '#475569', margin: '10px 0 0' }}>
                مزامنة الليدز بتبدأ باستيراد/تحديث كل العقارات الأول، وبعدها تجيب الليدز والديلز وتربطهم بالعقارات. / Lead sync imports or refreshes every property first, then pulls leads and deals and links them to their units.
              </p>

              {pfResult && (
                <div
                  role="status"
                  style={{
                    marginTop: '14px', padding: '12px 14px', borderRadius: '10px',
                    background: pfResult.ok ? '#ecfdf5' : '#fef2f2',
                    border: `1px solid ${pfResult.ok ? '#a7f3d0' : '#fecaca'}`
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '13px', color: pfResult.ok ? '#065f46' : '#991b1b' }}>
                      {pfResult.ok ? '✓ ' : '✕ '}{pfResult.title}
                    </strong>
                    <button
                      type="button"
                      onClick={() => setPfResult(null)}
                      style={{ border: 'none', background: 'transparent', color: '#475569', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      إخفاء / Hide
                    </button>
                  </div>
                  <ul style={{ margin: '8px 0 0', paddingInlineStart: '18px', fontSize: '12.5px', color: '#334155', lineHeight: 1.8 }}>
                    {pfResult.lines.filter(Boolean).map((line, idx) => <li key={idx}>{line}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Webhook Endpoint & Real-Time Ingestion */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', gridColumn: '1 / -1' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0', display: 'flex', alignItems: 'center', gap: '8px', color: '#1e293b' }}>
              <ShieldCheck size={18} color="#059669" /> Inbound Webhook Listener (Real-Time Leads & Status)
            </h3>
            <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '16px' }}>
              Configure this webhook callback URL in your Property Finder Partner / PF Expert dashboard to receive immediate lead notifications and listing status updates.
            </p>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
              <code style={{ fontSize: '13px', color: '#0f172a', wordBreak: 'break-all', flex: 1, fontFamily: 'monospace' }}>
                {webhookUrl}
              </code>
              <button
                type="button"
                onClick={() => copyToClipboard(webhookUrl)}
                style={{
                  padding: '8px 14px', borderRadius: '6px', border: '1px solid #cbd5e1', background: 'white',
                  cursor: 'pointer', fontSize: '12px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap'
                }}
              >
                Copy URL
              </button>
            </div>
            <div style={{ display: 'flex', gap: '16px', marginTop: '12px', fontSize: '12px', color: '#64748b' }}>
              <span>🔐 Signature Validation: <strong>HMAC-SHA256 (Tashgheel implementation; provider scheme pending confirmation)</strong></span>
              <span>⚡ Delivery: <strong>Asynchronous Background Queue</strong></span>
              <span>🛡️ Protection: <strong>Replay & Duplicate Filtered</strong></span>
            </div>
          </div>
        </div>
      ) : (
        /* Logs Tab */
        <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: '#1e293b' }}>
              Integration Event Logs
            </h3>
            <button
              type="button"
              onClick={fetchLogs}
              disabled={loadingLogs}
              style={{
                padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc',
                cursor: 'pointer', fontSize: '12px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px'
              }}
            >
              <RefreshCw size={13} className={loadingLogs ? 'animate-spin' : ''} /> Refresh Logs
            </button>
          </div>

          {logs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8', fontSize: '14px' }}>
              No integration events logged yet. Actions will appear here in real-time.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                    <th style={{ padding: '10px' }}>Timestamp</th>
                    <th style={{ padding: '10px' }}>Event Type</th>
                    <th style={{ padding: '10px' }}>Severity</th>
                    <th style={{ padding: '10px' }}>Message</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px', color: '#64748b', whiteSpace: 'nowrap' }}>
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td style={{ padding: '10px', fontWeight: 600, color: '#1e293b' }}>
                        {log.event_type}
                      </td>
                      <td style={{ padding: '10px' }}>
                        <span style={{
                          padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 600,
                          background: log.severity === 'error' ? '#fee2e2' : log.severity === 'warn' ? '#fef3c7' : '#e0f2fe',
                          color: log.severity === 'error' ? '#dc2626' : log.severity === 'warn' ? '#d97706' : '#0284c7'
                        }}>
                          {log.severity.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '10px', color: '#334155' }}>
                        {log.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PropertyFinderSettings;
