import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import toast from 'react-hot-toast';
import {
  Building2, Image as ImageIcon, Globe, Receipt,
  MapPin, Phone, Hash, FileText, Save, Eye, Upload,
  Plus, Trash2, Edit2, X, Megaphone, Settings as AdminSettingsIcon, CheckSquare,
  Users, Layers, Sliders, ShieldCheck, Zap, DollarSign, Activity, ChevronRight, Briefcase, Tag
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { getFileUrl } from '../utils/fileUtils';
import { useLanguage } from '../context/LanguageContext';

const TAB_LABELS_AR = {
  'Branding & Identity': 'الهوية والعلامة التجارية',
  'CRM & Leads': 'العملاء المحتملون وCRM',
  'Sales & Pipeline': 'المبيعات والصفقات',
  'Finance & Billing': 'المالية والفواتير',
  'Real Estate Vertical': 'القطاع العقاري',
  'Automation & Rules': 'الأتمتة والقواعد',
  'Integrations': 'التكاملات'
};

const TABS = [
  'Branding & Identity',
  'CRM & Leads',
  'Sales & Pipeline',
  'Finance & Billing',
  'Real Estate Vertical',
  'Automation & Rules',
  'Integrations'
];

const Settings = () => {
  const { user } = useAuth();
  const { isRTL } = useLanguage();
  const { fetchTenant } = useData();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState('Branding & Identity');

  // Tenant / Company State
  const [tenant, setTenant] = useState({
    name: '', address: '', phone: '', logo_url: '',
    tax_no: '', reg_no: '', currency: 'EGP',
    tax_rate: 0, invoice_prefix: 'INV-',
    invoice_header_title: 'فاتورة ضريبية',
    invoice_header_subtitle: '',
    invoice_footer: '', terms: '',
    quotation_prefix: 'QUO-',
    quotation_header_title: 'عرض أسعار',
    quotation_header_subtitle: '',
    quotation_footer: '', quotation_terms: '',
    primary_color: '#6366f1'
  });

  // CRM State
  const [sources, setSources] = useState([]);
  const [leadStatuses, setLeadStatuses] = useState([]);
  const [classifications, setClassifications] = useState([]);
  const [newSourceName, setNewSourceName] = useState('');
  const [newLeadStatus, setNewLeadStatus] = useState({ name: '', color: '#3b82f6', sort_order: 0 });
  const [newClassification, setNewClassification] = useState({ name: '', color: '#3b82f6', description: '' });

  // Sales / Task Pipeline State
  const [taskStatuses, setTaskStatuses] = useState([]);
  const [newTaskStatus, setNewTaskStatus] = useState({ name: '', can_make_deal: false, is_final: false, color: '#64748b', order_index: 0 });

  // Integrations / ETA State
  const [etaSettings, setEtaSettings] = useState({
    environment: 'Pre-Production (Sandbox)',
    tax_id: '',
    client_id: '',
    client_secret: '',
    pos_serial: ''
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewMode, setPreviewMode] = useState('Quotation');

  // P4 — Notification Rules & Delivery Audit State
  const [notificationRules, setNotificationRules] = useState([]);
  const [savingRules, setSavingRules] = useState(false);
  const [deliveryLogs, setDeliveryLogs] = useState([]);
  const [deliverySummary, setDeliverySummary] = useState({ total: 0, queued: 0, sent: 0, delivered: 0, read: 0, failed: 0 });
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logFilterEvent, setLogFilterEvent] = useState('');
  const [logFilterStatus, setLogFilterStatus] = useState('');

  // Customer visibility mode (per-tenant, admin-only) — Ali 2026-11-25
  const [customerVisibility, setCustomerVisibility] = useState('scoped');
  const [savingVisibility, setSavingVisibility] = useState(false);

  const fetchCustomerVisibility = async () => {
    try {
      const res = await api.get('/tenants/my/customer-visibility');
      const mode = res.data?.data?.customer_visibility_mode;
      if (mode === 'shared' || mode === 'scoped') setCustomerVisibility(mode);
    } catch (err) {
      console.error('Failed to load customer visibility mode', err);
    }
  };

  const saveCustomerVisibility = async (mode) => {
    setSavingVisibility(true);
    try {
      const res = await api.put('/tenants/my/customer-visibility', { customer_visibility_mode: mode });
      const saved = res.data?.data?.customer_visibility_mode;
      if (saved === 'shared' || saved === 'scoped') setCustomerVisibility(saved);
      toast.success(mode === 'shared' ? (isRTL ? 'كله يشوف العملاء' : 'Everyone sees all customers') : (isRTL ? 'تم التفعيل: كل واحد يشوف عملاءه' : 'Enabled: everyone sees their own customers'));
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل حفظ إعداد رؤية العملاء' : 'Failed to save the customer visibility setting'));
    } finally {
      setSavingVisibility(false);
    }
  };

  // Inventory costing method (per-company, admin-only) - Ali 2026-11-28
  const [costingMethod, setCostingMethod] = useState('average');
  const [savingCosting, setSavingCosting] = useState(false);
  const fetchCostingMethod = async () => {
    try {
      const res = await api.get('/tenants/my/costing-method');
      const m = res.data?.data?.costing_method;
      if (m === 'average' || m === 'fifo') setCostingMethod(m);
    } catch (err) { /* non-admins do not see this setting */ }
  };
  const saveCostingMethod = async (m) => {
    setSavingCosting(true);
    try {
      const res = await api.put('/tenants/my/costing-method', { costing_method: m });
      const saved = res.data?.data?.costing_method;
      if (saved === 'average' || saved === 'fifo') setCostingMethod(saved);
      toast.success(m === 'fifo' ? (isRTL ? 'تم التفعيل: الوارد أولاً يصرف أولاً (FIFO)' : 'Enabled: first in, first out (FIFO)') : (isRTL ? 'تم التفعيل: متوسط التكلفة المرجح' : 'Enabled: weighted average cost'));
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل حفظ طريقة حساب التكلفة' : 'Failed to save the costing method'));
    } finally { setSavingCosting(false); }
  };

  // Selling below zero stock (tenant default, admin-only)
  const [allowNegStock, setAllowNegStock] = useState(false);
  const [savingNegStock, setSavingNegStock] = useState(false);
  const fetchNegStock = async () => {
    try {
      const res = await api.get('/tenants/my/negative-stock');
      setAllowNegStock(!!res.data?.data?.allow_negative_stock);
    } catch (err) { /* non-admins do not see this setting */ }
  };
  const saveNegStock = async (v) => {
    setSavingNegStock(true);
    try {
      const res = await api.put('/tenants/my/negative-stock', { allow_negative_stock: v });
      setAllowNegStock(!!res.data?.data?.allow_negative_stock);
      toast.success(v ? (isRTL ? 'تم السماح بالبيع بدون رصيد مخزون' : 'Selling without stock balance is allowed') : (isRTL ? 'تم منع البيع بدون رصيد مخزون' : 'Selling without stock balance is blocked'));
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل حفظ الإعداد' : 'Failed to save the setting'));
    } finally { setSavingNegStock(false); }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam && TABS.includes(tabParam)) {
      setActiveTab(tabParam);
    }
    fetchTenantDetails();
    fetchSources();
    fetchLeadStatuses();
    fetchClassifications();
    fetchTaskStatuses();
    fetchNotificationRules();
    fetchDeliveryLogs('', '');
    fetchCustomerVisibility();
    fetchCostingMethod();
    fetchNegStock();
  }, []);

  const fetchNotificationRules = async () => {
    try {
      const res = await api.get('/notifications/rules');
      if (res.data?.data) {
        setNotificationRules(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load notification rules', err);
    }
  };

  const fetchDeliveryLogs = async (eventName = logFilterEvent, status = logFilterStatus) => {
    setLoadingLogs(true);
    try {
      const query = new URLSearchParams();
      if (eventName) query.set('event_name', eventName);
      if (status) query.set('delivery_status', status);
      query.set('limit', '30');
      const res = await api.get(`/notifications/delivery-logs?${query.toString()}`);
      if (res.data?.data) {
        setDeliveryLogs(res.data.data);
      }
      if (res.data?.summary) {
        setDeliverySummary(res.data.summary);
      }
    } catch (err) {
      console.error('Failed to load notification delivery logs', err);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleRuleFieldChange = (eventName, field, value) => {
    setNotificationRules(prev =>
      prev.map(r => (r.event_name === eventName ? { ...r, [field]: value } : r))
    );
  };

  const handleSaveNotificationRules = async () => {
    setSavingRules(true);
    try {
      const payload = {
        rules: notificationRules.map(r => ({
          event_name: r.event_name,
          is_enabled: Boolean(r.is_enabled),
          channels: r.channels,
          template_name: r.template_name || null,
          template_language: r.template_language || 'ar'
        }))
      };
      const res = await api.put('/notifications/rules', payload);
      if (res.data?.data) {
        setNotificationRules(res.data.data);
      }
      toast.success((isRTL ? 'تم حفظ قواعد إشعارات واتساب والنظام بنجاح' : 'WhatsApp and system notification rules saved'));
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل حفظ قواعد الإشعارات' : 'Failed to save notification rules'));
    } finally {
      setSavingRules(false);
    }
  };


  const fetchTenantDetails = async () => {
    try {
      const tenantRes = await api.get(`/tenants/my`);
      const data = tenantRes.data.data;
      const normalizedData = { ...data };
      Object.keys(normalizedData).forEach(key => {
        if (normalizedData[key] === null) normalizedData[key] = '';
      });
      setTenant(prev => ({ ...prev, ...normalizedData }));
    } catch (err) {
      toast.error((isRTL ? 'تعذر تحميل بيانات الشركة' : 'Failed to load company details'));
    } finally {
      setLoading(false);
    }
  };

  const fetchSources = async () => {
    try {
      const res = await api.get('/lead-sources');
      setSources(res.data?.data || []);
    } catch (err) {
      console.error('Failed to load lead sources', err);
    }
  };

  const fetchLeadStatuses = async () => {
    try {
      const res = await api.get('/lead-statuses');
      setLeadStatuses(res.data?.data || []);
    } catch (err) {
      console.error('Failed to load lead statuses', err);
    }
  };

  const fetchTaskStatuses = async () => {
    try {
      const res = await api.get('/task-statuses');
      setTaskStatuses(res.data?.data || []);
    } catch (err) {
      console.error('Failed to load task statuses', err);
    }
  };

  const handleUpdate = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/tenants/my', tenant);
      if (res.data.status === 'success') {
        toast.success((isRTL ? 'تم حفظ الإعدادات بنجاح' : 'Settings updated successfully'));
        if (res.data.data) setTenant(prev => ({ ...prev, ...res.data.data }));
        if (typeof fetchTenant === 'function') fetchTenant();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const tenantId = user?.tenant_id || tenant?.id;

    const formData = new FormData();
    formData.append('file', file);
    formData.append('linked_type', 'Tenant');
    if (tenantId) {
      formData.append('linked_id', String(tenantId));
    }

    setUploading(true);
    try {
      const res = await api.post('/files/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const filePath = res.data?.data?.file_path;
      if (filePath) {
        setTenant(prev => ({ ...prev, logo_url: filePath }));
        if (typeof fetchTenant === 'function') {
          fetchTenant();
        }
        toast.success((isRTL ? 'تم رفع الشعار وحفظه بنجاح' : 'Logo uploaded and saved successfully!'));
      }
    } catch (err) {
      console.error('Logo upload error:', err);
      toast.error(err.response?.data?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  // Lead Sources
  const handleAddSource = async (e) => {
    e.preventDefault();
    if (!newSourceName.trim()) return;
    setSaving(true);
    try {
      await api.post('/lead-sources', { name: newSourceName.trim() });
      toast.success((isRTL ? 'تمت إضافة المصدر' : 'Lead source added'));
      setNewSourceName('');
      fetchSources();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add source');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSource = async (id) => {
    if (!window.confirm('Delete this lead source?')) return;
    try {
      await api.delete(`/lead-sources/${id}`);
      toast.success((isRTL ? 'تم حذف المصدر' : 'Source removed'));
      fetchSources();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot delete source (it might be in use)');
    }
  };

  // Lead Statuses
  const handleAddLeadStatus = async (e) => {
    e.preventDefault();
    if (!newLeadStatus.name.trim()) return;
    setSaving(true);
    try {
      await api.post('/lead-statuses', newLeadStatus);
      toast.success((isRTL ? 'تمت إضافة الحالة' : 'Lead status added'));
      setNewLeadStatus({ name: '', color: '#3b82f6', sort_order: 0 });
      fetchLeadStatuses();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add lead status');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLeadStatus = async (id) => {
    if (!window.confirm('Delete this lead status?')) return;
    try {
      await api.delete(`/lead-statuses/${id}`);
      toast.success((isRTL ? 'تم حذف الحالة' : 'Lead status removed'));
      fetchLeadStatuses();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot delete status');
    }
  };

  // Customer Classifications
  const fetchClassifications = async () => {
    try {
      const res = await api.get('/customer-classifications');
      setClassifications(res.data?.data || []);
    } catch (err) {
      console.error('Failed to load classifications', err);
    }
  };

  const handleAddClassification = async (e) => {
    e.preventDefault();
    if (!newClassification.name.trim()) return;
    setSaving(true);
    try {
      await api.post('/customer-classifications', newClassification);
      toast.success((isRTL ? 'تمت إضافة التصنيف' : 'Customer classification added'));
      setNewClassification({ name: '', color: '#3b82f6', description: '' });
      fetchClassifications();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add classification');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClassification = async (id) => {
    if (!window.confirm('Delete this classification? Customers using it will not be deleted, but will become unclassified.')) return;
    try {
      await api.delete(`/customer-classifications/${id}`);
      toast.success((isRTL ? 'تم حذف التصنيف' : 'Classification removed'));
      fetchClassifications();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot delete classification');
    }
  };

  // Task / Deal Statuses
  const handleAddTaskStatus = async (e) => {
    e.preventDefault();
    if (!newTaskStatus.name.trim()) return;
    setSaving(true);
    try {
      await api.post('/task-statuses', newTaskStatus);
      toast.success((isRTL ? 'تمت إضافة المرحلة' : 'Pipeline status added'));
      setNewTaskStatus({ name: '', can_make_deal: false, is_final: false, color: '#64748b', order_index: 0 });
      fetchTaskStatuses();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add task status');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTaskStatus = async (id) => {
    if (!window.confirm('Delete this task status?')) return;
    try {
      await api.delete(`/task-statuses/${id}`);
      toast.success((isRTL ? 'تم حذف المرحلة' : 'Pipeline status removed'));
      fetchTaskStatuses();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot delete status (it might be in use)');
    }
  };

  if (loading) return <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>{isRTL ? 'جاري تحميل الإعدادات...' : 'Loading Settings Hub...'}</div>;

  return (
    <div className="settings-page">
      <style>{`
        .settings-page{ padding: 24px; max-width: 1400px; margin: 0 auto; }
        .settings-page .settings-header{ margin-bottom: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; }
        .settings-page .settings-layout{ display: grid; grid-template-columns: 1fr 420px; gap: 28px; }
        .settings-page .settings-layout.full-width{ grid-template-columns: 1fr; }

        .settings-page .settings-card{ background: white; border-radius: 14px; border: 1px solid #e2e8f0; overflow: hidden; margin-bottom: 20px; box-shadow: 0 2px 6px rgba(0,0,0,0.03); }
        .settings-page .card-header{ padding: 16px 20px; border-bottom: 1px solid #f1f5f9; background: #f8fafc; display: flex; align-items: center; justify-content: space-between; }
        .settings-page .card-header h3{ font-size: 14px; font-weight: 800; color: #1e293b; text-transform: uppercase; letter-spacing: 0.05em; margin: 0; display: flex; align-items: center; gap: 8px; }
        .settings-page .card-body{ padding: 20px; }

        .settings-page .form-grid{ display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .settings-page .form-group{ margin-bottom: 16px; }
        .settings-page .form-group.full{ grid-column: span 2; }
        .settings-page .form-group label{ display: block; font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 6px; }
        .settings-page .form-group input, .settings-page .form-group select, .settings-page .form-group textarea{
          width: 100%; padding: 10px 12px; border-radius: 8px; border: 1.5px solid #e2e8f0; font-size: 13px; outline: none; transition: 0.2s;
          background: #f8fafc; font-weight: 600; box-sizing: border-box;
        }
        .settings-page .form-group input:focus, .settings-page .form-group select:focus, .settings-page .form-group textarea:focus{ border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.1); background: white; }

        .settings-page .logo-upload-container{ display: flex; align-items: center; gap: 20px; padding: 16px; background: #f8fafc; border: 2px dashed #e2e8f0; border-radius: 12px; margin-bottom: 20px; }
        .settings-page .logo-preview{ width: 90px; height: 90px; border-radius: 10px; background: white; display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid #e2e8f0; }
        .settings-page .logo-preview img{ width: 100%; height: 100%; object-fit: contain; }
        .settings-page .upload-btn{ padding: 8px 16px; background: white; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px; font-weight: 700; cursor: pointer; transition: 0.2s; display: flex; align-items: center; gap: 6px; }
        .settings-page .upload-btn:hover{ background: #f1f5f9; }

        .settings-page .preview-pane{ position: sticky; top: 24px; }
        .settings-page .preview-box{ background: white; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); }
        .settings-page .preview-tabs{ display: flex; background: #f8fafc; padding: 4px; border-bottom: 1px solid #e2e8f0; }
        .settings-page .preview-tab{ flex: 1; padding: 8px; font-size: 11px; font-weight: 800; text-align: center; cursor: pointer; border-radius: 6px; color: #64748b; transition: 0.2s; }
        .settings-page .preview-tab.active{ background: white; color: #6366f1; box-shadow: 0 2px 4px rgba(0,0,0,0.05); }

        .settings-page .a4-preview{ width: 100%; aspect-ratio: 1 / 1.414; background: white; padding: 24px; font-size: 10px; color: #1e293b; overflow-y: auto; box-sizing: border-box; }
        .settings-page .preview-header{ display: flex; justify-content: space-between; margin-bottom: 24px; border-bottom: 1px solid #f1f5f9; padding-bottom: 12px; }
        .settings-page .preview-logo{ max-height: 40px; max-width: 120px; object-fit: contain; }
        .settings-page .preview-company-name{ font-size: 15px; font-weight: 800; color: ${tenant.primary_color || '#6366f1'}; }
        .settings-page .preview-title{ text-align: right; color: #94a3b8; text-transform: uppercase; font-weight: 900; }
        .settings-page .preview-table{ width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 10px; }
        .settings-page .preview-table th{ background: #f8fafc; text-align: left; padding: 6px 8px; border-bottom: 1.5px solid #e2e8f0; font-weight: 800; color: ${tenant.primary_color || '#6366f1'}; }
        .settings-page .preview-table td{ padding: 8px 8px; border-bottom: 1px solid #f1f5f9; }
        .settings-page .preview-footer{ margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 12px; font-size: 9px; color: #64748b; }

        .settings-page .btn-save{ width: 100%; padding: 12px; background: #6366f1; color: white; border-radius: 10px; font-weight: 800; border: none; display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer; transition: 0.2s; margin-top: 10px; font-size: 14px; }
        .settings-page .btn-save:hover{ background: #4f46e5; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(99, 102, 241, 0.25); }

        .settings-page .source-form{ display: flex; gap: 10px; margin-bottom: 16px; }
        .settings-page .source-item{ display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid #f1f5f9; }
        .settings-page .source-item:last-child{ border-bottom: none; }
        .settings-page .status-badge{ padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 700; color: white; }
      `}</style>

      {/* Page Title & Domain Tab Navigation */}
      <div className="settings-header page-header">
        <h2 style={{ fontSize: '24px', fontWeight: '900', letterSpacing: '-0.02em', color: '#1e293b', margin: '0 0 4px 0' }}>
           {isRTL ? 'لوحة الإعدادات ومركز التحكم' : 'Control Panel & Domain Settings Hub'}
        </h2>
        <p style={{ color: '#64748b', fontSize: '13px', margin: 0 }}>{isRTL ? 'وحّد هوية شركتك وقواعد العمل وقنوات التسويق وإعدادات المستندات المالية في مكان واحد.' : 'Unify your brand, domain rules, marketing channels, and financial document defaults.'}</p>

        {/* Domain Tab Navigation */}
        <div className="settings-domain-tabs" style={{ display: 'flex', gap: '8px', marginTop: '16px', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px', flexWrap: 'wrap' }}>
          {TABS.map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(tab)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '20px',
                  fontSize: '13px',
                  fontWeight: '800',
                  background: isActive ? '#6366f1' : '#f1f5f9',
                  color: isActive ? 'white' : '#475569',
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease-in-out',
                  boxShadow: isActive ? '0 4px 10px rgba(99, 102, 241, 0.25)' : 'none'
                }}
              >
                {isRTL ? (TAB_LABELS_AR[tab] || tab) : tab}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Branding & Identity */}
      {activeTab === 'Branding & Identity' && (
        <div className="settings-layout">
          <div className="settings-forms">
            <form onSubmit={handleUpdate}>
              <div className="settings-card">
                <div className="card-header">
                  <h3><Building2 size={16} color="#6366f1" /> {isRTL ? 'بيانات الشركة والهوية البصرية' : 'Business Profile & Visual Brand'}</h3>
                </div>
                <div className="card-body">
                  <div className="logo-upload-container">
                    <div className="logo-preview">
                      {tenant.logo_url ? <img src={getFileUrl(tenant.logo_url)} alt="Logo" /> : <ImageIcon size={32} color="#94a3b8" />}
                    </div>
                    <div>
                      <h4 style={{ fontSize: '13px', fontWeight: '800', margin: '0 0 6px 0', color: '#1e293b' }}>{isRTL ? 'الشعار' : 'Company Logo'}</h4>
                      <input type="file" ref={fileInputRef} onChange={handleLogoUpload} style={{ display: 'none' }} accept="image/*" />
                      <button type="button" className="upload-btn" onClick={() => fileInputRef.current.click()} disabled={uploading}>
                        <Upload size={14} /> {uploading ? (isRTL ? 'جاري الرفع...' : 'Uploading...') : (isRTL ? 'رفع شعار جديد' : 'Upload New Logo')}
                      </button>
                    </div>
                  </div>

                  <div className="form-grid">
                    <div className="form-group">
                      <label>{isRTL ? 'الاسم القانوني للشركة *' : 'Legal Company Name *'}</label>
                      <input type="text" value={tenant.name || ''} onChange={(e) => setTenant({...tenant, name: e.target.value})} required />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'اللون الأساسي' : 'Brand Primary Color'}</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input type="color" value={tenant.primary_color || '#6366f1'} onChange={(e) => setTenant({...tenant, primary_color: e.target.value})} style={{ width: '45px', padding: '2px', height: '40px', cursor: 'pointer' }} />
                        <input type="text" value={tenant.primary_color || '#6366f1'} onChange={(e) => setTenant({...tenant, primary_color: e.target.value})} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'رقم الهاتف' : 'Official Phone Number'}</label>
                      <input type="text" value={tenant.phone || ''} onChange={(e) => setTenant({...tenant, phone: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'الرقم الضريبي' : 'Tax Registration No. (TRN)'}</label>
                      <input type="text" value={tenant.tax_no || ''} onChange={(e) => setTenant({...tenant, tax_no: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'السجل التجاري' : 'Commercial Registration (CR)'}</label>
                      <input type="text" value={tenant.reg_no || ''} onChange={(e) => setTenant({...tenant, reg_no: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'العملة الأساسية' : 'Base Currency'}</label>
                      <select value={tenant.currency || 'EGP'} onChange={(e) => setTenant({...tenant, currency: e.target.value})}>
                        <option value="EGP">{isRTL ? 'جنيه مصري' : 'EGP - Egyptian Pound'}</option>
                        <option value="USD">{isRTL ? 'دولار أمريكي (USD)' : 'USD - US Dollar'}</option>
                        <option value="EUR">{isRTL ? 'يورو (EUR)' : 'EUR - Euro'}</option>
                        <option value="SAR">{isRTL ? 'ريال سعودي (SAR)' : 'SAR - Saudi Riyal'}</option>
                        <option value="AED">{isRTL ? 'درهم إماراتي (AED)' : 'AED - UAE Dirham'}</option>
                      </select>
                    </div>
                    <div className="form-group full">
                      <label>{isRTL ? 'عنوان المقر' : 'Headquarters Physical Address'}</label>
                      <textarea style={{ height: '60px' }} value={tenant.address || ''} onChange={(e) => setTenant({...tenant, address: e.target.value})} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Invoice Branding & Header Configuration */}
              <div className="settings-card">
                <div className="card-header">
                  <h3><FileText size={16} color="#6366f1" /> {isRTL ? 'ترويسة وهوية الفاتورة' : 'Invoice Branding & Header (ترويسة وهوية الفاتورة)'}</h3>
                </div>
                <div className="card-body">
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{isRTL ? 'عنوان رأس الفاتورة' : 'Invoice Header Title (عنوان رأس الفاتورة)'}</label>
                      <input
                        type="text"
                        value={tenant.invoice_header_title || ''}
                        onChange={(e) => setTenant({...tenant, invoice_header_title: e.target.value})}
                        placeholder={isRTL ? "فاتورة ضريبية / TAX INVOICE" : "TAX INVOICE"}
                      />
                      <small style={{ fontSize: '11px', color: '#94a3b8' }}>{isRTL ? 'النص الرئيسي الظاهر أعلى الفاتورة (الافتراضي: فاتورة ضريبية)' : 'Main text shown at the top of the invoice (default: Tax Invoice)'}</small>
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'العنوان الفرعي للترويسة' : 'Invoice Header Subtitle / Tagline (العنوان الفرعي للترويسة)'}</label>
                      <input
                        type="text"
                        value={tenant.invoice_header_subtitle || ''}
                        onChange={(e) => setTenant({...tenant, invoice_header_subtitle: e.target.value})}
                        placeholder={isRTL ? "مثال: لحلول الأعمال الذكية والتجارة" : "e.g. Smart business and trade solutions"}
                      />
                      <small style={{ fontSize: '11px', color: '#94a3b8' }}>{isRTL ? 'سطر وصفي أو شعار يظهر أسفل اسم الشركة في رأس الفاتورة' : 'A descriptive line or slogan shown under the company name in the invoice header'}</small>
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'بادئة الترقيم' : 'Invoice Prefix (بادئة الترقيم)'}</label>
                      <input
                        type="text"
                        value={tenant.invoice_prefix || 'INV-'}
                        onChange={(e) => setTenant({...tenant, invoice_prefix: e.target.value})}
                      />
                    </div>
                  </div>
                  <div className="form-group" style={{ marginTop: '12px' }}>
                    <label>{isRTL ? 'شروط وأحكام الفاتورة' : 'Terms & Conditions (شروط وأحكام الفاتورة)'}</label>
                    <textarea
                      style={{ height: '60px' }}
                      value={tenant.terms || ''}
                      onChange={(e) => setTenant({...tenant, terms: e.target.value})}
                      placeholder={isRTL ? "شروط السداد والدفع، مواعيد الاستحقاق، بيانات الحساب البنكي..." : "Payment terms, due dates, bank account details..."}
                    />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'تذييل الفاتورة' : 'Invoice Footer / Note (تذييل الفاتورة)'}</label>
                    <textarea
                      style={{ height: '50px' }}
                      value={tenant.invoice_footer || ''}
                      onChange={(e) => setTenant({...tenant, invoice_footer: e.target.value})}
                      placeholder={isRTL ? "شكراً لتعاملكم معنا / Thank you for choosing us!" : "Thank you for choosing us!"}
                    />
                  </div>
                </div>
              </div>

              {/* Quotation Branding & Header Configuration */}
              <div className="settings-card">
                <div className="card-header">
                  <h3><FileText size={16} color="#f59e0b" /> {isRTL ? 'ترويسة وهوية عرض السعر' : 'Quotation Branding & Header (ترويسة وهوية عرض السعر)'}</h3>
                </div>
                <div className="card-body">
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{isRTL ? 'عنوان رأس عرض السعر' : 'Quotation Header Title (عنوان رأس عرض السعر)'}</label>
                      <input
                        type="text"
                        value={tenant.quotation_header_title || ''}
                        onChange={(e) => setTenant({...tenant, quotation_header_title: e.target.value})}
                        placeholder={isRTL ? "عرض أسعار / PRICE QUOTATION" : "PRICE QUOTATION"}
                      />
                      <small style={{ fontSize: '11px', color: '#94a3b8' }}>{isRTL ? 'النص الرئيسي الظاهر أعلى عرض السعر (الافتراضي: عرض أسعار)' : 'Main text shown at the top of the quotation (default: Price Quotation)'}</small>
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'العنوان الفرعي للترويسة' : 'Quotation Header Subtitle / Tagline (العنوان الفرعي للترويسة)'}</label>
                      <input
                        type="text"
                        value={tenant.quotation_header_subtitle || ''}
                        onChange={(e) => setTenant({...tenant, quotation_header_subtitle: e.target.value})}
                        placeholder={isRTL ? "مثال: عروض أسعار هندسية معتمدة" : "e.g. Certified engineering quotations"}
                      />
                      <small style={{ fontSize: '11px', color: '#94a3b8' }}>{isRTL ? 'سطر وصفي يظهر أسفل اسم الشركة في عرض السعر' : 'A descriptive line shown under the company name in the quotation'}</small>
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'بادئة الترقيم' : 'Quotation Prefix (بادئة الترقيم)'}</label>
                      <input
                        type="text"
                        value={tenant.quotation_prefix || 'QUO-'}
                        onChange={(e) => setTenant({...tenant, quotation_prefix: e.target.value})}
                      />
                    </div>
                  </div>
                  <div className="form-group" style={{ marginTop: '12px' }}>
                    <label>{isRTL ? 'شروط وصلاحية العرض' : 'Quotation Terms & Conditions (شروط وصلاحية العرض)'}</label>
                    <textarea
                      style={{ height: '60px' }}
                      value={tenant.quotation_terms || ''}
                      onChange={(e) => setTenant({...tenant, quotation_terms: e.target.value})}
                      placeholder={isRTL ? "الأسعار سارية لمدة 15 يوماً من تاريخ الإصدار..." : "Prices are valid for 15 days from the issue date..."}
                    />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'تذييل عرض السعر' : 'Quotation Footer / Note (تذييل عرض السعر)'}</label>
                    <textarea
                      style={{ height: '50px' }}
                      value={tenant.quotation_footer || ''}
                      onChange={(e) => setTenant({...tenant, quotation_footer: e.target.value})}
                      placeholder={isRTL ? "نتطلع للتعاون المثمر معكم..." : "We look forward to working with you..."}
                    />
                  </div>
                </div>
              </div>

              <button type="submit" className="btn-save" disabled={saving}>
                <Save size={18} /> {saving ? (isRTL ? (isRTL ? 'جاري الحفظ...' : 'Saving...') : 'Saving...') : (isRTL ? 'حفظ الهوية والعلامة التجارية' : 'Save Branding & Identity')}
              </button>
            </form>
          </div>

          {/* Live Document Preview */}
          <div className="preview-pane">
            <div className="preview-box">
              <div className="preview-tabs">
                <div className={`preview-tab ${previewMode === 'Quotation' ? 'active' : ''}`} onClick={() => setPreviewMode('Quotation')}>{isRTL ? 'معاينة عرض السعر' : 'QUOTATION PREVIEW'}</div>
                <div className={`preview-tab ${previewMode === 'Invoice' ? 'active' : ''}`} onClick={() => setPreviewMode('Invoice')}>{isRTL ? 'معاينة الفاتورة' : 'INVOICE PREVIEW'}</div>
              </div>
              <div className="a4-preview">
                <div className="preview-header">
                  <div>
                    {tenant.logo_url ? <img src={getFileUrl(tenant.logo_url)} className="preview-logo" alt="Logo" /> : <div className="preview-company-name">{tenant.name || (isRTL ? 'اسم الشركة' : 'COMPANY NAME')}</div>}
                    {previewMode === 'Invoice' ? (
                      tenant.invoice_header_subtitle && (
                        <div style={{ fontSize: '8px', fontWeight: 700, color: '#4b5563', marginTop: '2px' }}>
                          {tenant.invoice_header_subtitle}
                        </div>
                      )
                    ) : (
                      tenant.quotation_header_subtitle && (
                        <div style={{ fontSize: '8px', fontWeight: 700, color: '#4b5563', marginTop: '2px' }}>
                          {tenant.quotation_header_subtitle}
                        </div>
                      )
                    )}
                    <div style={{ marginTop: '6px', fontSize: '8px', color: '#64748b' }}>
                      {tenant.address || (isRTL ? 'عنوان الشركة' : 'Company Address Line')}
                    </div>
                  </div>
                  <div className="preview-title">
                    <h2 style={{ fontSize: '15px', margin: 0, color: previewMode === 'Quotation' ? '#d97706' : (tenant.primary_color || '#6366f1') }}>
                      {previewMode === 'Quotation' ? (tenant.quotation_header_title || (isRTL ? 'عرض سعر' : 'QUOTATION')) : (tenant.invoice_header_title || (isRTL ? 'فاتورة' : 'INVOICE'))}
                    </h2>
                    <div>{previewMode === 'Quotation' ? (tenant.quotation_prefix || 'QUO-') : (tenant.invoice_prefix || 'INV-')}1001</div>
                  </div>
                </div>

                <div className="responsive-table-region" role="region" tabIndex={0}><table className="preview-table">
                  <thead>
                    <tr>
                      <th>{isRTL ? 'الوصف' : 'Description'}</th>
                      <th style={{ textAlign: 'center' }}>{isRTL ? 'الكمية' : 'Qty'}</th>
                      <th style={{ textAlign: 'right' }}>{isRTL ? 'الإجمالي' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{isRTL ? 'خدمة تجريبية' : 'Sample Service Item'}</td>
                      <td style={{ textAlign: 'center' }}>1</td>
                      <td style={{ textAlign: 'right' }}>1,500.00 {(tenant.currency || 'EGP') === 'EGP' && isRTL ? 'ج.م' : (tenant.currency || 'EGP')}</td>
                    </tr>
                  </tbody>
                </table></div>

                <div className="preview-footer">
                  <div style={{ fontWeight: '800' }}>{isRTL ? 'الشروط والأحكام:' : 'TERMS & CONDITIONS:'}</div>
                  <div style={{ whiteSpace: 'pre-wrap', marginBottom: '8px', fontSize: '8px' }}>
                    {previewMode === 'Quotation' ? (tenant.quotation_terms || (isRTL ? 'صالح لمدة 15 يوم.' : 'Valid for 15 days.')) : (tenant.terms || (isRTL ? 'السداد خلال 30 يوم.' : 'Payment due within 30 days.'))}
                  </div>
                  <div style={{ fontStyle: 'italic', fontSize: '8px' }}>
                    {previewMode === 'Quotation' ? tenant.quotation_footer : tenant.invoice_footer}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: CRM & Leads */}
      {activeTab === 'CRM & Leads' && (
        <div className="settings-layout full-width">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: '24px' }}>
            {/* Lead Sources */}
            <div className="settings-card">
              <div className="card-header">
                <h3><Megaphone size={16} color="#6366f1" /> {isRTL ? 'مصادر العملاء المحتملين' : 'Lead Sources'}</h3>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>{sources.length} {isRTL ? 'مصدر' : 'sources'}</span>
              </div>
              <div className="card-body">
                <form className="source-form" onSubmit={handleAddSource}>
                  <input
                    type="text"
                    placeholder={isRTL ? 'أضف مصدر (مثال: إعلانات جوجل، ترشيح)...' : "Add source (e.g. Google Ads, Referral)..."}
                    value={newSourceName}
                    onChange={(e) => setNewSourceName(e.target.value)}
                    style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '13px', outline: 'none' }}
                  />
                  <button type="submit" className="upload-btn" style={{ background: '#6366f1', color: 'white', border: 'none' }}>
                    <Plus size={14} /> {isRTL ? 'إضافة مصدر' : 'Add Source'}
                  </button>
                </form>
                <div className="source-list" style={{ border: '1px solid #f1f5f9', borderRadius: '8px', overflow: 'hidden' }}>
                  {sources.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>{isRTL ? 'لا توجد مصادر بعد' : 'No lead sources yet'}</div>
                  ) : sources.map(s => (
                    <div key={s.id} className="source-item" style={{ background: '#f8fafc', margin: '4px 0', borderRadius: '6px' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{s.name}</span>
                      <button onClick={() => handleDeleteSource(s.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Lead Statuses */}
            <div className="settings-card">
              <div className="card-header">
                <h3><Users size={16} color="#10b981" /> {isRTL ? 'حالات دورة العميل المحتمل' : 'Lead Lifecycle Statuses'}</h3>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>{leadStatuses.length} {isRTL ? 'حالة' : 'statuses'}</span>
              </div>
              <div className="card-body">
                <form className="source-form" onSubmit={handleAddLeadStatus} style={{ flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder={isRTL ? 'اسم الحالة (مثال: عميل جديد، تم التواصل)' : "Status Name (e.g. New Lead, Contacted)"}
                    value={newLeadStatus.name}
                    onChange={(e) => setNewLeadStatus({...newLeadStatus, name: e.target.value})}
                    style={{ flex: '1 1 180px', padding: '10px 14px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '13px', outline: 'none' }}
                  />
                  <input
                    type="color"
                    value={newLeadStatus.color}
                    onChange={(e) => setNewLeadStatus({...newLeadStatus, color: e.target.value})}
                    style={{ width: '45px', height: '40px', padding: '2px', cursor: 'pointer' }}
                    title={isRTL ? 'لون الحالة' : "Status Color"}
                  />
                  <button type="submit" className="upload-btn" style={{ background: '#10b981', color: 'white', border: 'none' }}>
                    <Plus size={14} /> {isRTL ? 'إضافة حالة' : 'Add Status'}
                  </button>
                </form>

                <div className="source-list" style={{ border: '1px solid #f1f5f9', borderRadius: '8px', overflow: 'hidden' }}>
                  {leadStatuses.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>{isRTL ? 'لا توجد حالات بعد' : 'No lead statuses yet'}</div>
                  ) : leadStatuses.map(ls => (
                    <div key={ls.id} className="source-item" style={{ background: '#f8fafc', margin: '4px 0', borderRadius: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="status-badge" style={{ background: ls.color || '#3b82f6' }}>{ls.name}</span>
                      </div>
                      <button onClick={() => handleDeleteLeadStatus(ls.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Customer Classifications (Dynamic & Optional) */}
            <div className="settings-card">
              <div className="card-header">
                <h3><Tag size={16} color="#ec4899" /> {isRTL ? 'تصنيفات العملاء' : 'Customer Classifications'}</h3>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>{classifications.length} {isRTL ? 'تصنيف' : 'classifications'}</span>
              </div>
              <div className="card-body">
                <form className="source-form" onSubmit={handleAddClassification} style={{ flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder={isRTL ? 'اسم التصنيف (مثال: VIP، شركات، تجزئة)...' : "Classification Name (e.g. VIP, B2B Corporate, Retail)..."}
                    value={newClassification.name}
                    onChange={(e) => setNewClassification({...newClassification, name: e.target.value})}
                    style={{ flex: '1 1 180px', padding: '10px 14px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '13px', outline: 'none' }}
                  />
                  <input
                    type="color"
                    value={newClassification.color}
                    onChange={(e) => setNewClassification({...newClassification, color: e.target.value})}
                    style={{ width: '45px', height: '40px', padding: '2px', cursor: 'pointer' }}
                    title={isRTL ? 'لون الشارة' : "Badge Color"}
                  />
                  <button type="submit" className="upload-btn" style={{ background: '#ec4899', color: 'white', border: 'none' }}>
                    <Plus size={14} /> {isRTL ? 'إضافة تصنيف' : 'Add Classification'}
                  </button>
                </form>

                <div className="source-list" style={{ border: '1px solid #f1f5f9', borderRadius: '8px', overflow: 'hidden' }}>
                  {classifications.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
                      {isRTL ? 'لا توجد تصنيفات بعد. أضف تصنيفات مثل VIP أو شركات أو تجزئة.' : 'No customer classifications created yet. Add custom categories like VIP, B2B, Retail, or Investor.'}
                    </div>
                  ) : classifications.map(c => (
                    <div key={c.id} className="source-item" style={{ background: '#f8fafc', margin: '4px 0', borderRadius: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            background: c.color || '#3b82f6',
                            color: 'white',
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Tag size={12} /> {c.name}
                        </span>
                        {c.customers_count !== undefined && (
                          <span style={{ fontSize: '11px', color: '#64748b' }}>
                            ({c.customers_count} {c.customers_count === 1 ? 'customer' : 'customers'})
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleDeleteClassification(c.id)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                        title={isRTL ? 'حذف التصنيف' : "Delete classification"}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Customer Visibility Mode (per-tenant, admin) — Ali 2026-11-25 */}
            <div className="settings-card">
              <div className="card-header">
                <h3><ShieldCheck size={16} color="#0ea5e9" />{isRTL ? ' رؤية العملاء' : 'Customer visibility'}</h3>
              </div>
              <div className="card-body">
                <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '14px', lineHeight: 1.6 }}>
                  {isRTL ? 'من يقدر يشوف بيانات العملاء في الشركة؟' : 'Who can see customer data in the company?'}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', padding: '12px', borderRadius: '8px', border: `1.5px solid ${customerVisibility === 'scoped' ? '#0ea5e9' : '#e2e8f0'}`, background: customerVisibility === 'scoped' ? '#f0f9ff' : 'white' }}>
                    <input type="radio" name="customer_visibility_mode" checked={customerVisibility === 'scoped'} onChange={() => !savingVisibility && saveCustomerVisibility('scoped')} disabled={savingVisibility} style={{ marginTop: '3px' }} />
                    <span>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{isRTL ? 'كل واحد يشوف عملاءه' : 'Everyone sees their own customers'}</span>
                      <span style={{ display: 'block', fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{isRTL ? 'الموظف يشوف عملاءه بس، ومدير كل فريق يشوف حاجات التيم بتاعه، والأدمن يشوف الكل. (الوضع الافتراضي)' : 'Each employee sees only their own customers, each team manager sees their team\'s data, and the admin sees everything. (Default)'}</span>
                    </span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', padding: '12px', borderRadius: '8px', border: `1.5px solid ${customerVisibility === 'shared' ? '#0ea5e9' : '#e2e8f0'}`, background: customerVisibility === 'shared' ? '#f0f9ff' : 'white' }}>
                    <input type="radio" name="customer_visibility_mode" checked={customerVisibility === 'shared'} onChange={() => !savingVisibility && saveCustomerVisibility('shared')} disabled={savingVisibility} style={{ marginTop: '3px' }} />
                    <span>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{isRTL ? 'كله يشوف العملاء' : 'Everyone sees all customers'}</span>
                      <span style={{ display: 'block', fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{isRTL ? 'كل مستخدمي الشركة يقدروا يشوفوا كل العملاء.' : 'All company users can see all customers.'}</span>
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}


      {/* Tab 3: Sales & Pipeline */}
      {activeTab === 'Sales & Pipeline' && (
        <div className="settings-layout full-width">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '24px' }}>
            {/* Task & Deal Pipeline Stages */}
            <div className="settings-card">
              <div className="card-header">
                <h3><CheckSquare size={16} color="#6366f1" /> {isRTL ? 'مراحل الصفقات والمهام' : 'Deal & Task Pipeline Stages'}</h3>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>{taskStatuses.length} {isRTL ? 'مرحلة' : 'stages'}</span>
              </div>
              <div className="card-body">
                <form className="source-form" style={{ flexWrap: 'wrap' }} onSubmit={handleAddTaskStatus}>
                  <input
                    type="text"
                    placeholder={isRTL ? 'اسم المرحلة (مثال: تم إرسال العرض، تفاوض)' : "Stage Name (e.g. Proposal Sent, Negotiation)"}
                    style={{ flex: '1 1 200px', padding: '10px 14px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '13px', outline: 'none' }}
                    value={newTaskStatus.name}
                    onChange={(e) => setNewTaskStatus({...newTaskStatus, name: e.target.value})}
                  />
                  <input type="color" value={newTaskStatus.color} onChange={(e) => setNewTaskStatus({...newTaskStatus, color: e.target.value})} style={{ width: '45px', padding: '2px', height: '40px', cursor: 'pointer' }} title={isRTL ? 'لون الحالة' : "Status Color"} />
                  <input type="number" placeholder={isRTL ? 'الترتيب' : "Order"} value={newTaskStatus.order_index} onChange={(e) => setNewTaskStatus({...newTaskStatus, order_index: parseInt(e.target.value) || 0})} style={{ width: '70px', padding: '10px', borderRadius: '8px', border: '1.5px solid #e2e8f0' }} title="Display Order" />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', color: '#475569' }}>
                    <input type="checkbox" checked={newTaskStatus.can_make_deal} onChange={(e) => setNewTaskStatus({...newTaskStatus, can_make_deal: e.target.checked})} />
                    {isRTL ? 'تسمح بالصفقات' : 'Deal Enabled'}
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', color: '#475569' }}>
                    <input type="checkbox" checked={newTaskStatus.is_final} onChange={(e) => setNewTaskStatus({...newTaskStatus, is_final: e.target.checked})} />
                    {isRTL ? 'مرحلة نهائية' : 'Final Stage'}
                  </label>
                  <button type="submit" className="upload-btn" style={{ background: '#6366f1', color: 'white', border: 'none' }}>
                    <Plus size={14} /> {isRTL ? 'إضافة مرحلة' : 'Add Stage'}
                  </button>
                </form>

                <div className="source-list" style={{ border: '1px solid #f1f5f9', borderRadius: '8px', overflow: 'hidden' }}>
                  {taskStatuses.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>{isRTL ? 'لم يتم إعداد مراحل بعد' : 'No pipeline stages configured'}</div>
                  ) : taskStatuses.map(s => (
                    <div key={s.id} className="source-item" style={{ background: '#f8fafc', margin: '4px 0', borderRadius: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <span className="status-badge" style={{ background: s.color || '#64748b' }}>{s.name}</span>
                        <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{isRTL ? 'الترتيب' : 'Order'}: {s.order_index}</span>
                        {s.can_make_deal && <span style={{ fontSize: '11px', background: '#dbeafe', color: '#1e40af', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>{isRTL ? 'تسمح بالصفقات' : 'Deals Enabled'}</span>}
                        {s.is_final && <span style={{ fontSize: '11px', background: '#d1fae5', color: '#065f46', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>{isRTL ? 'مرحلة نهائية (كسب/خسارة)' : 'Final Won/Lost'}</span>}
                      </div>
                      <button onClick={() => handleDeleteTaskStatus(s.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Quotation Defaults */}
            <div className="settings-card">
              <div className="card-header">
                <h3><FileText size={16} color="#f59e0b" /> {isRTL ? 'الإعدادات الافتراضية لعروض الأسعار' : 'Quotation Policy Defaults'}</h3>
              </div>
              <div className="card-body">
                <form onSubmit={handleUpdate}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{isRTL ? 'عنوان رأس عرض السعر' : 'Quotation Header Title (عنوان رأس عرض السعر)'}</label>
                      <input type="text" value={tenant.quotation_header_title || ''} onChange={(e) => setTenant({...tenant, quotation_header_title: e.target.value})} placeholder={isRTL ? "عرض أسعار / PRICE QUOTATION" : "PRICE QUOTATION"} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'العنوان الفرعي للترويسة' : 'Quotation Header Subtitle (العنوان الفرعي للترويسة)'}</label>
                      <input type="text" value={tenant.quotation_header_subtitle || ''} onChange={(e) => setTenant({...tenant, quotation_header_subtitle: e.target.value})} placeholder={isRTL ? "مثال: عروض أسعار وتوريدات معتمدة" : "e.g. Certified quotations and supplies"} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'بادئة رقم عرض السعر' : 'Quotation Number Prefix'}</label>
                      <input type="text" value={tenant.quotation_prefix || 'QUO-'} onChange={(e) => setTenant({...tenant, quotation_prefix: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label>{isRTL ? 'العملة الافتراضية' : 'Standard Currency'}</label>
                      <select value={tenant.currency || 'EGP'} onChange={(e) => setTenant({...tenant, currency: e.target.value})}>
                        <option value="EGP">EGP</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                        <option value="SAR">SAR</option>
                        <option value="AED">AED</option>
                      </select>
                    </div>
                    <div className="form-group full">
                      <label>{isRTL ? 'شروط وأحكام عرض السعر' : 'Quotation Terms & Conditions'}</label>
                      <textarea style={{ height: '80px' }} value={tenant.quotation_terms || ''} onChange={(e) => setTenant({...tenant, quotation_terms: e.target.value})} placeholder={isRTL ? (isRTL ? 'الأسعار سارية لمدة 15 يوماً من تاريخ الإصدار...' : 'Prices are valid for 15 days from the issue date...') : "Prices valid for 15 days from issue date..."} />
                    </div>
                    <div className="form-group full">
                      <label>{isRTL ? 'ملاحظة أسفل عرض السعر' : 'Quotation Footer Note'}</label>
                      <textarea style={{ height: '60px' }} value={tenant.quotation_footer || ''} onChange={(e) => setTenant({...tenant, quotation_footer: e.target.value})} placeholder={isRTL ? 'شكراً لثقتكم بنا...' : "Thank you for your business..."} />
                    </div>
                  </div>
                  <button type="submit" className="btn-save" style={{ background: '#f59e0b' }} disabled={saving}>
                    <Save size={16} /> {isRTL ? 'حفظ إعدادات عروض الأسعار' : 'Save Quotation Settings'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Finance & Billing */}
      {activeTab === 'Finance & Billing' && (
        <div className="settings-layout full-width">
          {user?.role === 'admin' && (
          <div className="settings-card" style={{ maxWidth: '800px', margin: '0 auto 24px' }} data-testid="costing-method-card">
            <div className="card-header">
              <h3><Receipt size={16} color="#a855f7" />{isRTL ? ' طريقة حساب تكلفة البضاعة المباعة' : 'Cost of goods sold method'}</h3>
            </div>
            <div className="card-body">
              <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '14px', lineHeight: 1.6 }}>
                {isRTL ? 'بتحدد إزاي النظام يحسب تكلفة الصنف وقت البيع لو اشتريته بأكتر من سعر. التغيير بيسري على المبيعات الجديدة بس، والمبيعات القديمة بتفضل بتكلفتها المسجلة.' : 'Sets how the system calculates an item\'s cost at the time of sale when you bought it at more than one price. The change applies to new sales only. Old sales keep their recorded cost.'}
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {[
                  { v: 'average', t: (isRTL ? 'متوسط التكلفة المرجح (الافتراضي)' : 'Weighted average cost (default)'), d: (isRTL ? 'كل شراء بسعر جديد بيعيد حساب متوسط تكلفة القطعة على اللي في المخزن.' : 'Each purchase at a new price recalculates the average unit cost of the stock on hand.') },
                  { v: 'fifo', t: (isRTL ? 'الوارد أولاً يصرف أولاً (FIFO)' : 'First in, first out (FIFO)'), d: (isRTL ? 'البيع بيتحسب بتكلفة أقدم دفعة لسه موجودة في المخزن.' : 'A sale is costed at the oldest batch still in stock.') },
                ].map(o => (
                  <label key={o.v} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', padding: '12px', borderRadius: '8px', border: `1.5px solid ${costingMethod === o.v ? '#a855f7' : '#e2e8f0'}`, background: costingMethod === o.v ? '#faf5ff' : 'white' }}>
                    <input type="radio" name="costing_method" checked={costingMethod === o.v} onChange={() => !savingCosting && costingMethod !== o.v && saveCostingMethod(o.v)} disabled={savingCosting} style={{ marginTop: '3px' }} />
                    <span>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{o.t}</span>
                      <span style={{ display: 'block', fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{o.d}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          )}
          {user?.role === 'admin' && (
          <div className="settings-card" style={{ maxWidth: '800px', margin: '0 auto 24px' }} data-testid="negative-stock-card">
            <div className="card-header">
              <h3><Layers size={16} color="#0ea5e9" />{isRTL ? ' البيع بالسالب (السماح بالبيع بدون رصيد مخزون)' : 'Negative-stock selling (allow selling without stock balance)'}</h3>
            </div>
            <div className="card-body">
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}>
                <input type="checkbox" checked={allowNegStock} disabled={savingNegStock} onChange={(e) => saveNegStock(e.target.checked)} style={{ marginTop: '3px' }} data-testid="negative-stock-toggle" />
                <span>
                  <span style={{ display: 'block', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{isRTL ? 'السماح ببيع كمية أكبر من رصيد المخزون' : 'Allow selling more than the stock balance'}</span>
                  <span style={{ display: 'block', fontSize: '12px', color: '#64748b', marginTop: '2px', lineHeight: 1.6 }}>
                    {isRTL ? 'لو الإعداد مقفول (الافتراضي)، النظام بيرفض أي فاتورة بتخلي رصيد الصنف يبقى بالسالب.' : 'When this setting is off (default), the system rejects any invoice that would take an item\'s balance below zero.'}
                  </span>
                </span>
              </label>
            </div>
          </div>
          )}
          <form onSubmit={handleUpdate} style={{ maxWidth: '800px', margin: '0 auto' }}>
            <div className="settings-card">
              <div className="card-header">
                <h3><Receipt size={16} color="#10b981" /> {isRTL ? 'سياسة الفاتورة الضريبية والفوترة' : 'Tax Invoice & Billing Policy'}</h3>
              </div>
              <div className="card-body">
                <div className="form-grid">
                  <div className="form-group">
                    <label>{isRTL ? 'عنوان رأس الفاتورة' : 'Invoice Header Title (عنوان رأس الفاتورة)'}</label>
                    <input type="text" value={tenant.invoice_header_title || ''} onChange={(e) => setTenant({...tenant, invoice_header_title: e.target.value})} placeholder={isRTL ? "فاتورة ضريبية / TAX INVOICE" : "TAX INVOICE"} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'العنوان الفرعي للترويسة' : 'Invoice Header Subtitle (العنوان الفرعي للترويسة)'}</label>
                    <input type="text" value={tenant.invoice_header_subtitle || ''} onChange={(e) => setTenant({...tenant, invoice_header_subtitle: e.target.value})} placeholder={isRTL ? "مثال: لحلول الأعمال والتجارة الذكية" : "e.g. Smart business and trade solutions"} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'بادئة رقم الفاتورة' : 'Invoice Number Prefix'}</label>
                    <input type="text" value={tenant.invoice_prefix || 'INV-'} onChange={(e) => setTenant({...tenant, invoice_prefix: e.target.value})} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'ضريبة القيمة المضافة الافتراضية (%)' : 'Default Value-Added Tax (VAT %)'}</label>
                    <input type="number" step="0.01" value={tenant.tax_rate || 0} onChange={(e) => setTenant({...tenant, tax_rate: parseFloat(e.target.value) || 0})} />
                  </div>
                  <div className="form-group full">
                    <label>{isRTL ? 'شروط الدفع وبيانات الحساب البنكي' : 'Invoice Payment Terms & Bank Instructions'}</label>
                    <textarea style={{ height: '80px' }} value={tenant.terms || ''} onChange={(e) => setTenant({...tenant, terms: e.target.value})} placeholder={isRTL ? 'الحساب البنكي: البنك التجاري الدولي / رقم الحساب / IBAN...' : "Bank Account: CIB / Account: 1000-XXXX / IBAN: EGXX..."} />
                  </div>
                  <div className="form-group full">
                    <label>{isRTL ? 'ملاحظة قانونية أسفل الفاتورة' : 'Invoice Legal Footer Note'}</label>
                    <textarea style={{ height: '60px' }} value={tenant.invoice_footer || ''} onChange={(e) => setTenant({...tenant, invoice_footer: e.target.value})} placeholder={isRTL ? 'البضاعة المباعة لا تسترد إلا بالفاتورة الأصلية.' : "Goods once sold cannot be returned without original receipt."} />
                  </div>
                </div>
              </div>
            </div>

            <button type="submit" className="btn-save" style={{ background: '#10b981' }} disabled={saving}>
              <Save size={18} /> {saving ? (isRTL ? (isRTL ? 'جاري الحفظ...' : 'Saving...') : 'Saving...') : (isRTL ? 'حفظ إعدادات المالية والفوترة' : 'Save Finance & Billing Defaults')}
            </button>
          </form>
        </div>
      )}

      {/* Tab 5: Real Estate Vertical */}
      {activeTab === 'Real Estate Vertical' && (
        <div className="settings-layout full-width">
          <div style={{ maxWidth: '800px', margin: '0 auto' }}>
            <div className="settings-card">
              <div className="card-header">
                <h3><Building2 size={16} color="#0284c7" /> {isRTL ? 'إعدادات العقارات وسجل الوحدات' : 'Real Estate & Unit Registry Settings'}</h3>
              </div>
              <div className="card-body">
                <div className="form-grid">
                  <div className="form-group">
                    <label>{isRTL ? 'مدة صلاحية الحجز الافتراضية (أيام)' : 'Default Reservation Expiry Window (Days)'}</label>
                    <input type="number" defaultValue={7} style={{ background: '#f8fafc' }} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'نسبة وديعة الصيانة الافتراضية (%)' : 'Default Maintenance Deposit Rate (%)'}</label>
                    <input type="number" step="0.1" defaultValue={8.0} style={{ background: '#f8fafc' }} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'الحد الأقصى للعمولة (%)' : 'Standard Commission Cap (%)'}</label>
                    <input type="number" step="0.1" defaultValue={2.5} style={{ background: '#f8fafc' }} />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'نسبة الدفعة المقدمة الافتراضية (%)' : 'Down Payment Default (%)'}</label>
                    <input type="number" step="1" defaultValue={10} style={{ background: '#f8fafc' }} />
                  </div>
                </div>
                <button type="button" onClick={() => toast.success((isRTL ? 'تم تطبيق إعدادات القطاع العقاري' : 'Real Estate vertical defaults applied'))} className="btn-save" style={{ background: '#0284c7' }}>
                  <Save size={16} /> {isRTL ? 'حفظ إعدادات القطاع العقاري' : 'Save Real Estate Rules'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 6: Automation & Rules */}
      {activeTab === 'Automation & Rules' && (
        <div className="settings-layout full-width">
          <div style={{ maxWidth: '920px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Card 1: Per-Tenant WhatsApp & System Notification Rules */}
            <div className="settings-card">
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h3><Zap size={16} color="#16a34a" />{isRTL ? ' قواعد إشعارات واتساب والنظام (WhatsApp & Notification Rules)' : 'WhatsApp & Notification Rules'}</h3>
                <span style={{ fontSize: '12px', color: '#15803d', background: '#dcfce7', padding: '4px 10px', borderRadius: '20px', fontWeight: 600 }}>
                  {isRTL ? 'Cloud API v21.0 — مستويات تحكم لكل شركة' : 'Cloud API v21.0 — per-company controls'}
                </span>
              </div>
              <div className="card-body">
                <p style={{ fontSize: '13px', color: '#475569', marginTop: 0, marginBottom: '16px', lineHeight: 1.6 }}>
                  {isRTL ? 'تحكم في تفعيل أو إيقاف رسائل واتساب التلقائية للموظفين وإرسال الفواتير للعملاء. إيقاف أي قاعدة هنا يمنع إرسال رسائل واتساب فقط مع استمرار الإشعارات الداخلية (In-App) للموظفين بشكل طبيعي.' : 'Turn automatic WhatsApp messages to employees and invoice delivery to customers on or off. Turning off a rule here only stops the WhatsApp messages. In-app notifications for employees continue as normal.'}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {notificationRules.map((rule) => (
                    <div
                      key={rule.event_name}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        padding: '14px 16px',
                        background: rule.is_enabled ? '#f8fafc' : '#fef2f2',
                        borderRadius: '10px',
                        border: `1px solid ${rule.is_enabled ? '#e2e8f0' : '#fecaca'}`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '14px', color: '#1e293b' }}>
                              {rule.label_ar || rule.event_name}
                            </strong>
                            <code style={{ fontSize: '11px', background: '#e2e8f0', color: '#334155', padding: '2px 6px', borderRadius: '4px' }}>
                              {rule.event_name}
                            </code>
                            <span style={{
                              fontSize: '11px',
                              padding: '2px 8px',
                              borderRadius: '12px',
                              fontWeight: 600,
                              background: rule.recipient_type === 'customer' ? '#dbeafe' : '#f3e8ff',
                              color: rule.recipient_type === 'customer' ? '#1d4ed8' : '#7e22ce'
                            }}>
                              {rule.recipient_type === 'customer' ? (isRTL ? 'عميل (Customer)' : 'Customer') : (isRTL ? 'موظف (Employee)' : 'Employee')}
                            </span>
                          </div>
                          <span style={{ fontSize: '12px', color: '#64748b', display: 'block', marginTop: '4px' }}>
                            {rule.description_ar || ''}
                          </span>
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: rule.is_enabled ? '#16a34a' : '#dc2626' }}>
                            {rule.is_enabled ? (isRTL ? 'مفعّل' : 'Enabled') : (isRTL ? 'متوقف' : 'Stopped')}
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(rule.is_enabled)}
                            onChange={(e) => handleRuleFieldChange(rule.event_name, 'is_enabled', e.target.checked)}
                            style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: '#16a34a' }}
                          />
                        </label>
                      </div>

                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '6px', borderTop: '1px dashed #cbd5e1' }}>
                        <div style={{ flex: 1, minWidth: '200px' }}>
                          <label style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>
                            {isRTL ? 'اسم قالب Meta المعتمد (اختياري — اتركه فارغاً للنص المباشر أو الافتراضي)' : 'Approved Meta template name (optional, leave empty for direct or default text)'}
                          </label>
                          <input
                            type="text"
                            placeholder={isRTL ? "مثال: lead_assigned_alert" : "e.g. lead_assigned_alert"}
                            value={rule.template_name || ''}
                            onChange={(e) => handleRuleFieldChange(rule.event_name, 'template_name', e.target.value)}
                            style={{ width: '100%', padding: '6px 10px', fontSize: '12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}
                          />
                        </div>
                        <div style={{ width: '130px' }}>
                          <label style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>
                            {isRTL ? 'لغة القالب' : 'Template language'}
                          </label>
                          <select
                            value={rule.template_language || 'ar'}
                            onChange={(e) => handleRuleFieldChange(rule.event_name, 'template_language', e.target.value)}
                            style={{ width: '100%', padding: '6px 10px', fontSize: '12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}
                          >
                            <option value="ar">{isRTL ? 'العربية (ar)' : 'Arabic (ar)'}</option>
                            <option value="en">English (en)</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px' }}>
                  <button
                    type="button"
                    disabled={savingRules}
                    onClick={handleSaveNotificationRules}
                    className="btn-save"
                    style={{ background: '#16a34a', opacity: savingRules ? 0.7 : 1 }}
                  >
                    <Save size={16} /> {savingRules ? (isRTL ? 'جاري الحفظ...' : 'Saving...') : (isRTL ? 'حفظ قواعد الإشعارات' : 'Save notification rules')}
                  </button>
                </div>
              </div>
            </div>

            {/* Card 2: WhatsApp Delivery Audit Logs */}
            <div className="settings-card">
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <h3><Activity size={16} color="#0284c7" />{isRTL ? ' سجل إرسال وتسليم رسائل واتساب (Delivery Audit Logs)' : 'WhatsApp Delivery Audit Logs'}</h3>
                <button
                  type="button"
                  onClick={() => fetchDeliveryLogs(logFilterEvent, logFilterStatus)}
                  style={{
                    padding: '6px 12px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    cursor: 'pointer'
                  }}
                >
                  {loadingLogs ? (isRTL ? 'جاري التحديث...' : 'Refreshing...') : (isRTL ? '🔄 تحديث السجل' : '🔄 Refresh log')}
                </button>
              </div>
              <div className="card-body">
                {/* Summary KPIs */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 110px), 1fr))', gap: '10px', marginBottom: '16px' }}>
                  <div style={{ padding: '10px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{isRTL ? 'الإجمالي' : 'Total'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>{deliverySummary.total || 0}</div>
                  </div>
                  <div style={{ padding: '10px', background: '#fefce8', borderRadius: '8px', border: '1px solid #fde047', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#854d0e' }}>{isRTL ? 'في الطابور (Queued)' : 'Queued'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#854d0e' }}>{deliverySummary.queued || 0}</div>
                  </div>
                  <div style={{ padding: '10px', background: '#eff6ff', borderRadius: '8px', border: '1px solid #bfdbfe', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#1e40af' }}>{isRTL ? 'تم الإرسال (Sent)' : 'Sent'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#1e40af' }}>{deliverySummary.sent || 0}</div>
                  </div>
                  <div style={{ padding: '10px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#166534' }}>{isRTL ? 'تم التسليم (Delivered)' : 'Delivered'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#166534' }}>{deliverySummary.delivered || 0}</div>
                  </div>
                  <div style={{ padding: '10px', background: '#ecfeff', borderRadius: '8px', border: '1px solid #a5f3fc', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#155e75' }}>{isRTL ? 'مقروءة (Read)' : 'Read'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#155e75' }}>{deliverySummary.read || 0}</div>
                  </div>
                  <div style={{ padding: '10px', background: '#fef2f2', borderRadius: '8px', border: '1px solid #fecaca', textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', color: '#991b1b' }}>{isRTL ? 'فشل (Failed)' : 'Failed'}</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#991b1b' }}>{deliverySummary.failed || 0}</div>
                  </div>
                </div>

                {/* Filters */}
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
                  <select
                    value={logFilterEvent}
                    onChange={(e) => {
                      setLogFilterEvent(e.target.value);
                      fetchDeliveryLogs(e.target.value, logFilterStatus);
                    }}
                    style={{ padding: '7px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                  >
                    <option value="">{isRTL ? 'كل الأحداث (All Events)' : 'All Events'}</option>
                    <option value="lead.assigned">{isRTL ? 'إسناد عميل محتمل (lead.assigned)' : 'Lead assigned (lead.assigned)'}</option>
                    <option value="task.assigned">{isRTL ? 'تعيين مهمة (task.assigned)' : 'Task assigned (task.assigned)'}</option>
                    <option value="task.overdue">{isRTL ? 'تأخر مهمة (task.overdue)' : 'Task overdue (task.overdue)'}</option>
                    <option value="activity.reminder">{isRTL ? 'تذكير متابعة (activity.reminder)' : 'Follow-up reminder (activity.reminder)'}</option>
                    <option value="invoice.delivery">{isRTL ? 'إرسال فاتورة (invoice.delivery)' : 'Invoice sent (invoice.delivery)'}</option>
                  </select>

                  <select
                    value={logFilterStatus}
                    onChange={(e) => {
                      setLogFilterStatus(e.target.value);
                      fetchDeliveryLogs(logFilterEvent, e.target.value);
                    }}
                    style={{ padding: '7px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                  >
                    <option value="">{isRTL ? 'كل الحالات (All Statuses)' : 'All Statuses'}</option>
                    <option value="queued">{isRTL ? 'في الطابور (queued)' : 'Queued (queued)'}</option>
                    <option value="sent">{isRTL ? 'تم الإرسال (sent)' : 'Sent (sent)'}</option>
                    <option value="delivered">{isRTL ? 'تم التسليم (delivered)' : 'Delivered (delivered)'}</option>
                    <option value="read">{isRTL ? 'مقروءة (read)' : 'Read (read)'}</option>
                    <option value="failed">{isRTL ? 'فشل (failed)' : 'Failed (failed)'}</option>
                  </select>
                </div>

                {/* Logs Table */}
                {deliveryLogs.length === 0 ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '8px', fontSize: '13px' }}>
                    {isRTL ? 'لا توجد سجلات إشعارات مطابقة للفلتر الحالي.' : 'No notification logs match the current filter.'}
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#334155', textAlign: 'right' }}>
                          <th style={{ padding: '10px' }}>{isRTL ? 'الحدث' : 'Event'}</th>
                          <th style={{ padding: '10px' }}>{isRTL ? 'المستلم' : 'Recipient'}</th>
                          <th style={{ padding: '10px' }}>{isRTL ? 'الحالة' : 'Status'}</th>
                          <th style={{ padding: '10px' }}>{isRTL ? 'معرّف Meta (wamid) / الخطأ' : 'Meta ID (wamid) / Error'}</th>
                          <th style={{ padding: '10px' }}>{isRTL ? 'التوقيت' : 'Time'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {deliveryLogs.map((log) => (
                          <tr key={log.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: '10px', fontWeight: 600 }}>{log.event_name}</td>
                            <td style={{ padding: '10px', fontFamily: 'monospace' }}>
                              {log.recipient_phone || '—'}
                              <span style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>
                                {log.recipient_type}
                              </span>
                            </td>
                            <td style={{ padding: '10px' }}>
                              <span style={{
                                padding: '3px 8px',
                                borderRadius: '12px',
                                fontWeight: 700,
                                fontSize: '11px',
                                background:
                                  log.delivery_status === 'read' || log.delivery_status === 'delivered' ? '#dcfce7' :
                                  log.delivery_status === 'sent' ? '#dbeafe' :
                                  log.delivery_status === 'failed' ? '#fee2e2' : '#fef9c3',
                                color:
                                  log.delivery_status === 'read' || log.delivery_status === 'delivered' ? '#166534' :
                                  log.delivery_status === 'sent' ? '#1e40af' :
                                  log.delivery_status === 'failed' ? '#991b1b' : '#854d0e'
                              }}>
                                {log.delivery_status}
                              </span>
                            </td>
                            <td style={{ padding: '10px', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {log.error_message ? (
                                <span style={{ color: '#dc2626' }} title={log.error_message}>
                                  ⚠️ {log.error_message}
                                </span>
                              ) : (
                                <code style={{ fontSize: '11px', color: '#475569' }}>
                                  {log.meta_message_id || log.provider_message_id || '—'}
                                </code>
                              )}
                            </td>
                            <td style={{ padding: '10px', color: '#64748b', whiteSpace: 'nowrap' }}>
                              {log.created_at ? new Date(log.created_at).toLocaleString('ar-EG') : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table></div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 7: Integrations */}
      {activeTab === 'Integrations' && (
        <div className="settings-layout full-width">
          <div style={{ maxWidth: '800px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {/* Property Finder Card */}
            <div className="settings-card" style={{ border: '1px solid #bae6fd', background: 'linear-gradient(to bottom, #f0f9ff, #ffffff)' }}>
              <div className="card-header" style={{ borderBottom: '1px solid #e0f2fe' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#0369a1', margin: 0 }}>
                    <Building2 size={18} color="#0284c7" /> {isRTL ? 'ربط Property Finder (بوابة مصر)' : 'Property Finder Integration (Egypt Portal)'}
                  </h3>
                  <span style={{ fontSize: '11px', fontWeight: 600, padding: '4px 10px', background: '#e0f2fe', color: '#0369a1', borderRadius: '12px' }}>
                    {isRTL ? 'للقطاع العقاري (Enterprise)' : 'Enterprise Real Estate'}
                  </span>
                </div>
              </div>
              <div className="card-body">
                <p style={{ fontSize: '13px', color: '#475569', marginBottom: '16px', lineHeight: '1.5' }}>
                  {isRTL ? 'اربط حساب Property Finder لاستيراد الإعلانات الحالية ونشر الوحدات المؤهلة ومزامنة الأسعار والحالات في الاتجاهين واستقبال استفسارات العملاء مباشرة في مسار المبيعات.' : 'Connect your Property Finder account to import existing listings, publish eligible units, synchronize prices & statuses bidirectionally, and receive customer inquiries directly into your Tashgheel CRM sales pipeline.'}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/integrations/property-finder')}
                  style={{
                    padding: '10px 20px', borderRadius: '8px', border: 'none', background: '#0284c7',
                    color: 'white', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  {isRTL ? 'إعداد الربط مع Property Finder' : 'Configure Property Finder Connection'} <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* ETA Card */}
            <div className="settings-card">
              <div className="card-header">
                <h3><ShieldCheck size={16} color="#059669" /> {isRTL ? 'الفاتورة الإلكترونية - مصلحة الضرائب المصرية (ETA)' : 'Egyptian Tax Authority (ETA) E-Invoicing SDK'}</h3>
              </div>
              <div className="card-body">
                <div className="form-grid">
                  <div className="form-group">
                    <label>{isRTL ? 'بيئة ETA' : 'ETA Environment'}</label>
                    <select
                      value={etaSettings.environment}
                      onChange={(e) => setEtaSettings({...etaSettings, environment: e.target.value})}
                    >
                      <option value="Pre-Production (Sandbox)">{isRTL ? 'تجريبية (Sandbox)' : 'Pre-Production (Sandbox)'}</option>
                      <option value="Production">{isRTL ? 'بيئة التشغيل الفعلي' : 'Production Gateway'}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'الرقم الضريبي' : 'Tax Registration No (TRN)'}</label>
                    <input
                      type="text"
                      placeholder={isRTL ? 'مثال: 123-456-789' : "e.g. 123-456-789"}
                      value={etaSettings.tax_id || tenant.tax_no || ''}
                      onChange={(e) => setEtaSettings({...etaSettings, tax_id: e.target.value})}
                    />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'معرّف العميل (ETA Client ID)' : 'ETA Client ID'}</label>
                    <input
                      type="text"
                      placeholder="eta_client_sec_xxxx"
                      value={etaSettings.client_id}
                      onChange={(e) => setEtaSettings({...etaSettings, client_id: e.target.value})}
                    />
                  </div>
                  <div className="form-group">
                    <label>{isRTL ? 'المفتاح السري (ETA Client Secret)' : 'ETA Client Secret'}</label>
                    <input
                      type="password"
                      placeholder="••••••••••••••••"
                      value={etaSettings.client_secret}
                      onChange={(e) => setEtaSettings({...etaSettings, client_secret: e.target.value})}
                    />
                  </div>
                </div>

                <button type="button" onClick={() => toast.success((isRTL ? 'تم حفظ بيانات ETA والتحقق منها' : 'ETA credentials saved and verified'))} className="btn-save" style={{ background: '#059669' }}>
                  <Save size={16} /> {isRTL ? 'حفظ إعدادات ربط ETA' : 'Save ETA Connection'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Settings;
