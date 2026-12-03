import { isValidCustomerEmail } from '../utils/customerValidation';
import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import api from '../services/api';
import toast from 'react-hot-toast';
import { Plus, User, Building, Building2, Mail, Phone, MapPin, Download, UploadCloud, FileText, Sparkles, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import DataTable from '../components/Common/DataTable';
import Modal from '../components/Common/Modal';
import FileUploader from '../components/Common/FileUploader';
import ActivityTimeline from '../components/Common/ActivityTimeline';
import Customer360Workspace from '../components/Customers/Customer360Workspace';
import { exportCustomersToExcel } from '../utils/excelExport';

import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const Customers = ({ mode = 'customers' }) => {
  // 'keepers' behaves exactly like 'owners' (same rules, privacy and number-request flow) but stores entity_type 'keeper'.
  const keepersMode = mode === 'keepers';
  const ownersMode = mode === 'owners' || keepersMode;
  const ownerEntityType = keepersMode ? 'keeper' : 'vendor';
  const personWord = (ar, en) => (isRTL ? ar : en);
  const { user } = useAuth();
  const { t, isRTL } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    customers, fetchCustomers,
    users, fetchUsers,
    leadSources, fetchLeadSources,
    customerClassifications, fetchCustomerClassifications,
    customerAreas, fetchCustomerAreas,
    loading
  } = useData();
  const isRealEstate = user?.template_name === 'real_estate';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);

  // Bulk Excel import (Ali 2026-11-29): download a template, fill it, upload it.
  const [showImportModal, setShowImportModal] = useState(false);
  const [importRows, setImportRows] = useState(null);
  const [importFileName, setImportFileName] = useState('');
  const [importParseError, setImportParseError] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [isViewingDetails, setIsViewingDetails] = useState(false);
  const [relatedUnits, setRelatedUnits] = useState([]);
  const [loadingRel, setLoadingRel] = useState(false);
  const [matchedUnits, setMatchedUnits] = useState([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState(null);

  // UI Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState('all'); // all, customer, vendor, broker
  const [sourceFilter, setSourceFilter] = useState('all');
  const [classificationFilter, setClassificationFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [roomsFilter, setRoomsFilter] = useState('');

  // Quick Classification Modal State
  const [showQuickClassificationModal, setShowQuickClassificationModal] = useState(false);
  const [newClassificationName, setNewClassificationName] = useState('');
  const [newClassificationColor, setNewClassificationColor] = useState('#6366f1');
  const [savingClassification, setSavingClassification] = useState(false);

  // Quick Area Modal State
  const [showQuickAreaModal, setShowQuickAreaModal] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaColor, setNewAreaColor] = useState('#0ea5e9');
  const [savingArea, setSavingArea] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    company_name: '',
    email: '',
    phone: '',
    address: '',
    status: 'lead',
    source_id: '',
    classification_id: '',
    area_id: '',
    manager_id: '',
    entity_type: ownersMode ? ownerEntityType : 'customer',
    budget_min: 0,
    budget_max: 0,
    preferred_area_min: 0,
    preferred_area_max: 0,
    preferred_location: '',
    preferred_rooms: 0
  });

  // Collapsible Form Sections State
  const [expandedSections, setExpandedSections] = useState({
    basic: true,
    lead: true,
    property: true,
    additional: false,
    supervisory: false
  });
  const [formErrors, setFormErrors] = useState({});

  const toggleSection = (key) => {
    setExpandedSections(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Owners screen: owned-unit counts per owner (units already carry vendor_id and status).
  const [ownerUnits, setOwnerUnits] = useState([]);
  const loadOwnerUnits = () => {
    api.get('/re-units').then(r => setOwnerUnits(Array.isArray(r.data?.data) ? r.data.data : [])).catch(() => setOwnerUnits([]));
  };
  useEffect(() => { if (ownersMode) loadOwnerUnits(); }, [ownersMode]);
  const ownerStats = (id) => {
    const mine = ownerUnits.filter(u => u.vendor_id && String(u.vendor_id) === String(id));
    const sold = mine.filter(u => ['Contracted', 'Handed Over'].includes(u.status) && String(u.transaction_type || 'sale').toLowerCase() !== 'rent').length;
    const rented = mine.filter(u => ['Contracted', 'Handed Over'].includes(u.status) && String(u.transaction_type || '').toLowerCase() === 'rent').length;
    return { total: mine.length, sold, rented };
  };

  useEffect(() => {
    fetchCustomers();
    if (users.length === 0) fetchUsers();
    if (leadSources.length === 0) fetchLeadSources();
    if (!customerClassifications || customerClassifications.length === 0) fetchCustomerClassifications();
    if (!customerAreas || customerAreas.length === 0) fetchCustomerAreas();
  }, []);

  useEffect(() => {
    const c360Id = searchParams.get('customer360') || searchParams.get('id');
    if (c360Id) {
      const found = (customers || []).find(c => String(c.id) === String(c360Id));
      setEditingCustomer(found || { id: c360Id });
      setIsViewingDetails(true);
      setIsModalOpen(true);
    }
  }, [searchParams, customers]);

  useEffect(() => {
      if (isViewingDetails && editingCustomer) {
          if (isRealEstate) {
              const fetchRels = async () => {
                  setLoadingRel(true);
                  try {
                      const uRes = await api.get('/re-units');
                      if (editingCustomer.entity_type === 'vendor' || editingCustomer.entity_type === 'both') {
                          setRelatedUnits(uRes.data.data.filter(u => u.vendor_id === editingCustomer.id));
                      } else {
                          const dRes = await api.get('/deals');
                          const wonUnitsIds = dRes.data.data.filter(d => d.client_id === editingCustomer.id && d.unit_id).map(d => d.unit_id);
                          setRelatedUnits(uRes.data.data.filter(u => wonUnitsIds.includes(u.id)));
                      }
                  } catch(e) {} finally { setLoadingRel(false); }
              };
              fetchRels();

              setLoadingMatches(true);
              api.get(`/re-units/match-customer/${editingCustomer.id}`)
                  .then(res => setMatchedUnits(res.data?.data?.matches || []))
                  .catch(err => {
                      console.error('[Unit Match Fetch Error]', err);
                      setMatchedUnits([]);
                  })
                  .finally(() => setLoadingMatches(false));
          }
      } else {
          setRelatedUnits([]);
          setMatchedUnits([]);
      }
  }, [isViewingDetails, editingCustomer, isRealEstate]);

  const handleOpenModal = (customer = null) => {
    setFormErrors({});
    if (customer) {
      setEditingCustomer(customer);
      setFormData({
        name: customer.name || '',
        company_name: customer.company_name || '',
        email: customer.email || '',
        phone: customer.phone || '',
        phone_hidden: !!customer.phone_hidden,
        address: customer.address || '',
        status: customer.status || 'lead',
        source_id: customer.source_id || '',
        classification_id: customer.classification_id || '',
        area_id: customer.area_id || '',
        manager_id: customer.manager_id || '',
        assigned_to: customer.assigned_to || '',
        entity_type: customer.entity_type || 'customer',
        budget_min: customer.budget_min || 0,
        budget_max: customer.budget_max || 0,
        preferred_area_min: customer.preferred_area_min || 0,
        preferred_area_max: customer.preferred_area_max || 0,
        preferred_location: customer.preferred_location || '',
        preferred_rooms: customer.preferred_rooms || 0
      });
      setExpandedSections({
        basic: true,
        lead: true,
        property: isRealEstate,
        additional: !!customer.address,
        supervisory: !!(customer.assigned_to || customer.manager_id)
      });
    } else {
      setEditingCustomer(null);
      setFormData({
          name: '', company_name: '', email: '', phone: '', address: '', status: 'lead', source_id: '', classification_id: '', area_id: '', manager_id: '', assigned_to: '',
          entity_type: ownersMode ? ownerEntityType : 'customer', budget_min: 0, budget_max: 0, preferred_area_min: 0, preferred_area_max: 0, preferred_location: '', preferred_rooms: 0
      });
      setExpandedSections({
        basic: true,
        lead: true,
        property: isRealEstate,
        additional: false,
        supervisory: false
      });
    }
    setIsModalOpen(true);
  };

  // ------------------------------------------------------------------
  // Bulk Excel import (Ali 2026-11-29)
  // ------------------------------------------------------------------
  const IMPORT_MAX_ROWS = 1000;
  const bulkNorm = (v) => String(v === undefined || v === null ? '' : v)
    .normalize('NFKC')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const bulkHeaderKey = (h) => bulkNorm(String(h).replace(/\(.*?\)/g, ' '));

  const IMPORT_COLUMNS = [
    { key: 'name', ar: 'الاسم', aliases: ['name', 'customer name', 'الاسم', 'اسم العميل'], required: true },
    { key: 'company_name', ar: 'الشركة / جهة العمل', aliases: ['company', 'company_name', 'الشركه', 'جهه العمل'], required: false },
    { key: 'phone', ar: 'رقم التليفون', aliases: ['phone', 'mobile', 'التليفون', 'رقم التليفون', 'الموبايل'], required: false },
    { key: 'email', ar: 'البريد الإلكتروني', aliases: ['email', 'e-mail', 'البريد الالكتروني', 'الايميل'], required: false },
    { key: 'address', ar: 'العنوان', aliases: ['address', 'العنوان'], required: false },
    { key: 'entity_type', ar: 'نوع السجل (عميل/مالك/سمسار/شريك)', aliases: ['entity', 'entity_type', 'type', 'نوع السجل'], required: false },
    { key: 'status', ar: 'الحالة (محتمل/نشط/غير نشط)', aliases: ['status', 'الحاله'], required: false },
    { key: 'source', ar: 'المصدر', aliases: ['source', 'lead source', 'المصدر'], required: false },
    { key: 'classification', ar: 'التصنيف', aliases: ['classification', 'التصنيف'], required: false },
    { key: 'area', ar: 'المنطقة', aliases: ['area', 'المنطقه'], required: false },
    { key: 'manager', ar: 'المسؤول (مدير)', aliases: ['manager', 'المسؤول', 'المدير'], required: false },
    { key: 'budget_min', ar: 'أقل ميزانية', aliases: ['budget min', 'budget_min', 'اقل ميزانيه'], required: false },
    { key: 'budget_max', ar: 'أعلى ميزانية', aliases: ['budget max', 'budget_max', 'اعلي ميزانيه'], required: false },
    { key: 'preferred_area_min', ar: 'أقل مساحة', aliases: ['area min', 'preferred_area_min', 'اقل مساحه'], required: false },
    { key: 'preferred_area_max', ar: 'أعلى مساحة', aliases: ['area max', 'preferred_area_max', 'اعلي مساحه'], required: false },
    { key: 'preferred_location', ar: 'الموقع المفضل', aliases: ['preferred location', 'preferred_location', 'الموقع المفضل'], required: false },
    { key: 'preferred_rooms', ar: 'عدد الغرف المفضل', aliases: ['rooms', 'preferred_rooms', 'الغرف المفضله', 'عدد الغرف المفضل'], required: false }
  ];

  const loadXlsx = () => import('xlsx');

  const handleDownloadImportTemplate = async () => {
    const XLSX = await loadXlsx();
    const headers = IMPORT_COLUMNS.map(c => c.ar);
    const example = [
      'أحمد محمد علي', 'شركة النور', '01001234567', 'ahmed@example.com', 'مدينة نصر، القاهرة',
      'عميل', 'محتمل', '', '', '', '', 500000, 1500000, 90, 150, 'التجمع الخامس', 3
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, example]);
    ws['!cols'] = IMPORT_COLUMNS.map(c => ({ wch: Math.max(14, c.ar.length + 4) }));
    const notes = [
      [isRTL ? 'تعليمات تعبئة ملف استيراد العملاء' : 'How to fill the customer import file'],
      [''],
      [isRTL ? '• العمود المطلوب الوحيد هو الاسم. باقي الأعمدة اختيارية.' : '• The only required column is Name. Everything else is optional.'],
      [isRTL ? '• رقم التليفون: اكتبه كنص (ابدأ بعلامة \' أو خلي صيغة العمود "نص") حتى لا يختفي الصفر الأول.' : '• Phone: write it as text (start with \' or set the column format to Text) so the leading zero is not lost.'],
      [isRTL ? '• نوع السجل: عميل، مالك، سمسار، شريك (customer, vendor, broker, partner). الافتراضي: عميل.' : '• Entity type: customer, vendor, broker, partner. Default: customer.'],
      [isRTL ? '• الحالة: محتمل، نشط، غير نشط (lead, active, inactive). الافتراضي: محتمل.' : '• Status: lead, active, inactive. Default: lead.'],
      [isRTL ? '• المصدر والتصنيف والمنطقة والمسؤول لازم يكونوا مسجلين في النظام بنفس الاسم.' : '• Source, classification, area and manager must already exist in the system under the same name.'],
      [isRTL ? '• لو رقم التليفون أو الإيميل موجود قبل كده في النظام (أو متكرر جوه الملف) الصف هيتخطى وهيظهر في النتيجة، حتى لا يتكرر العملاء.' : '• If the phone or email already exists in the CRM (or repeats inside the file) the row is skipped and listed in the result, so customers are never duplicated.'],
      [isRTL ? '• حد أقصى 1000 عميل في المرة الواحدة.' : '• Up to 1000 customers per import.'],
      [isRTL ? '• احذف صف المثال قبل الرفع.' : '• Delete the example row before uploading.']
    ];
    const wsNotes = XLSX.utils.aoa_to_sheet(notes);
    wsNotes['!cols'] = [{ wch: 110 }];
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(wb, ws, isRTL ? 'العملاء' : 'Customers');
    XLSX.utils.book_append_sheet(wb, wsNotes, isRTL ? 'تعليمات' : 'Instructions');
    XLSX.writeFile(wb, 'tashgheel-customers-import-template.xlsx');
  };

  const handleImportFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportParseError('');
    setImportResult(null);
    try {
      const XLSX = await loadXlsx();
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
      const headerRowIndex = grid.findIndex(r => (r || []).some(c => String(c).trim() !== ''));
      if (headerRowIndex < 0) { setImportParseError(isRTL ? 'الملف فارغ.' : 'The file is empty.'); setImportRows(null); return; }
      const headerCells = grid[headerRowIndex].map(bulkHeaderKey);
      const colIndexByKey = {};
      IMPORT_COLUMNS.forEach(col => {
        const normAliases = col.aliases.map(a => bulkNorm(a));
        const idx = headerCells.findIndex(h => h && normAliases.includes(h));
        if (idx >= 0) colIndexByKey[col.key] = idx;
      });
      const missingRequired = IMPORT_COLUMNS.filter(c => c.required && colIndexByKey[c.key] === undefined);
      if (missingRequired.length) {
        setImportParseError(isRTL
          ? `أعمدة مطلوبة غير موجودة في الملف: ${missingRequired.map(c => c.ar).join('، ')}. حمّل التمبلت الجديد واملاه.`
          : `Required columns are missing: ${missingRequired.map(c => c.ar).join(', ')}. Download the template and fill it.`);
        setImportRows(null);
        return;
      }
      const rows = [];
      for (let r = headerRowIndex + 1; r < grid.length; r++) {
        const cells = grid[r] || [];
        if (!cells.some(c => String(c).trim() !== '')) continue;
        const row = { row: r + 1 };
        IMPORT_COLUMNS.forEach(col => {
          const idx = colIndexByKey[col.key];
          row[col.key] = idx === undefined ? '' : cells[idx];
        });
        rows.push(row);
      }
      if (!rows.length) { setImportParseError(isRTL ? 'لا توجد صفوف بيانات في الملف.' : 'No data rows found in the file.'); setImportRows(null); return; }
      if (rows.length > IMPORT_MAX_ROWS) {
        setImportParseError(isRTL
          ? `الملف فيه ${rows.length} صف. الحد الأقصى ${IMPORT_MAX_ROWS} عميل في المرة الواحدة، قسّم الملف.`
          : `The file has ${rows.length} rows. The maximum is ${IMPORT_MAX_ROWS} customers per import; split the file.`);
        setImportRows(null);
        return;
      }
      setImportRows(rows);
      setImportFileName(file.name);
    } catch (err) {
      console.error('[Customer Import Parse Error]', err);
      setImportParseError(isRTL ? 'تعذر قراءة الملف. تأكد أنه ملف Excel (.xlsx) سليم.' : 'Could not read the file. Make sure it is a valid Excel (.xlsx) file.');
      setImportRows(null);
    }
  };

  const resetImportState = () => {
    setImportRows(null);
    setImportFileName('');
    setImportParseError('');
    setImportResult(null);
    setImporting(false);
  };

  const handleRunImport = async () => {
    if (!importRows?.length || importing) return;
    setImporting(true);
    setImportResult(null);
    try {
      const payloadRows = importRows.map(r => ({
        row: r.row,
        name: r.name, company_name: r.company_name, phone: r.phone, email: r.email, address: r.address,
        entity_type: r.entity_type, status: r.status, source: r.source, classification: r.classification,
        area: r.area, manager: r.manager, budget_min: r.budget_min, budget_max: r.budget_max,
        preferred_area_min: r.preferred_area_min, preferred_area_max: r.preferred_area_max,
        preferred_location: r.preferred_location, preferred_rooms: r.preferred_rooms
      }));
      const res = await api.post('/customers/bulk-import', { rows: payloadRows, screen: keepersMode ? 'keepers' : (ownersMode ? 'owners' : 'customers') });
      const data = res.data?.data || {};
      setImportResult({
        total: data.total ?? importRows.length,
        created: data.created || [],
        errors: data.errors || [],
        skippedDuplicates: data.skipped_duplicates || []
      });
      if ((data.created || []).length > 0) {
        toast.success(isRTL ? `تم تسجيل ${data.created.length} عميل` : `${data.created.length} customers registered`);
        fetchCustomers();
      }
      if ((data.errors || []).length > 0) {
        toast.error(isRTL ? `${data.errors.length} صف فشل، راجع التفاصيل بالأسفل` : `${data.errors.length} rows failed, see details below`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل الاستيراد' : 'Import failed'));
    } finally {
      setImporting(false);
    }
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();

    // Required Field Validation: Full Name
    if (!formData.name || !formData.name.trim()) {
      setFormErrors({ name: t('customers.nameRequired', 'Customer Full Name is required') });
      setExpandedSections(prev => ({ ...prev, basic: true }));
      toast.error(t('customers.nameRequired', 'Customer Full Name is required'));
      setTimeout(() => {
        const el = document.getElementById('customer-input-name');
        if (el) {
          el.focus();
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
      return;
    }

    if (!isValidCustomerEmail(formData.email)) {
      const message = t('customers.emailInvalid');
      setFormErrors({ email: message });
      setExpandedSections(prev => ({ ...prev, basic: true }));
      toast.error(message);
      document.getElementById('customer-input-email')?.focus();
      return;
    }

    setFormErrors({});

    try {
      const payload = {
        ...formData,
        classification_id: formData.classification_id ? Number(formData.classification_id) : null,
        area_id: formData.area_id ? Number(formData.area_id) : null
      };
      if (editingCustomer) {
        await api.put(`/customers/${editingCustomer.id}`, payload);
        toast.success(t('customers.customerUpdated', 'Customer updated successfully'));
      } else {
        await api.post('/customers', payload);
        toast.success(t('customers.customerAdded', 'Customer added successfully'));
      }
      fetchCustomers(false); // Refresh list without full loading spinner
      setIsModalOpen(false);
    } catch (err) {
      const dup = err.response?.data;
      if (ownersMode && !keepersMode && !editingCustomer && dup?.code === 'DUPLICATE_CUSTOMER_PHONE' && dup?.data?.existing_id && dup?.data?.same_branch) {
        const nm = dup.data.existing_name || '';
        const ok = window.confirm(isRTL
          ? `الرقم ده مسجل بالفعل باسم "${nm}". تحوله إلى عميل ومالك بدل ما نضيف سجل جديد؟`
          : `This phone number already belongs to "${nm}". Mark that contact as customer and owner instead of adding a new record?`);
        if (ok) {
          try {
            await api.post(`/customers/${dup.data.existing_id}/make-owner`);
            toast.success(isRTL ? 'تم تحويله إلى عميل ومالك' : 'Contact is now a customer and owner');
            fetchCustomers(false);
            setIsModalOpen(false);
          } catch (e2) {
            toast.error(e2.response?.data?.message_ar || e2.response?.data?.message || t('common.errorOccurred', 'Something went wrong, please try again'));
          }
          return;
        }
      }
      const serverMessage = err.response?.data?.message_ar || err.response?.data?.message;
      toast.error(serverMessage || t('common.errorOccurred', 'Something went wrong, please try again'));
    }
  };

  const handleDelete = async (id) => {
    if (user?.role !== 'admin') {
        toast.error(t('customers.accessDeniedAdmin', 'Access Denied: Only Admins can delete data.'));
        return;
    }
    if (window.confirm(t('customers.confirmDeleteCritical', 'CRITICAL: Are you sure you want to delete this client? This action is permanent.'))) {
      try {
        await api.delete(`/customers/${id}`);
        toast.success(t('customers.recordDeletedPermanent', 'Record deleted permanently.'));
        fetchCustomers(false);
      } catch (err) {
        toast.error(t('customers.failedToDelete', 'Failed to delete.'));
      }
    }
  };

  // Filtered Data Logic (Instant Client-side Search & Filter)
  const filteredCustomers = (customers || []).filter(c => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q ||
        c.name?.toLowerCase().includes(q) ||
        c.phone?.includes(q) ||
        c.meta_form_name?.toLowerCase().includes(q) ||
        c.company_name?.toLowerCase().includes(q) ||
        c.notes?.toLowerCase().includes(q) ||
        c.address?.toLowerCase().includes(q);

    const matchesEntity = ownersMode
      ? (keepersMode ? c.entity_type === 'keeper' : (c.entity_type === 'vendor' || c.entity_type === 'both'))
      : (c.entity_type === 'keeper' ? false : entityFilter === 'all' ? !(isRealEstate && c.entity_type === 'vendor') : (c.entity_type === entityFilter || (entityFilter === 'vendor' && c.entity_type === 'both') || (entityFilter === 'customer' && c.entity_type === 'both')));
    const matchesRooms = !roomsFilter || c.preferred_rooms === parseInt(roomsFilter);
    const matchesSource = sourceFilter === 'all' ||
        (sourceFilter === 'direct' && (!c.source_id || c.source_name === 'Direct')) ||
        String(c.source_id) === String(sourceFilter) ||
        c.source_name?.toLowerCase() === sourceFilter.toLowerCase();

    const matchesClassification = classificationFilter === 'all' ||
        (classificationFilter === 'unclassified' ? !c.classification_id : String(c.classification_id) === String(classificationFilter));

    const matchesArea = areaFilter === 'all' ||
        (areaFilter === 'no_area' ? !c.area_id : String(c.area_id) === String(areaFilter));

    return matchesSearch && matchesEntity && matchesRooms && matchesSource && matchesClassification && matchesArea;
  }).sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });

  const getStatusLabel = (s) => {
    switch (s) {
      case 'lead': return t('customers.statusLead', 'Lead');
      case 'active': return t('customers.statusActive', 'Active Client');
      case 'inactive': return t('customers.statusInactive', 'Inactive');
      default: return s;
    }
  };

  const [numberModal, setNumberModal] = useState(null);
  const requestNumber = async (item) => {
    try {
      await api.post('/sensitive-requests', { type: 'owner_number', customer_id: item.id });
      toast.success(isRTL ? 'تم إرسال طلب الرقم للسيلز أدمن' : 'Number request sent to the sales admin');
      fetchCustomers(false);
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'تعذر إرسال الطلب' : 'Could not send the request'));
    }
  };
  const revealNumber = async (item) => {
    if (!window.confirm(isRTL ? 'الرقم هيظهر مرة واحدة بس. تكمل؟' : 'The number is shown only once. Continue?')) return;
    try {
      const res = await api.post(`/sensitive-requests/${item.my_number_request_id}/reveal`);
      setNumberModal(res.data.data);
      fetchCustomers(false);
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'الرقم مش متاح' : 'Number not available'));
    }
  };

  const columns = [
    {
      key: 'name',
      label: ownersMode ? (keepersMode ? (isRTL ? 'اسم الكيبر' : 'Keeper Name') : (isRTL ? 'اسم المالك' : 'Owner Name')) : t('customers.customerName', 'Customer Name'),
      render: (val, item) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)', flexShrink: 0 }}>
            <User size={16} />
          </div>
          <div>
            <span style={{ fontWeight: '700' }}>{val}</span>
            {item.email && <div style={{ fontSize: '11px', color: '#64748b' }}>{item.email}</div>}
          </div>
        </div>
      )
    },
    {
      key: 'phone',
      label: t('customers.phone', 'Phone / Mobile'),
      render: (val, item) => item?.phone_hidden ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="num-en" style={{ letterSpacing: 2, color: '#94a3b8', direction: 'ltr' }}>•••• ••• ••••</span>
          {item.my_number_request === 'pending' ? (
            <span style={{ fontSize: 11, fontWeight: 700, color: '#b45309', background: '#fef3c7', borderRadius: 999, padding: '2px 8px' }}>{isRTL ? 'بانتظار الموافقة' : 'Awaiting approval'}</span>
          ) : item.my_number_request === 'approved' ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); revealNumber(item); }} style={{ fontSize: 11, fontWeight: 700, color: '#047857', background: '#d1fae5', border: '1px solid #6ee7b7', borderRadius: 999, padding: '2px 10px', cursor: 'pointer' }}>{isRTL ? 'عرض الرقم (مرة واحدة)' : 'Show number (once)'}</button>
          ) : (
            <button type="button" onClick={(e) => { e.stopPropagation(); requestNumber(item); }} style={{ fontSize: 11, fontWeight: 700, color: '#4338ca', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: 999, padding: '2px 10px', cursor: 'pointer' }}>{item.my_number_request === 'rejected' ? (isRTL ? 'اتـرفض - اطلب تاني' : 'Rejected - request again') : (isRTL ? 'طلب رقم' : 'Request number')}</button>
          )}
        </span>
      ) : val ? (
        <span className="num-en" style={{ fontWeight: '700', direction: 'ltr', display: 'inline-block', color: '#1e293b' }}>{val}</span>
      ) : <span style={{ color: '#94a3b8' }}>—</span>
    },
    {
      key: 'created_at',
      label: t('customers.entryDate', 'Entry Date'),
      render: (val) => val ? (
        <span className="num-en" style={{ fontSize: '12px', color: '#475569', fontWeight: '600', whiteSpace: 'nowrap' }}>
          {new Date(val).toLocaleDateString(isRTL ? 'ar-EG' : 'en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
          })}
        </span>
      ) : <span style={{ color: '#94a3b8' }}>—</span>
    },
    {
      key: 'classification_name',
      label: t('customers.classification', 'Classification'),
      render: (val, item) => val ? (
        <span style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '3px 10px',
          borderRadius: '9999px',
          fontSize: '11px',
          fontWeight: '700',
          backgroundColor: `${item.classification_color || '#6366f1'}15`,
          color: item.classification_color || '#6366f1',
          border: `1px solid ${item.classification_color || '#6366f1'}35`
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: item.classification_color || '#6366f1' }}></span>
          {val}
        </span>
      ) : (
        <span style={{ color: '#94a3b8', fontSize: '12px', fontStyle: 'italic' }}>—</span>
      )
    },
    {
      key: 'area_name',
      label: t('customers.area', 'Area'),
      render: (val, item) => val ? (
        <span style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '3px 10px',
          borderRadius: '9999px',
          fontSize: '11px',
          fontWeight: '700',
          backgroundColor: `${item.area_color || '#0ea5e9'}15`,
          color: item.area_color || '#0ea5e9',
          border: `1px solid ${item.area_color || '#0ea5e9'}35`
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: item.area_color || '#0ea5e9' }}></span>
          {val}
        </span>
      ) : (
        <span style={{ color: '#94a3b8', fontSize: '12px', fontStyle: 'italic' }}>—</span>
      )
    },
    { key: 'company_name', label: t('customers.companyJob', 'Company / Job') },
    {
      key: 'source_name',
      label: t('customers.source', 'Source'),
      render: (val, item) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
          <span style={{ fontWeight: '600' }}>{val ? (isRTL && val === 'Direct' ? 'مباشر' : val) : t('customers.directOther', 'Direct / Other')}</span>
          {item.meta_form_name && (
            <div style={{ fontSize: '11px', color: '#4f46e5', fontWeight: '700', background: '#eef2ff', padding: '2px 6px', borderRadius: '4px', display: 'inline-block' }}>
              📋 {item.meta_form_name}
            </div>
          )}
          {item.linked_unit_id && (item.linked_unit_number || item.linked_unit_name) && (
            <div
              onClick={() => item.linked_deal_id && navigate(`/deals?deal_id=${item.linked_deal_id}`)}
              style={{ fontSize: '11px', color: '#0369a1', fontWeight: 800, background: '#f0f9ff', border: '1px solid #bae6fd', padding: '2px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: item.linked_deal_id ? 'pointer' : 'default' }}
              title={item.linked_unit_name || item.linked_unit_number}
            >
              <Building2 size={11} />
              <span className="num-en">{item.linked_unit_number || item.linked_unit_name}</span>
              {item.linked_deal_stage && <span style={{ color: '#4f46e5' }}>({item.linked_deal_stage})</span>}
            </div>
          )}
          {!item.linked_unit_id && item.pf_listing_reference && (
            <div
              onClick={() => item.linked_deal_id && navigate(`/deals?deal_id=${item.linked_deal_id}`)}
              style={{ fontSize: '11px', color: '#b45309', fontWeight: 700, background: '#fffbeb', border: '1px solid #fde68a', padding: '2px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: item.linked_deal_id ? 'pointer' : 'default' }}
            >
              <Building2 size={11} />
              <span>PF: <span className="num-en">{item.pf_listing_reference}</span></span>
            </div>
          )}
        </div>
      )
    },
    {
      key: 'manager_name',
      label: t('customers.manager', 'Director/Manager'),
      render: (val) => val || t('customers.unassigned', 'Not Assigned')
    },
    {
      key: 'status',
      label: t('common.status', 'Status'),
      render: (val) => (
        <span className={`status-badge`}>{getStatusLabel(val)}</span>
      )
    }
  ];

  const ownerColumns = [
    columns[0],
    columns[1],
    {
      key: 'entity_type',
      label: isRTL ? 'النوع' : 'Type',
      render: (val) => (
        <span style={{ fontSize: 12, fontWeight: 700, color: val === 'both' ? '#7c3aed' : '#0f766e' }}>
          {val === 'both' ? (isRTL ? 'عميل ومالك' : 'Customer & Owner') : (val === 'keeper' ? (isRTL ? 'كيبر' : 'Keeper') : (isRTL ? 'مالك' : 'Owner'))}
        </span>
      )
    },
    {
      key: 'id',
      label: isRTL ? 'الوحدات' : 'Units',
      render: (val) => {
        const st = ownerStats(val);
        if (!st.total) return <span style={{ color: '#94a3b8' }}>—</span>;
        return (
          <span style={{ fontSize: 12, fontWeight: 700 }}>
            <span className="num-en">{st.total}</span> {isRTL ? 'وحدة' : (st.total === 1 ? 'unit' : 'units')}
            {(st.sold > 0 || st.rented > 0) && (
              <span style={{ color: '#64748b', fontWeight: 600 }}>
                {' · '}{st.sold > 0 && <>{isRTL ? 'مباع' : 'sold'} <span className="num-en">{st.sold}</span></>}
                {st.sold > 0 && st.rented > 0 && ' · '}
                {st.rented > 0 && <>{isRTL ? 'مؤجر' : 'rented'} <span className="num-en">{st.rented}</span></>}
              </span>
            )}
          </span>
        );
      }
    },
    columns[2],
    columns.find(c => c.key === 'manager_name')
  ].filter(Boolean);

  return (
    <div className="customers-page">
      <style>{`
        .page-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 24px;
        }
        .btn-add {
          background-color: var(--primary);
          color: white;
          padding: 10px 20px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          gap: 8px;
          font-weight: 600;
          transition: background 0.2s;
        }
        .btn-add:hover { background-color: var(--primary-hover); }

        /* Form Styles */
        .form-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
        }
        .form-group { margin-bottom: 16px; }
        .form-group.full { grid-column: span 2; }
        .form-group label {
          display: block;
          margin-bottom: 6px;
          font-size: 14px;
          font-weight: 500;
          color: var(--text-main);
        }
        .form-group input, .form-group textarea, .form-group select {
          width: 100%;
          padding: 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          font-size: 14px;
          background: var(--bg-main);
          outline: none;
        }
        .form-group input:focus { border-color: var(--primary); }

        .btn-cancel {
          background: #f1f5f9;
          color: var(--text-muted);
          padding: 10px 20px;
          border-radius: 8px;
          font-weight: 600;
        }
        .btn-save {
          background: var(--primary);
          color: white;
          padding: 10px 20px;
          border-radius: 8px;
          font-weight: 600;
        }
      `}</style>

      <div className="page-header">
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>
            {ownersMode ? (keepersMode ? (isRTL ? 'الكيبرز' : 'Keepers') : (isRTL ? 'الملاك' : 'Owners')) : (isRealEstate ? t('customers.leadsTitle', 'Leads & Prospective Buyers') : t('customers.title', 'Customers'))}
          </h2>
          <p style={{ color: 'var(--text-muted)' }}>
            {ownersMode
              ? (keepersMode ? (isRTL ? 'كيبرز الوحدات ومتابعتهم.' : 'Property keepers and follow-up.') : (isRTL ? 'ملاك الوحدات، وحداتهم، ومتابعتهم.' : 'Property owners, their units and follow-up.'))
              : isRealEstate
              ? t('customers.leadsSubtitle', 'Manage your real estate interests and potential buyers.')
              : t('customers.subtitle', 'Manage your leads and active clients.')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button
            onClick={() => exportCustomersToExcel(filteredCustomers, `customers_${new Date().toISOString().slice(0,10)}`)}
            style={{
              background: '#ecfdf5', color: '#059669', border: '1.5px solid #a7f3d0',
              padding: '10px 18px', borderRadius: '8px', display: 'flex', alignItems: 'center',
              gap: '8px', fontWeight: '700', cursor: 'pointer', fontSize: '13px'
            }}
            title={t('customers.exportExcel', 'Export Excel')}
          >
            <Download size={18} /> {t('customers.exportExcel', 'Export Excel')}
          </button>
          <button
            onClick={() => setShowImportModal(true)}
            style={{
              background: '#eef2ff', color: '#4f46e5', border: '1.5px solid #c7d2fe',
              padding: '10px 18px', borderRadius: '8px', display: 'flex', alignItems: 'center',
              gap: '8px', fontWeight: '700', cursor: 'pointer', fontSize: '13px'
            }}
            title={isRTL ? 'استيراد من Excel' : 'Import from Excel'}
          >
            <UploadCloud size={18} /> {isRTL ? 'استيراد من Excel' : 'Import from Excel'}
          </button>
          <button label="add customer control" className="btn-add" onClick={() => handleOpenModal()}>
            <Plus size={20} />
            {ownersMode ? (keepersMode ? (isRTL ? 'إضافة كيبر' : 'Add Keeper') : (isRTL ? 'إضافة مالك' : 'Add Owner')) : (isRealEstate ? t('customers.addLeadVendor', 'Add New Lead / Vendor') : t('customers.addCustomer', 'Add Customer'))}
          </button>
        </div>
      </div>

      {/* Bulk Import from Excel Modal (Ali 2026-11-29) */}
      <Modal isOpen={!!numberModal} onClose={() => setNumberModal(null)} title={isRTL ? 'رقم المالك (مرة واحدة)' : 'Owner number (one time)'} maxWidth="420px">
        <div style={{ textAlign: 'center', padding: 8 }}>
          <div style={{ fontWeight: 800, marginBottom: 10 }}>{numberModal?.name}</div>
          <div className="num-en" dir="ltr" style={{ fontSize: 26, fontWeight: 800, letterSpacing: 1 }}>{numberModal?.phone || '—'}</div>
          <div style={{ marginTop: 12, fontSize: 12, color: '#b45309' }}>{isRTL ? 'انسخه دلوقتي، مش هيظهر تاني. لو احتجته تاني اعمل طلب جديد.' : 'Copy it now. It will not be shown again; make a new request if needed.'}</div>
        </div>
      </Modal>
      <Modal
        isOpen={showImportModal}
        onClose={() => { setShowImportModal(false); resetImportState(); }}
        title={isRTL ? 'استيراد عملاء من Excel' : 'Import customers from Excel'}
      >
        <div>
          <div style={{ padding: 16, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', border: '1px solid var(--border)', borderRadius: 12 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>{isRTL ? '1) حمّل التمبلت واملاه' : '1) Download the template and fill it'}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{isRTL ? 'فيه كل حقول شاشة إضافة العميل + ورقة تعليمات.' : 'It has every field of the add-customer form plus an instructions sheet.'}</div>
            </div>
            <button type="button" onClick={handleDownloadImportTemplate} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, border: '2px solid var(--border)', background: 'white', color: 'var(--primary)', fontWeight: 800, cursor: 'pointer' }}>
              <FileText size={17} /> {isRTL ? 'تحميل التمبلت' : 'Download template'}
            </button>
          </div>

          <div style={{ padding: 16, marginBottom: 16, border: '1px solid var(--border)', borderRadius: 12 }}>
            <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>{isRTL ? '2) ارفع الملف بعد ما تملاه' : '2) Upload the filled file'}</div>
            <label style={{ border: '2px dashed #cbd5e1', borderRadius: 12, padding: '18px 14px', textAlign: 'center', background: '#f8fafc', cursor: 'pointer', display: 'block' }}>
              <UploadCloud size={22} style={{ color: 'var(--primary)', marginBottom: 6 }} />
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>
                {importFileName || (isRTL ? 'اضغط لاختيار ملف Excel (.xlsx)' : 'Click to choose an Excel file (.xlsx)')}
              </div>
              <input type="file" accept=".xlsx,.xls" onChange={handleImportFileSelected} style={{ display: 'none' }} />
            </label>
            {importParseError && <div role="alert" style={{ marginTop: 10, padding: 12, borderRadius: 10, background: '#fef2f2', color: '#991b1b', fontSize: 13, fontWeight: 700 }}>{importParseError}</div>}
            {importRows && (
              <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: '#f0fdf4', color: '#166534', fontSize: 13, fontWeight: 700 }}>
                {isRTL ? `تم قراءة ${importRows.length} عميل من الملف.` : `Read ${importRows.length} customers from the file.`}
              </div>
            )}
          </div>

          {importRows && !importResult && (
            <div style={{ padding: 16, marginBottom: 16, border: '1px solid var(--border)', borderRadius: 12 }}>
              <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>{isRTL ? 'معاينة أول الصفوف' : 'Preview of the first rows'}</div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr>
                      {[isRTL ? 'صف' : 'Row', isRTL ? 'الاسم' : 'Name', isRTL ? 'التليفون' : 'Phone', isRTL ? 'النوع' : 'Type', isRTL ? 'المصدر' : 'Source'].map(h => (
                        <th key={h} style={{ textAlign: isRTL ? 'right' : 'left', padding: '6px 8px', borderBottom: '2px solid var(--border)', color: 'var(--text-muted)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 8).map(r => (
                      <tr key={r.row}>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{r.row}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.name || '')}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.phone || '')}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.entity_type || '')}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.source || '')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {importRows.length > 8 && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>{isRTL ? `…و ${importRows.length - 8} صف إضافي` : `…and ${importRows.length - 8} more rows`}</div>}
              </div>
            </div>
          )}

          {importResult && (
            <div style={{ padding: 16, border: '1px solid var(--border)', borderRadius: 12 }}>
              <div style={{ fontWeight: 900, color: 'var(--text-main)', marginBottom: 10, fontSize: 15 }}>{isRTL ? 'نتيجة الاستيراد' : 'Import result'}</div>
              <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                <div style={{ color: '#166534', fontWeight: 800 }}>✅ {isRTL ? `تم تسجيل ${importResult.created.length} عميل من ${importResult.total}` : `Registered ${importResult.created.length} of ${importResult.total} customers`}</div>
                {importResult.skippedDuplicates.length > 0 && (
                  <div style={{ color: '#b45309' }}>
                    ⚠️ {isRTL ? `صفوف اتخطت لتكرار التليفون أو الإيميل (${importResult.skippedDuplicates.length}): ` : `Rows skipped for duplicate phone/email (${importResult.skippedDuplicates.length}): `}
                    {importResult.skippedDuplicates.slice(0, 10).map(d => `${d.name || ''} (${isRTL ? 'صف' : 'row'} ${d.row})`).join('، ')}{importResult.skippedDuplicates.length > 10 ? '…' : ''}
                  </div>
                )}
                {importResult.errors.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ color: '#991b1b', fontWeight: 800, marginBottom: 6 }}>❌ {isRTL ? `صفوف فشلت (${importResult.errors.length}):` : `Failed rows (${importResult.errors.length}):`}</div>
                    <div style={{ maxHeight: 200, overflowY: 'auto', display: 'grid', gap: 4 }}>
                      {importResult.errors.map((er, idx) => (
                        <div key={idx} style={{ padding: '8px 10px', borderRadius: 8, background: '#fef2f2', color: '#991b1b', fontSize: 12 }}>
                          <strong>{isRTL ? 'صف' : 'Row'} {er.row}{er.name ? ` (${er.name})` : ''}:</strong> {er.message}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
            <button type="button" onClick={handleRunImport} disabled={!importRows?.length || importing} className="btn-primary-premium" style={{ flex: 1, justifyContent: 'center', height: '50px', opacity: (!importRows?.length || importing) ? 0.6 : 1 }}>
              {importing
                ? (isRTL ? 'جاري الاستيراد...' : 'Importing...')
                : (isRTL ? (ownersMode ? `تسجيل ${importRows?.length || 0} مالك` : `تسجيل ${importRows?.length || 0} عميل`) : (ownersMode ? `Register ${importRows?.length || 0} owners` : `Register ${importRows?.length || 0} customers`))}
            </button>
            <button type="button" onClick={() => { setShowImportModal(false); resetImportState(); }} style={{ padding: '0 28px', borderRadius: '12px', border: '2px solid var(--border)', fontWeight: 800, color: 'var(--text-muted)' }}>
              {isRTL ? 'إغلاق' : 'Close'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Filter Bar */}
      <div className="filter-bar">
        <div className="search-box">
          <Phone size={18} className="search-icon" />
          <input
            type="text"
            placeholder={ownersMode ? (isRTL ? 'بحث بالاسم أو رقم الهاتف أو الملاحظات...' : 'Search by name, phone, or notes...') : t('customers.searchPlaceholder', 'Search by Name, Phone, Form Name, or Notes...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {!ownersMode && <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
          <option value="all">{t('customers.allSources', 'All Sources')}</option>
          {(leadSources || []).map(s => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
          <option value="direct">{t('customers.directOther', 'Direct / Other')}</option>
        </select>}

        {!ownersMode && <select value={classificationFilter} onChange={(e) => setClassificationFilter(e.target.value)}>
          <option value="all">{t('customers.allClassifications', 'All Classifications')}</option>
          <option value="unclassified">{t('customers.unclassified', 'Unclassified')}</option>
          {(customerClassifications || []).map(cc => (
            <option key={cc.id} value={cc.id}>{cc.name}</option>
          ))}
        </select>}

        {!ownersMode && <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
          <option value="all">{t('customers.allAreas', 'All Areas')}</option>
          <option value="no_area">{t('customers.noArea', 'No Area')}</option>
          {(customerAreas || []).map(ca => (
            <option key={ca.id} value={ca.id}>{ca.name}</option>
          ))}
        </select>}

        {!ownersMode && <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
          <option value="all">{t('customers.allEntities', 'All Entities')}</option>
          <option value="customer">{t('customers.entityCustomer', 'Customers (Buyers)')}</option>
          <option value="vendor">{isRTL ? 'الملاك' : 'Owners'}</option>
          <option value="broker">{t('customers.entityBroker', 'Brokers')}</option>
        </select>}

        {isRealEstate && !ownersMode && (
          <select value={roomsFilter} onChange={(e) => setRoomsFilter(e.target.value)}>
            <option value="">{t('customers.preferredRooms', 'Preferred Rooms')}</option>
            <option value="1">{t('customers.room', '1 Room')}</option>
            <option value="2">{t('customers.rooms2', '2 Rooms')}</option>
            <option value="3">{t('customers.rooms3', '3 Rooms')}</option>
            <option value="4">{t('customers.rooms4Plus', '4+ Rooms')}</option>
          </select>
        )}
      </div>

      <style>{`
        .filter-bar {
            display: flex;
            gap: 12px;
            margin-bottom: 20px;
            background: var(--glass-bg);
            padding: 12px;
            border-radius: 12px;
            border: 1px solid var(--glass-border);
        }
        .search-box {
            position: relative;
            flex: 1;
        }
        .search-box input {
            width: 100%;
            padding: 10px 10px 10px 40px;
            border: 1px solid var(--border);
            border-radius: 10px;
            background: var(--bg-main);
        }
        .search-icon {
            position: absolute;
            left: 12px;
            top: 50%;
            transform: translateY(-50%);
            color: var(--text-muted);
        }
        .filter-bar select {
            padding: 0 16px;
            border-radius: 10px;
            border: 1px solid var(--border);
            background: var(--bg-main);
            min-width: 160px;
        }

        /* Customer Form Collapsible Sections */
        .customer-form-section {
          border: 1px solid var(--border);
          border-radius: 12px;
          margin-bottom: 12px;
          background: #ffffff;
          overflow: hidden;
          transition: all 0.2s ease;
        }
        .customer-form-section.expanded {
          border-color: #cbd5e1;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
        }
        .customer-form-section-header {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 16px;
          background: #f8fafc;
          border: none;
          cursor: pointer;
          font-family: inherit;
          color: #1e293b;
          text-align: inherit;
          transition: background 0.15s;
        }
        .customer-form-section-header:hover {
          background: #f1f5f9;
        }
        .customer-form-section-header:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: -2px;
        }
        .section-title-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .section-icon {
          color: var(--primary);
        }
        .section-title {
          font-size: 13.5px;
          font-weight: 800;
          color: #1e293b;
        }
        .section-badge {
          font-size: 10.5px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 6px;
        }
        .section-badge.required {
          background: #fef2f2;
          color: #dc2626;
        }
        .section-badge.re-badge {
          background: #eff6ff;
          color: #2563eb;
        }
        .customer-form-section-content {
          padding: 16px;
          border-top: 1px solid var(--border);
          background: #ffffff;
        }
      `}</style>

      <DataTable
        title={ownersMode ? (keepersMode ? (isRTL ? 'قائمة الكيبرز' : 'Keepers') : (isRTL ? 'قائمة الملاك' : 'Owners')) : (isRealEstate ? t('customers.prospectiveBuyers', 'Prospective Buyers') : t('customers.customerDirectory', 'Customer Directory'))}
        columns={ownersMode ? ownerColumns : columns}
        data={filteredCustomers}
        loading={loading}
        onEdit={handleOpenModal}
        onDelete={handleDelete}
        actions={(item) => (
          <button
            onClick={() => {
                setEditingCustomer(item);
                setIsViewingDetails(true);
                setIsModalOpen(true);
            }}
            style={{
                padding: '6px 12px', background: 'rgba(79, 70, 229, 0.1)',
                color: 'var(--primary)', border: 'none', borderRadius: '6px',
                fontSize: '12px', fontWeight: '800', cursor: 'pointer'
            }}
          >
            {ownersMode ? (keepersMode ? (isRTL ? 'ملف الكيبر 360' : 'KEEPER 360') : (isRTL ? 'ملف المالك 360' : 'OWNER 360')) : t('customers.customer360', 'CUSTOMER 360')}
          </button>
        )}
      />

      <Modal variant={isViewingDetails ? 'dialog' : 'form'}
        isOpen={isModalOpen}
        maxWidth={isViewingDetails ? '1100px' : '680px'}
        onClose={() => {
            setIsModalOpen(false);
            setIsViewingDetails(false);
        }}
        title={isViewingDetails 
          ? (ownersMode ? `${keepersMode ? (isRTL ? 'مساحة الكيبر 360°' : 'Keeper 360 Workspace') : (isRTL ? 'مساحة المالك 360°' : 'Owner 360 Workspace')} — ${editingCustomer?.name || ''}` : t('customers.customer360Workspace', 'Customer 360 Workspace — {name}', { name: editingCustomer?.name || '' }))
          : (ownersMode ? (keepersMode ? (editingCustomer ? (isRTL ? 'تعديل كيبر' : 'Edit Keeper') : (isRTL ? 'إضافة كيبر' : 'Add Keeper')) : (editingCustomer ? (isRTL ? 'تعديل مالك' : 'Edit Owner') : (isRTL ? 'إضافة مالك' : 'Add Owner'))) : (editingCustomer ? t('customers.editCustomer', 'Edit Customer') : t('customers.addCustomer', 'Add Customer')))}
        footer={
          !isViewingDetails ? (
            <>
              <button label="cancel addition" className="btn-cancel" onClick={() => setIsModalOpen(false)}>{t('common.cancel', 'Cancel')}</button>
              <button label="save addition" className="btn-save" onClick={handleSubmit}>
                {ownersMode
                  ? (editingCustomer ? (isRTL ? 'حفظ التعديلات' : (keepersMode ? 'Update Keeper' : 'Update Owner')) : (keepersMode ? (isRTL ? 'حفظ بيانات الكيبر' : 'Create Keeper') : (isRTL ? 'حفظ بيانات المالك' : 'Create Owner')))
                  : (editingCustomer ? t('customers.updateCustomer', 'Update Customer') : t('customers.createCustomer', 'Create Customer'))}
              </button>
            </>
          ) : null
        }
      >
        {isViewingDetails ? (
          <Customer360Workspace
            customerId={editingCustomer?.id}
            initialCustomer={editingCustomer}
            onClose={() => {
              setIsModalOpen(false);
              setIsViewingDetails(false);
            }}
          />
        ) : (
            <form className="customer-sections-form" onSubmit={handleSubmit}>
              {/* SECTION 1: BASIC INFORMATION */}
              <div className={`customer-form-section ${expandedSections.basic ? 'expanded' : 'collapsed'}`}>
                <button
                  type="button"
                  className="customer-form-section-header"
                  onClick={() => toggleSection('basic')}
                  aria-expanded={expandedSections.basic}
                >
                  <div className="section-title-wrap">
                    <User size={16} className="section-icon" />
                    <span className="section-title">{t('customers.sections.basicInfo', 'Basic Information')}</span>
                    <span className="section-badge required">* {t('common.required', 'Required')}</span>
                  </div>
                  {expandedSections.basic ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <div className="customer-form-section-content" style={{ display: expandedSections.basic ? 'block' : 'none' }}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{t('customers.entityType', 'Entity Type')}</label>
                      <select
                        value={formData.entity_type}
                        onChange={(e) => setFormData({...formData, entity_type: e.target.value})}
                      >
                        {!ownersMode && <option value="customer">{t('customers.entityCustomer', 'Customer (Buyer)')}</option>}
                        {keepersMode && <option value="keeper">{isRTL ? 'كيبر' : 'Keeper'}</option>}
                        {!keepersMode && <option value="vendor">{isRTL ? 'مالك' : 'Owner'}</option>}
                        {!keepersMode && <option value="both">{isRTL ? 'عميل ومالك' : 'Customer & Owner'}</option>}
                        {!ownersMode && <option value="broker">{t('customers.entityBroker', 'Broker')}</option>}
                        {!ownersMode && <option value="partner">{t('customers.entityPartner', 'Partner')}</option>}
                      </select>
                    </div>
                    <div className="form-group">
                      <label>
                        {t('customers.fullName', 'Full Name')} <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        id="customer-input-name"
                        name="name"
                        type="text"
                        placeholder={t('customers.fullNamePlaceholder', 'e.g. Ahmed Ali')}
                        value={formData.name}
                        onChange={(e) => {
                          setFormData({...formData, name: e.target.value});
                          if (formErrors.name) setFormErrors(prev => ({ ...prev, name: null }));
                        }}
                        style={formErrors.name ? { borderColor: '#ef4444', backgroundColor: '#fef2f2' } : undefined}
                        required
                      />
                      {formErrors.name && (
                        <span style={{ color: '#ef4444', fontSize: '11px', marginTop: '2px', display: 'block', fontWeight: 600 }}>
                          {formErrors.name}
                        </span>
                      )}
                    </div>
                    <div className="form-group">
                      <label>{t('customers.phone', 'Phone Number')}</label>
                      <input
                        type="text"
                        dir="ltr" style={isRTL ? { textAlign: 'right' } : undefined}
                        value={formData.phone_hidden ? '' : formData.phone}
                        disabled={!!formData.phone_hidden}
                        placeholder={formData.phone_hidden ? (isRTL ? 'مخفي - اطلب الرقم من القائمة' : 'Hidden - request it from the list') : '+20 123 456 789'}
                        onChange={(e) => setFormData({...formData, phone: e.target.value})}
                      />
                    </div>
                    <div className="form-group">
                      <label>{t('customers.email', 'Email Address')}</label>
                      <input
                        id="customer-input-email"
                        type="email"
                        aria-invalid={!!formErrors.email}
                        aria-describedby={formErrors.email ? 'customer-email-error' : undefined}
                        placeholder="johndoe@email.com"
                        value={formData.email}
                        onChange={(e) => { setFormData({...formData, email: e.target.value}); if (formErrors.email) setFormErrors(prev => ({ ...prev, email: null })); }}
                      />
                      {formErrors.email && <div id="customer-email-error" role="alert" style={{ color: '#ef4444', fontSize: '12px' }}>{formErrors.email}</div>}
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 2: LEAD INFORMATION */}
              <div style={ownersMode ? { display: 'none' } : undefined} className={`customer-form-section ${expandedSections.lead ? 'expanded' : 'collapsed'}`}>
                <button
                  type="button"
                  className="customer-form-section-header"
                  onClick={() => toggleSection('lead')}
                  aria-expanded={expandedSections.lead}
                >
                  <div className="section-title-wrap">
                    <Sparkles size={16} className="section-icon" />
                    <span className="section-title">{t('customers.sections.leadInfo', 'Lead Information')}</span>
                  </div>
                  {expandedSections.lead ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <div className="customer-form-section-content" style={{ display: expandedSections.lead ? 'block' : 'none' }}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{t('customers.leadStatus', 'Lead Status')}</label>
                      <select
                        value={formData.status}
                        onChange={(e) => setFormData({...formData, status: e.target.value})}
                      >
                        <option value="lead">{t('customers.statusLead', 'Lead')}</option>
                        <option value="active">{t('customers.statusActive', 'Active Client')}</option>
                        <option value="inactive">{t('customers.statusInactive', 'Inactive')}</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>{t('customers.source', 'Lead Source')}</label>
                      <select
                        value={formData.source_id}
                        onChange={(e) => setFormData({...formData, source_id: e.target.value})}
                      >
                        <option value="">{t('customers.noSource', '-- No Source --')}</option>
                        {(leadSources || []).map(s => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <label style={{ margin: 0 }}>{t('customers.classification', 'Classification')}</label>
                        <button
                          type="button"
                          onClick={() => setShowQuickClassificationModal(true)}
                          style={{
                            background: 'none', border: 'none', color: 'var(--primary)',
                            fontSize: '12px', fontWeight: '700', cursor: 'pointer', padding: 0,
                            display: 'flex', alignItems: 'center', gap: '3px'
                          }}
                        >
                          <Plus size={13} /> {t('customers.addClassification', 'Add Classification')}
                        </button>
                      </div>
                      <select
                        value={formData.classification_id || ''}
                        onChange={(e) => setFormData({...formData, classification_id: e.target.value})}
                      >
                        <option value="">{t('customers.noClassification', '-- No Classification (Optional) --')}</option>
                        {(customerClassifications || []).map(cc => (
                          <option key={cc.id} value={cc.id}>{cc.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <label style={{ margin: 0 }}>{t('customers.area', 'Area')}</label>
                        <button
                          type="button"
                          onClick={() => setShowQuickAreaModal(true)}
                          style={{
                            background: 'none', border: 'none', color: 'var(--primary)',
                            fontSize: '12px', fontWeight: '700', cursor: 'pointer', padding: 0,
                            display: 'flex', alignItems: 'center', gap: '3px'
                          }}
                        >
                          <Plus size={13} /> {t('customers.addArea', 'Add Area')}
                        </button>
                      </div>
                      <select
                        value={formData.area_id || ''}
                        onChange={(e) => setFormData({...formData, area_id: e.target.value})}
                      >
                        <option value="">{t('customers.noAreaOpt', '-- No Area / بدون منطقة --')}</option>
                        {(customerAreas || []).map(ca => (
                          <option key={ca.id} value={ca.id}>{ca.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: PROPERTY REQUIREMENTS (REAL ESTATE ONLY) */}
              {isRealEstate && (
                <div style={ownersMode ? { display: 'none' } : undefined} className={`customer-form-section ${expandedSections.property ? 'expanded' : 'collapsed'}`}>
                  <button
                    type="button"
                    className="customer-form-section-header"
                    onClick={() => toggleSection('property')}
                    aria-expanded={expandedSections.property}
                  >
                    <div className="section-title-wrap">
                      <Building2 size={16} className="section-icon" />
                      <span className="section-title">{t('customers.sections.propertySpecs', 'Property Requirements')}</span>
                      <span className="section-badge re-badge">{t('sidebar.realEstate', 'Real Estate')}</span>
                    </div>
                    {expandedSections.property ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  <div className="customer-form-section-content" style={{ display: expandedSections.property ? 'block' : 'none' }}>
                    <div className="form-grid">
                      <div className="form-group">
                        <label>{t('customers.budgetMinMax', 'Budget (Min - Max) EGP')}</label>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input type="number" placeholder={t('customers.min', 'Min')} value={formData.budget_min} onChange={(e) => setFormData({...formData, budget_min: e.target.value})} />
                          <input type="number" placeholder={t('customers.max', 'Max')} value={formData.budget_max} onChange={(e) => setFormData({...formData, budget_max: e.target.value})} />
                        </div>
                      </div>
                      <div className="form-group">
                        <label>{t('customers.areaMinMax', 'Area (Min - Max) sqm')}</label>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input type="number" placeholder={t('customers.min', 'Min')} value={formData.preferred_area_min} onChange={(e) => setFormData({...formData, preferred_area_min: e.target.value})} />
                          <input type="number" placeholder={t('customers.max', 'Max')} value={formData.preferred_area_max} onChange={(e) => setFormData({...formData, preferred_area_max: e.target.value})} />
                        </div>
                      </div>
                      <div className="form-group">
                        <label>{t('customers.preferredRooms', 'Preferred Rooms')}</label>
                        <select value={formData.preferred_rooms} onChange={(e) => setFormData({...formData, preferred_rooms: e.target.value})}>
                          <option value="0">{t('customers.anyRooms', 'Any')}</option>
                          <option value="1">1</option>
                          <option value="2">2</option>
                          <option value="3">3</option>
                          <option value="4">4+</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label>{t('customers.preferredLocation', 'Preferred Location')}</label>
                        <input type="text" placeholder={t('customers.preferredLocationPlaceholder', 'e.g. New Cairo, Sheikh Zayed')} value={formData.preferred_location} onChange={(e) => setFormData({...formData, preferred_location: e.target.value})} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 4: ADDITIONAL INFORMATION & ATTACHMENTS */}
              <div className={`customer-form-section ${expandedSections.additional ? 'expanded' : 'collapsed'}`}>
                <button
                  type="button"
                  className="customer-form-section-header"
                  onClick={() => toggleSection('additional')}
                  aria-expanded={expandedSections.additional}
                >
                  <div className="section-title-wrap">
                    <MapPin size={16} className="section-icon" />
                    <span className="section-title">{t('customers.sections.additionalInfo', 'Additional Information')}</span>
                  </div>
                  {expandedSections.additional ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <div className="customer-form-section-content" style={{ display: expandedSections.additional ? 'block' : 'none' }}>
                  <div className="form-group full" style={{ margin: 0 }}>
                    <label>{t('customers.address', 'Address')}</label>
                    <textarea
                      rows="2"
                      placeholder={t('customers.addressPlaceholder', 'Notes or physical address')}
                      value={formData.address}
                      onChange={(e) => setFormData({...formData, address: e.target.value})}
                    ></textarea>
                  </div>
                  {!isViewingDetails && editingCustomer && (
                    <div style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
                      <h4 style={{ fontSize: '14px', fontWeight: '700', marginBottom: '10px' }}>
                        {t('customers.documents', 'Customer Documents')}
                      </h4>
                      <FileUploader linkedType="customer" linkedId={editingCustomer.id} />
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION 5: SUPERVISORY CONTROLS */}
              <div className={`customer-form-section ${expandedSections.supervisory ? 'expanded' : 'collapsed'}`}>
                <button
                  type="button"
                  className="customer-form-section-header"
                  onClick={() => toggleSection('supervisory')}
                  aria-expanded={expandedSections.supervisory}
                >
                  <div className="section-title-wrap">
                    <User size={16} className="section-icon" />
                    <span className="section-title">{t('customers.sections.supervisory', 'Supervisory Controls')}</span>
                  </div>
                  {expandedSections.supervisory ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <div className="customer-form-section-content" style={{ display: expandedSections.supervisory ? 'block' : 'none' }}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>{t('customers.assignedEmployee', 'Assigned Employee')}</label>
                      <select
                        value={formData.assigned_to}
                        onChange={(e) => setFormData({...formData, assigned_to: e.target.value})}
                      >
                        <option value="">{t('customers.letSystemDecide', '-- Let System Decide / Me --')}</option>
                        {(users || []).map(u => (
                          <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <label>{t('customers.managerOverride', 'Director/Manager Override')}</label>
                      <select
                        value={formData.manager_id}
                        onChange={(e) => setFormData({...formData, manager_id: e.target.value})}
                      >
                        <option value="">{t('customers.none', '-- None --')}</option>
                        {(users || []).map(u => (
                          <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </form>
        )}
      </Modal>

      {/* Quick Classification Creation Modal */}
      {showQuickClassificationModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)',
          zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
        }}>
          <div style={{
            background: 'white', borderRadius: '16px', width: '100%', maxWidth: '420px',
            padding: '24px', boxShadow: '0 25px 50px rgba(0,0,0,0.25)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1e293b' }}>
                🏷️ {t('customers.addNewClassification', 'Add New Customer Classification')}
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickClassificationModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}
              >
                ✕
              </button>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                {t('customers.classificationNameLabel', 'Classification Name (e.g. VIP, Corporate, Retail...) *')}
              </label>
              <input
                type="text"
                placeholder={t('customers.classificationNamePlaceholder', 'e.g. VIP Client')}
                value={newClassificationName}
                onChange={e => setNewClassificationName(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '8px', fontSize: '14px', outline: 'none', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                {t('customers.badgeColor', 'Badge Color')}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="color"
                  value={newClassificationColor}
                  onChange={e => setNewClassificationColor(e.target.value)}
                  style={{ width: '40px', height: '38px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }}
                />
                <span className="num-en" style={{ fontSize: '13px', color: '#64748b', fontWeight: 600 }}>{newClassificationColor}</span>
                <div style={{
                  marginInlineStart: 'auto', padding: '4px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: 700,
                  backgroundColor: `${newClassificationColor}18`, color: newClassificationColor, border: `1px solid ${newClassificationColor}40`
                }}>
                  {newClassificationName || t('customers.preview', 'Preview')}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowQuickClassificationModal(false)}
                style={{ padding: '8px 16px', background: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={savingClassification}
                onClick={async () => {
                  if (!newClassificationName.trim()) return toast.error(t('customers.enterClassificationName', 'Please enter a classification name'));
                  setSavingClassification(true);
                  try {
                    const res = await api.post('/customer-classifications', {
                      name: newClassificationName.trim(),
                      color: newClassificationColor
                    });
                    toast.success(t('customers.classificationCreated', 'Classification created successfully'));
                    await fetchCustomerClassifications();
                    if (res.data?.data?.id) {
                      setFormData(prev => ({ ...prev, classification_id: res.data.data.id }));
                    }
                    setNewClassificationName('');
                    setShowQuickClassificationModal(false);
                  } catch (err) {
                    toast.error(err.response?.data?.message || 'Failed to save classification');
                  } finally {
                    setSavingClassification(false);
                  }
                }}
                style={{ padding: '8px 20px', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 800, cursor: savingClassification ? 'not-allowed' : 'pointer', opacity: savingClassification ? 0.7 : 1 }}
              >
                {savingClassification ? t('customers.saving', 'Saving...') : t('customers.saveClassification', 'Save Classification')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Area Creation Modal */}
      {showQuickAreaModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)',
          zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
        }}>
          <div style={{
            background: 'white', borderRadius: '16px', width: '100%', maxWidth: '420px',
            padding: '24px', boxShadow: '0 25px 50px rgba(0,0,0,0.25)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1e293b' }}>
                📍 {t('customers.addNewArea', 'Add New Customer Area')}
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickAreaModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}
              >
                ✕
              </button>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                {t('customers.areaNameLabel', 'Area Name *')}
              </label>
              <input
                type="text"
                placeholder={t('customers.areaNamePlaceholder', 'e.g. New Cairo')}
                value={newAreaName}
                onChange={e => setNewAreaName(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '8px', fontSize: '14px', outline: 'none', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                {t('customers.badgeColor', 'Badge Color')}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="color"
                  value={newAreaColor}
                  onChange={e => setNewAreaColor(e.target.value)}
                  style={{ width: '40px', height: '38px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }}
                />
                <span className="num-en" style={{ fontSize: '13px', color: '#64748b', fontWeight: 600 }}>{newAreaColor}</span>
                <div style={{
                  marginInlineStart: 'auto', padding: '4px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: 700,
                  backgroundColor: `${newAreaColor}18`, color: newAreaColor, border: `1px solid ${newAreaColor}40`
                }}>
                  {newAreaName || t('customers.preview', 'Preview')}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowQuickAreaModal(false)}
                style={{ padding: '8px 16px', background: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={savingArea}
                onClick={async () => {
                  if (!newAreaName.trim()) return toast.error(t('customers.enterAreaName', 'Please enter an area name'));
                  setSavingArea(true);
                  try {
                    const res = await api.post('/customer-areas', {
                      name: newAreaName.trim(),
                      color: newAreaColor
                    });
                    toast.success(t('customers.areaCreated', 'Area created successfully'));
                    await fetchCustomerAreas();
                    if (res.data?.data?.id) {
                      setFormData(prev => ({ ...prev, area_id: res.data.data.id }));
                    }
                    setNewAreaName('');
                    setShowQuickAreaModal(false);
                  } catch (err) {
                    toast.error(err.response?.data?.message || t('common.errorOccurred', 'Failed to save area'));
                  } finally {
                    setSavingArea(false);
                  }
                }}
                style={{ padding: '8px 20px', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 800, cursor: savingArea ? 'not-allowed' : 'pointer', opacity: savingArea ? 0.7 : 1 }}
              >
                {savingArea ? t('customers.saving', 'Saving...') : t('customers.saveArea', 'Save Area')}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .specs-section {
            background: #f8fafc;
            padding: 16px;
            border-radius: 12px;
            margin: 10px 0;
            border: 1px dashed #cbd5e1;
        }
        .specs-section h4 { font-size: 14px; font-weight: 800; color: var(--primary); margin-bottom: 12px; }

        .lead-card { padding: 8px; }
        .lc-header { display: flex; gap: 16px; align-items: center; margin-bottom: 24px; }
        .lc-avatar {
            width: 60px; height: 60px; background: var(--primary); color: white;
            border-radius: 16px; display: flex; align-items: center; justify-content: center;
            font-size: 24px; font-weight: 800;
        }
        .lc-header h3 { font-size: 20px; font-weight: 800; margin: 0; }
        .lc-badge {
            display: inline-block; padding: 2px 8px; background: #e0e7ff;
            color: #4338ca; border-radius: 6px; font-size: 10px; font-weight: 800; margin-top: 4px;
        }
        .lc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
        .lc-item label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-muted); margin-bottom: 4px; }
        .lc-item span { font-weight: 700; color: var(--text-main); }
        .lc-specs { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--border); }
        .lc-specs h4 { font-size: 15px; font-weight: 800; color: var(--primary); margin-bottom: 16px; }
      `}</style>
    </div>
  );
};

export default Customers;
