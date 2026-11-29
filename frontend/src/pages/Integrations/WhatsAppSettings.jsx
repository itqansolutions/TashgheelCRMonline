import { useState, useEffect, useRef } from 'react';
import { useBranch } from '../../context/BranchContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import WhatsAppInboundOperations from '../../components/WhatsAppInboundOperations';
import { createSignupAttempt } from '../../utils/whatsappSignupSession';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import {
  MessageCircle, Save, Send, Eye, EyeOff, Globe, Phone,
  FileText, ToggleLeft, ToggleRight, CheckCircle, AlertCircle, Info, ShieldCheck,
  Star, RefreshCw, ExternalLink, Sparkles, Bot, Check, Plus, Trash2, Smartphone
} from 'lucide-react';
import IntegrationsSubNav from '../../components/Integrations/IntegrationsSubNav';

const WhatsAppSettings = () => {
  const { isRTL } = useLanguage();
  const navigate = useNavigate();
  const {currentBranch}=useBranch();
  const {user}=useAuth();
  const operationsContext=JSON.stringify([user?.id,user?.tenant_id,currentBranch?.id]);
  const [settings, setSettings] = useState({
    phone_number_id: '',
    waba_id: '',
    access_token: '',
    template_name: '',
    template_language_ar: 'ar',
    template_language_en: 'en_US',
    send_arabic: true,
    send_english: false,
    default_country_code: '20',
    is_active: false,
    has_access_token: false,
    token_preview: '',
    auto_greeting_enabled: false,
    auto_greeting_triggers: ['meta_lead'],
    auto_greeting_template: '',
    auto_greeting_language: 'ar',
    variable_mapping: [{ index: 1, type: 'customer_name', fallback: '' }]
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testLang, setTestLang] = useState('ar');
  const [testing, setTesting] = useState(false);
  const [discoveredNumbers, setDiscoveredNumbers] = useState([]);
  const [discovering, setDiscovering] = useState(false);
  const [discoveredTemplates, setDiscoveredTemplates] = useState([]);
  const [discoveringTemplates, setDiscoveringTemplates] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosticReport, setDiagnosticReport] = useState(null);

  // Multi-number WhatsApp accounts
  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [syncingAccounts, setSyncingAccounts] = useState(false);

  // WhatsApp Business Coexistence & Embedded Signup State
  const [metaAppId, setMetaAppId] = useState('');
  const [embeddedSignupConfigId, setEmbeddedSignupConfigId] = useState('');
  const [coexistenceEnabled, setCoexistenceEnabled] = useState(false);
  const [isConnectingCoexistence, setIsConnectingCoexistence] = useState(false);
  const signupAttempt = useRef(null);
  const [numberPreview,setNumberPreview]=useState(null);
  const previewResolver=useRef(null);
  const confirmNumber=preview=>new Promise(resolve=>{previewResolver.current=resolve;setNumberPreview(preview);});
  const settleNumberPreview=approved=>{const resolve=previewResolver.current;previewResolver.current=null;setNumberPreview(null);resolve?.(approved);};
  useEffect(()=>()=>{previewResolver.current?.(false);previewResolver.current=null;},[]);
  const [syncContactsOptIn, setSyncContactsOptIn] = useState(false);
  const [syncHistoryOptIn, setSyncHistoryOptIn] = useState(false);

  // -------------------------------------------------------------------
  // Load settings & accounts on mount
  // -------------------------------------------------------------------
  useEffect(() => {
    fetchSettings();
    fetchAccounts();
  }, []);

  // Dynamically load Meta Facebook JavaScript SDK when metaAppId is provided
  useEffect(() => {
    if (!metaAppId) return;

    if (!document.getElementById('facebook-jssdk')) {
      window.fbAsyncInit = function () {
        if (window.FB) {
          window.FB.init({
            appId: metaAppId,
            cookie: true,
            xfbml: true,
            version: 'v21.0'
          });
        }
      };
      const js = document.createElement('script');
      js.id = 'facebook-jssdk';
      js.src = 'https://connect.facebook.net/en_US/sdk.js';
      js.async = true;
      js.defer = true;
      document.body.appendChild(js);
    } else if (window.FB) {
      try {
        window.FB.init({
          appId: metaAppId,
          cookie: true,
          xfbml: true,
          version: 'v21.0'
        });
      } catch (err) {
        // SDK already initialized or harmless warning
      }
    }
  }, [metaAppId]);

  // Each SDK callback is tied to its own attempt object, not React state snapshots.
  useEffect(() => {
    const handleMessage = event => signupAttempt.current?.message?.(event);
    const cancelChangedContext = event => {
      if (event.key === null || ['token', 'branch_id'].includes(event.key)) {signupAttempt.current?.stop('context');settleNumberPreview(false);}
    };
    window.addEventListener('storage', cancelChangedContext);
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', cancelChangedContext);
      signupAttempt.current?.dispose();
      signupAttempt.current = null;
    };
  }, []);

  useEffect(()=>{settleNumberPreview(false);},[operationsContext]);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await api.get('/whatsapp/settings');
      if (res.data?.data) {
        const d = res.data.data;
        const vMap = Array.isArray(d.variable_mapping) && d.variable_mapping.length > 0
          ? d.variable_mapping
          : [{ index: 1, type: 'customer_name', fallback: '' }];
        setSettings(prev => ({
          ...prev,
          ...d,
          access_token: '',
          token_preview: d.token_preview || '',
          variable_mapping: vMap
        }));
        setMetaAppId(d.meta_app_id || '');
        setEmbeddedSignupConfigId(d.embedded_signup_config_id || '');
        setCoexistenceEnabled(Boolean(d.coexistence_feature_enabled));
      }
    } catch {
      toast.error('Failed to load WhatsApp settings');
    } finally {
      setLoading(false);
    }
  };

  const handleAddVariable = () => {
    setSettings(prev => {
      const current = Array.isArray(prev.variable_mapping) ? prev.variable_mapping : [];
      const nextIndex = current.length + 1;
      const defaultType = nextIndex === 2 ? 'product_name' : (nextIndex === 3 ? 'product_price' : (nextIndex === 4 ? 'employee_name' : 'custom_text'));
      return {
        ...prev,
        variable_mapping: [...current, { index: nextIndex, type: defaultType, fallback: '', custom_value: '' }]
      };
    });
  };

  const handleRemoveVariable = (idx) => {
    setSettings(prev => {
      const current = Array.isArray(prev.variable_mapping) ? prev.variable_mapping : [];
      const updated = current.filter((_, i) => i !== idx).map((v, i) => ({ ...v, index: i + 1 }));
      return { ...prev, variable_mapping: updated };
    });
  };

  const handleUpdateVariable = (idx, field, value) => {
    setSettings(prev => {
      const current = Array.isArray(prev.variable_mapping) ? [...prev.variable_mapping] : [];
      if (!current[idx]) return prev;
      current[idx] = { ...current[idx], [field]: value };
      return { ...prev, variable_mapping: current };
    });
  };

  const fetchAccounts = async () => {
    setLoadingAccounts(true);
    try {
      const res = await api.get('/whatsapp/accounts');
      setAccounts(res.data?.data || []);
    } catch {
      // ignore
    } finally {
      setLoadingAccounts(false);
    }
  };

  const handleSyncAccounts = async () => {
    setSyncingAccounts(true);
    try {
      const res = await api.post('/whatsapp/accounts/sync');
      toast.success(res.data?.message || (isRTL ? 'تمت مزامنة أرقام واتساب بنجاح من Meta' : 'WhatsApp numbers synced from Meta'));
      fetchAccounts();
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشلت مزامنة الأرقام من Meta' : 'Failed to sync numbers from Meta'));
    } finally {
      setSyncingAccounts(false);
    }
  };

  const handleSetDefaultAccount = async (id) => {
    try {
      await api.post(`/whatsapp/accounts/${id}/default`);
      toast.success((isRTL ? 'تم تعيين الرقم الافتراضي بنجاح' : 'Default number set'));
      fetchAccounts();
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل تغيير الرقم الافتراضي' : 'Failed to change the default number'));
    }
  };

  const handleToggleAccount = async (id) => {
    try {
      await api.patch(`/whatsapp/accounts/${id}/toggle`);
      toast.success((isRTL ? 'تم تحديث حالة تفعيل الرقم' : 'Number activation status updated'));
      fetchAccounts();
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل تحديث حالة الرقم' : 'Failed to update the number status'));
    }
  };

  // -------------------------------------------------------------------
  // Save settings
  // -------------------------------------------------------------------
  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post('/whatsapp/settings', settings);
      toast.success((isRTL ? '✅ تم حفظ إعدادات واتساب بنجاح!' : '✅ WhatsApp settings saved!'));
      const newPreview = res.data?.data?.token_preview || settings.token_preview;
      setSettings(prev => ({
        ...prev,
        access_token: '',
        has_access_token: true,
        token_preview: newPreview || prev.token_preview
      }));
      setShowTokenInput(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------------
  // Discover Phone Numbers from Meta using WABA ID
  // -------------------------------------------------------------------
  const handleDiscoverNumbers = async () => {
    if (!settings.phone_number_id) {
      toast.error((isRTL ? 'أدخل معرّف الحساب في خانة Phone Number ID أولاً للبحث عن الأرقام التابعة له' : 'Enter the account ID in the Phone Number ID field first to look up its numbers'));
      return;
    }
    setDiscovering(true);
    try {
      const res = await api.get(`/whatsapp/phone-numbers?waba_id=${encodeURIComponent(settings.phone_number_id.trim())}`);
      const numbers = res.data?.data || [];
      setDiscoveredNumbers(numbers);
      if (numbers.length > 0) {
        toast.success(res.data.message || (isRTL ? `تم العثور على ${numbers.length} رقم` : `Found ${numbers.length} number(s)`));
      } else {
        toast((isRTL ? 'لم يتم العثور على أرقام مسجلة لهذا المعرّف' : 'No numbers found for this ID'));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل جلب أرقام الهواتف من Meta' : 'Failed to fetch phone numbers from Meta'), { duration: 6000 });
    } finally {
      setDiscovering(false);
    }
  };

  // -------------------------------------------------------------------
  // Discover approved templates from Meta
  // -------------------------------------------------------------------
  const handleDiscoverTemplates = async () => {
    if (!settings.phone_number_id && !settings.waba_id) {
      toast.error((isRTL ? 'أدخل Phone Number ID أو WABA ID أولاً لجلب القوالب' : 'Enter the Phone Number ID or WABA ID first to fetch templates'));
      return;
    }
    setDiscoveringTemplates(true);
    try {
      const q = settings.waba_id ? `?waba_id=${encodeURIComponent(settings.waba_id.trim())}` : '';
      const res = await api.get(`/whatsapp/templates${q}`);
      const templates = res.data?.data || [];
      setDiscoveredTemplates(templates);
      if (res.data?.wabaId && !settings.waba_id) {
        setSettings(prev => ({ ...prev, waba_id: res.data.wabaId }));
      }
      if (templates.length > 0) {
        toast.success(res.data.message || (isRTL ? `تم العثور على ${templates.length} قالب` : `Found ${templates.length} template(s)`));
      } else {
        toast((isRTL ? 'لم يتم العثور على قوالب مسجلة لهذا الحساب' : 'No templates found for this account'));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل جلب القوالب من Meta' : 'Failed to fetch templates from Meta'), { duration: 7000 });
    } finally {
      setDiscoveringTemplates(false);
    }
  };

  // -------------------------------------------------------------------
  // Send test message
  // -------------------------------------------------------------------
  const handleTest = async () => {
    if (!testPhone) return toast.error('Enter a phone number for the test');
    setTesting(true);
    try {
      const res = await api.post('/whatsapp/test', {
        to_phone: testPhone,
        language: testLang,
        language_code: testLang === 'en' ? settings.template_language_en : settings.template_language_ar,
        template_name: settings.template_name
      });
      toast.success(res.data.message || 'Test message sent!');
      if (res.data?.data?.resolvedPhoneId && res.data.data.resolvedPhoneId !== settings.phone_number_id) {
        setSettings(prev => ({ ...prev, phone_number_id: res.data.data.resolvedPhoneId }));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Test failed', { duration: 8000 });
    } finally {
      setTesting(false);
    }
  };

  // -------------------------------------------------------------------
  // Deep diagnostic check with Meta
  // -------------------------------------------------------------------
  const handleDiagnose = async () => {
    setDiagnosing(true);
    setDiagnosticReport(null);
    try {
      const res = await api.get('/whatsapp/diagnose');
      setDiagnosticReport(res.data?.report || res.data);
      if (res.data?.status === 'success') {
        toast.success((isRTL ? 'الاتصال والتوكن ومعرّف الهاتف سليم 100%!' : 'Connection, token and phone ID are all valid!'));
      } else {
        toast.error((isRTL ? 'تم اكتشاف خطأ في الصلاحيات أو المعرّف — راجع التقرير بالأسفل' : 'A permissions or ID error was found. See the report below'));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل تشخيص الاتصال' : 'Connection diagnosis failed'));
    } finally {
      setDiagnosing(false);
    }
  };

  // -------------------------------------------------------------------
  // Connect WhatsApp Business Coexistence (Mobile App + Cloud API)
  // -------------------------------------------------------------------
  const handleConnectCoexistence = async () => {
    if (!coexistenceEnabled) {
      toast.error((isRTL ? 'ميزة Coexistence معطلة حالياً (Feature Flag: ENABLE_WHATSAPP_COEXISTENCE=false). قم بتفعيلها في متغيرات البيئة بـ Staging.' : 'Coexistence is currently disabled (Feature Flag: ENABLE_WHATSAPP_COEXISTENCE=false). Enable it in the environment variables.'), { duration: 6000 });
      return;
    }
    if (!metaAppId) {
      toast.error((isRTL ? 'معرّف تطبيق Meta (META_APP_ID) غير مضبوط في متغيرات بيئة السيرفر.' : 'The Meta app ID (META_APP_ID) is not set in the server environment.'), { duration: 6000 });
      return;
    }
    if (!embeddedSignupConfigId) {
      toast.error((isRTL ? 'معرّف الإعداد (META_EMBEDDED_SIGNUP_CONFIG_ID) غير مضبوط في متغيرات بيئة السيرفر.' : 'The config ID (META_EMBEDDED_SIGNUP_CONFIG_ID) is not set in the server environment.'), { duration: 6000 });
      return;
    }
    if (!window.FB) {
      toast.error((isRTL ? 'جاري تحميل Meta Facebook SDK، يرجى المحاولة بعد قليل أو التأكد من عدم حجب نطاق Meta في المتصفح.' : 'The Meta Facebook SDK is loading. Try again shortly and make sure your browser is not blocking Meta domains.'), { duration: 6000 });
      return;
    }

    if(syncContactsOptIn || syncHistoryOptIn){toast.error((isRTL ? 'مزامنة السجل وجهات الاتصال غير متاحة في مسار الربط الآمن الحالي. ألغِ الاختيار للمتابعة.' : 'History and contacts sync is not available in the current secure linking flow. Clear the option to continue.'));return;}
    // A ref locks synchronously, including before React commits a re-render.
    if (signupAttempt.current) return;
    const startingToken = localStorage.getItem('token');
    const startingBranch = localStorage.getItem('branch_id');
    const assertRequestContext = () => Boolean(startingToken) && localStorage.getItem('token') === startingToken && localStorage.getItem('branch_id') === startingBranch;
    const starting = { dispose() {}, stop() { signupAttempt.current=null;setIsConnectingCoexistence(false); } };
    signupAttempt.current=starting;
    setIsConnectingCoexistence(true);
    // Session key scoped to authenticated JWT subject/tenant and branch, not raw token.
    let subject;
    try{const claims=JSON.parse(atob(startingToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));subject=String(claims.user?.tenant_id)+':'+String(claims.user?.id);}catch{subject='unparsed';}
    const pendingKey='whatsapp_pending_attempt:'+subject+':'+String(startingBranch);
    const pendingId=sessionStorage.getItem(pendingKey);
    if(pendingId){
      completeCoexistenceOnboarding(null,starting,{},assertRequestContext,pendingId,pendingKey);
      return;
    }
    let serverAttempt;
    try {
      const result=await api.post('/whatsapp/coexistence/verified/attempts', {app_id:metaAppId,config_id:embeddedSignupConfigId}, {assertRequestContext});
      if(signupAttempt.current!==starting)return;
      serverAttempt=result.data?.data?.attemptId;
      if(!serverAttempt)throw Error('Missing server attempt');
      sessionStorage.setItem(pendingKey,serverAttempt);
    } catch {
      if(signupAttempt.current===starting){signupAttempt.current=null;setIsConnectingCoexistence(false);toast.error((isRTL ? 'تعذر بدء ربط آمن. أعد تسجيل الدخول وحاول مرة أخرى.' : 'Could not start a secure link. Sign in again and retry.'));}
      return;
    }
    const attempt = createSignupAttempt({
      selfWindow: window,
      onReady: payload => completeCoexistenceOnboarding(payload, attempt, {
        sync_contacts: syncContactsOptIn,
        sync_history: syncHistoryOptIn
      }, assertRequestContext, serverAttempt,pendingKey),
      onStop: reason => {
        if (signupAttempt.current !== attempt) return;
        api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/cancel',{}, {assertRequestContext}).then(()=>sessionStorage.removeItem(pendingKey)).catch(()=>{});
        signupAttempt.current = null;
        setIsConnectingCoexistence(false);
        if (reason === 'cancel') toast((isRTL ? 'تم إلغاء نافذة ربط Meta من قبل المستخدم' : 'The Meta linking window was closed by the user'));
        else toast.error((isRTL ? 'لم تكتمل بيانات ربط Meta بشكل آمن. أغلق نوافذ الربط القديمة ثم أعد المحاولة.' : 'Meta linking data did not complete securely. Close any old linking windows and try again.'));
      }
    });
    signupAttempt.current = attempt;
    setIsConnectingCoexistence(true);
    try {
      window.FB.login(response => {
        if (signupAttempt.current === attempt) attempt.login(response);
      }, {
        config_id: embeddedSignupConfigId,
        response_type: 'code',
        override_default_response_type: true,
        // Meta serves Embedded Signup v4 when no version is requested (v2/v3 were
        // deprecated on 2026-10-15 and versionless requests are served as v4).
        // On v4 the WhatsApp Business app onboarding flow is enabled via
        // featureType; the legacy session-info version field was a v2-era input
        // and session info is now returned for all flows.
        // Ref: developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/versions
        extras: {
          setup: {},
          featureType: 'whatsapp_business_app_onboarding'
        }
      });
    } catch (err) {
      attempt.stop('sdk');
    }
  };

  const completeCoexistenceOnboarding = async (payload, attempt, syncOptions, assertRequestContext, serverAttempt,pendingKey) => {
    try {
      toast.loading((isRTL ? 'جاري التحقق من الحساب وتسجيل Coexistence...' : 'Verifying the account and registering Coexistence...'), { id: 'coex-onboard' });
      let res = payload ? await api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/complete', payload, { assertRequestContext }) : await api.get('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt),{assertRequestContext});
      if (signupAttempt.current !== attempt) return;
      for(let check=0;res.data?.data?.status==='processing' && check<10;check++){
        await new Promise(resolve=>setTimeout(resolve,1000));
        if(signupAttempt.current!==attempt || !assertRequestContext())return;
        res=await api.get('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt),{assertRequestContext});
      }
      if(res.data?.data?.status==='confirmation_required'){
        const preview=res.data.data;
        if(!preview.displayPhoneNumber || (payload && preview.phoneId!==payload.phone_number_id))throw Error((isRTL ? 'بيانات معاينة الرقم غير مكتملة.' : 'Number preview data is incomplete.'));
        if(!(await confirmNumber(preview))){await api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/cancel',{}, {assertRequestContext});sessionStorage.removeItem(pendingKey);return;}
        if(signupAttempt.current!==attempt||!assertRequestContext())throw Error((isRTL ? 'سياق الربط تغير. أعد المحاولة.' : 'The linking context changed. Try again.'));
        res=await api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/confirm',{phone_number_id:preview.phoneId},{assertRequestContext});
        if(signupAttempt.current!==attempt)return;
      }
      if(res.data?.data?.status==='open'){await api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/cancel',{}, {assertRequestContext});sessionStorage.removeItem(pendingKey);throw Error((isRTL ? 'أعد الضغط لبدء تفويض جديد.' : 'Click again to start a new authorization.'));}
      if(res.data?.data?.status==='reserved'){res=await api.post('/whatsapp/coexistence/verified/attempts/'+encodeURIComponent(serverAttempt)+'/resume',{}, {assertRequestContext});}
      if(['expired','failed','cancelled'].includes(res.data?.data?.status)){sessionStorage.removeItem(pendingKey);throw Error((isRTL ? 'انتهت محاولة الربط. اضغط الربط لبدء محاولة جديدة.' : 'The linking attempt expired. Click Connect to start a new one.'));}
      if(res.data?.data?.status!=='linked')throw Error((isRTL ? 'الربط قيد التحقق ولم يتم تفعيله بعد.' : 'Linking is being verified and is not active yet.'));
      sessionStorage.removeItem(pendingKey);
      toast.success(res.data?.message || (isRTL ? 'تم ربط رقم WhatsApp Business بنجاح في وضع Coexistence!' : 'WhatsApp Business number linked in Coexistence mode!'), { id: 'coex-onboard' });
      fetchAccounts();
      fetchSettings();
    } catch (err) {
      if (signupAttempt.current !== attempt) return;
      if(err.response?.data?.code==='ONBOARDING_CONTEXT_REJECTED')sessionStorage.removeItem(pendingKey);
      toast.error(err.response?.data?.message || err.message || (isRTL ? 'تعذر إكمال الربط الآن. اضغط الربط مجدداً لاستكمال المحاولة المحفوظة. فشل إتمام ربط Coexistence مع Meta' : 'Could not complete linking now. Click Connect again to resume the saved attempt. Coexistence linking with Meta failed'), { id: 'coex-onboard', duration: 8000 });
    } finally {
      if (signupAttempt.current === attempt) {
        attempt.dispose();
        signupAttempt.current = null;
        setIsConnectingCoexistence(false);
      }
      toast.dismiss('coex-onboard');
    }
  };

  const handleChange = (field, value) => {
    setSettings(prev => ({ ...prev, [field]: value }));
  };

  const handleToggleTrigger = (trigger) => {
    setSettings(prev => {
      const current = Array.isArray(prev.auto_greeting_triggers) ? prev.auto_greeting_triggers : [];
      const updated = current.includes(trigger)
        ? current.filter(t => t !== trigger)
        : [...current, trigger];
      return { ...prev, auto_greeting_triggers: updated };
    });
  };

  if (loading) {
    return (
      <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <MessageCircle size={32} style={{ marginBottom: 8, opacity: 0.5 }} />
        <p>Loading WhatsApp settings…</p>
      </div>
    );
  }

  // -------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------
  return (
    <div className="whatsapp-settings-page" style={{ padding: '24px', maxWidth: 800 }}>
      <style>{`.whatsapp-settings-page,.whatsapp-settings-page *{box-sizing:border-box}.whatsapp-settings-page{width:100%;min-width:0}.whatsapp-settings-page input,.whatsapp-settings-page select{max-width:100%}@media(max-width:600px){.whatsapp-settings-page{padding:16px!important}.whatsapp-settings-page [style*="grid-template-columns"]{grid-template-columns:minmax(0,1fr)!important}.whatsapp-settings-page [style*="min-width: 220px"]{min-width:0!important}.whatsapp-settings-page [style*="display: flex"]{flex-wrap:wrap}.whatsapp-settings-page *{min-width:0!important;overflow-wrap:anywhere}.whatsapp-settings-page .whatsapp-variable-row{max-width:100%;width:100%}.whatsapp-settings-page .whatsapp-variable-row input,.whatsapp-settings-page .whatsapp-variable-row select{width:100%;flex-basis:100%!important}.whatsapp-settings-page button{max-width:100%}.whatsapp-settings-page table{table-layout:fixed;width:100%}}`}</style>
      <IntegrationsSubNav />
      {numberPreview && <div role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={event=>{if(event.key==='Escape')settleNumberPreview(false);if(event.key==='Tab'){event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll('button')];buttons[(buttons.indexOf(document.activeElement)+1)%buttons.length]?.focus();}}} aria-label={isRTL ? "تأكيد ربط رقم واتساب" : "Confirm WhatsApp number linking"} style={{position:'fixed',inset:0,zIndex:10000,background:'rgba(0,0,0,.45)',display:'grid',placeItems:'center',padding:16}}><div dir="rtl" style={{background:'white',borderRadius:12,padding:20,width:'min(100%,420px)',maxHeight:'85vh',overflowY:'auto'}}><h2 style={{fontSize:20}}>{isRTL ? 'تأكيد ربط رقم واتساب' : 'Confirm WhatsApp number linking'}</h2><p>{isRTL ? 'راجع الرقم قبل ربطه بالشركة والفرع الحاليين.' : 'Review the number before linking it to the current company and branch.'}</p><p dir="ltr" style={{fontSize:22,fontWeight:700,overflowWrap:'anywhere'}}>{numberPreview.displayPhoneNumber}</p><p>{numberPreview.verifiedName}</p><p>{isRTL ? 'لن يتم الربط إذا اخترت إلغاء.' : 'Nothing will be linked if you cancel.'}</p><div style={{display:'flex',gap:12}}><button type="button" style={{minHeight:44,padding:'10px 14px'}} onClick={()=>settleNumberPreview(true)}>{isRTL ? 'تأكيد ربط الرقم' : 'Confirm linking'}</button><button type="button" autoFocus style={{minHeight:44,padding:'10px 14px'}} onClick={()=>settleNumberPreview(false)}>{isRTL ? 'إلغاء الربط' : 'Cancel linking'}</button></div></div></div>}


      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12,
          background: 'linear-gradient(135deg, #25D366, #128C7E)',
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <MessageCircle size={22} color="#fff" />
        </div>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>WhatsApp Integration</h2>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            {isRTL ? 'ربط أرقام واتساب لكل شركة. تشغيل البوت مؤجل في هذا الإصدار.' : 'Link WhatsApp numbers for each company. Running the bot is postponed in this release.'}
          </p>
        </div>
        {/* Active badge */}
        <div style={{ marginLeft: 'auto' }}>
          {settings.is_active ? (
            <span style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: '#dcfce7', color: '#16a34a',
              padding: '4px 12px', borderRadius: 20, fontSize: 13, fontWeight: 600
            }}>
              <CheckCircle size={14} /> Active
            </span>
          ) : (
            <span style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: '#f3f4f6', color: '#6b7280',
              padding: '4px 12px', borderRadius: 20, fontSize: 13, fontWeight: 600
            }}>
              <AlertCircle size={14} /> Inactive
            </span>
          )}
        </div>
      </div>

      {/* How it works banner */}
      <div style={{
        background: '#eff6ff', border: '1px solid #bfdbfe',
        borderRadius: 10, padding: '14px 18px', marginBottom: 28,
        display: 'flex', gap: 12, alignItems: 'flex-start'
      }}>
        <Info size={18} color="#2563eb" style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: 13, color: '#1e40af', lineHeight: 1.6 }}>
          {isRTL ? 'البوت ومزامنة جهات الاتصال والسجل القديم مؤجلة، ولا تبدأ بمجرد ربط الرقم.' : 'The bot, contacts sync and old history sync are postponed and do not start just by linking the number.'}
        </div>
      </div>

      {/* ── Connected WhatsApp Numbers (Multi-Number Management) ── */}
      <div style={{
        background: '#fff', border: '1px solid var(--border)',
        borderRadius: 12, padding: 24, marginBottom: 24,
        boxShadow: '0 2px 10px rgba(0,0,0,0.02)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Phone size={18} color="#25D366" /> Connected WhatsApp Numbers ({accounts.length})
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              Manage multiple WhatsApp Business phone numbers for your organization and team inbox
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={handleSyncAccounts}
              disabled={syncingAccounts || coexistenceEnabled}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
                background: '#f0fdf4', color: '#16a34a', border: '1px solid #86efac',
                borderRadius: 8, fontWeight: 700, fontSize: 12, cursor: syncingAccounts ? 'not-allowed' : 'pointer'
              }}
            >
              <RefreshCw size={14} className={syncingAccounts ? 'animate-spin' : ''} />
              {coexistenceEnabled ? (isRTL ? 'استخدم الربط المؤكد أدناه' : 'Use the confirmed linking below') : syncingAccounts ? 'Syncing...' : 'Sync Numbers from Meta'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/whatsapp-chat')}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                background: 'linear-gradient(135deg, #25D366, #128C7E)', color: 'white', border: 'none',
                borderRadius: 8, fontWeight: 700, fontSize: 12, cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(37,211,102,0.3)'
              }}
            >
              <MessageCircle size={14} /> Open WhatsApp Chat
            </button>
          </div>
        </div>

        {loadingAccounts ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: 13 }}>
            Loading connected numbers...
          </div>
        ) : accounts.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', background: '#f8fafc', borderRadius: 8, border: '1px dashed #cbd5e1' }}>
            <p style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600, color: '#475569' }}>No WhatsApp numbers synced yet</p>
            <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>
              {isRTL ? 'لإضافة رقم جديد، استخدم Connect WhatsApp Business ثم راجع الرقم وأكد ربطه.' : 'To add a new number, use Connect WhatsApp Business, then review the number and confirm linking.'}
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: '10px 14px', fontWeight: 700, color: '#475569' }}>Phone Number</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700, color: '#475569' }}>Verified Name</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700, color: '#475569' }}>Phone Number ID</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700, color: '#475569' }}>Status</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700, color: '#475569', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map(acc => (
                  <tr key={acc.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 14px', fontWeight: 700, color: '#0f172a' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>{acc.display_phone_number || acc.phone_number_id}</span>
                        {acc.is_default && (
                          <span style={{
                            background: '#dbeafe', color: '#1d4ed8', fontSize: 11,
                            padding: '1px 7px', borderRadius: 12, fontWeight: 700
                          }}>
                            ★ Primary Default
                          </span>
                        )}
                        {acc.connection_type === 'coexistence' ? (
                          <span style={{
                            background: '#dcfce7', color: '#15803d', fontSize: 11,
                            padding: '1px 7px', borderRadius: 12, fontWeight: 700,
                            display: 'inline-flex', alignItems: 'center', gap: 3
                          }}>
                            📱 Coexistence
                          </span>
                        ) : (
                          <span style={{
                            background: '#f1f5f9', color: '#475569', fontSize: 11,
                            padding: '1px 7px', borderRadius: 12, fontWeight: 600,
                            display: 'inline-flex', alignItems: 'center', gap: 3
                          }}>
                            ☁️ Cloud API
                          </span>
                        )}
                        {acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected' && (
                          <span style={{
                            background: '#fef2f2', color: '#b91c1c', fontSize: 11,
                            padding: '1px 7px', borderRadius: 12, fontWeight: 700
                          }}>
                            {isRTL ? '⛔ الربط مفصول' : '⛔ Link disconnected'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: '12px 14px', color: '#475569' }}>
                      {acc.verified_name || '—'}
                    </td>
                    <td style={{ padding: '12px 14px', color: '#64748b', fontFamily: 'monospace', fontSize: 12 }}>
                      {acc.phone_number_id}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <span style={{
                        padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                        background: (acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected') ? '#fef2f2' : (acc.is_active ? '#ecfdf5' : '#fef2f2'),
                        color: (acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected') ? '#b91c1c' : (acc.is_active ? '#15803d' : '#b91c1c')
                      }}>
                        {acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected'
                          ? (isRTL ? 'الربط مفصول (Disconnected)' : 'Disconnected')
                          : (acc.is_active ? 'Active' : 'Disabled')}
                      </span>
                    </td>
                    <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        {!acc.is_default && (
                          <button
                            type="button"
                            disabled={acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected'}
                            title={acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected' ? (isRTL ? 'أعد ربط الرقم من تطبيق WhatsApp أولاً' : 'Relink the number from the WhatsApp app first') : ''}
                            onClick={() => handleSetDefaultAccount(acc.id)}
                            style={{
                              background: '#f1f5f9', border: '1px solid #cbd5e1', color: '#334155',
                              padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                              cursor: (acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected') ? 'not-allowed' : 'pointer',
                              opacity: (acc.connection_type === 'coexistence' && acc.coexistence_status === 'disconnected') ? 0.5 : 1
                            }}
                          >
                            Set as Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleAccount(acc.id)}
                          style={{
                            background: acc.is_active ? '#fff1f2' : '#f0fdf4',
                            border: `1px solid ${acc.is_active ? '#fecdd3' : '#bbf7d0'}`,
                            color: acc.is_active ? '#e11d48' : '#16a34a',
                            padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: 'pointer'
                          }}
                        >
                          {acc.is_active ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {coexistenceEnabled&&accounts.filter(a=>a.connection_type==='coexistence').map(a=><WhatsAppInboundOperations key={a.id} accountId={a.id} accountLabel={a.display_phone_number||a.phone_number_id} requestContext={operationsContext}/>)}
          </div>
        )}
      </div>

      {/* ── Choose Connection Method (Dual Options) ── */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            {isRTL ? 'طريقة ربط واتساب (WhatsApp Connection Method)' : 'WhatsApp Connection Method'}
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            {isRTL ? 'اختر الطريقة المناسبة لعملك: الاحتفاظ بتطبيق WhatsApp Business على الموبايل (Coexistence) أو الربط السحابي المباشر (Cloud API).' : 'Choose the method that fits your business: keep the WhatsApp Business app on your phone (Coexistence) or connect directly through the cloud (Cloud API).'}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
          {/* Card 1: Coexistence (Mobile App + CRM) */}
          <div style={{
            background: '#fff',
            border: '2px solid #25D366',
            borderRadius: 12,
            padding: 20,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative',
            boxShadow: '0 4px 12px rgba(37,211,102,0.08)'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 10,
                  background: 'linear-gradient(135deg, #25D366, #128C7E)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <Smartphone size={22} color="#fff" />
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                    {isRTL ? 'ربط واتساب بيزنس بالموبايل (Coexistence)' : 'Link WhatsApp Business on your phone (Coexistence)'}
                  </h4>
                  <span style={{ fontSize: 12, color: '#64748b' }}>WhatsApp Business Mobile App + Cloud API</span>
                </div>
                </div>
                <div style={{
                  background: '#ecfdf5', color: '#15803d',
                  padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                  display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap'
                }}>
                  <Sparkles size={12} /> {isRTL ? 'ميزة جديدة (Hybrid)' : 'New feature (Hybrid)'}
                </div>
              </div>

              <p style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, margin: '0 0 14px' }}>
                {isRTL ? 'احتفظ باستخدام تطبيق WhatsApp Business على هاتفك للمحادثات اليدوية، واربطه بالـ CRM في نفس الوقت لمزامنة الرسائل والرسائل الترحيبية التلقائية.' : 'Keep using the WhatsApp Business app on your phone for manual chats and link it to the CRM at the same time to sync messages and send automatic welcome messages.'}
              </p>

              <div style={{
                background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8,
                padding: '10px 12px', marginBottom: 16, fontSize: 12, color: '#475569'
              }}>
                <div style={{ fontWeight: 600, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Info size={14} color="#0284c7" /> {isRTL ? 'إعدادات الربط المحلية (ليست تحققًا من Meta):' : 'Local linking settings (not verified by Meta):'}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.5 }}>
                  <li>
                    Meta App ID: {metaAppId ? <span style={{ color: '#16a34a', fontWeight: 600 }}>{isRTL ? 'تم إدخاله (' : 'Entered ('}{metaAppId})</span> : <span style={{ color: '#dc2626', fontWeight: 600 }}>{isRTL ? 'غير مضبوط في البيئة' : 'Not set in the environment'}</span>}
                  </li>
                  <li>
                    Config ID: {embeddedSignupConfigId ? <span style={{ color: '#16a34a', fontWeight: 600 }}>{isRTL ? 'تم إدخاله' : 'Entered'}</span> : <span style={{ color: '#dc2626', fontWeight: 600 }}>{isRTL ? 'غير مضبوط في البيئة' : 'Not set in the environment'}</span>}
                  </li>
                  <li>
                    Feature Flag: {coexistenceEnabled ? <span style={{ color: '#16a34a', fontWeight: 600 }}>{isRTL ? 'مفعّل' : 'Enabled'}</span> : <span style={{ color: '#eab308', fontWeight: 600 }}>{isRTL ? 'معطّل افتراضياً لحماية الإنتاج' : 'Disabled by default to protect production'}</span>}
                  </li>
                </ul>
              </div>
            </div>

            <div style={{
              background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8,
              padding: '10px 12px', marginBottom: 12, fontSize: 12, color: '#475569'
            }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>{isRTL ? 'مزامنة جهات الاتصال والسجل القديم مؤجلة:' : 'Contacts and old history sync is postponed:'}</div>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  disabled
                  checked={syncContactsOptIn}
                  onChange={(e) => setSyncContactsOptIn(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>{isRTL ? 'مزامنة جهات الاتصال من تطبيق WhatsApp Business إلى الـ CRM.' : 'Syncing contacts from the WhatsApp Business app to the CRM.'}</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  disabled
                  checked={syncHistoryOptIn}
                  onChange={(e) => setSyncHistoryOptIn(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  {isRTL ? 'طلب استيراد سجل المحادثات القديمة. لا يصل أي سجل إلا إذا وافق صاحب الرقم على مشاركته من داخل تطبيق WhatsApp أثناء الربط. يمكن طلبه مرة واحدة فقط وخلال 24 ساعة من الربط.' : 'Request to import old chat history. No history arrives unless the number owner agrees to share it inside the WhatsApp app during linking. It can be requested only once, within 24 hours of linking.'}
                </span>
              </label>
            </div>

            <div>
              <button
                type="button"
                onClick={handleConnectCoexistence}
                disabled={isConnectingCoexistence}
                style={{
                  width: '100%',
                  padding: '12px 18px',
                  background: 'linear-gradient(135deg, #25D366, #128C7E)',
                  color: 'white',
                  border: 'none',
                  borderRadius: 8,
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: isConnectingCoexistence ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  boxShadow: '0 2px 8px rgba(37,211,102,0.25)',
                  opacity: isConnectingCoexistence ? 0.7 : 1
                }}
              >
                <Smartphone size={16} />
                {isConnectingCoexistence ? (isRTL ? 'جاري الاتصال بـ Meta...' : 'Connecting to Meta...') : 'Connect WhatsApp Business'}
              </button>
              <span style={{ display: 'block', textAlign: 'center', fontSize: 11, color: '#94a3b8', marginTop: 6 }}>
                {isRTL ? 'يتطلب إعداد Meta Embedded Signup والتحقق من أهلية الحساب قبل نجاح الربط' : 'Requires Meta Embedded Signup setup and account eligibility verification before linking succeeds'}
              </span>
            </div>
          </div>

          {/* Card 2: Cloud API (Existing - Preserved) */}
          <div style={{
            background: '#fff',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 20,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 10,
                  background: '#f1f5f9',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <Globe size={22} color="#475569" />
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                    {isRTL ? 'الربط التقليدي — Cloud API' : 'Classic linking — Cloud API'}
                  </h4>
                  <span style={{ fontSize: 12, color: '#64748b' }}>Meta Cloud API Direct Credentials</span>
                </div>
                </div>
                <div style={{
                  background: '#eff6ff', color: '#1d4ed8',
                  padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                  display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap'
                }}>
                  <ShieldCheck size={12} /> {isRTL ? 'الحالي — يُحافظ عليه' : 'Current, kept as is'}
                </div>
              </div>

              <p style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, margin: '0 0 14px' }}>
                {isRTL ? 'إدخال Phone Number ID وAccess Token يدويًا ومزامنة الأرقام من لوحة Meta Developers. الخيار الأنسب للأرقام المخصصة للبوتات فقط بدون استخدام تطبيق الهاتف.' : 'Enter the Phone Number ID and Access Token manually and sync numbers from the Meta Developers dashboard. Best for numbers dedicated to bots only, without using the phone app.'}
              </p>

              <div style={{
                background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8,
                padding: '10px 12px', marginBottom: 16, fontSize: 12, color: '#475569'
              }}>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>
                  {isRTL ? 'الحالة:' : 'Status:'} {settings.has_access_token ? (isRTL ? '✅ التوكن محفوظ ومتصل' : '✅ Token saved and connected') : (isRTL ? '⚠️ بانتظار إدخال البيانات' : '⚠️ Waiting for details')}
                </div>
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  {settings.phone_number_id ? (isRTL ? `رقم الهاتف: ${settings.phone_number_id}` : `Phone number: ${settings.phone_number_id}`) : (isRTL ? 'لم يتم ربط رقم افتراضي بعد' : 'No default number linked yet')}
                </div>
              </div>
            </div>

            <div>
              <a
                href="#cloud-api-form"
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '10px 16px',
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  color: '#334155',
                  fontWeight: 700,
                  fontSize: 13,
                  textDecoration: 'none'
                }}
              >
                {isRTL ? 'تعديل إعدادات Cloud API بالأسفل ↓' : 'Edit Cloud API settings below ↓'}
              </a>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} id="cloud-api-form">
        {/* ── Section 1: Account Credentials ── */}
        <div style={{
          background: '#fff', border: '1px solid var(--border)',
          borderRadius: 12, padding: 24, marginBottom: 20
        }}>
          <h3 style={{ margin: '0 0 18px', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Phone size={16} /> WhatsApp Business Credentials
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            {/* Phone Number ID */}
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  {isRTL ? 'Phone Number ID (معرّف رقم الهاتف) *' : 'Phone Number ID *'}
                </label>
                <button
                  type="button"
                  onClick={handleDiscoverNumbers}
                  disabled={discovering || !settings.phone_number_id}
                  style={{
                    background: '#f0fdf4', border: '1px solid #86efac', color: '#15803d',
                    padding: '4px 10px', borderRadius: 6, fontSize: 12, fontWeight: 700,
                    cursor: discovering || !settings.phone_number_id ? 'not-allowed' : 'pointer'
                  }}
                >
                  {discovering ? (isRTL ? 'جاري البحث في Meta...' : 'Searching Meta...') : (isRTL ? '🔍 جلب أرقام الهواتف من Meta' : '🔍 Fetch phone numbers from Meta')}
                </button>
              </div>

              <input
                type="text"
                value={settings.phone_number_id}
                onChange={e => handleChange('phone_number_id', e.target.value)}
                placeholder="e.g. 105829182746193"
                required
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8,
                  border: '1px solid var(--border)', fontSize: 14,
                  fontFamily: 'monospace', boxSizing: 'border-box'
                }}
              />

              {/* Discovered Numbers List */}
              {discoveredNumbers.length > 0 && (
                <div style={{ marginTop: 10, padding: 12, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#166534', marginBottom: 8 }}>
                    {isRTL ? '📱 الأرقام المسجلة في حسابك على Meta:' : '📱 Numbers registered on your Meta account:'}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {discoveredNumbers.map(item => (
                      <div key={item.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', background: 'white', border: '1px solid #dcfce7', borderRadius: 6 }}>
                        <div>
                          <strong dir="ltr" style={{ unicodeBidi: 'isolate' }}>{item.display_phone_number}</strong> {item.verified_name ? `(${item.verified_name})` : ''} — <span style={{ fontSize: 12, color: '#64748b' }}>ID: <code>{item.id}</code></span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            handleChange('phone_number_id', item.id);
                            toast.success((isRTL ? `تم اختيار الرقم: ${item.display_phone_number}` : `Number selected: ${item.display_phone_number}`));
                          }}
                          style={{
                            background: '#16a34a', color: 'white', border: 'none',
                            padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          {isRTL ? 'استخدام هذا الرقم' : 'Use this number'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ margin: '6px 0 0', fontSize: 12, color: '#b45309', background: '#fffbeb', padding: '8px 12px', borderRadius: 8, border: '1px solid #fde68a', lineHeight: 1.5 }}>
                💡 <strong>{isRTL ? 'تنبيه هام:' : 'Important:'}</strong> {isRTL ? 'تأكد من وضع' : 'Make sure to enter the'} <strong>Phone number ID</strong> {isRTL ? '(معرّف رقم الهاتف) وليس معرّف التطبيق (App ID) أو معرّف الحساب الإعلاني. تجده في لوحة تحكم Meta Developers تحت:' : 'and not the App ID or the ad account ID. You can find it in the Meta Developers dashboard under:'} <strong>WhatsApp &gt; API Setup &gt; Phone number ID</strong>.
              </div>
            </div>

            {/* WhatsApp Business Account ID (WABA ID) */}
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                {isRTL ? 'WhatsApp Business Account ID (WABA ID) (اختياري - لجلب القوالب تلقائياً)' : 'WhatsApp Business Account ID (WABA ID) (optional, to fetch templates automatically)'}
              </label>
              <input
                type="text"
                value={settings.waba_id || ''}
                onChange={e => handleChange('waba_id', e.target.value)}
                placeholder={isRTL ? "e.g. 102938475610293 (انسخه من صفحة WhatsApp > API Setup)" : "e.g. 102938475610293 (copy it from WhatsApp > API Setup)"}
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8,
                  border: '1px solid var(--border)', fontSize: 14,
                  fontFamily: 'monospace', boxSizing: 'border-box'
                }}
              />
              <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                {isRTL ? 'معرّف الحساب التجاري (تجده في نفس صفحة API Setup أسفل حقل Phone number ID مباشرة)' : 'The business account ID (found on the same API Setup page, right below the Phone number ID field)'}
              </p>
            </div>

            {/* Access Token */}
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  Access Token {settings.has_access_token ? (isRTL ? '(محفوظ في النظام)' : '(saved in the system)') : '*'}
                </label>
                {settings.has_access_token && (
                  <button
                    type="button"
                    onClick={() => setShowTokenInput(v => !v)}
                    style={{
                      background: 'none', border: 'none', color: '#2563eb', fontSize: 12,
                      fontWeight: 700, cursor: 'pointer', textDecoration: 'underline'
                    }}
                  >
                    {showTokenInput ? (isRTL ? 'إلغاء التعديل' : 'Cancel editing') : (isRTL ? '🔄 تعديل / إدخال توكن جديد' : '🔄 Edit / enter a new token')}
                  </button>
                )}
              </div>

              {settings.has_access_token && !showTokenInput ? (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '12px 16px', background: '#ecfdf5', border: '1px solid #a7f3d0',
                  borderRadius: 8
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontSize: 13, fontWeight: 600 }}>
                    <CheckCircle size={18} color="#10b981" />
                    <span>{isRTL ? 'التوكن محفوظ ونشط في قاعدة البيانات (' : 'Token saved and active in the database ('}{settings.token_preview || '••••••••••••••••'})</span>
                  </div>
                  <span style={{ fontSize: 11, background: '#d1fae5', color: '#047857', padding: '3px 10px', borderRadius: 6, fontWeight: 700 }}>
                    {isRTL ? 'تم إدخاله للاستخدام ✅' : 'Entered for use ✅'}
                  </span>
                </div>
              ) : (
                <div style={{ position: 'relative' }}>
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={settings.access_token}
                    onChange={e => handleChange('access_token', e.target.value)}
                    placeholder={settings.has_access_token ? (isRTL ? 'أدخل التوكن الجديد هنا أو اتركه فارغاً للاحتفاظ بالتوكن الحالي...' : 'Enter the new token here or leave empty to keep the current token...') : 'Permanent system-user token (e.g. EAAB...)'}
                    required={!settings.has_access_token}
                    style={{
                      width: '100%', padding: '9px 40px 9px 12px', borderRadius: 8,
                      border: '1px solid var(--border)', fontSize: 14,
                      fontFamily: 'monospace', boxSizing: 'border-box'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(v => !v)}
                    style={{
                      position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
                      background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)'
                    }}
                  >
                    {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              )}

              <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                {isRTL ? 'استخدم توكن مستخدم النظام الدائم (System User Token) مع صلاحيات' : 'Use a permanent System User Token with the permissions'} <code>whatsapp_business_messaging</code> {isRTL ? 'و' : 'and'} <code>whatsapp_business_management</code>
              </p>
            </div>
          </div>
        </div>

        {/* ── Section 2: Template Configuration ── */}
        <div style={{
          background: '#fff', border: '1px solid var(--border)',
          borderRadius: 12, padding: 24, marginBottom: 20
        }}>
          <h3 style={{ margin: '0 0 18px', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} /> Message Template
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            {/* Template Name */}
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  Template Name *
                </label>
                <button
                  type="button"
                  onClick={handleDiscoverTemplates}
                  disabled={discoveringTemplates || !settings.phone_number_id}
                  style={{
                    background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe',
                    padding: '4px 10px', borderRadius: 6, fontSize: 12, fontWeight: 700,
                    cursor: discoveringTemplates || !settings.phone_number_id ? 'not-allowed' : 'pointer'
                  }}
                >
                  {discoveringTemplates ? (isRTL ? 'جاري جلب القوالب...' : 'Fetching templates...') : (isRTL ? '🔍 جلب القوالب من Meta' : '🔍 Fetch templates from Meta')}
                </button>
              </div>
              <input
                type="text"
                value={settings.template_name}
                onChange={e => handleChange('template_name', e.target.value)}
                placeholder="e.g. welcome_new_lead"
                required
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8,
                  border: '1px solid var(--border)', fontSize: 14,
                  fontFamily: 'monospace', boxSizing: 'border-box'
                }}
              />

              {/* Discovered Templates List */}
              {discoveredTemplates.length > 0 && (
                <div style={{ marginTop: 10, padding: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#1e293b', marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{isRTL ? '📑 القوالب المسجلة في حسابك على Meta (' : '📑 Templates registered on your Meta account ('}{discoveredTemplates.length}):</span>
                    <button
                      type="button"
                      onClick={() => setDiscoveredTemplates([])}
                      style={{ background: 'none', border: 'none', color: '#64748b', fontSize: 12, cursor: 'pointer' }}
                    >
                      {isRTL ? 'إخفاء القائمة ✕' : 'Hide list ✕'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                    {discoveredTemplates.map((t, idx) => {
                      const isApproved = t.status === 'APPROVED';
                      return (
                        <div key={t.id || idx} style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          padding: '8px 12px', background: isApproved ? 'white' : '#fef2f2',
                          border: `1px solid ${isApproved ? '#cbd5e1' : '#fecaca'}`, borderRadius: 6
                        }}>
                          <div>
                            <code style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{t.name}</code>
                            <span style={{
                              marginLeft: 8, marginRight: 8, fontSize: 11, padding: '2px 6px', borderRadius: 4,
                              background: isApproved ? '#dcfce7' : '#fee2e2',
                              color: isApproved ? '#166534' : '#991b1b', fontWeight: 600
                            }}>
                              {t.status}
                            </span>
                            <span style={{ fontSize: 11, color: '#64748b' }}>
                              {isRTL ? 'اللغة:' : 'Language:'} <strong>{t.language}</strong>
                            </span>
                          </div>
                          {isApproved && (
                            <button
                              type="button"
                              onClick={() => {
                                handleChange('template_name', t.name);
                                if (t.language && t.language.startsWith('ar')) {
                                  handleChange('send_arabic', true);
                                  handleChange('template_language_ar', t.language);
                                  setTestLang('ar');
                                } else if (t.language) {
                                  handleChange('send_arabic', false);
                                  handleChange('send_english', true);
                                  handleChange('template_language_en', t.language);
                                  setTestLang('en');
                                }
                                toast.success((isRTL ? `تم اختيار القالب: ${t.name} (${t.language})` : `Template selected: ${t.name} (${t.language})`));
                              }}
                              style={{
                                background: '#2563eb', color: 'white', border: 'none',
                                padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                                cursor: 'pointer'
                              }}
                            >
                              {isRTL ? 'استخدام هذا القالب' : 'Use this template'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                {isRTL ? 'يجب أن يطابق اسم القالب في Meta بالضبط (حروف صغيرة وشرطة سفلية، مثل:' : 'Must match the template name in Meta exactly (lowercase letters and underscores, for example:'} <code>hello_world</code> {isRTL ? 'أو' : 'or'} <code>welcome_lead</code>)
              </p>
            </div>

            {/* Language toggles */}
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                Arabic Template
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <button
                  type="button"
                  onClick={() => handleChange('send_arabic', !settings.send_arabic)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                >
                  {settings.send_arabic
                    ? <ToggleRight size={32} color="#25D366" />
                    : <ToggleLeft size={32} color="#9ca3af" />}
                </button>
                <span style={{ fontSize: 13, color: settings.send_arabic ? '#16a34a' : '#6b7280' }}>
                  {settings.send_arabic ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              {settings.send_arabic && (
                <select
                  value={['ar', 'ar_SA', 'ar_EG'].includes(settings.template_language_ar) ? settings.template_language_ar : 'ar'}
                  onChange={e => handleChange('template_language_ar', e.target.value)}
                  style={{
                    width: '100%', padding: '8px 12px', borderRadius: 8,
                    border: '1px solid var(--border)', fontSize: 13, boxSizing: 'border-box',
                    background: 'white'
                  }}
                >
                  <option value="ar">{isRTL ? 'العربية — Arabic (ar)' : 'Arabic (ar)'}</option>
                  <option value="ar_SA">{isRTL ? 'العربية (السعودية) — (ar_SA)' : 'Arabic (Saudi Arabia) (ar_SA)'}</option>
                  <option value="ar_EG">{isRTL ? 'العربية (مصر) — (ar_EG)' : 'Arabic (Egypt) (ar_EG)'}</option>
                </select>
              )}
              <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)' }}>{isRTL ? 'رمز لغة القالب المعتمد في Meta' : 'The template language code approved in Meta'}</p>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                English Template
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <button
                  type="button"
                  onClick={() => handleChange('send_english', !settings.send_english)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                >
                  {settings.send_english
                    ? <ToggleRight size={32} color="#25D366" />
                    : <ToggleLeft size={32} color="#9ca3af" />}
                </button>
                <span style={{ fontSize: 13, color: settings.send_english ? '#16a34a' : '#6b7280' }}>
                  {settings.send_english ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              {settings.send_english && (
                <select
                  value={['en_US', 'en', 'en_GB'].includes(settings.template_language_en) ? settings.template_language_en : 'en_US'}
                  onChange={e => handleChange('template_language_en', e.target.value)}
                  style={{
                    width: '100%', padding: '8px 12px', borderRadius: 8,
                    border: '1px solid var(--border)', fontSize: 13, boxSizing: 'border-box',
                    background: 'white'
                  }}
                >
                  <option value="en_US">English (US) — (en_US)</option>
                  <option value="en">English — (en)</option>
                  <option value="en_GB">English (UK) — (en_GB)</option>
                </select>
              )}
              <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)' }}>{isRTL ? 'رمز لغة القالب المعتمد في Meta' : 'The template language code approved in Meta'}</p>
            </div>
          </div>

          {/* ── Variable Mapping Configuration ── */}
          <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <label style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>🧩</span> {isRTL ? 'ربط متغيرات قالب واتساب الافتراضية (Default Variable Mapping)' : 'Default WhatsApp template variable mapping'}
                </label>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isRTL ? 'حدد الحقول التي ستملأ المتغيرات' : 'Choose the fields that will fill the variables'} <code>{`{1}`}</code>, <code>{`{2}`}</code>... {isRTL ? 'عند إرسال رسائل الترحيب للعملاء الجدد (يمكن تخصيص كل نموذج Meta Form على حدة أيضاً).' : 'when sending welcome messages to new customers (each Meta Form can also be customized separately).'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddVariable}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  background: '#f0fdf4', color: '#16a34a', border: '1px solid #86efac',
                  padding: '6px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                <Plus size={14} /> {isRTL ? 'إضافة متغير' : 'Add variable'}
              </button>
            </div>

            {/* Variable Rows */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              {Array.isArray(settings.variable_mapping) && settings.variable_mapping.map((v, idx) => (
                <div className="whatsapp-variable-row" key={idx} style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  background: '#f8fafc', padding: '10px 14px', borderRadius: 8,
                  border: '1px solid #e2e8f0'
                }}>
                  <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: 13, color: '#2563eb', minWidth: 36 }}>
                    {`{${idx + 1}}`}
                  </span>

                  <select
                    value={v.type}
                    onChange={(e) => handleUpdateVariable(idx, 'type', e.target.value)}
                    style={{
                      padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)',
                      fontSize: 13, background: 'white', flex: 1.2
                    }}
                  >
                    <option value="customer_name">{isRTL ? '👤 اسم العميل (Customer Name)' : '👤 Customer Name'}</option>
                    <option value="product_name">{isRTL ? '🛍️ اسم المنتج (Product Name - من إعلان العميل)' : '🛍️ Product Name (from the customer\'s ad)'}</option>
                    <option value="product_price">{isRTL ? '💰 سعر المنتج (Product Price)' : '💰 Product Price'}</option>
                    <option value="product_sku">{isRTL ? '🏷️ كود المنتج (Product SKU)' : '🏷️ Product SKU'}</option>
                    <option value="product_description">{isRTL ? '📝 وصف المنتج (Product Description)' : '📝 Product Description'}</option>
                    <option value="employee_name">{isRTL ? '👔 اسم الموظف المسؤول (Assigned Rep)' : '👔 Assigned Rep'}</option>
                    <option value="employee_phone">{isRTL ? '📞 هاتف الموظف (Rep Phone)' : '📞 Rep Phone'}</option>
                    <option value="employee_email">{isRTL ? '✉️ بريد الموظف (Rep Email)' : '✉️ Rep Email'}</option>
                    <option value="customer_phone">{isRTL ? '📱 هاتف العميل (Customer Phone)' : '📱 Customer Phone'}</option>
                    <option value="customer_company">{isRTL ? '🏢 شركة العميل (Customer Company)' : '🏢 Customer Company'}</option>
                    <option value="customer_city">{isRTL ? '📍 مدينة / عنوان العميل (Customer City)' : '📍 Customer City / Address'}</option>
                    <option value="branch_name">{isRTL ? '🏢 اسم الفرع (Branch Name)' : '🏢 Branch Name'}</option>
                    <option value="form_name">{isRTL ? '📋 اسم النموذج الإعلاني (Form Name)' : '📋 Form Name'}</option>
                    <option value="campaign_name">{isRTL ? '📢 اسم الحملة الإعلانية (Campaign Name)' : '📢 Campaign Name'}</option>
                    <option value="custom_text">{isRTL ? '✏️ نص مخصص / كود خصم (Custom Text)' : '✏️ Custom Text / discount code'}</option>
                  </select>

                  {v.type === 'custom_text' ? (
                    <input
                      type="text"
                      placeholder={isRTL ? "أدخل النص المخصص (مثال: كود الخصم)..." : "Enter custom text (e.g. discount code)..."}
                      value={v.custom_value || ''}
                      onChange={(e) => handleUpdateVariable(idx, 'custom_value', e.target.value)}
                      style={{
                        padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)',
                        fontSize: 13, background: 'white', flex: 1
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      placeholder={isRTL ? "قيمة بديلة إذا كانت فارغة (Fallback)..." : "Fallback value if empty..."}
                      value={v.fallback || ''}
                      onChange={(e) => handleUpdateVariable(idx, 'fallback', e.target.value)}
                      style={{
                        padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)',
                        fontSize: 13, background: 'white', flex: 1
                      }}
                      title={isRTL ? "تُرسل في حال كانت القيمة الأساسية فارغة" : "Sent when the main value is empty"}
                    />
                  )}

                  {settings.variable_mapping.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveVariable(idx)}
                      style={{
                        background: '#fee2e2', color: '#dc2626', border: 'none',
                        borderRadius: 6, padding: '7px', cursor: 'pointer', display: 'flex', alignItems: 'center'
                      }}
                      title={isRTL ? "حذف المتغير" : "Delete variable"}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Live Preview */}
            <div style={{ padding: '10px 14px', background: '#ecfdf5', borderRadius: 8, border: '1px solid #a7f3d0', fontSize: 12, color: '#065f46', lineHeight: 1.5 }}>
              <strong>{isRTL ? 'معاينة تلقائية للمتغيرات عند الإرسال:' : 'Automatic preview of the variables when sending:'}</strong>
              <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {Array.isArray(settings.variable_mapping) && settings.variable_mapping.map((v, i) => {
                  let sample = (isRTL ? 'أحمد محمد' : 'Ahmed Mohamed');
                  if (v.type === 'product_name') sample = (isRTL ? 'باقة التسويق الرقمي (أو المنتج المحدد)' : 'Digital marketing package (or the selected product)');
                  else if (v.type === 'product_price') sample = '1,500 EGP';
                  else if (v.type === 'product_sku') sample = 'PRD-001';
                  else if (v.type === 'employee_name') sample = (isRTL ? 'فريق المبيعات' : 'Sales team');
                  else if (v.type === 'employee_phone') sample = '01012345678';
                  else if (v.type === 'branch_name') sample = (isRTL ? 'الفرع الرئيسي' : 'Main Branch');
                  else if (v.type === 'custom_text') sample = v.custom_value || 'PROMO20';
                  else if (v.type === 'customer_phone') sample = '01099887766';
                  else if (v.type === 'form_name') sample = (isRTL ? 'نموذج فيسبوك ليدز' : 'Facebook Leads form');
                  return (
                    <span key={i} style={{ background: 'white', padding: '3px 10px', borderRadius: 6, border: '1px solid #bbf7d0', fontFamily: 'monospace' }}>
                      <strong>{`{${i + 1}}`}</strong>: {sample}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* ── Section 2.5: Automated Greeting Message ── */}
        <div style={{
          background: '#fff', border: '1px solid var(--border)',
          borderRadius: 12, padding: 24, marginBottom: 20
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, color: '#0f172a' }}>
                <Sparkles size={18} color="#059669" /> Automated Welcome & Greeting Message
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                Automatically send an approved Meta template to new leads to initiate conversation and open Meta's 24-hour service window once they reply.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                onClick={() => handleChange('auto_greeting_enabled', !settings.auto_greeting_enabled)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                {settings.auto_greeting_enabled
                  ? <ToggleRight size={36} color="#059669" />
                  : <ToggleLeft size={36} color="#9ca3af" />}
              </button>
              <span style={{ fontSize: 13, fontWeight: 700, color: settings.auto_greeting_enabled ? '#059669' : '#64748b' }}>
                {settings.auto_greeting_enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          </div>

          {settings.auto_greeting_enabled && (
            <div style={{ background: '#f8fafc', padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', marginTop: 12 }}>
              <h4 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                When should the automated greeting message be sent? (Select triggers):
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12, marginBottom: 16 }}>
                {[
                  {
                    id: 'meta_lead',
                    title: 'Meta Lead Ads Leads',
                    desc: 'Send welcome message immediately when a new lead arrives from Facebook / Instagram Lead Ads'
                  },
                  {
                    id: 'manual_customer',
                    title: 'Manual CRM Customer Creation',
                    desc: 'Send welcome message when an agent manually adds a new customer into the CRM'
                  },
                  {
                    id: 'new_inbound',
                    title: 'First Inbound from Unknown Number',
                    desc: 'Send welcome template when an unrecorded phone number sends its first message'
                  }
                ].map(trigger => {
                  const isSelected = Array.isArray(settings.auto_greeting_triggers) && settings.auto_greeting_triggers.includes(trigger.id);
                  return (
                    <div
                      key={trigger.id}
                      onClick={() => handleToggleTrigger(trigger.id)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 8,
                        background: isSelected ? '#ecfdf5' : 'white',
                        border: `1.5px solid ${isSelected ? '#059669' : '#e2e8f0'}`,
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <div style={{
                          width: 18, height: 18, borderRadius: 4,
                          background: isSelected ? '#059669' : 'white',
                          border: `1.5px solid ${isSelected ? '#059669' : '#cbd5e1'}`,
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                          {isSelected && <Check size={13} color="white" />}
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 700, color: isSelected ? '#065f46' : '#1e293b' }}>
                          {trigger.title}
                        </span>
                      </div>
                      <p style={{ margin: '0 0 0 26px', fontSize: 11, color: '#64748b', lineHeight: 1.4 }}>
                        {trigger.desc}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Welcome Message Template Name *
                  </label>
                  <input
                    type="text"
                    value={settings.auto_greeting_template || ''}
                    onChange={e => handleChange('auto_greeting_template', e.target.value)}
                    placeholder={settings.template_name || 'e.g. welcome_new_lead'}
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: 8,
                      border: '1px solid var(--border)', fontSize: 14,
                      fontFamily: 'monospace', boxSizing: 'border-box'
                    }}
                  />
                  <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)' }}>
                    Leave blank to use primary template: <code>{settings.template_name || 'welcome_new_lead'}</code>
                  </p>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Welcome Template Language
                  </label>
                  <select
                    value={settings.auto_greeting_language || 'ar'}
                    onChange={e => handleChange('auto_greeting_language', e.target.value)}
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: 8,
                      border: '1px solid var(--border)', fontSize: 13, boxSizing: 'border-box',
                      background: 'white'
                    }}
                  >
                    <option value="ar">Arabic (ar)</option>
                    <option value="ar_SA">Arabic - Saudi Arabia (ar_SA)</option>
                    <option value="ar_EG">Arabic - Egypt (ar_EG)</option>
                    <option value="en_US">English (US) — (en_US)</option>
                    <option value="en">English (en)</option>
                  </select>
                  <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)' }}>
                    Must match the approved template language code registered in Meta
                  </p>
                </div>
              </div>

              <div style={{ marginTop: 14, padding: '10px 14px', background: '#ecfdf5', borderRadius: 8, border: '1px solid #a7f3d0', fontSize: 12, color: '#065f46', lineHeight: 1.5 }}>
                💡 <strong>How it works:</strong> The system sends your pre-approved Meta template to initiate contact. Once the customer replies with any message, Meta automatically opens the 24-hour service window, allowing your ChatBot scenario or sales representatives to engage without template restrictions.
              </div>
            </div>
          )}
        </div>

        {/* ── Section 3: Phone & Activation ── */}
        <div style={{
          background: '#fff', border: '1px solid var(--border)',
          borderRadius: 12, padding: 24, marginBottom: 20
        }}>
          <h3 style={{ margin: '0 0 18px', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={16} /> Regional Settings & Activation
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            {/* Default Country Code */}
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Default Country Code
              </label>
              <select
                value={settings.default_country_code}
                onChange={e => handleChange('default_country_code', e.target.value)}
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8,
                  border: '1px solid var(--border)', fontSize: 14, boxSizing: 'border-box'
                }}
              >
                <option value="20">🇪🇬 Egypt (+20)</option>
                <option value="966">🇸🇦 Saudi Arabia (+966)</option>
                <option value="971">🇦🇪 UAE (+971)</option>
                <option value="962">🇯🇴 Jordan (+962)</option>
                <option value="965">🇰🇼 Kuwait (+965)</option>
                <option value="974">🇶🇦 Qatar (+974)</option>
                <option value="973">🇧🇭 Bahrain (+973)</option>
                <option value="968">🇴🇲 Oman (+968)</option>
                <option value="218">🇱🇾 Libya (+218)</option>
                <option value="216">🇹🇳 Tunisia (+216)</option>
                <option value="212">🇲🇦 Morocco (+212)</option>
              </select>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                Applied to phone numbers without a country code (e.g. 01012345678 → +2001012345678)
              </p>
            </div>

            {/* Active Toggle */}
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                Integration Status
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button
                  type="button"
                  onClick={() => handleChange('is_active', !settings.is_active)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                >
                  {settings.is_active
                    ? <ToggleRight size={36} color="#25D366" />
                    : <ToggleLeft size={36} color="#9ca3af" />}
                </button>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: settings.is_active ? '#16a34a' : '#6b7280' }}>
                    {settings.is_active ? 'Active' : 'Inactive'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {settings.is_active
                      ? 'Messages will be sent automatically'
                      : 'Messages are disabled — leads are still imported'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginBottom: 28 }}>
          <button
            type="submit"
            disabled={saving || coexistenceEnabled}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '10px 24px', borderRadius: 8,
              background: saving ? '#9ca3af' : '#25D366',
              color: '#fff', border: 'none', cursor: saving ? 'not-allowed' : 'pointer',
              fontSize: 14, fontWeight: 600
            }}
          >
            <Save size={16} />
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* ── Test Message Section ── */}
      <div style={{
        background: '#fff', border: '1px solid var(--border)',
        borderRadius: 12, padding: 24
      }}>
        <h3 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Send size={16} /> Send Test Message
        </h3>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
          {isRTL ? 'تحقق من الربط بإرسال رسالة تجريبية لأي رقم. يتم فحص الرقم تلقائياً في بيانات العملاء: إذا كان مسجلاً في النظام سيتم استخدام اسمه الفعلي في متغير القالب، وإذا لم يكن مسجلاً سيتم استخدام رقم هاتفه كاسم.' : 'Verify the link by sending a test message to any number. The number is checked automatically against customer records: if it is registered, the customer\'s real name is used in the template variable. If not, the phone number is used as the name.'}
        </p>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <input
            type="text"
            value={testPhone}
            onChange={e => setTestPhone(e.target.value)}
            placeholder="e.g. 01012345678 or +201012345678"
            style={{
              flex: 1, minWidth: 220, padding: '9px 12px', borderRadius: 8,
              border: '1px solid var(--border)', fontSize: 14, boxSizing: 'border-box'
            }}
          />
          <select
            value={testLang}
            onChange={e => setTestLang(e.target.value)}
            style={{
              padding: '9px 12px', borderRadius: 8,
              border: '1px solid var(--border)', fontSize: 14
            }}
          >
            <option value="ar">Arabic</option>
            <option value="en">English</option>
          </select>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || !testPhone}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '9px 20px', borderRadius: 8,
              background: testing || !testPhone ? '#9ca3af' : '#1d4ed8',
              color: '#fff', border: 'none',
              cursor: testing || !testPhone ? 'not-allowed' : 'pointer',
              fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap'
            }}
          >
            <Send size={15} />
            {testing ? 'Sending…' : 'Send Test'}
          </button>
        </div>
      </div>

      {/* ── Diagnostic Tool Section ── */}
      <div style={{
        background: '#fff', border: '1px solid var(--border)',
        borderRadius: 12, padding: 24, marginTop: 20
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} color="#0284c7" /> {isRTL ? 'أداة فحص وتشخيص الاتصال مع Meta' : 'Meta connection check and diagnosis tool'}
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              {isRTL ? 'تتحقق من صلاحية الـ Token، التطبيق المربوط به، وصلاحية الوصول للرقم لكشف سبب أي رفض من Meta فوراً.' : 'Checks the Token validity, the app it is linked to, and access to the number to reveal the reason for any rejection from Meta right away.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDiagnose}
            disabled={diagnosing}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 18px',
              background: diagnosing ? '#9ca3af' : '#0284c7', color: 'white', border: 'none',
              borderRadius: 8, fontWeight: 700, cursor: diagnosing ? 'not-allowed' : 'pointer', fontSize: 13
            }}
          >
            {diagnosing ? (isRTL ? 'جاري الفحص...' : 'Checking...') : (isRTL ? '🩺 فحص الاتصال والتوكن الآن' : '🩺 Check connection and token now')}
          </button>
        </div>

        {diagnosticReport && (
          <div style={{ marginTop: 14, padding: 16, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#1e293b', marginBottom: 10 }}>
              {isRTL ? 'نتائج الفحص والتشخيص من سيرفرات Meta:' : 'Check and diagnosis results from Meta servers:'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {diagnosticReport.steps?.map((s, idx) => (
                <div key={idx} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px',
                  background: s.status === 'success' ? '#ecfdf5' : '#fef2f2',
                  border: `1px solid ${s.status === 'success' ? '#a7f3d0' : '#fecaca'}`,
                  borderRadius: 6, fontSize: 13
                }}>
                  {s.status === 'success' ? (
                    <CheckCircle size={18} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <AlertCircle size={18} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, color: s.status === 'success' ? '#065f46' : '#991b1b', marginBottom: 2 }}>
                      {s.step}
                    </div>
                    <div style={{ color: s.status === 'success' ? '#047857' : '#b91c1c', lineHeight: 1.4 }}>
                      {s.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── P4: Notification Rules & Delivery Audit Logs Quick Link ── */}
      <div style={{
        background: 'linear-gradient(135deg, #f0fdf4, #ecfeff)',
        border: '1px solid #bbf7d0',
        borderRadius: 12,
        padding: 20,
        marginTop: 20,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 14
      }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#14532d', display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageCircle size={18} color="#16a34a" /> {isRTL ? 'قواعد إشعارات الموظفين وسجل تسليم رسائل واتساب' : 'Employee notification rules and WhatsApp delivery log'}
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#166534' }}>
            {isRTL ? 'تحكم في تفعيل/إيقاف تنبيهات الموظفين' : 'Turn employee alerts on or off'} (`lead.assigned`, `task.assigned`, `task.overdue`, `activity.reminder`) {isRTL ? 'وإرسال الفواتير' : 'and invoice delivery'} (`invoice.delivery`) {isRTL ? 'وراجع سجل التسليم وحالات' : 'and review the delivery log and'} `wamid`.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/settings?tab=Automation%20%26%20Rules')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 18px',
            background: '#16a34a',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            fontWeight: 700,
            fontSize: 13,
            cursor: 'pointer'
          }}
        >
          <ExternalLink size={15} /> {isRTL ? 'إدارة قواعد الإشعارات وسجل التسليم' : 'Manage notification rules and delivery log'}
        </button>
      </div>
    </div>
  );
};

export default WhatsAppSettings;
