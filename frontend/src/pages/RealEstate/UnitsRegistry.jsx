import UnitPricingPanel from './UnitPricingPanel';
import UnitOwnerNumber from '../../components/RealEstate/UnitOwnerNumber';
import Modal from '../../components/Common/Modal';
import React, { useState, useEffect, useRef } from 'react';
import StoredUnitPhoto from '../../components/RealEstate/StoredUnitPhoto';
import { createPortal } from 'react-dom';
import { Building2, Building, Plus, Search, UserCheck, Trash2, CheckCircle2, XCircle, Clock, X, LayoutGrid, List, Map, Sparkles, ArrowRight, ChevronDown, ChevronUp, Layers, Phone, Mail, User, Users, Handshake, Activity, Filter, Calendar, MapPin, FileText, KeyRound, AlertTriangle, Globe, UploadCloud, ExternalLink, Image as ImageIcon, Camera, Upload, Eye, ChevronLeft, ChevronRight, MessageCircle, Copy, Check, Send, Share2 } from 'lucide-react';
import { Navigate, useSearchParams, Link } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { safeArray } from '../../utils/dataUtils';
import { getFileUrl } from '../../utils/fileUtils';
import { useLanguage } from '../../context/LanguageContext';

export const formatN2 = (val) => {
    if (val === '' || val === null || val === undefined) return '';
    const num = Number(String(val).replace(/,/g, ''));
    if (isNaN(num)) return '';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

// Advisory only: which of max budget / location a buyer has not stated (derived, nothing stored)
const missingMatchInputs = (c = {}) => {
    const miss = [];
    if (!(parseFloat(c.budget_max) > 0)) miss.push('budget');
    const l = String(c.preferred_location || '').trim().toLowerCase();
    if (l === '' || ['any', 'anywhere', 'all'].includes(l)) miss.push('location');
    return miss;
};

const UnitsRegistry = () => {
    const { user } = useAuth();
    const { t, isRTL } = useLanguage();
    const [searchParams, setSearchParams] = useSearchParams();
    const text=(ar,en)=>isRTL?ar:en;
    const unitsRequest=useRef(0),hierarchyRequest=useRef(0),overviewRequest=useRef(0);
    const [unitsError,setUnitsError]=useState(false),[hierarchyError,setHierarchyError]=useState(false),[overviewError,setOverviewError]=useState(false);
    const { users, customers, fetchCustomers, fetchUsers } = useData();
    const [units, setUnits] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('All');
    const [pfFilter, setPfFilter] = useState('all');
    const [pfBusy, setPfBusy] = useState(false);
    const [assignedFilter, setAssignedFilter] = useState('all');
    const [budgetMin, setBudgetMin] = useState('');
    const [budgetMax, setBudgetMax] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [showAddModal, setShowAddModal] = useState(false);
    const [selectedUnit, setSelectedUnit] = useState(null);
    const [viewMode, setViewMode] = useState('map'); // 'map' | 'cards' | 'list'
    const [assigningEmployee, setAssigningEmployee] = useState('');
    // Team dedication (Ali 2026-11-25): dedicate a unit to a sales team, next to employee assignment
    const [assigningTeam, setAssigningTeam] = useState('');
    const [salesTeams, setSalesTeams] = useState([]);
    const [responsiblePerson, setResponsiblePerson] = useState('');

    // Unit Photos state
    const [unitPhotos, setUnitPhotos] = useState([]);
    const [photoPreviews, setPhotoPreviews] = useState([]);
    const [uploadingUnitPhotos, setUploadingUnitPhotos] = useState(false);

    // Bulk Excel import (Ali 2026-11-29): download a template, fill it, upload it,
    // pick the referenced photo files, and register many units at once.
    const [showImportModal, setShowImportModal] = useState(false);
    const [importRows, setImportRows] = useState(null);
    const [importFileName, setImportFileName] = useState('');
    const [importParseError, setImportParseError] = useState('');
    const [importPhotoFiles, setImportPhotoFiles] = useState([]);
    const [importing, setImporting] = useState(false);
    const [importResult, setImportResult] = useState(null);
    const [lightboxIndex, setLightboxIndex] = useState(null);
    const [lightboxPhotos, setLightboxPhotos] = useState([]);
    const [overviewCarouselIndex, setOverviewCarouselIndex] = useState(0);
    const [uploadingMorePhotos, setUploadingMorePhotos] = useState(false);

    // WhatsApp Share Modal State
    const [showWhatsAppShareModal, setShowWhatsAppShareModal] = useState(false);
    const [shareTargetUnit, setShareTargetUnit] = useState(null);
    const [shareRecipientPhone, setShareRecipientPhone] = useState('');
    const [shareCustomMessage, setShareCustomMessage] = useState('');
    const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
    const [copiedShareLink, setCopiedShareLink] = useState(false);
    const [connectedMetaAccounts, setConnectedMetaAccounts] = useState([]);
    const [selectedMetaAccountId, setSelectedMetaAccountId] = useState('');

    const handleOpenWhatsAppShare = async (unit, unitPhotos) => {
        if (!unit) return;
        setShareTargetUnit(unit);
        setCopiedShareLink(false);

        // Pre-fill recipient phone from active deal/reservation or vendor
        let defaultPhone = '';
        if (unitOverview?.active_reservation_deal?.customer_phone) {
            defaultPhone = unitOverview.active_reservation_deal.customer_phone;
        } else if (unitOverview?.deals?.[0]?.customer_phone) {
            defaultPhone = unitOverview.deals[0].customer_phone;
        } else if (unit.vendor_phone) {
            defaultPhone = unit.vendor_phone;
        }
        setShareRecipientPhone(defaultPhone);
        setShareCustomMessage('');
        setShowWhatsAppShareModal(true);

        try {
            const accRes = await api.get('/whatsapp/accounts');
            if (accRes.data?.data) {
                setConnectedMetaAccounts(accRes.data.data);
                const defaultAcc = accRes.data.data.find(a => a.is_default) || accRes.data.data[0];
                if (defaultAcc) setSelectedMetaAccountId(String(defaultAcc.id));
            }
        } catch (e) {
            // Non-critical
        }
    };

    const handleCopyShareLink = () => {
        if (!shareTargetUnit) return;
        const url = `${window.location.origin}/public/units/${shareTargetUnit.id}/gallery`;
        navigator.clipboard.writeText(url);
        setCopiedShareLink(true);
        toast.success(t('realEstate.unitsRegistry.linkCopied') || 'تم نسخ الرابط بنجاح!');
        setTimeout(() => setCopiedShareLink(false), 3000);
    };

    const handleOpenInWhatsAppWeb = () => {
        if (!shareTargetUnit) return;
        const cleanPhone = shareRecipientPhone.replace(/[^0-9]/g, '');
        const url = `${window.location.origin}/public/units/${shareTargetUnit.id}/gallery`;
        const unitTitle = shareTargetUnit.name || shareTargetUnit.unit_number || (isRTL ? 'الوحدة' : 'the unit');
        const text = isRTL ? `مرحباً بك،\nيسعدنا مشاركة صور وتفاصيل الوحدة: *${unitTitle}*\n\n📸 يمكنك استعراض جميع الصور عالية الدقة عبر الرابط المباشر:\n${url}\n\n${shareCustomMessage ? shareCustomMessage + '\n' : ''}` : `Hello,\nWe are glad to share the photos and details of the unit: *${unitTitle}*\n\n📸 You can browse all the high-resolution photos through the direct link:\n${url}\n\n${shareCustomMessage ? shareCustomMessage + '\n' : ''}`;
        const waUrl = cleanPhone 
            ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
            : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
        window.open(waUrl, '_blank');
    };

    const handleSendWhatsAppGallery = async (e) => {
        if (e) e.preventDefault();
        if (!shareRecipientPhone.trim()) {
            toast.error((t('realEstate.unitsRegistry.recipientPhone') || 'رقم هاتف العميل') + ' مطلوب');
            return;
        }

        setSendingWhatsApp(true);
        try {
            const res = await api.post(`/re-units/${shareTargetUnit.id}/send-whatsapp-gallery`, {
                recipient_phone: shareRecipientPhone.trim(),
                custom_message: shareCustomMessage.trim(),
                account_id: selectedMetaAccountId || undefined
            });

            if (res.data?.status === 'success') {
                toast.success(res.data?.message || (t('realEstate.unitsRegistry.toastWhatsAppSent') || 'تم إرسال رابط الصور بنجاح!'));
                setShowWhatsAppShareModal(false);
            } else if (res.data?.status === 'window_expired' || res.data?.status === 'fallback') {
                toast(res.data?.message || (isRTL ? 'نافذة خدمة العملاء مغلقة، تم تجهيز الرابط في واتساب' : 'The customer service window is closed. The link was prepared in WhatsApp'), { icon: '💬', duration: 6000 });
                if (res.data?.direct_whatsapp_url) {
                    window.open(res.data.direct_whatsapp_url, '_blank');
                }
                setShowWhatsAppShareModal(false);
            } else {
                toast.error(res.data?.message || (isRTL ? 'حدث خطأ أثناء إرسال الواتساب' : 'An error occurred while sending on WhatsApp'));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || (isRTL ? 'فشل إرسال رسالة الواتساب عبر ميتا' : 'Failed to send the WhatsApp message through Meta'));
        } finally {
            setSendingWhatsApp(false);
        }
    };

    // Keyboard navigation for Lightbox Carousel
    useEffect(() => {
        if (lightboxIndex === null || !lightboxPhotos.length) return;

        const handleKeyDown = (e) => {
            if (e.key === 'ArrowRight') {
                setLightboxIndex(prev => (prev + 1) % lightboxPhotos.length);
            } else if (e.key === 'ArrowLeft') {
                setLightboxIndex(prev => (prev - 1 + lightboxPhotos.length) % lightboxPhotos.length);
            } else if (e.key === 'Escape') {
                setLightboxIndex(null);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [lightboxIndex, lightboxPhotos.length]);

    const [showMatchBuyersModal, setShowMatchBuyersModal] = useState(false);
    const [matchedBuyersUnit, setMatchedBuyersUnit] = useState(null);
    const [matchedBuyersList, setMatchedBuyersList] = useState([]);
    const [loadingMatchedBuyers, setLoadingMatchedBuyers] = useState(false);
    const [matchedBuyersError, setMatchedBuyersError] = useState(null);
    const [expandedBuyerId, setExpandedBuyerId] = useState(null);

    const [hierarchyTree, setHierarchyTree] = useState({ developers: [], projects: [] });
    const [selectedProjectFilter, setSelectedProjectFilter] = useState('all');
    const [selectedPhaseFilter, setSelectedPhaseFilter] = useState('all');
    const [selectedBuildingFilter, setSelectedBuildingFilter] = useState('all');

    // Hierarchy & Quick Modals State
    const [showManageHierarchyModal, setShowManageHierarchyModal] = useState(false);
    const [hierarchyTab, setHierarchyTab] = useState('projects'); // 'projects' | 'developers'
    const [showQuickDevModal, setShowQuickDevModal] = useState(false);
    const [showQuickProjModal, setShowQuickProjModal] = useState(false);
    const [showQuickPhaseModal, setShowQuickPhaseModal] = useState(false);
    const [showQuickBuildingModal, setShowQuickBuildingModal] = useState(false);
    const [expandedProjectId, setExpandedProjectId] = useState(null);

    const [newDevForm, setNewDevForm] = useState({ name: '', contact_person: '', phone: '', email: '' });
    const [newProjForm, setNewProjForm] = useState({ name: '', developer_id: '', location: '', description: '' });
    const [newPhaseForm, setNewPhaseForm] = useState({ project_id: '', name: '' });
    const [newBuildingForm, setNewBuildingForm] = useState({ project_id: '', phase_id: '', name: '', floors_count: 1, owner_id: '' });

    const [creatingDev, setCreatingDev] = useState(false);
    const [creatingProj, setCreatingProj] = useState(false);
    const [creatingPhase, setCreatingPhase] = useState(false);
    const [creatingBuilding, setCreatingBuilding] = useState(false);

    // Form and N2 price state
    const [priceDisplay, setPriceDisplay] = useState('');

    // Unit Overview Card State (Phase 3 & Phase 4)
    const [unitOverview, setUnitOverview] = useState(null);
    const [overviewLoading, setOverviewLoading] = useState(false);
    const [overviewSearch, setOverviewSearch] = useState('');
    const [overviewStageFilter, setOverviewStageFilter] = useState('all');
    const [overviewRepFilter, setOverviewRepFilter] = useState('all');
    const [overviewSourceFilter, setOverviewSourceFilter] = useState('all');
    const [overviewStatusFilter, setOverviewStatusFilter] = useState('all');

    const fetchUnitOverview = async (unitId) => {
        if (!unitId) return;
        const ticket=++overviewRequest.current;
        setOverviewLoading(true);setOverviewError(false);setUnitOverview(null);
        try {
            const res=await api.get(`/re-units/${unitId}/overview`);
            if(!res.data?.data||typeof res.data.data!=='object')throw Error('Invalid overview');
            if(ticket===overviewRequest.current){setUnitOverview(res.data.data);setOverviewCarouselIndex(0);}
        } catch(err){if(ticket===overviewRequest.current)setOverviewError(true);}
        finally{if(ticket===overviewRequest.current)setOverviewLoading(false);}
    };

    // Sync the employee dropdown and fetch unit overview when modal opens
    useEffect(() => {
        if (selectedUnit) {
            setAssigningEmployee(selectedUnit.assigned_to || '');
            setAssigningTeam(selectedUnit.assigned_team_id || '');
            setResponsiblePerson(selectedUnit.responsible_person_id || '');
            fetchUnitOverview(selectedUnit.id);
        } else {
            overviewRequest.current++;
            setOverviewLoading(false);setOverviewError(false);
            setUnitOverview(null);
            setOverviewCarouselIndex(0);
            setOverviewSearch('');
            setOverviewStageFilter('all');
            setOverviewRepFilter('all');
            setOverviewSourceFilter('all');
            setOverviewStatusFilter('all');
        }
    }, [selectedUnit?.id]);

    // Security Gate: Redirect if not in Real Estate template
    if (user && user.template_name !== 'real_estate') {
        return <Navigate to="/dashboard" />;
    }

    const [formData, setFormData] = useState({
        project_name: '', unit_number: '', name: '', type: 'Apartment', floor: '', 
        area_sqm: '', price: '', vendor_id: '', assigned_to: '', responsible_person_id: '', 
        transaction_type: 'sale', rooms: 1, location: '',
        developer_id: '', project_id: '', phase_id: '', building_id: ''
    });

    const vendors = safeArray(customers).filter(c => c.entity_type === 'vendor' || c.entity_type === 'both');
    const keepers = safeArray(customers).filter(c => c.entity_type === 'keeper');

    const fetchHierarchy = async () => {
        const ticket=++hierarchyRequest.current;setHierarchyError(false);
        try {
            const res=await api.get('/re-hierarchy/tree');
            if(!Array.isArray(res.data?.data?.projects)||!Array.isArray(res.data?.data?.developers))throw Error('Invalid hierarchy');
            if(ticket===hierarchyRequest.current)setHierarchyTree(res.data.data);
        }catch(e){if(ticket===hierarchyRequest.current){setHierarchyTree({projects:[],developers:[]});setHierarchyError(true);}}
    };
    const fetchUnits = async () => {
        const ticket=++unitsRequest.current;setLoading(true);setUnitsError(false);
        try {
            const res=await api.get('/re-units');
            if(!Array.isArray(res.data?.data))throw Error('Invalid inventory');
            if(ticket===unitsRequest.current)setUnits(res.data.data);
        }catch(err){if(ticket===unitsRequest.current){setUnits([]);setUnitsError(true);}}
        finally{if(ticket===unitsRequest.current)setLoading(false);}
    };
    const openHierarchy=(tab='projects')=>{if(tab==='phases'||tab==='buildings')setExpandedProjectId(hierarchyTree.projects?.[0]?.id??null);setHierarchyTab(tab==='developers'?'developers':'projects');setShowManageHierarchyModal(true);};
    const closeHierarchy=()=>{setShowManageHierarchyModal(false);if(searchParams.has('tab')){const next=new URLSearchParams(searchParams);next.delete('tab');setSearchParams(next,{replace:true});}};

    const handleExtendReservation = async (unitId, hours) => {
        try {
            const res = await api.post(`/re-units/${unitId}/extend-reservation`, { extensionHours: hours });
            if (res.data?.success) {
                toast.success(t('realEstate.unitsRegistry.toastExtendSuccess', { hours }));
                if (res.data.data) {
                    setSelectedUnit(prev => prev ? { ...prev, ...res.data.data } : null);
                }
                fetchUnits();
            } else {
                toast.error(res.data?.message || t('realEstate.unitsRegistry.toastExtendError'));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastExtendError'));
        }
    };

    const handleOpenMatchBuyers = async (unit) => {
        setMatchedBuyersUnit(unit);
        setShowMatchBuyersModal(true);
        setLoadingMatchedBuyers(true);
        setMatchedBuyersError(null);
        setMatchedBuyersList([]);
        try {
            const res = await api.get(`/re-units/match-unit/${unit.id}`);
            setMatchedBuyersList(res.data?.data?.matches || []);
        } catch(err) {
            const message = t('realEstate.unitsRegistry.toastMatchBuyersError');
            setMatchedBuyersError(message);
            toast.error(message);
        } finally {
            setLoadingMatchedBuyers(false);
        }
    };

    useEffect(() => { 
        fetchUnits();
        fetchHierarchy();
        if (users.length === 0) fetchUsers();
        if (customers.length === 0) fetchCustomers();
        api.get('/sales-teams').then(res => setSalesTeams(res.data?.data || [])).catch(() => setSalesTeams([]));
    }, []);

    useEffect(()=>()=>{unitsRequest.current++;hierarchyRequest.current++;overviewRequest.current++;},[]);

    // Sync URL tab with hierarchy management modal
    useEffect(() => {
        const tab = searchParams.get('tab');
        if (tab === 'developers') {
            setHierarchyTab('developers');
            setShowManageHierarchyModal(true);
        } else if (tab === 'projects' || tab === 'phases' || tab === 'buildings') {
            setHierarchyTab('projects');
            if(tab==='phases'||tab==='buildings')setExpandedProjectId(hierarchyTree.projects?.[0]?.id??null);
            setShowManageHierarchyModal(true);
        }

    }, [searchParams]);

    // Ignore a late direct-link response after navigation or unmount.
    useEffect(()=>{
        const targetUnitId=searchParams.get('unit_id')||searchParams.get('id');
        if(!targetUnitId)return;
        let cancelled=false;
        const found=units.find(u=>String(u.id)===String(targetUnitId));
        if(found)setSelectedUnit(found);
        else if(!loading)api.get(`/re-units/${targetUnitId}`).then(res=>{if(!cancelled&&res.data?.data)setSelectedUnit(res.data.data);}).catch(()=>{});
        return()=>{cancelled=true;};
    },[searchParams,units,loading]);

    useEffect(()=>{if(showManageHierarchyModal&&['phases','buildings'].includes(searchParams.get('tab'))&&expandedProjectId===null&&hierarchyTree.projects?.length)setExpandedProjectId(hierarchyTree.projects[0].id);},[showManageHierarchyModal,searchParams,hierarchyTree.projects,expandedProjectId]);

    // Close topmost modal on Escape key
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (showQuickBuildingModal) setShowQuickBuildingModal(false);
                else if (showQuickPhaseModal) setShowQuickPhaseModal(false);
                else if (showQuickProjModal) setShowQuickProjModal(false);
                else if (showQuickDevModal) setShowQuickDevModal(false);
                else if (showMatchBuyersModal) setShowMatchBuyersModal(false);
                else if (selectedUnit) setSelectedUnit(null);
                else if (showAddModal) setShowAddModal(false);
                else if (showManageHierarchyModal) closeHierarchy();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        showQuickBuildingModal, showQuickPhaseModal, showQuickProjModal, showQuickDevModal,
        showMatchBuyersModal, selectedUnit, showAddModal, showManageHierarchyModal
    ]);

    const handlePriceChange = (e) => {
        const raw = e.target.value.replace(/,/g, '');
        if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
            setPriceDisplay(e.target.value);
            setFormData(prev => ({ ...prev, price: raw }));
        }
    };

    const handlePriceBlur = () => {
        if (formData.price) {
            const num = parseFloat(String(formData.price).replace(/,/g, ''));
            if (!isNaN(num)) {
                const formatted = num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                setPriceDisplay(formatted);
                setFormData(prev => ({ ...prev, price: num.toFixed(2) }));
            }
        }
    };

    const openAddModal = () => {
        setPriceDisplay(formData.price ? formatN2(formData.price) : '');
        setShowAddModal(true);
    };

    const handleCreateDeveloper = async (e) => {
        e.preventDefault();
        if (!newDevForm.name.trim()) {
            toast.error(t('realEstate.unitsRegistry.toastDevNameRequired'));
            return;
        }
        setCreatingDev(true);
        try {
            const res = await api.post('/re-hierarchy/developers', newDevForm);
            toast.success(t('realEstate.unitsRegistry.toastDevCreated', { name: newDevForm.name }));
            const createdDev = res.data?.data;
            await fetchHierarchy();
            if (createdDev && createdDev.id) {
                setFormData(prev => ({ ...prev, developer_id: createdDev.id }));
            }
            setNewDevForm({ name: '', contact_person: '', phone: '', email: '' });
            setShowQuickDevModal(false);
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastDevCreateError'));
        } finally {
            setCreatingDev(false);
        }
    };

    const handleCreateProject = async (e) => {
        e.preventDefault();
        if (!newProjForm.name.trim()) {
            toast.error(t('realEstate.unitsRegistry.toastProjNameRequired'));
            return;
        }
        setCreatingProj(true);
        try {
            const payload = {
                name: newProjForm.name,
                developer_id: newProjForm.developer_id || formData.developer_id || null,
                location: newProjForm.location || '',
                description: newProjForm.description || ''
            };
            const res = await api.post('/re-hierarchy/projects', payload);
            toast.success(t('realEstate.unitsRegistry.toastProjCreated', { name: newProjForm.name }));
            const createdProj = res.data?.data;
            await fetchHierarchy();
            if (createdProj && createdProj.id) {
                setFormData(prev => ({ 
                    ...prev, 
                    project_id: createdProj.id,
                    project_name: createdProj.name,
                    developer_id: createdProj.developer_id || prev.developer_id
                }));
            }
            setNewProjForm({ name: '', developer_id: '', location: '', description: '' });
            setShowQuickProjModal(false);
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastProjCreateError'));
        } finally {
            setCreatingProj(false);
        }
    };

    const handleDeleteDeveloper = async (id, name) => {
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeleteDev', { name }))) return;
        try {
            await api.delete(`/re-hierarchy/developers/${id}`);
            toast.success(t('realEstate.unitsRegistry.toastDevDeleted'));
            fetchHierarchy();
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastDevDeleteError'));
        }
    };

    const handleDeleteProject = async (id, name) => {
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeleteProj', { name }))) return;
        try {
            await api.delete(`/re-hierarchy/projects/${id}`);
            toast.success(t('realEstate.unitsRegistry.toastProjDeleted'));
            fetchHierarchy();
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastProjDeleteError'));
        }
    };

    const openAddPhaseModal = (projectId, projectName) => {
        setNewPhaseForm({ project_id: projectId || formData.project_id || '', name: '' });
        setShowQuickPhaseModal(true);
    };

    const openAddBuildingModal = (projectId, projectName, phaseId) => {
        setNewBuildingForm({ 
            project_id: projectId || formData.project_id || '', 
            phase_id: phaseId || formData.phase_id || '', 
            name: '', 
            floors_count: 1 
        });
        setShowQuickBuildingModal(true);
    };

    const handleCreatePhase = async (e) => {
        e.preventDefault();
        if (!newPhaseForm.project_id) {
            toast.error(t('realEstate.unitsRegistry.toastSelectProjForPhase'));
            return;
        }
        if (!newPhaseForm.name.trim()) {
            toast.error(t('realEstate.unitsRegistry.toastPhaseNameRequired'));
            return;
        }
        setCreatingPhase(true);
        try {
            const res = await api.post('/re-hierarchy/phases', {
                project_id: newPhaseForm.project_id,
                name: newPhaseForm.name.trim()
            });
            toast.success(t('realEstate.unitsRegistry.toastPhaseCreated', { name: newPhaseForm.name }));
            const createdPhase = res.data?.data;
            await fetchHierarchy();
            if (createdPhase && createdPhase.id) {
                setFormData(prev => ({ 
                    ...prev, 
                    project_id: newPhaseForm.project_id,
                    phase_id: createdPhase.id 
                }));
            }
            setNewPhaseForm({ project_id: '', name: '' });
            setShowQuickPhaseModal(false);
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastPhaseCreateError'));
        } finally {
            setCreatingPhase(false);
        }
    };

    const handleCreateBuilding = async (e) => {
        e.preventDefault();
        if (!newBuildingForm.project_id) {
            toast.error(t('realEstate.unitsRegistry.toastSelectProjForBuilding'));
            return;
        }
        if (!newBuildingForm.name.trim()) {
            toast.error(t('realEstate.unitsRegistry.toastBuildingNameRequired'));
            return;
        }
        setCreatingBuilding(true);
        try {
            const res = await api.post('/re-hierarchy/buildings', {
                project_id: newBuildingForm.project_id,
                phase_id: newBuildingForm.phase_id || null,
                name: newBuildingForm.name.trim(),
                floors_count: parseInt(newBuildingForm.floors_count) || 1,
                owner_id: newBuildingForm.owner_id || null
            });
            toast.success(t('realEstate.unitsRegistry.toastBuildingCreated', { name: newBuildingForm.name }));
            const createdBuilding = res.data?.data;
            await fetchHierarchy();
            if (createdBuilding && createdBuilding.id) {
                setFormData(prev => ({ 
                    ...prev, 
                    project_id: newBuildingForm.project_id,
                    building_id: createdBuilding.id 
                }));
            }
            setNewBuildingForm({ project_id: '', phase_id: '', name: '', floors_count: 1, owner_id: '' });
            setShowQuickBuildingModal(false);
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastBuildingCreateError'));
        } finally {
            setCreatingBuilding(false);
        }
    };

    const handleDeletePhase = async (id, name) => {
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeletePhase', { name }))) return;
        try {
            await api.delete(`/re-hierarchy/phases/${id}`);
            toast.success(t('realEstate.unitsRegistry.toastPhaseDeleted', { name }));
            fetchHierarchy();
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastPhaseDeleteError'));
        }
    };

    const handleBuildingOwnerChange = async (id, ownerId) => {
        try {
            await api.patch(`/re-hierarchy/buildings/${id}`, { owner_id: ownerId || null });
            toast.success(isRTL ? 'تم تحديث مالك العمارة' : 'Building owner updated');
            fetchHierarchy();
        } catch (err) {
            toast.error(err.response?.data?.message || (isRTL ? 'تعذر تحديث المالك' : 'Could not update owner'));
        }
    };

    const handleDeleteBuilding = async (id, name) => {
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeleteBuilding', { name }))) return;
        try {
            await api.delete(`/re-hierarchy/buildings/${id}`);
            toast.success(t('realEstate.unitsRegistry.toastBuildingDeleted', { name }));
            fetchHierarchy();
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastBuildingDeleteError'));
        }
    };

    const handlePhotoSelection = (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        const validPhotos = [];
        const newPreviews = [];

        files.forEach(f => {
            if (!f.type.startsWith('image/')) {
                toast.error(`${f.name}: Only image files are allowed`);
                return;
            }
            if (f.size > 5 * 1024 * 1024) {
                toast.error(`${f.name}: Image exceeds 5MB limit`);
                return;
            }
            validPhotos.push(f);
            newPreviews.push({
                file: f,
                previewUrl: URL.createObjectURL(f)
            });
        });

        setUnitPhotos(prev => [...prev, ...validPhotos]);
        setPhotoPreviews(prev => [...prev, ...newPreviews]);
        e.target.value = '';
    };

    const handleRemoveSelectedPhoto = (indexToRemove) => {
        setPhotoPreviews(prev => {
            const item = prev[indexToRemove];
            if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
            return prev.filter((_, idx) => idx !== indexToRemove);
        });
        setUnitPhotos(prev => prev.filter((_, idx) => idx !== indexToRemove));
    };

    const handleCloseAddModal = () => {
        setShowAddModal(false);
        photoPreviews.forEach(p => {
            if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl);
        });
        setUnitPhotos([]);
        setPhotoPreviews([]);
    };

    const handleUploadMorePhotos = async (e, unitId) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0 || !unitId) return;

        const validPhotos = files.filter(f => {
            if (!f.type.startsWith('image/')) {
                toast.error(`${f.name}: Only image files are allowed`);
                return false;
            }
            if (f.size > 5 * 1024 * 1024) {
                toast.error(`${f.name}: Image exceeds 5MB limit`);
                return false;
            }
            return true;
        });

        if (validPhotos.length === 0) return;

        const photoFormData = new FormData();
        validPhotos.forEach(f => photoFormData.append('files', f));
        photoFormData.append('linked_type', 'unit');
        photoFormData.append('linked_id', String(unitId));

        setUploadingMorePhotos(true);
        try {
            await api.post('/files/upload-multiple', photoFormData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            toast.success(t('realEstate.unitsRegistry.toastPhotosUploaded') || 'Photos uploaded successfully');
            fetchUnitOverview(unitId);
        } catch (err) {
            toast.error(err.response?.data?.message || t('common.errorOccurred'));
        } finally {
            setUploadingMorePhotos(false);
            e.target.value = '';
        }
    };

    const handleDeleteUnitPhoto = async (attachmentId, unitId) => {
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeletePhoto') || 'Are you sure you want to delete this photo?')) return;
        try {
            await api.delete(`/files/${attachmentId}`);
            toast.success(t('realEstate.unitsRegistry.toastPhotoDeleted') || 'Photo deleted successfully');
            fetchUnitOverview(unitId);
        } catch (err) {
            toast.error(err.response?.data?.message || t('common.errorOccurred'));
        }
    };

    const handleAddUnit = async (e) => {
        e.preventDefault();
        setUploadingUnitPhotos(true);
        try {
            const payload = {
                ...formData,
                price: formData.price ? parseFloat(String(formData.price).replace(/,/g, '')) : 0
            };
            const res = await api.post('/re-units', payload);
            const createdUnit = res.data?.data;

            // Upload attached photos if any
            if (unitPhotos.length > 0 && createdUnit?.id) {
                try {
                    const photoFormData = new FormData();
                    unitPhotos.forEach(p => photoFormData.append('files', p));
                    photoFormData.append('linked_type', 'unit');
                    photoFormData.append('linked_id', String(createdUnit.id));

                    await api.post('/files/upload-multiple', photoFormData, {
                        headers: { 'Content-Type': 'multipart/form-data' }
                    });
                } catch (photoErr) {
                    console.error('[Photo Upload Error]:', photoErr);
                    toast.error(t('common.errorOccurred') || 'Unit created, but failed to upload photos');
                }
            }

            toast.success(t('realEstate.unitsRegistry.toastUnitAdded'));
            handleCloseAddModal();
            setFormData({ 
                project_name: '', unit_number: '', name: '', type: 'Apartment', floor: '', 
                area_sqm: '', price: '', vendor_id: '', assigned_to: '', responsible_person_id: '', 
                transaction_type: 'sale', rooms: 1, location: '',
                developer_id: '', project_id: '', phase_id: '', building_id: ''
            });
            setPriceDisplay('');
            fetchUnits();
        } catch (err) {
            const serverMessage = err.response?.data?.message_ar || err.response?.data?.message;
            toast.error(serverMessage || t('realEstate.unitsRegistry.toastAddUnitError'));
        } finally {
            setUploadingUnitPhotos(false);
        }
    };

    // ------------------------------------------------------------------
    // Bulk Excel import (Ali 2026-11-29)
    // Template holds every field of the add-unit form plus a photo-files
    // column. Browsers cannot read the local photo paths written in a
    // sheet, so the user picks the actual photo files (or their folder);
    // rows and files are matched by file name / relative path.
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
        { key: 'developer', ar: 'المطور', aliases: ['developer', 'المطور'], required: false },
        { key: 'project', ar: 'المشروع', aliases: ['project', 'المشروع'], required: true },
        { key: 'phase', ar: 'المرحلة', aliases: ['phase', 'المرحله'], required: false },
        { key: 'building', ar: 'المبنى', aliases: ['building', 'المبني'], required: false },
        { key: 'unit_number', ar: 'رقم الوحدة', aliases: ['unit number', 'unit_number', 'unit no', 'رقم الوحده'], required: true },
        { key: 'name', ar: 'اسم الوحدة', aliases: ['name', 'unit name', 'اسم الوحدة', 'اسم الوحده'], required: false },
        { key: 'transaction_type', ar: 'نوع العرض (بيع/ايجار)', aliases: ['transaction', 'transaction_type', 'offer type', 'نوع العرض'], required: false },
        { key: 'type', ar: 'نوع العقار', aliases: ['type', 'property type', 'نوع العقار'], required: false },
        { key: 'area_sqm', ar: 'المساحة (م²)', aliases: ['area', 'area_sqm', 'area sqm', 'المساحه'], required: true },
        { key: 'rooms', ar: 'عدد الغرف', aliases: ['rooms', 'الغرف', 'عدد الغرف'], required: true },
        { key: 'floor', ar: 'الدور', aliases: ['floor', 'الدور', 'الطابق'], required: true },
        { key: 'price', ar: 'السعر', aliases: ['price', 'السعر'], required: true },
        { key: 'location', ar: 'الموقع', aliases: ['location', 'الموقع'], required: false },
        { key: 'vendor', ar: 'المالك (بائع)', aliases: ['vendor', 'owner', 'المالك', 'البائع'], required: false },
        { key: 'assigned_to', ar: 'الموظف المسند', aliases: ['assigned', 'assigned_to', 'assigned employee', 'الموظف المسند', 'الموظف المسؤول'], required: false },
        { key: 'responsible_person', ar: 'مسؤول المتابعة', aliases: ['responsible', 'responsible_person', 'responsible person', 'مسؤول المتابعه'], required: false },
        { key: 'photos', ar: 'ملفات الصور', aliases: ['photos', 'photo files', 'images', 'الصور', 'ملفات الصور'], required: false }
    ];

    // SheetJS is heavy; load it only when the import feature is actually used.
    const loadXlsx = () => import('xlsx');

    const handleDownloadImportTemplate = async () => {
        const XLSX = await loadXlsx();
        const headers = IMPORT_COLUMNS.map(c => c.ar);
        const example = [
            '', 'مشروع النرجس', '', '', 'A-101', 'شقة A-101', 'بيع', 'Apartment', 120, 3, 5, 1500000,
            'التجمع الخامس', '', '', '', 'unit-a101-1.jpg, unit-a101-2.jpg'
        ];
        const ws = XLSX.utils.aoa_to_sheet([headers, example]);
        ws['!cols'] = IMPORT_COLUMNS.map(c => ({ wch: Math.max(14, c.ar.length + 4) }));
        const notes = [
            [text('تعليمات تعبئة ملف استيراد العقارات', 'How to fill the property import file')],
            [''],
            [text('• الأعمدة المطلوبة: المشروع، رقم الوحدة، المساحة، عدد الغرف، الدور، السعر. باقي الأعمدة اختيارية. اسم الوحدة اختياري ولو اتساب فاضي هياخد رقم الوحدة.', '• Required columns: Project, Unit number, Area, Rooms, Floor, Price. Everything else is optional. Unit name is optional and defaults to the unit number.')],
            [text('• المشروع: لو الاسم مطابق لمشروع مسجل عندك هيتربط بيه تلقائياً (مع المرحلة والمبنى). لو اسم جديد هيتسجل كنص حر زي "مشروع مخصص" في شاشة الإضافة.', '• Project: a name matching one of your registered projects links the unit to it (with phase/building). A new name is saved as free text, like "custom project" in the add form.')],
            [text('• المطور والمالك والموظفون لازم يكونوا مسجلين في النظام بنفس الاسم.', '• Developer, vendor and employees must already exist in the system under the same name.')],
            [text('• نوع العرض: بيع أو ايجار (sale / rent). نوع العقار: Apartment, Villa, Commercial, Office (شقة، فيلا، تجاري، مكتب).', '• Offer type: sale or rent. Property type: Apartment, Villa, Commercial, Office.')],
            [text('• الصور: المتصفح لا يستطيع قراءة مسارات الملفات من على جهازك، لذلك اكتب في عمود "ملفات الصور" أسماء الملفات فقط مفصولة بفاصلة (مثال: unit1.jpg, unit2.jpg)، وبعد رفع الملف اختر الصور نفسها أو مجلدها من زرار اختيار الصور، وسيتم مطابقتها بالاسم ورفعها لكل وحدة تلقائياً.', '• Photos: the browser cannot read file paths from your device, so in the "photo files" column write only the file names separated by commas (e.g. unit1.jpg, unit2.jpg). After uploading the sheet, pick the photos themselves (or their folder) with the photo picker; they are matched by name and uploaded to each unit automatically.')],
            [text('• حد أقصى 1000 وحدة في المرة الواحدة، والصورة حتى 5MB.', '• Up to 1000 units per import; each photo up to 5MB.')],
            [text('• احذف صف المثال قبل الرفع.', '• Delete the example row before uploading.')]
        ];
        const wsNotes = XLSX.utils.aoa_to_sheet(notes);
        wsNotes['!cols'] = [{ wch: 110 }];
        const wb = XLSX.utils.book_new();
        wb.Workbook = { Views: [{ RTL: true }] };
        XLSX.utils.book_append_sheet(wb, ws, text('الوحدات', 'Units'));
        XLSX.utils.book_append_sheet(wb, wsNotes, text('تعليمات', 'Instructions'));
        XLSX.writeFile(wb, 'tashgheel-units-import-template.xlsx');
    };

    const splitPhotoCell = (val) => String(val || '')
        .split(/[\n,;،]+/)
        .map(s => s.trim())
        .filter(Boolean);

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
            const sheetName = wb.SheetNames[0];
            const sheet = wb.Sheets[sheetName];
            const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
            if (!grid.length) { setImportParseError(text('الملف فارغ.', 'The file is empty.')); setImportRows(null); return; }
            const headerRowIndex = grid.findIndex(r => (r || []).some(c => String(c).trim() !== ''));
            if (headerRowIndex < 0) { setImportParseError(text('الملف فارغ.', 'The file is empty.')); setImportRows(null); return; }
            const headerCells = grid[headerRowIndex].map(bulkHeaderKey);
            const colIndexByKey = {};
            IMPORT_COLUMNS.forEach(col => {
                const normAliases = col.aliases.map(a => bulkNorm(a));
                const idx = headerCells.findIndex(h => h && normAliases.includes(h));
                if (idx >= 0) colIndexByKey[col.key] = idx;
            });
            const missingRequired = IMPORT_COLUMNS.filter(c => c.required && colIndexByKey[c.key] === undefined);
            if (missingRequired.length) {
                setImportParseError(text(
                    `أعمدة مطلوبة غير موجودة في الملف: ${missingRequired.map(c => c.ar).join('، ')}. حمّل التمبلت الجديد واملاه.`,
                    `Required columns are missing: ${missingRequired.map(c => c.ar).join(', ')}. Download the template and fill it.`));
                setImportRows(null);
                return;
            }
            const rows = [];
            for (let r = headerRowIndex + 1; r < grid.length; r++) {
                const cells = grid[r] || [];
                if (!cells.some(c => String(c).trim() !== '')) continue;
                const row = { row: r + 1 }; // 1-based sheet row for error messages
                IMPORT_COLUMNS.forEach(col => {
                    const idx = colIndexByKey[col.key];
                    row[col.key] = idx === undefined ? '' : cells[idx];
                });
                row.photo_list = splitPhotoCell(row.photos);
                rows.push(row);
            }
            if (!rows.length) {
                setImportParseError(text('لا توجد صفوف بيانات في الملف.', 'No data rows found in the file.'));
                setImportRows(null);
                return;
            }
            if (rows.length > IMPORT_MAX_ROWS) {
                setImportParseError(text(
                    `الملف فيه ${rows.length} صف. الحد الأقصى ${IMPORT_MAX_ROWS} وحدة في المرة الواحدة، قسّم الملف.`,
                    `The file has ${rows.length} rows. The maximum is ${IMPORT_MAX_ROWS} units per import; split the file.`));
                setImportRows(null);
                return;
            }
            setImportRows(rows);
            setImportFileName(file.name);
        } catch (err) {
            console.error('[Import Parse Error]', err);
            setImportParseError(text('تعذر قراءة الملف. تأكد أنه ملف Excel (.xlsx) سليم.', 'Could not read the file. Make sure it is a valid Excel (.xlsx) file.'));
            setImportRows(null);
        }
    };

    const handleImportPhotosSelected = (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        setImportPhotoFiles(prev => {
            const seen = new Set(prev.map(f => (f.webkitRelativePath || f.name) + '|' + f.size));
            const fresh = files.filter(f => !seen.has((f.webkitRelativePath || f.name) + '|' + f.size));
            return [...prev, ...fresh];
        });
    };

    // Match photo names from the sheet against the picked files: full relative
    // path first, then a path-suffix match, then the bare file name.
    const buildPhotoMatch = (rows, files) => {
        const byFull = new window.Map();
        const byBase = new window.Map();
        files.forEach(f => {
            const full = String(f.webkitRelativePath || f.name).replace(/\\/g, '/').toLowerCase();
            if (!byFull.has(full)) byFull.set(full, f);
            const base = f.name.toLowerCase();
            if (!byBase.has(base)) byBase.set(base, f);
        });
        const matchOne = (entry) => {
            const norm = String(entry).replace(/\\/g, '/').trim().toLowerCase();
            if (!norm) return null;
            if (byFull.has(norm)) return byFull.get(norm);
            const base = norm.split('/').pop();
            if (byBase.has(base)) return byBase.get(base);
            for (const [full, f] of byFull) {
                if (full.endsWith('/' + norm) || full.endsWith('/' + base)) return f;
            }
            return null;
        };
        const perRow = new window.Map();
        const missing = [];
        (rows || []).forEach(row => {
            const matched = [];
            (row.photo_list || []).forEach(entry => {
                const f = matchOne(entry);
                if (f) { if (!matched.includes(f)) matched.push(f); }
                else missing.push({ row: row.row, name: entry });
            });
            perRow.set(row.row, matched);
        });
        return { perRow, missing };
    };

    const resetImportState = () => {
        setImportRows(null);
        setImportFileName('');
        setImportParseError('');
        setImportPhotoFiles([]);
        setImportResult(null);
        setImporting(false);
    };

    const handleRunImport = async () => {
        if (!importRows?.length || importing) return;
        setImporting(true);
        setImportResult(null);
        const photoMatch = buildPhotoMatch(importRows, importPhotoFiles);
        try {
            const payloadRows = importRows.map(r => ({
                row: r.row,
                developer: r.developer, project: r.project, phase: r.phase, building: r.building,
                unit_number: r.unit_number, transaction_type: r.transaction_type, type: r.type,
                area_sqm: r.area_sqm, rooms: r.rooms, floor: r.floor, price: r.price,
                location: r.location, vendor: r.vendor, assigned_to: r.assigned_to,
                responsible_person: r.responsible_person
            }));
            const res = await api.post('/re-units/bulk-import', { rows: payloadRows });
            const data = res.data?.data || {};
            const createdList = data.created || [];
            const rowErrors = data.errors || [];

            // Upload matched photos for each created unit.
            let photoUnitsDone = 0, photoFilesDone = 0, photoFailedUnits = [];
            const skippedOversize = [];
            for (const c of createdList) {
                const rowFiles = (photoMatch.perRow.get(c.row) || []).filter(f => {
                    if (!f.type.startsWith('image/')) { skippedOversize.push(f.name); return false; }
                    if (f.size > 5 * 1024 * 1024) { skippedOversize.push(f.name); return false; }
                    return true;
                });
                if (!rowFiles.length) continue;
                try {
                    for (let start = 0; start < rowFiles.length; start += 20) {
                        const fd = new FormData();
                        rowFiles.slice(start, start + 20).forEach(f => fd.append('files', f));
                        fd.append('linked_type', 'unit');
                        fd.append('linked_id', String(c.id));
                        await api.post('/files/upload-multiple', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
                    }
                    photoUnitsDone++;
                    photoFilesDone += rowFiles.length;
                } catch (photoErr) {
                    console.error('[Import Photo Upload Error]', photoErr);
                    photoFailedUnits.push(c.unit_number);
                }
            }

            const skippedDuplicates = data.skipped_duplicates || [];
            setImportResult({
                total: data.total ?? importRows.length,
                created: createdList,
                errors: rowErrors,
                skippedDuplicates,
                photoUnitsDone,
                photoFilesDone,
                photoFailedUnits,
                missingPhotos: photoMatch.missing,
                skippedOversize
            });
            if (createdList.length > 0) {
                toast.success(text(`تم تسجيل ${createdList.length} وحدة`, `${createdList.length} units registered`));
                fetchUnits();
            }
            if (skippedDuplicates.length > 0) {
                toast(text(`${skippedDuplicates.length} صف اتخطى لأنه مكرر (نفس كود الوحدة في نفس المشروع)`, `${skippedDuplicates.length} rows skipped as duplicates (same unit code in the same project)`), { icon: '⚠️', duration: 6000 });
            }
            if (rowErrors.length > 0) {
                toast.error(text(`${rowErrors.length} صف فشل، راجع التفاصيل بالأسفل`, `${rowErrors.length} rows failed, see details below`));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || text('فشل الاستيراد', 'Import failed'));
        } finally {
            setImporting(false);
        }
    };

    const handleAssignEmployee = async (unitId, employeeId) => {
        try {
            await api.put(`/re-units/${unitId}`, { assigned_to: employeeId || null });
            toast.success(employeeId ? t('realEstate.unitsRegistry.toastEmployeeAssigned') : t('realEstate.unitsRegistry.toastAssignmentCleared'));
            fetchUnits();
            // Update selected unit in-place so modal shows new name immediately
            setSelectedUnit(prev => ({ ...prev, assigned_to: employeeId || null }));
        } catch(err) {
            toast.error(t('realEstate.unitsRegistry.toastAssignError'));
        }
    };

    // Team dedication (Ali 2026-11-25): visible to team members + manager + admin.
    // An assigned employee always wins over the team (most specific).
    const handleAssignTeam = async (unitId, teamId) => {
        try {
            const res = await api.put(`/re-units/${unitId}`, { assigned_team_id: teamId || null });
            const teamName = (salesTeams.find(tm => String(tm.id) === String(teamId)) || {}).name || null;
            toast.success(teamId ? (isRTL ? 'تم إسناد الوحدة للفريق' : 'Unit dedicated to team') : t('realEstate.unitsRegistry.toastAssignmentCleared'));
            fetchUnits();
            setSelectedUnit(prev => ({ ...prev, assigned_team_id: teamId || null, assigned_team_name: teamName }));
        } catch(err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastAssignError'));
        }
    };

    const handleSetKeeper = async (unitId, keeperId) => {
        try {
            await api.put(`/re-units/${unitId}`, { keeper_id: keeperId || null });
            toast.success(isRTL ? 'تم حفظ الكيبر' : 'Keeper saved');
            fetchUnits();
            setSelectedUnit(prev => ({ ...prev, keeper_id: keeperId || null, keeper_name: (keepers || []).find(k => String(k.id) === String(keeperId))?.name || null, keeper_phone: null, keeper_phone_hidden: false, keeper_my_number_request: null, keeper_my_number_request_id: null }));
        } catch (err) {
            toast.error(err.response?.data?.message || (isRTL ? 'تعذر حفظ الكيبر' : 'Could not save the keeper'));
        }
    };

    const handleSetResponsible = async (unitId, userId) => {
        try {
            await api.put(`/re-units/${unitId}`, { responsible_person_id: userId || null });
            toast.success(t('realEstate.unitsRegistry.toastResponsibleSaved'));
            fetchUnits();
            setSelectedUnit(prev => ({ ...prev, responsible_person_id: userId || null, responsible_person_name: (users || []).find(u => String(u.id) === String(userId))?.name || null }));
        } catch (err) {
            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastResponsibleError'));
        }
    };

    const handleDelete = async (id) => {
        const targetUnit = units.find(u => u.id === id);
        if (targetUnit && (targetUnit.vendor_id || targetUnit.status?.toLowerCase() !== 'available')) {
            toast.error(t('realEstate.unitsRegistry.assetLockedError'));
            return;
        }
        if (!window.confirm(t('realEstate.unitsRegistry.confirmDeleteProperty'))) return;
        try {
            await api.delete(`/re-units/${id}`);
            toast.success(t('realEstate.unitsRegistry.toastUnitDeleted'));
            fetchUnits();
        } catch (err) {
            toast.error(t('realEstate.unitsRegistry.toastUnitDeleteError'));
        }
    };

    const getStatusConfig = (status) => {
        const s = status?.toLowerCase() || 'unknown';
        switch (s) {
            case 'available': return { bg: 'rgba(16, 185, 129, 0.1)', color: '#10b981', icon: <CheckCircle2 size={13}/>, glow: 'status-glow-success' };
            case 'reserved': return { bg: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', icon: <Clock size={13}/>, glow: 'status-glow-warning' };
            case 'contracted': return { bg: 'rgba(99, 102, 241, 0.12)', color: '#6366f1', icon: <FileText size={13}/>, glow: 'status-glow-info' };
            case 'handed over': return { bg: 'rgba(13, 148, 136, 0.12)', color: '#0d9488', icon: <KeyRound size={13}/>, glow: 'status-glow-success' };
            case 'under dispute': return { bg: 'rgba(239, 68, 68, 0.12)', color: '#ef4444', icon: <AlertTriangle size={13}/>, glow: 'status-glow-danger' };
            case 'sold': return { bg: 'rgba(99, 102, 241, 0.12)', color: '#6366f1', icon: <FileText size={13}/>, glow: '' };
            default: return { bg: 'rgba(107, 114, 128, 0.1)', color: '#6b7280', icon: null, glow: '' };
        }
    };

    const activeProjectPhases = selectedProjectFilter !== 'all' 
        ? (hierarchyTree.projects?.find(p => String(p.id) === String(selectedProjectFilter))?.phases || []) 
        : [];
    const activeProjectBuildings = selectedProjectFilter !== 'all'
        ? (hierarchyTree.projects?.find(p => String(p.id) === String(selectedProjectFilter))?.buildings || [])
        : [];

    const pfBadge = (u) => {
        const st = u.pf_publication_status;
        if (!st) return null;
        const map = {
            published: { l: text('لايف', 'Live'), bg: '#dcfce7', c: '#15803d' },
            draft: { l: text('مسودة', 'Draft'), bg: '#fef3c7', c: '#b45309' },
            pending_publication: { l: text('قيد النشر', 'Pending'), bg: '#e0f2fe', c: '#0369a1' },
            unpublished: { l: text('غير منشور', 'Unpublished'), bg: '#f1f5f9', c: '#64748b' },
            rejected: { l: text('مرفوض', 'Rejected'), bg: '#fee2e2', c: '#b91c1c' },
            sync_error: { l: text('خطأ مزامنة', 'Sync error'), bg: '#fee2e2', c: '#b91c1c' }
        };
        return map[st] || { l: st, bg: '#f1f5f9', c: '#64748b' };
    };
    const renderPfBadge = (u) => {
        const b = pfBadge(u);
        if (!b) return null;
        return <span style={{ marginInlineStart: '6px', background: b.bg, color: b.c, padding: '3px 8px', borderRadius: '20px', fontSize: '10px', fontWeight: 900, whiteSpace: 'nowrap' }}>PF: {b.l}</span>;
    };

    const filteredUnits = safeArray(units).filter(u => {
        const pfs = u.pf_publication_status || '';
        const matchesPf = pfFilter === 'all'
            || (pfFilter === 'on_pf' && !!pfs)
            || (pfFilter === 'not_on_pf' && !pfs)
            || (pfFilter === 'live' && pfs === 'published')
            || (pfFilter === 'draft' && pfs === 'draft')
            || (pfFilter === 'unpublished' && pfs === 'unpublished')
            || (pfFilter === 'rejected' && pfs === 'rejected');
        if (!matchesPf) return false;
        const matchesFilter = filter === 'All' || u.status?.toLowerCase() === filter.toLowerCase();
        const matchesSearch = (u.project_name?.toLowerCase() || '').includes(searchTerm.toLowerCase()) || 
                             (u.unit_number?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                             (u.building_name?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                             (u.phase_name?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                             (u.developer_name?.toLowerCase() || '').includes(searchTerm.toLowerCase());
        const matchesAssigned = assignedFilter === 'all' || u.assigned_to === assignedFilter;
        const matchesMin = !budgetMin || Number(u.price) >= Number(budgetMin);
        const matchesMax = !budgetMax || Number(u.price) <= Number(budgetMax);

        const matchesProject = selectedProjectFilter === 'all' || 
                               String(u.project_id) === String(selectedProjectFilter) || 
                               String(u.project_name).toLowerCase() === String(selectedProjectFilter).toLowerCase();
        const matchesPhase = selectedPhaseFilter === 'all' || String(u.phase_id) === String(selectedPhaseFilter);
        const matchesBuilding = selectedBuildingFilter === 'all' || String(u.building_id) === String(selectedBuildingFilter);

        return matchesFilter && matchesSearch && matchesAssigned && matchesMin && matchesMax && matchesProject && matchesPhase && matchesBuilding;
    });

    const groupedUnits = filteredUnits.reduce((acc, u) => {
        const proj = u.project_name || 'Individual Properties';
        if (!acc[proj]) acc[proj] = {};
        const floor = u.floor || 'G';
        if (!acc[proj][floor]) acc[proj][floor] = [];
        acc[proj][floor].push(u);
        return acc;
    }, {});

    return (
        <div className="units-registry-page" dir={isRTL ? 'rtl' : 'ltr'} style={{ padding: '32px', maxWidth: '1600px', margin: '0 auto' }}>
            {/* Header Section */}
            <div className="units-registry-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '40px' }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px' }}>
                        <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: 'var(--grad-premium)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', boxShadow: '0 8px 16px rgba(79, 70, 229, 0.2)' }}>
                            <Building2 size={28} />
                        </div>
                        <h1 style={{ margin: 0, fontSize: '32px', fontWeight: 900, color: 'var(--text-main)', letterSpacing: '-0.03em' }}>
                            {text('الوحدات والعقارات','Property Registry')}
                        </h1>
                    </div>
                    <p style={{ color: 'var(--text-muted)', fontSize: '16px', marginLeft: '72px' }}>
                        {text('مخزون العقارات','Real Estate Inventory')} • <span style={{ color: 'var(--primary)', fontWeight: 700 }}>{unitsError?text('غير متاح','Unavailable'):units.length+' '+text('وحدة','Units Tracked')}</span>
                    </p>
                </div>
                <div className="units-registry-actions" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                    {/* View Mode Toggle */}
                    <div style={{ display: 'flex', background: 'rgba(0,0,0,0.04)', padding: '4px', borderRadius: '12px', gap: '2px' }}>
                        {[{ key: 'map', icon: <Map size={15}/>, label: t('realEstate.unitsRegistry.viewMap') }, { key: 'cards', icon: <LayoutGrid size={15}/>, label: t('realEstate.unitsRegistry.viewCards') }, { key: 'list', icon: <List size={15}/>, label: t('realEstate.unitsRegistry.viewList') }].map(v => (
                            <button key={v.key} onClick={() => setViewMode(v.key)} style={{ padding: '8px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', background: viewMode === v.key ? 'white' : 'transparent', color: viewMode === v.key ? 'var(--primary)' : 'var(--text-muted)', boxShadow: viewMode === v.key ? '0 1px 4px rgba(0,0,0,0.1)' : 'none', transition: '0.2s' }}>
                                {v.icon} {v.label}
                            </button>
                        ))}
                    </div>
                    <button onClick={() => setShowImportModal(true)} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 20px', borderRadius: '14px', border: '2px solid var(--border)', background: 'white', color: 'var(--primary)', fontWeight: 800, cursor: 'pointer' }}>
                        <UploadCloud size={19} strokeWidth={2.5} />
                        {text('استيراد من Excel','Import from Excel')}
                    </button>
                    <button onClick={openAddModal} className="btn-primary-premium">
                        <Plus size={20} strokeWidth={3} />
                        {text('تسجيل وحدة جديدة','Register New Unit')}
                    </button>
                </div>
            </div>

            <nav aria-label={text('إدارة بيانات العقارات','Property management')} style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:20}}>
                {[['developers','المطورون','Developers'],['projects','المشاريع','Projects'],['phases','المراحل والمباني','Phases & Buildings']].map(([tab,ar,en])=><button key={tab} type="button" className="btn-secondary" onClick={()=>openHierarchy(tab)} style={{padding:'10px 14px',border:'1px solid var(--border)',borderRadius:10,background:'white',color:'var(--text-main)',fontWeight:700}}>{text(ar,en)}</button>)}
            </nav>
            {hierarchyError&&<div role="alert" style={{padding:16,color:'#991b1b'}}>{text('تعذر تحميل بيانات المطورين والمشاريع. أعد المحاولة قبل استخدام الاختيارات.','Property definitions could not be loaded. Retry before using the choices.')} <button onClick={fetchHierarchy}>{text('إعادة المحاولة','Retry')}</button></div>}
            {/* Controls Bar */}
            <div className="ap-card" style={{ padding: '12px 16px', marginBottom: '32px', display: 'flex', gap: '16px', alignItems: 'center', background: 'var(--glass-bg)', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '180px', position: 'relative' }}>
                    <Search size={18} style={{ position: 'absolute', [isRTL ? 'right' : 'left']: '16px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}/>
                    <input 
                        className="ap-input" 
                        placeholder={t('realEstate.unitsRegistry.searchPlaceholder')} 
                        style={{ [isRTL ? 'paddingRight' : 'paddingLeft']: '48px', border: 'none', background: 'transparent', height: '40px' }}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <div style={{ height: '32px', width: '1px', background: 'var(--border)' }}></div>

                <select
                    className="ap-input"
                    style={{ width: '160px', height: '40px' }}
                    value={pfFilter}
                    onChange={e => setPfFilter(e.target.value)}
                    title="Property Finder"
                >
                    <option value="all">{text('Property Finder: الكل', 'Property Finder: All')}</option>
                    <option value="on_pf">{text('على PF (الكل)', 'On PF (all)')}</option>
                    <option value="live">{text('على PF - لايف', 'On PF - Live')}</option>
                    <option value="draft">{text('على PF - مسودة', 'On PF - Draft')}</option>
                    <option value="unpublished">{text('على PF - غير منشور', 'On PF - Unpublished')}</option>
                    <option value="rejected">{text('على PF - مرفوض', 'On PF - Rejected')}</option>
                    <option value="not_on_pf">{text('مش على PF', 'Not on PF')}</option>
                </select>

                {/* Project Hierarchy Filters */}
                <select 
                    className="ap-input" 
                    style={{ width: '170px', height: '40px' }} 
                    value={selectedProjectFilter} 
                    onChange={e => {
                        setSelectedProjectFilter(e.target.value);
                        setSelectedPhaseFilter('all');
                        setSelectedBuildingFilter('all');
                    }}
                >
                    <option value="all">{t('realEstate.unitsRegistry.allProjects')}</option>
                    {(hierarchyTree.projects || []).map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                </select>

                {activeProjectPhases.length > 0 && (
                    <select 
                        className="ap-input" 
                        style={{ width: '140px', height: '40px' }} 
                        value={selectedPhaseFilter} 
                        onChange={e => setSelectedPhaseFilter(e.target.value)}
                    >
                        <option value="all">{t('realEstate.unitsRegistry.allPhases')}</option>
                        {activeProjectPhases.map(ph => (
                            <option key={ph.id} value={ph.id}>{ph.name}</option>
                        ))}
                    </select>
                )}

                {activeProjectBuildings.length > 0 && (
                    <select 
                        className="ap-input" 
                        style={{ width: '140px', height: '40px' }} 
                        value={selectedBuildingFilter} 
                        onChange={e => setSelectedBuildingFilter(e.target.value)}
                    >
                        <option value="all">{t('realEstate.unitsRegistry.allBuildings')}</option>
                        {activeProjectBuildings.map(b => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                    </select>
                )}

                <div style={{ height: '32px', width: '1px', background: 'var(--border)' }}></div>
                
                <div style={{ display: 'flex', gap: '8px' }}>
                    <input type="number" placeholder={t('realEstate.unitsRegistry.minEgp')} className="ap-input" style={{ width: '110px', height: '40px' }} value={budgetMin} onChange={e => setBudgetMin(e.target.value)} />
                    <input type="number" placeholder={t('realEstate.unitsRegistry.maxEgp')} className="ap-input" style={{ width: '110px', height: '40px' }} value={budgetMax} onChange={e => setBudgetMax(e.target.value)} />
                </div>
                <div style={{ height: '32px', width: '1px', background: 'var(--border)' }}></div>
                
                <select className="ap-input" style={{ width: '160px', height: '40px' }} value={assignedFilter} onChange={e => setAssignedFilter(e.target.value)}>
                    <option value="all">{t('realEstate.unitsRegistry.allEmployees')}</option>
                    {(users || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>

                <div style={{ height: '32px', width: '1px', background: 'var(--border)' }}></div>
                <div style={{ display: 'flex', background: 'rgba(0,0,0,0.03)', padding: '5px', borderRadius: '12px', gap: '3px', flexWrap: 'wrap' }}>
                    {[
  { key: 'All', label: t('realEstate.unitsRegistry.tabAll') },
  { key: 'Available', label: t('realEstate.unitsRegistry.tabAvailable') },
  { key: 'Reserved', label: t('realEstate.unitsRegistry.tabReserved') },
  { key: 'Contracted', label: t('realEstate.unitsRegistry.tabContracted') },
  { key: 'Handed Over', label: t('realEstate.unitsRegistry.tabHandedOver') },
  { key: 'Under Dispute', label: t('realEstate.unitsRegistry.tabUnderDispute') },
].map(tab => (
                        <button 
                            key={tab.key}
                            onClick={() => setFilter(tab.key)}
                            style={{ 
                                padding: '8px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 800,
                                background: filter === tab.key ? 'white' : 'transparent',
                                color: filter === tab.key ? 'var(--primary)' : 'var(--text-muted)',
                                boxShadow: filter === tab.key ? 'var(--shadow-md)' : 'none',
                                transition: '0.3s cubic-bezier(0.4, 0, 0.2, 1)'
                            }}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Content Grid */}
            {unitsError ? <div role="alert" style={{padding:24,color:'#991b1b'}}>{text('تعذر تحميل الوحدات. لا يتم عرض بيانات قديمة أو اعتبار المخزون فارغًا.','Units could not be loaded. Stale data is not shown as current or empty inventory.')} <button onClick={fetchUnits}>{text('إعادة المحاولة','Retry')}</button></div> : loading ? (
                <div style={{ textAlign: 'center', padding: '100px', color: 'var(--text-muted)' }}>
                    <div className="wow-float" style={{ marginBottom: '16px' }}><Building2 size={48} opacity={0.3}/></div>
                    <p style={{ fontWeight: 600 }}>{t('realEstate.unitsRegistry.syncingInventory')}</p>
                </div>
            ) : filteredUnits.length === 0 ? (
                <div style={{ padding: '80px', textAlign: 'center' }}>
                   <div className="ap-card" style={{ padding: '60px', background: 'rgba(0,0,0,0.01)', borderStyle: 'dashed', borderWidth: '2px' }}>
                        <div className="wow-float" style={{ marginBottom: '20px' }}>
                            <Building2 size={64} opacity={0.1}/>
                        </div>
                        <h3 style={{ fontWeight: 900, color: 'var(--text-main)', marginBottom: '8px' }}>{t('realEstate.unitsRegistry.noPropertiesFound')}</h3>
                        <p style={{ color: 'var(--text-muted)', marginBottom: '32px' }}>{t('realEstate.unitsRegistry.adjustFilters')}</p>
                        <button onClick={() => setShowAddModal(true)} className="btn-primary-premium" style={{ margin: '0 auto' }}>
                            <Plus size={20} />
                            {text('تسجيل أول وحدة','Register First Unit')}
                        </button>
                   </div>
                </div>
            ) : viewMode === 'map' ? (
                /* ─── MAP VIEW ─── */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
                    {Object.entries(groupedUnits).map(([project, floors]) => (
                        <div key={project} className="ap-card delay-1 wow-reveal" style={{ padding: '32px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid var(--border)', paddingBottom: '16px', marginBottom: '24px' }}>
                                <h3 style={{ fontSize: '24px', margin: 0, fontWeight: 900, display: 'flex', alignItems: 'center', gap: '12px', color: 'var(--text-main)' }}>
                                    <Building2 size={24} color="var(--primary)" /> {project}
                                </h3>
                                <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-muted)', background: 'var(--bg-main)', padding: '6px 12px', borderRadius: '8px' }}>
                                    <span className="num-en">{Object.values(floors).flat().length}</span> {t('realEstate.unitsRegistry.unitCountLabel', { count: '' }).trim()}
                                </div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                {Object.entries(floors).sort(([a],[b]) => parseInt(b || 0) - parseInt(a || 0)).map(([floor, sortedUnits]) => (
                                    <div key={floor} style={{ display: 'flex', gap: '16px', alignItems: 'stretch' }}>
                                        <div style={{ width: '80px', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-main)', borderRadius: '12px', color: 'var(--text-muted)' }}>
                                            <span style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase' }}>{t('realEstate.unitsRegistry.floorLabel')}</span>
                                            <span className="num-en" style={{ fontSize: '24px', fontWeight: 900, color: 'var(--text-main)' }}>{floor}</span>
                                        </div>
                                        <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: '12px', padding: '16px', background: 'rgba(0,0,0,0.01)', borderRadius: '12px', border: '1px solid var(--border)' }}>
                                            {sortedUnits.map(u => {
                                                const config = getStatusConfig(u.status);
                                                return (
                                                    <div key={u.id} title={t('realEstate.unitsRegistry.clickDetails')} onClick={() => setSelectedUnit(u)}
                                                        style={{ padding: '12px 16px', borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s', background: config.bg, color: config.color, border: `1px solid ${config.color}40`, display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '110px' }}
                                                        onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = `0 6px 12px ${config.bg}`; }}
                                                        onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                                                            <span style={{ fontWeight: 900, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '140px' }} title={u.name || u.unit_number}>
                                                                {u.name || (String(u.unit_number).length > 15 ? String(u.unit_number).slice(0, 10) + '…' : u.unit_number)}
                                                            </span>
                                                            {config.icon}
                                                        </div>
                                                        <div style={{ fontSize: '10px', fontWeight: 800, opacity: 0.9, textTransform: 'uppercase' }}>
                                                            {u.type === 'Apartment' ? 'APT' : u.type === 'Commercial' ? 'COM' : u.type === 'Villa' ? 'VIL' : 'UNT'} • <span className="num-en">{u.area_sqm}</span>m²
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            ) : viewMode === 'cards' ? (
                /* ─── CARDS VIEW ─── */
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: '20px' }}>
                    {filteredUnits.map(u => {
                        const config = getStatusConfig(u.status);
                        return (
                            <div key={u.id} onClick={() => setSelectedUnit(u)} className="ap-card"
                                style={{ padding: '0', overflow: 'hidden', cursor: 'pointer', transition: 'all 0.2s', borderTop: `3px solid ${config.color}` }}
                                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-4px)'; e.currentTarget.style.boxShadow = '0 12px 24px rgba(0,0,0,0.1)'; }}
                                onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = ''; }}>
                                {u.pf_cover_photo_id && <StoredUnitPhoto unitId={u.id} photoId={u.pf_cover_photo_id} alt={u.name || 'Stored Property Finder photo'} />}
                                <div style={{ padding: '20px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                                        <div>
                                            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>{u.project_name || 'Individual'}</div>
                                            <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--text-main)', lineHeight: 1.3 }}>
                                                {u.name || (String(u.unit_number).length > 15 ? u.unit_number : t('realEstate.unitsRegistry.unitPrefix', { number: u.unit_number }))}
                                            </div>
                                        </div>
                                        <span style={{ background: config.bg, color: config.color, padding: '4px 10px', borderRadius: '20px', fontSize: '10px', fontWeight: 900 }}>{u.status}</span>{renderPfBadge(u)}{u.marketing_active === false && <span style={{ marginInlineStart: '6px', background: '#fee2e2', color: '#991b1b', padding: '4px 8px', borderRadius: '20px', fontSize: '10px', fontWeight: 900 }}>{t('unitPricing.inactiveShort', 'Inactive')}</span>}
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                                        <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px' }}>
                                            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, marginBottom: '2px' }}>{t('realEstate.unitsRegistry.cardType')}</div>
                                            <div style={{ fontSize: '13px', fontWeight: 800 }}>{u.type}</div>
                                        </div>
                                        <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px' }}>
                                            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, marginBottom: '2px' }}>{t('realEstate.unitsRegistry.cardArea')}</div>
                                            <div style={{ fontSize: '13px', fontWeight: 800 }}><span className="num-en">{u.area_sqm}</span> m²</div>
                                        </div>
                                    </div>
                                    <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--primary)', marginBottom: '8px' }}><span className="num-en">{Number(u.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> {t('realEstate.common.currencySuffix')}</div>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                        <span>{t('realEstate.unitsRegistry.floorRooms', { floor: u.floor, rooms: u.rooms })}</span>
                                        {u.assigned_to && <span style={{ marginLeft: '8px', color: '#16a34a' }}>• {u.assigned_to_name || users.find(em => String(em.id) === String(u.assigned_to))?.name}</span>}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                /* ─── LIST VIEW ─── */
                <div className="ap-card" style={{ padding: '0', overflow: 'hidden' }}>
                    <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: '2px solid var(--border)' }}>
                                {[
  t('realEstate.unitsRegistry.thUnit'),
  t('realEstate.unitsRegistry.thProject'),
  t('realEstate.unitsRegistry.thType'),
  t('realEstate.unitsRegistry.thArea'),
  t('realEstate.unitsRegistry.thPrice'),
  t('realEstate.unitsRegistry.thStatus'),
  t('realEstate.unitsRegistry.thEmployee'),
  t('realEstate.unitsRegistry.thActions')
].map(h => (
                                    <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {filteredUnits.map((u, i) => {
                                const config = getStatusConfig(u.status);
                                return (
                                    <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9', background: i % 2 === 0 ? 'white' : '#fafafa', cursor: 'pointer', transition: 'background 0.15s' }}
                                        onMouseEnter={e => e.currentTarget.style.background = '#eff6ff'}
                                        onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'white' : '#fafafa'}>
                                        <td style={{ padding: '14px 16px', fontWeight: 900, fontSize: '14px', color: 'var(--text-main)', maxWidth: '280px' }}>
                                            <div style={{ wordBreak: 'break-word', lineHeight: 1.3 }}>
                                                {u.name || (String(u.unit_number).length > 15 ? u.unit_number : t('realEstate.unitsRegistry.unitPrefix', { number: u.unit_number }))}
                                            </div>
                                            {u.name && u.unit_number && u.name !== u.unit_number && (
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>
                                                    Ref: <span className="num-en">{u.unit_number}</span>
                                                </div>
                                            )}
                                            {u.vendor_name && (
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>
                                                    {isRTL ? 'المالك: ' : 'Owner: '}{u.vendor_name}
                                                    <UnitOwnerNumber unit={u} isRTL={isRTL} />
                                                </div>
                                            )}
                                            {u.keeper_name && (
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>
                                                    {isRTL ? 'الكيبر: ' : 'Keeper: '}{u.keeper_name}
                                                    <UnitOwnerNumber unit={u} isRTL={isRTL} who="keeper" />
                                                </div>
                                            )}
                                        </td>
                                        <td style={{ padding: '14px 16px', fontSize: '13px', color: 'var(--text-muted)', fontWeight: 600 }}>{u.project_name || '—'}</td>
                                        <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 700 }}>{u.type}</td>
                                        <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 700 }}><span className="num-en">{u.area_sqm}</span> m²</td>
                                        <td style={{ padding: '14px 16px', fontWeight: 800, color: 'var(--primary)' }}><span className="num-en">{Number(u.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></td>
                                        <td style={{ padding: '14px 16px' }}>
                                            <span style={{ background: config.bg, color: config.color, padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 900 }}>{u.status}</span>{renderPfBadge(u)}{u.marketing_active === false && <span style={{ marginInlineStart: '6px', background: '#fee2e2', color: '#991b1b', padding: '3px 8px', borderRadius: '20px', fontSize: '10px', fontWeight: 900 }}>{t('unitPricing.inactiveShort', 'Inactive')}</span>}
                                        </td>
                                        <td style={{ padding: '14px 16px', fontSize: '13px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                            {u.assigned_to_name || users.find(em => String(em.id) === String(u.assigned_to))?.name || <span style={{ fontStyle: 'italic' }}>{t('realEstate.unitsRegistry.unassigned')}</span>}
                                        </td>
                                        <td style={{ padding: '14px 16px' }}>
                                            <button onClick={() => setSelectedUnit(u)} style={{ padding: '6px 14px', borderRadius: '8px', border: '1px solid var(--border)', background: 'white', color: 'var(--primary)', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>
                                                Details
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table></div>
                </div>
            )}


            {/* Redesigned Add Unit Modal */}
            {showAddModal && createPortal(<Modal isOpen={true} closeOnEscape={false} onClose={handleCloseAddModal} variant="form" title={t('realEstate.unitsRegistry.modalAddTitle')} footer={<div className="procurement-editor-footer">
                                <button type="submit" form="unit-create-editor" disabled={uploadingUnitPhotos} className="btn-primary-premium" style={{ flex: 1, justifyContent: 'center', height: '56px' }}>
                                    {uploadingUnitPhotos ? (t('common.uploading') || 'Saving Unit & Photos...') : t('realEstate.unitsRegistry.btnConfirmReg')}
                                </button>
                                <button type="button" onClick={handleCloseAddModal} style={{ padding: '0 32px', borderRadius: '12px', border: '2px solid var(--border)', fontWeight: 800, color: 'var(--text-muted)' }}>
                                    {t('realEstate.unitsRegistry.btnDiscard')}
                                </button>
                            </div>}><p style={{color:"#64748b",marginBottom:24}}>{t('realEstate.unitsRegistry.modalAddSubtitle')}</p><form id="unit-create-editor" className="unit-create-editor" onSubmit={handleAddUnit}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}>
                                {/* Core Identity & Project Hierarchy */}
                                <div style={{ gridColumn: 'span 2', paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '8px' }}>
                                    <h4 style={{ fontSize: '12px', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('realEstate.unitsRegistry.secHierarchy')}</h4>
                                </div>
                                <div className="ap-form-group">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                        <label className="ap-label" style={{ margin: 0 }}>{t('realEstate.unitsRegistry.lblDeveloper')}</label>
                                        <button 
                                            type="button" 
                                            onClick={() => setShowQuickDevModal(true)}
                                            style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontWeight: 800, fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                        >
                                            <Plus size={12} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnAddDeveloper')}
                                        </button>
                                    </div>
                                    <select 
                                        className="ap-input" 
                                        value={formData.developer_id || ''} 
                                        onChange={e => setFormData({ ...formData, developer_id: e.target.value })}
                                    >
                                        <option value="">{t('realEstate.unitsRegistry.optNoDev')}</option>
                                        {(hierarchyTree.developers || []).map(d => (
                                            <option key={d.id} value={d.id}>{d.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                        <label className="ap-label" style={{ margin: 0 }}>{t('realEstate.unitsRegistry.lblProject')}</label>
                                        <button 
                                            type="button" 
                                            onClick={() => {
                                                setNewProjForm(p => ({ ...p, developer_id: formData.developer_id || '' }));
                                                setShowQuickProjModal(true);
                                            }}
                                            style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontWeight: 800, fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                        >
                                            <Plus size={12} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnAddProject')}
                                        </button>
                                    </div>
                                    <select 
                                        className="ap-input" 
                                        value={formData.project_id || ''} 
                                        onChange={e => {
                                            const pid = e.target.value;
                                            const selectedP = hierarchyTree.projects?.find(p => String(p.id) === String(pid));
                                            setFormData({ 
                                                ...formData, 
                                                project_id: pid, 
                                                project_name: selectedP ? selectedP.name : formData.project_name,
                                                phase_id: '',
                                                building_id: ''
                                            });
                                        }}
                                    >
                                        <option value="">{t('realEstate.unitsRegistry.optCustomProject')}</option>
                                        {(hierarchyTree.projects || []).map(p => (
                                            <option key={p.id} value={p.id}>{p.name}{p.developer_name ? ` (${p.developer_name})` : ''}</option>
                                        ))}
                                    </select>
                                </div>
                                {!formData.project_id && (
                                    <div className="ap-form-group">
                                        <label className="ap-label">{t('realEstate.unitsRegistry.lblProjectName')}</label>
                                        <input className="ap-input" required value={formData.project_name} onChange={e => setFormData({...formData, project_name: e.target.value})} placeholder={t('realEstate.unitsRegistry.placeholderProjectName')} />
                                    </div>
                                )}
                                {formData.project_id && (
                                    <>
                                        <div className="ap-form-group">
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                <label className="ap-label" style={{ margin: 0 }}>{t('realEstate.unitsRegistry.lblPhase')}</label>
                                                <button 
                                                    type="button" 
                                                    onClick={() => openAddPhaseModal(formData.project_id)}
                                                    style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontWeight: 800, fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                >
                                                    <Plus size={12} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnAddPhase')}
                                                </button>
                                            </div>
                                            <select 
                                                className="ap-input" 
                                                value={formData.phase_id || ''} 
                                                onChange={e => setFormData({ ...formData, phase_id: e.target.value })}
                                            >
                                                <option value="">{t('realEstate.unitsRegistry.optSelectPhase')}</option>
                                                {(hierarchyTree.projects?.find(p => String(p.id) === String(formData.project_id))?.phases || []).map(ph => (
                                                    <option key={ph.id} value={ph.id}>{ph.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="ap-form-group">
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                <label className="ap-label" style={{ margin: 0 }}>{t('realEstate.unitsRegistry.lblBuilding')}</label>
                                                <button 
                                                    type="button" 
                                                    onClick={() => openAddBuildingModal(formData.project_id, '', formData.phase_id)}
                                                    style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontWeight: 800, fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                >
                                                    <Plus size={12} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnAddBuilding')}
                                                </button>
                                            </div>
                                            <select 
                                                className="ap-input" 
                                                value={formData.building_id || ''} 
                                                onChange={e => {
                                                    const bid = e.target.value;
                                                    const bld = (hierarchyTree.projects?.find(p => String(p.id) === String(formData.project_id))?.buildings || []).find(b => String(b.id) === String(bid));
                                                    setFormData({ ...formData, building_id: bid, vendor_id: (!formData.vendor_id && bld?.owner_id) ? bld.owner_id : formData.vendor_id });
                                                }}
                                            >
                                                <option value="">{t('realEstate.unitsRegistry.optSelectBuilding')}</option>
                                                {(hierarchyTree.projects?.find(p => String(p.id) === String(formData.project_id))?.buildings || []).map(b => (
                                                    <option key={b.id} value={b.id}>{b.name}{b.floors_count ? ` ${t('realEstate.unitsRegistry.buildingFloorsSuffix', { count: b.floors_count })}` : ''}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </>
                                )}
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblUnitNumber')}</label>
                                    <input className="ap-input" required value={formData.unit_number} onChange={e => setFormData({...formData, unit_number: e.target.value})} placeholder={t('realEstate.unitsRegistry.placeholderUnitNumber')} />
                                </div>

                                {/* Linkages */}
                                <div style={{ gridColumn: 'span 2', paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '8px', marginTop: '8px' }}>
                                    <h4 style={{ fontSize: '12px', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('realEstate.unitsRegistry.secOwnership')}</h4>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblAssignedEmployee')}</label>
                                    <select className="ap-input" value={formData.assigned_to} onChange={e => setFormData({...formData, assigned_to: e.target.value})}>
                                        <option value="">{t('realEstate.unitsRegistry.optSystemDecide')}</option>
                                        {(users || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblResponsiblePerson')}</label>
                                    <select className="ap-input" value={formData.responsible_person_id} onChange={e => setFormData({...formData, responsible_person_id: e.target.value})}>
                                        <option value="">{t('realEstate.unitsRegistry.optNoResponsiblePerson')}</option>
                                        {(users || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblVendor')}</label>
                                    <select className="ap-input" value={formData.vendor_id} onChange={e => setFormData({...formData, vendor_id: e.target.value})}>
                                        <option value="">{t('realEstate.unitsRegistry.optIndependentVendor')}</option>
                                        {(vendors || []).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{isRTL ? 'الكيبر' : 'Keeper'}</label>
                                    <select className="ap-input" value={formData.keeper_id || ''} onChange={e => setFormData({...formData, keeper_id: e.target.value})}>
                                        <option value="">{isRTL ? '-- بدون كيبر --' : '-- No keeper --'}</option>
                                        {(keepers || []).map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
                                    </select>
                                </div>

                                {/* Specifications */}
                                <div style={{ gridColumn: 'span 2', paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '8px', marginTop: '8px' }}>
                                    <h4 style={{ fontSize: '12px', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('realEstate.unitsRegistry.secTechSpecs')}</h4>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblTransactionType', 'Offer type')}</label>
                                    <select className="ap-input" value={formData.transaction_type} onChange={e => setFormData({...formData, transaction_type: e.target.value})}>
                                        <option value="sale">{t('realEstate.unitsRegistry.optSale', 'For sale')}</option>
                                        <option value="rent">{t('realEstate.unitsRegistry.optRent', 'For rent')}</option>
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblPropertyType')}</label>
                                    <select className="ap-input" value={formData.type} onChange={e => setFormData({...formData, type: e.target.value})}>
                                        <option value="Apartment">Luxury Apartment</option>
                                        <option value="Villa">Premium Villa</option>
                                        <option value="Commercial">Commercial/Retail</option>
                                        <option value="Office">Business Unit</option>
                                    </select>
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblAreaSqm')}</label>
                                    <input className="ap-input" type="number" required value={formData.area_sqm} onChange={e => setFormData({...formData, area_sqm: e.target.value})} placeholder={t('realEstate.unitsRegistry.placeholderArea')} />
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblRooms')}</label>
                                    <input className="ap-input" type="number" required value={formData.rooms} onChange={e => setFormData({...formData, rooms: e.target.value})} />
                                </div>
                                <div className="ap-form-group">
                                    <label className="ap-label">{t('realEstate.unitsRegistry.lblFloor')}</label>
                                    <input className="ap-input" type="number" required value={formData.floor} onChange={e => setFormData({...formData, floor: e.target.value})} />
                                </div>

                                {/* Commercials */}
                                <div style={{ gridColumn: 'span 2', paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '8px', marginTop: '8px' }}>
                                    <h4 style={{ fontSize: '12px', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('realEstate.unitsRegistry.secPricing')}</h4>
                                </div>
                                <div className="ap-form-group" style={{ gridColumn: 'span 2' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                        <label className="ap-label" style={{ margin: 0 }}>{t('realEstate.unitsRegistry.lblTargetPrice')}</label>
                                        {formData.price && (
                                            <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary)', background: 'rgba(99, 102, 241, 0.08)', padding: '2px 8px', borderRadius: '6px' }}>
                                                {t('realEstate.unitsRegistry.n2FormatNotice', { formatted: formatN2(formData.price) })}
                                            </span>
                                        )}
                                    </div>
                                    <input 
                                        className="ap-input" 
                                        type="text" 
                                        required 
                                        value={priceDisplay} 
                                        onChange={handlePriceChange}
                                        onBlur={handlePriceBlur}
                                        placeholder="0.00" 
                                        style={{ fontSize: '16px', fontWeight: 700 }}
                                    />
                                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                                        Format: N2 (e.g. 1,500,000.00). Thousands separators are auto-applied on blur.
                                    </div>
                                </div>

                                {/* Unit Photos & Gallery */}
                                <div style={{ gridColumn: 'span 2', paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '8px', marginTop: '8px' }}>
                                    <h4 style={{ fontSize: '12px', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                                        {t('realEstate.unitsRegistry.secPhotos') || 'Unit Photos & Media'}
                                    </h4>
                                </div>
                                <div className="ap-form-group" style={{ gridColumn: 'span 2' }}>
                                    <label 
                                        htmlFor="unit-photos-add-input"
                                        style={{
                                            border: '2px dashed #cbd5e1',
                                            borderRadius: '12px',
                                            padding: '24px 16px',
                                            textAlign: 'center',
                                            background: '#f8fafc',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '8px',
                                            transition: 'border-color 0.2s'
                                        }}
                                        onDragOver={(e) => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--primary)'; }}
                                        onDragLeave={(e) => { e.currentTarget.style.borderColor = '#cbd5e1'; }}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            e.currentTarget.style.borderColor = '#cbd5e1';
                                            if (e.dataTransfer.files) {
                                                handlePhotoSelection({ target: { files: e.dataTransfer.files, value: '' } });
                                            }
                                        }}
                                    >
                                        <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.06)' }}>
                                            <Camera size={22} />
                                        </div>
                                        <div>
                                            <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-main)' }}>
                                                {t('realEstate.unitsRegistry.dragOrClickPhotos') || 'Click or drag photos here to attach'}
                                            </div>
                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                {t('realEstate.unitsRegistry.photosHelp') || 'Attach photos of this unit (JPEG, PNG, WEBP, up to 5MB each).'}
                                            </div>
                                        </div>
                                        <input 
                                            id="unit-photos-add-input"
                                            type="file" 
                                            multiple 
                                            accept="image/*" 
                                            onChange={handlePhotoSelection}
                                            style={{ display: 'none' }} 
                                        />
                                    </label>

                                    {/* Previews Grid */}
                                    {photoPreviews.length > 0 && (
                                        <div style={{ marginTop: '14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 100px), 1fr))', gap: '10px' }}>
                                            {photoPreviews.map((p, idx) => (
                                                <div 
                                                    key={idx} 
                                                    style={{ 
                                                        position: 'relative', 
                                                        width: '100%', 
                                                        height: '90px', 
                                                        borderRadius: '10px', 
                                                        overflow: 'hidden', 
                                                        border: idx === 0 ? '2px solid var(--primary)' : '1px solid #cbd5e1',
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
                                                    }}
                                                >
                                                    <img 
                                                        src={p.previewUrl} 
                                                        alt={`Preview ${idx + 1}`} 
                                                        style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                                                    />
                                                    {idx === 0 && (
                                                        <span style={{ 
                                                            position: 'absolute', 
                                                            bottom: '4px', 
                                                            [isRTL ? 'right' : 'left']: '4px', 
                                                            background: 'var(--primary)', 
                                                            color: 'white', 
                                                            fontSize: '9px', 
                                                            fontWeight: 800, 
                                                            padding: '1px 6px', 
                                                            borderRadius: '4px' 
                                                        }}>
                                                            {t('realEstate.unitsRegistry.primaryPhotoBadge') || 'Cover'}
                                                        </span>
                                                    )}
                                                    <button 
                                                        type="button"
                                                        onClick={() => handleRemoveSelectedPhoto(idx)}
                                                        style={{
                                                            position: 'absolute',
                                                            top: '4px',
                                                            [isRTL ? 'left' : 'right']: '4px',
                                                            width: '22px',
                                                            height: '22px',
                                                            borderRadius: '50%',
                                                            background: 'rgba(0,0,0,0.6)',
                                                            color: 'white',
                                                            border: 'none',
                                                            cursor: 'pointer',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            transition: 'background 0.2s'
                                                        }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.background = '#dc2626'; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(0,0,0,0.6)'; }}
                                                        title={t('realEstate.unitsRegistry.removePhoto') || 'Remove'}
                                                    >
                                                        <X size={12} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>


                        </form></Modal>,document.body)}

            {/* Read-Only Unit Details Modal */}
            {selectedUnit && createPortal(
                <div 
                    dir={isRTL ? 'rtl' : 'ltr'}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setSelectedUnit(null);
                    }}
                    style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: 'rgba(2, 6, 23, 0.65)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}
                >
                    <div className="ap-card" style={{ width: '100%', maxWidth: '860px', maxHeight: 'min(92vh, 840px)', display: 'flex', flexDirection: 'column', padding: '0', background: 'white', position: 'relative', borderRadius: '16px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)', overflow: 'hidden' }}>
                        {(() => {
                            const config = getStatusConfig(selectedUnit.status);
                            const kpis = unitOverview?.kpis || {
                                distinct_customers_count: 0,
                                total_deals_count: 0,
                                active_deals_count: 0,
                                distinct_sales_reps_count: 0
                            };
                            const activeResDeal = unitOverview?.active_reservation_deal;
                            const photos = (unitOverview?.attachments || []).filter(a => 
                                a.mime_type?.startsWith('image/') || 
                                /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(a.file_path || a.filename || '')
                            );

                            // Filter deals locally according to user selection
                            const rawDeals = unitOverview?.deals || [];
                            const filteredOverviewDeals = rawDeals.filter(d => {
                                if (overviewStageFilter !== 'all' && String(d.pipeline_stage || '').toLowerCase() !== overviewStageFilter.toLowerCase()) return false;
                                if (overviewRepFilter !== 'all' && String(d.assigned_to || '') !== overviewRepFilter) return false;
                                if (overviewSourceFilter !== 'all' && !String(d.source || '').toLowerCase().includes(overviewSourceFilter.toLowerCase())) return false;
                                if (overviewStatusFilter === 'active' && !d.is_active) return false;
                                if (overviewStatusFilter === 'closed' && d.is_active) return false;
                                if (overviewStatusFilter !== 'all' && overviewStatusFilter !== 'active' && overviewStatusFilter !== 'closed' && d.deal_status !== overviewStatusFilter) return false;
                                if (overviewSearch && overviewSearch.trim() !== '') {
                                    const q = overviewSearch.trim().toLowerCase();
                                    const match = String(d.customer_name || '').toLowerCase().includes(q) ||
                                                  String(d.customer_phone || '').toLowerCase().includes(q) ||
                                                  String(d.deal_title || '').toLowerCase().includes(q) ||
                                                  String(d.sales_rep_name || '').toLowerCase().includes(q) ||
                                                  String(d.pf_lead_id || '').toLowerCase().includes(q);
                                    if (!match) return false;
                                }
                                return true;
                            });

                            return (
                                <>
                                    <div style={{ padding: '20px 24px', background: config.bg, borderBottom: `1px solid ${config.color}40`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexShrink: 0 }}>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontSize: '12px', fontWeight: 900, color: config.color, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '4px', wordBreak: 'break-word' }}>
                                                {selectedUnit.developer_name ? `${selectedUnit.developer_name} • ` : ''}
                                                {selectedUnit.project_name || t('realEstate.unitsRegistry.individual')}
                                                {selectedUnit.phase_name ? ` • ${selectedUnit.phase_name}` : ''}
                                                {selectedUnit.building_name ? ` • ${selectedUnit.building_name}` : ''}
                                                {selectedUnit.vendor_name ? ` • ${isRTL ? 'المالك' : 'Owner'}: ${selectedUnit.vendor_name}` : ''}
                                                {selectedUnit.vendor_name ? <UnitOwnerNumber unit={selectedUnit} isRTL={isRTL} /> : null}
                                                {selectedUnit.keeper_name ? ` • ${isRTL ? 'الكيبر' : 'Keeper'}: ${selectedUnit.keeper_name}` : ''}
                                                {selectedUnit.keeper_name ? <UnitOwnerNumber unit={selectedUnit} isRTL={isRTL} who="keeper" /> : null}
                                                <select
                                                    value={selectedUnit.keeper_id || ''}
                                                    onChange={e => handleSetKeeper(selectedUnit.id, e.target.value)}
                                                    title={isRTL ? 'الكيبر' : 'Keeper'}
                                                    style={{ marginInlineStart: 8, fontSize: '11px', maxWidth: '150px', border: '1px solid var(--border)', borderRadius: '4px', background: 'white' }}
                                                >
                                                    <option value="">{isRTL ? '-- بدون كيبر --' : '-- No keeper --'}</option>
                                                    {selectedUnit.keeper_id && !(keepers || []).some(k => String(k.id) === String(selectedUnit.keeper_id)) && (
                                                        <option value={selectedUnit.keeper_id}>{selectedUnit.keeper_name || selectedUnit.keeper_id}</option>
                                                    )}
                                                    {(keepers || []).map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
                                                </select>
                                            </div>
                                            <h2 style={{ fontSize: '22px', margin: 0, fontWeight: 900, color: 'var(--text-main)', wordBreak: 'break-word', overflowWrap: 'anywhere', lineHeight: 1.3 }}>
                                                {selectedUnit.name || (String(selectedUnit.unit_number).length > 15 ? selectedUnit.unit_number : t('realEstate.unitsRegistry.unitPrefix', { number: selectedUnit.unit_number }))}
                                            </h2>
                                            {selectedUnit.name && selectedUnit.unit_number && selectedUnit.name !== selectedUnit.unit_number && (
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', fontWeight: 600 }}>
                                                    Ref: <span className="num-en">{selectedUnit.unit_number}</span>
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: isRTL ? 'flex-start' : 'flex-end', gap: '8px', flexShrink: 0 }}>
                                            <button 
                                                type="button"
                                                onClick={() => setSelectedUnit(null)} 
                                                title={t('common.close') || 'إغلاق'}
                                                aria-label={t('common.close') || 'إغلاق'}
                                                style={{ 
                                                    width: '36px', 
                                                    height: '36px', 
                                                    borderRadius: '50%', 
                                                    background: 'rgba(0,0,0,0.06)', 
                                                    border: 'none', 
                                                    cursor: 'pointer', 
                                                    color: 'var(--text-main)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    transition: 'all 0.2s'
                                                }}
                                                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(0,0,0,0.12)'; }}
                                                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(0,0,0,0.06)'; }}
                                            >
                                                <X size={20}/>
                                            </button>
                                            <div style={{ background: 'white', color: config.color, padding: '4px 10px', borderRadius: '8px', fontSize: '11px', fontWeight: 900, boxShadow: '0 2px 4px rgba(0,0,0,0.05)', whiteSpace: 'nowrap' }}>
                                                {t('unitPricing.lifecycle', 'Unit status')}: {selectedUnit.status || 'Available'}
                                            </div>
                                            {selectedUnit.marketing_active === false && (
                                                <div style={{ background: '#fee2e2', color: '#991b1b', padding: '4px 10px', borderRadius: '8px', fontSize: '11px', fontWeight: 900, whiteSpace: 'nowrap' }}>
                                                    {t('unitPricing.notMarketed', 'Not for sale here')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    
                                    <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
                                        <UnitPricingPanel unit={selectedUnit} onChanged={(u) => { if (u) setSelectedUnit(prev => ({ ...prev, ...u })); fetchUnits(); }} />
                                        {/* Core Specs Grid */}
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '14px', marginBottom: '20px' }}>
                                            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>{t('realEstate.unitsRegistry.drawerType')}</div>
                                                <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>{selectedUnit.type}</div>
                                            </div>
                                            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>{t('realEstate.unitsRegistry.drawerMarketValue')}</div>
                                                <div style={{ fontSize: '15px', fontWeight: 900, color: 'var(--primary)' }}><span className="num-en">{Number(selectedUnit.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> {t('realEstate.common.currencySuffix')}</div>
                                            </div>
                                            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>{t('realEstate.unitsRegistry.drawerArea')}</div>
                                                <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}><span className="num-en">{selectedUnit.area_sqm}</span> m²</div>
                                            </div>
                                            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>{t('realEstate.unitsRegistry.drawerLayout')}</div>
                                                <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>{t('realEstate.unitsRegistry.drawerFloorRooms', { floor: selectedUnit.floor || '—', rooms: selectedUnit.rooms ?? '—' })}</div>
                                            </div>
                                        </div>

                                        {/* ─── Unit Photos & Gallery Section ─── */}
                                        <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '20px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <ImageIcon size={14} color="var(--primary)" />
                                                    <span>{t('realEstate.unitsRegistry.galleryTitle') || 'Unit Photos & Gallery'}</span>
                                                    {photos.length > 0 && (
                                                        <span style={{ fontSize: '10px', background: 'rgba(99, 102, 241, 0.1)', color: 'var(--primary)', padding: '1px 6px', borderRadius: '10px', fontWeight: 800 }}>
                                                            {photos.length}
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <button 
                                                        type="button"
                                                        onClick={() => handleOpenWhatsAppShare(selectedUnit, photos)}
                                                        style={{ 
                                                            cursor: 'pointer',
                                                            fontSize: '11px',
                                                            fontWeight: 800,
                                                            color: '#15803d',
                                                            background: '#f0fdf4',
                                                            border: '1px solid #86efac',
                                                            padding: '5px 12px',
                                                            borderRadius: '8px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '5px',
                                                            boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                                                            transition: 'all 0.2s'
                                                        }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.background = '#dcfce7'; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.background = '#f0fdf4'; }}
                                                        title={t('realEstate.unitsRegistry.btnShareWhatsApp') || 'مشاركة عبر واتساب'}
                                                    >
                                                        <MessageCircle size={14} color="#15803d" />
                                                        <span>{t('realEstate.unitsRegistry.btnShareWhatsApp') || 'مشاركة عبر واتساب'}</span>
                                                    </button>
                                                    <label 
                                                        htmlFor={`unit-gallery-upload-${selectedUnit.id}`}
                                                        style={{ 
                                                            cursor: uploadingMorePhotos ? 'not-allowed' : 'pointer',
                                                            fontSize: '11px',
                                                            fontWeight: 800,
                                                            color: 'var(--primary)',
                                                            background: 'white',
                                                            border: '1px solid var(--border)',
                                                            padding: '5px 10px',
                                                            borderRadius: '8px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '4px',
                                                            boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                                                        }}
                                                    >
                                                        <Upload size={12} /> {uploadingMorePhotos ? (t('common.uploading') || 'Uploading...') : (t('realEstate.unitsRegistry.btnAddPhotos') || 'Add Photos')}
                                                    </label>
                                                    <input 
                                                        id={`unit-gallery-upload-${selectedUnit.id}`}
                                                        type="file"
                                                        multiple
                                                        accept="image/*"
                                                        disabled={uploadingMorePhotos}
                                                        onChange={(e) => handleUploadMorePhotos(e, selectedUnit.id)}
                                                        style={{ display: 'none' }}
                                                    />
                                                </div>
                                            </div>

                                            {photos.some(photo=>photo.source==='property_finder_stored') && <p role="note" style={{fontSize:12,color:'var(--text-muted)',margin:'0 0 12px'}}>{isRTL?'صور Property Finder محفوظة داخل النظام للاستخدام الداخلي فقط، ولا تظهر في رابط المعرض المشترك. الرابط يعرض الصور المرفوعة يدويًا فقط.':'Property Finder photos are stored in the system for internal use only and are not included in the shared gallery link. The link shows manually uploaded photos only.'}</p>}
                                            {photos.length === 0 ? (
                                                <div style={{ textAlign: 'center', padding: '20px 10px', background: 'white', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                                                    <Camera size={28} color="#94a3b8" style={{ margin: '0 auto 8px' }} />
                                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                                        {t('realEstate.unitsRegistry.noPhotosAttached') || 'No photos attached to this unit yet.'}
                                                    </div>
                                                    <label 
                                                        htmlFor={`unit-gallery-upload-${selectedUnit.id}`}
                                                        style={{ 
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '6px',
                                                            marginTop: '10px',
                                                            padding: '6px 14px',
                                                            background: 'var(--primary)',
                                                            color: 'white',
                                                            borderRadius: '8px',
                                                            fontSize: '11px',
                                                            fontWeight: 700,
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        <Plus size={12} /> {t('realEstate.unitsRegistry.btnAddPhotos') || 'Add Photos'}
                                                    </label>
                                                </div>
                                             ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                    {/* Main Carousel Stage */}
                                                    {(() => {
                                                        const activeIdx = Math.min(overviewCarouselIndex, photos.length - 1);
                                                        const activePhoto = photos[activeIdx];
                                                        const activeImgPath = getFileUrl(activePhoto?.file_path || activePhoto?.filename);

                                                        const handlePrev = (e) => {
                                                            e.stopPropagation();
                                                            setOverviewCarouselIndex(prev => (prev - 1 + photos.length) % photos.length);
                                                        };
                                                        const handleNext = (e) => {
                                                            e.stopPropagation();
                                                            setOverviewCarouselIndex(prev => (prev + 1) % photos.length);
                                                        };

                                                        return (
                                                            <div 
                                                                style={{ 
                                                                    position: 'relative', 
                                                                    width: '100%', 
                                                                    height: '280px', 
                                                                    borderRadius: '14px', 
                                                                    overflow: 'hidden', 
                                                                    background: '#090d16',
                                                                    boxShadow: '0 8px 20px -4px rgba(0,0,0,0.2)',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    justifyContent: 'center'
                                                                }}
                                                            >
                                                                {/* Blurred Ambient Background */}
                                                                <div 
                                                                    style={{
                                                                        position: 'absolute',
                                                                        inset: 0,
                                                                        backgroundImage: `url(${activeImgPath})`,
                                                                        backgroundSize: 'cover',
                                                                        backgroundPosition: 'center',
                                                                        filter: 'blur(20px) brightness(0.4)',
                                                                        transform: 'scale(1.1)'
                                                                    }}
                                                                />

                                                                {/* Main Centered Image */}
                                                                <img 
                                                                    src={activeImgPath} 
                                                                    alt={activePhoto?.original_name || 'Unit photo'}
                                                                    onError={(e) => {
                                                                        e.currentTarget.onerror = null;
                                                                        e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3Cline x1='2' y1='2' x2='22' y2='22' stroke='%23ef4444' stroke-width='1.5'%3E%3C/line%3E%3C/svg%3E";
                                                                    }}
                                                                    style={{ 
                                                                        position: 'relative', 
                                                                        maxWidth: '100%', 
                                                                        maxHeight: '100%', 
                                                                        objectFit: 'contain', 
                                                                        cursor: 'pointer',
                                                                        zIndex: 2,
                                                                        transition: 'transform 0.3s'
                                                                    }}
                                                                    onClick={() => {
                                                                        setLightboxPhotos(photos);
                                                                        setLightboxIndex(activeIdx);
                                                                    }}
                                                                    title={t('realEstate.unitsRegistry.viewPhoto') || 'Click to preview full-screen'}
                                                                />

                                                                {/* Left Arrow Button */}
                                                                {photos.length > 1 && (
                                                                    <button 
                                                                        type="button"
                                                                        onClick={isRTL ? handleNext : handlePrev}
                                                                        style={{
                                                                            position: 'absolute',
                                                                            left: '12px',
                                                                            top: '50%',
                                                                            transform: 'translateY(-50%)',
                                                                            width: '40px',
                                                                            height: '40px',
                                                                            borderRadius: '50%',
                                                                            background: 'rgba(15, 23, 42, 0.75)',
                                                                            backdropFilter: 'blur(8px)',
                                                                            border: '1px solid rgba(255, 255, 255, 0.2)',
                                                                            color: 'white',
                                                                            cursor: 'pointer',
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            justifyContent: 'center',
                                                                            zIndex: 3,
                                                                            transition: 'all 0.2s',
                                                                            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                                                                        }}
                                                                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; }}
                                                                        onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(15, 23, 42, 0.75)'; }}
                                                                        title="Previous Photo"
                                                                    >
                                                                        <ChevronLeft size={22} />
                                                                    </button>
                                                                )}

                                                                {/* Right Arrow Button */}
                                                                {photos.length > 1 && (
                                                                    <button 
                                                                        type="button"
                                                                        onClick={isRTL ? handlePrev : handleNext}
                                                                        style={{
                                                                            position: 'absolute',
                                                                            right: '12px',
                                                                            top: '50%',
                                                                            transform: 'translateY(-50%)',
                                                                            width: '40px',
                                                                            height: '40px',
                                                                            borderRadius: '50%',
                                                                            background: 'rgba(15, 23, 42, 0.75)',
                                                                            backdropFilter: 'blur(8px)',
                                                                            border: '1px solid rgba(255, 255, 255, 0.2)',
                                                                            color: 'white',
                                                                            cursor: 'pointer',
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            justifyContent: 'center',
                                                                            zIndex: 3,
                                                                            transition: 'all 0.2s',
                                                                            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                                                                        }}
                                                                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; }}
                                                                        onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(15, 23, 42, 0.75)'; }}
                                                                        title="Next Photo"
                                                                    >
                                                                        <ChevronRight size={22} />
                                                                    </button>
                                                                )}

                                                                {/* Top Badges & Actions Overlay */}
                                                                <div style={{ position: 'absolute', top: '12px', left: '12px', right: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 3, pointerEvents: 'none' }}>
                                                                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                                                        {activeIdx === 0 && (
                                                                            <span style={{ 
                                                                                background: 'var(--primary)', 
                                                                                color: 'white', 
                                                                                fontSize: '11px', 
                                                                                fontWeight: 800, 
                                                                                padding: '3px 10px', 
                                                                                borderRadius: '6px',
                                                                                boxShadow: '0 2px 6px rgba(0,0,0,0.2)'
                                                                            }}>
                                                                                {t('realEstate.unitsRegistry.primaryPhotoBadge') || 'Cover'}
                                                                            </span>
                                                                        )}
                                                                        <span style={{ 
                                                                            background: 'rgba(0, 0, 0, 0.65)', 
                                                                            backdropFilter: 'blur(4px)',
                                                                            color: 'white', 
                                                                            fontSize: '11px', 
                                                                            fontWeight: 800, 
                                                                            padding: '3px 10px', 
                                                                            borderRadius: '6px' 
                                                                        }}>
                                                                            <span className="num-en">{activeIdx + 1}</span> / <span className="num-en">{photos.length}</span>
                                                                        </span>
                                                                    </div>

                                                                    <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto' }}>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenWhatsAppShare(selectedUnit, photos)}
                                                                            style={{
                                                                                width: '32px',
                                                                                height: '32px',
                                                                                borderRadius: '8px',
                                                                                background: '#16a34a',
                                                                                color: 'white',
                                                                                border: 'none',
                                                                                cursor: 'pointer',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                transition: 'all 0.2s',
                                                                                boxShadow: '0 2px 8px rgba(22, 163, 74, 0.4)'
                                                                            }}
                                                                            onMouseEnter={(e) => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.transform = 'scale(1.08)'; }}
                                                                            onMouseLeave={(e) => { e.currentTarget.style.background = '#16a34a'; e.currentTarget.style.transform = 'scale(1)'; }}
                                                                            title={t('realEstate.unitsRegistry.btnShareWhatsApp') || 'إرسال رابط الصور عبر واتساب'}
                                                                        >
                                                                            <MessageCircle size={16} />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setLightboxPhotos(photos);
                                                                                setLightboxIndex(activeIdx);
                                                                            }}
                                                                            style={{
                                                                                width: '32px',
                                                                                height: '32px',
                                                                                borderRadius: '8px',
                                                                                background: 'rgba(0,0,0,0.65)',
                                                                                backdropFilter: 'blur(4px)',
                                                                                color: 'white',
                                                                                border: 'none',
                                                                                cursor: 'pointer',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                transition: 'background 0.2s'
                                                                            }}
                                                                            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; }}
                                                                            onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(0,0,0,0.65)'; }}
                                                                            title={t('realEstate.unitsRegistry.viewPhoto') || 'Preview Fullscreen'}
                                                                        >
                                                                            <Eye size={15} />
                                                                        </button>
                                                                        {(activePhoto.source!=='property_finder_stored' || user?.role==='admin') && <button
                                                                            type="button"
                                                                            onClick={() => handleDeleteUnitPhoto(activePhoto.id, selectedUnit.id)}
                                                                            style={{
                                                                                width: '32px',
                                                                                height: '32px',
                                                                                borderRadius: '8px',
                                                                                background: 'rgba(0,0,0,0.65)',
                                                                                backdropFilter: 'blur(4px)',
                                                                                color: 'white',
                                                                                border: 'none',
                                                                                cursor: 'pointer',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                transition: 'background 0.2s'
                                                                            }}
                                                                            onMouseEnter={(e) => { e.currentTarget.style.background = '#dc2626'; }}
                                                                            onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(0,0,0,0.65)'; }}
                                                                            title={t('realEstate.unitsRegistry.removePhoto') || 'Delete Photo'}
                                                                        >
                                                                            <Trash2 size={15} />
                                                                        </button>}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}

                                                    {/* Bottom Thumbnails Track */}
                                                    {photos.length > 1 && (
                                                        <div 
                                                            style={{ 
                                                                display: 'flex', 
                                                                gap: '8px', 
                                                                overflowX: 'auto', 
                                                                paddingBottom: '4px',
                                                                paddingTop: '2px',
                                                                scrollbarWidth: 'thin'
                                                            }}
                                                        >
                                                            {photos.map((photo, pIdx) => {
                                                                const isCurrent = pIdx === Math.min(overviewCarouselIndex, photos.length - 1);
                                                                const imgPath = getFileUrl(photo.file_path || photo.filename);
                                                                return (
                                                                    <button
                                                                        key={photo.id || pIdx}
                                                                        type="button"
                                                                        onClick={() => setOverviewCarouselIndex(pIdx)}
                                                                        style={{
                                                                            flex: '0 0 64px',
                                                                            height: '52px',
                                                                            borderRadius: '8px',
                                                                            overflow: 'hidden',
                                                                            border: isCurrent ? '2.5px solid var(--primary)' : '1px solid #cbd5e1',
                                                                            padding: 0,
                                                                            background: '#e2e8f0',
                                                                            cursor: 'pointer',
                                                                            opacity: isCurrent ? 1 : 0.65,
                                                                            transform: isCurrent ? 'scale(1.04)' : 'scale(1)',
                                                                            transition: 'all 0.2s',
                                                                            boxShadow: isCurrent ? '0 3px 8px rgba(99, 102, 241, 0.3)' : 'none'
                                                                        }}
                                                                        onMouseEnter={(e) => { if (!isCurrent) e.currentTarget.style.opacity = '1'; }}
                                                                        onMouseLeave={(e) => { if (!isCurrent) e.currentTarget.style.opacity = '0.65'; }}
                                                                    >
                                                                        <img 
                                                                            src={imgPath} 
                                                                            alt={`Thumbnail ${pIdx + 1}`} 
                                                                            onError={(e) => {
                                                                                e.currentTarget.onerror = null;
                                                                                e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3C/svg%3E";
                                                                            }}
                                                                            style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                                                                        />
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {overviewError&&<div role="alert" style={{padding:16,color:'#991b1b',background:'#fef2f2',borderRadius:10,marginBottom:16}}>{text('تعذر تحميل بيانات الصفقات المرتبطة. الأرقام غير مؤكدة، أعد المحاولة.','Linked deal data could not be loaded. Counts are unconfirmed, please retry.')} <button onClick={()=>fetchUnitOverview(selectedUnit.id)}>{text('إعادة المحاولة','Retry')}</button></div>}
                                        {/* ─── 4 RBAC-Scoped KPIs (Condition 3) ─── */}
                                        <div style={{ marginBottom: '20px' }}>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: '12px' }}>
                                                <div style={{ background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#2563eb', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Users size={20} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '11px', color: '#1e40af', fontWeight: 800 }}>{isRTL ? 'العملاء المهتمون' : 'Distinct Customers'}</div>
                                                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#1e3a8a' }} className="num-en">{overviewLoading||overviewError||!unitOverview ? '...' : kpis.distinct_customers_count}</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: 'linear-gradient(135deg, #faf5ff 0%, #f3e8ff 100%)', border: '1px solid #e9d5ff', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#7c3aed', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Handshake size={20} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '11px', color: '#6b21a8', fontWeight: 800 }}>{isRTL ? 'إجمالي الصفقات' : 'Total Deals'}</div>
                                                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#581c87' }} className="num-en">{overviewLoading||overviewError||!unitOverview ? '...' : kpis.total_deals_count}</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#16a34a', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Activity size={20} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '11px', color: '#166534', fontWeight: 800 }}>{isRTL ? 'الصفقات النشطة' : 'Active Deals'}</div>
                                                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#14532d' }} className="num-en">{overviewLoading||overviewError||!unitOverview ? '...' : kpis.active_deals_count}</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)', border: '1px solid #fde68a', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#d97706', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <UserCheck size={20} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '11px', color: '#92400e', fontWeight: 800 }}>{isRTL ? 'مسؤولو المبيعات' : 'Sales Reps'}</div>
                                                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#78350f' }} className="num-en">{overviewLoading||overviewError||!unitOverview ? '...' : kpis.distinct_sales_reps_count}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Active Reservation & Extension */}
                                        {selectedUnit.status === 'Reserved' && (
                                            <div style={{ background: '#fffbeb', padding: '16px', borderRadius: '12px', border: '1px solid #fde68a', marginBottom: '20px' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                                    <div style={{ fontSize: '11px', color: '#b45309', fontWeight: 800, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        <Clock size={13}/> {t('realEstate.unitsRegistry.activeReservation')}
                                                    </div>
                                                    {activeResDeal && (
                                                        <span style={{ fontSize: '11px', background: '#fef3c7', color: '#b45309', padding: '2px 8px', borderRadius: '6px', fontWeight: 700 }}>
                                                            {isRTL ? 'حاجز الوحدة الصريح' : 'Reservation Holder'}
                                                        </span>
                                                    )}
                                                </div>
                                                {activeResDeal && (
                                                    <div style={{ fontSize: '12px', color: '#92400e', background: 'rgba(255,255,255,0.7)', padding: '8px 12px', borderRadius: '8px', marginBottom: '10px', border: '1px solid #fde68a' }}>
                                                        <strong>{isRTL ? 'الصفقة الحاجزة:' : 'Reserving Deal:'}</strong>{' '}
                                                        <Link to={`/deals?deal_id=${activeResDeal.deal_id}`} style={{ color: '#b45309', fontWeight: 800, textDecoration: 'underline' }}>
                                                            {activeResDeal.deal_title}
                                                        </Link>{' '}
                                                        • <strong>{isRTL ? 'العميل:' : 'Customer:'}</strong>{' '}
                                                        <Link to={`/customers?customer360=${activeResDeal.customer_id}`} style={{ color: '#b45309', fontWeight: 800, textDecoration: 'underline' }}>
                                                            {activeResDeal.customer_name}
                                                        </Link>{' '}
                                                        • <strong>{isRTL ? 'المسؤول:' : 'Owner:'}</strong> {activeResDeal.sales_rep_name}
                                                    </div>
                                                )}
                                                <div style={{ fontSize: '13px', color: '#92400e', marginBottom: '10px' }}>
                                                    <strong>{t('realEstate.unitsRegistry.lblExpires')}</strong> {selectedUnit.reservation_expires_at ? <span className="num-en">{new Date(selectedUnit.reservation_expires_at).toLocaleString('en-US')}</span> : t('realEstate.unitsRegistry.notSet')}
                                                    {Number(selectedUnit.reservation_extension_count) > 0 && (
                                                        <span style={{ marginLeft: '8px', padding: '2px 6px', background: '#fef3c7', borderRadius: '4px', fontSize: '11px', fontWeight: 700, color: '#b45309' }}>
                                                            {t('realEstate.unitsRegistry.extendedCount', { count: selectedUnit.reservation_extension_count })}
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleExtendReservation(selectedUnit.id, 24)}
                                                        style={{ flex: 1, padding: '8px 12px', background: '#d97706', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                                    >
                                                        +24 Hours
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleExtendReservation(selectedUnit.id, 48)}
                                                        style={{ flex: 1, padding: '8px 12px', background: '#b45309', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                                    >
                                                        +48 Hours
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {/* ─── Integrated Deals & Interested Prospects Section (Condition 1 & 3) ─── */}
                                        <div style={{ background: '#ffffff', borderRadius: '12px', border: '1.5px solid #e2e8f0', padding: '18px', marginBottom: '20px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <Handshake size={18} color="var(--primary)" />
                                                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: 'var(--text-main)' }}>
                                                        {isRTL ? 'العملاء والصفقات المرتبطة بالوحدة' : 'Linked Deals & Interested Prospects'}
                                                    </h3>
                                                    <span style={{ fontSize: '11px', fontWeight: 800, background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: '12px' }} className="num-en">
                                                        {overviewLoading||overviewError||!unitOverview?'…':filteredOverviewDeals.length}
                                                    </span>
                                                </div>
                                                <Link 
                                                    to={`/deals?new=1&unit_id=${selectedUnit.id}`}
                                                    style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(99, 102, 241, 0.08)', padding: '6px 12px', borderRadius: '8px' }}
                                                >
                                                    <Plus size={13} strokeWidth={3} /> {isRTL ? 'إنشاء صفقة على هذه الوحدة' : 'Create Deal on this Unit'}
                                                </Link>
                                            </div>

                                            {/* Filters Bar */}
                                            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                                                <div style={{ flex: 1, minWidth: '160px', position: 'relative' }}>
                                                    <Search size={14} style={{ position: 'absolute', [isRTL ? 'right' : 'left']: '10px', top: '10px', color: '#94a3b8' }} />
                                                    <input 
                                                        type="text"
                                                        value={overviewSearch}
                                                        onChange={e => setOverviewSearch(e.target.value)}
                                                        placeholder={isRTL ? 'بحث بالعميل، الهاتف، الصفقة، المسؤول...' : 'Search customer, phone, deal...'}
                                                        style={{ width: '100%', height: '34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px', [isRTL ? 'paddingRight' : 'paddingLeft']: '30px', [isRTL ? 'paddingLeft' : 'paddingRight']: '10px' }}
                                                    />
                                                </div>

                                                {/* Stage Filter */}
                                                <select 
                                                    value={overviewStageFilter} 
                                                    onChange={e => setOverviewStageFilter(e.target.value)}
                                                    style={{ height: '34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px', padding: '0 8px', background: 'white' }}
                                                >
                                                    <option value="all">{isRTL ? 'كل المراحل' : 'All Stages'}</option>
                                                    {(unitOverview?.filter_options?.stages || []).map(stg => (
                                                        <option key={stg} value={stg}>{stg}</option>
                                                    ))}
                                                </select>

                                                {/* Sales Rep Filter */}
                                                <select 
                                                    value={overviewRepFilter} 
                                                    onChange={e => setOverviewRepFilter(e.target.value)}
                                                    style={{ height: '34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px', padding: '0 8px', background: 'white' }}
                                                >
                                                    <option value="all">{isRTL ? 'كل مسؤولي المبيعات' : 'All Sales Reps'}</option>
                                                    {(unitOverview?.filter_options?.sales_reps || []).map(r => (
                                                        <option key={r.id} value={r.id}>{r.name}</option>
                                                    ))}
                                                </select>

                                                {/* Status Filter */}
                                                <select 
                                                    value={overviewStatusFilter} 
                                                    onChange={e => setOverviewStatusFilter(e.target.value)}
                                                    style={{ height: '34px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px', padding: '0 8px', background: 'white' }}
                                                >
                                                    <option value="all">{isRTL ? 'كل الحالات' : 'All Status'}</option>
                                                    <option value="active">{isRTL ? 'نشطة' : 'Active'}</option>
                                                    <option value="won">{isRTL ? 'ناجحة (Won)' : 'Won'}</option>
                                                    <option value="lost">{isRTL ? 'مفقودة (Lost)' : 'Lost'}</option>
                                                </select>
                                            </div>

                                            {/* Deals List */}
                                            {overviewError ? <div role="alert" style={{padding:16,color:'#991b1b'}}>{text('تعذر تحميل تفاصيل الصفقات المرتبطة. الأرقام غير مؤكدة.','Linked deal details could not be loaded. Counts are not confirmed.')} <button onClick={()=>fetchUnitOverview(selectedUnit.id)}>{text('إعادة المحاولة','Retry')}</button></div> : overviewLoading ? (
                                                <div style={{ textAlign: 'center', padding: '30px', color: '#64748b', fontSize: '13px' }}>
                                                    {isRTL ? 'جارٍ تحميل الصفقات والعملاء المرتبطين...' : 'Loading linked prospects and deals...'}
                                                </div>
                                            ) : filteredOverviewDeals.length === 0 ? (
                                                <div style={{ textAlign: 'center', padding: '24px', background: '#f8fafc', borderRadius: '10px', color: '#64748b', fontSize: '13px' }}>
                                                    {isRTL ? 'لا توجد صفقات أو عملاء مسجلين على هذه الوحدة تطابق الفلتر' : 'No matching deals or prospects linked to this unit.'}
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                    {filteredOverviewDeals.map(d => {
                                                        const isReserving = d.is_unit_reservation;
                                                        return (
                                                            <div 
                                                                key={d.deal_id} 
                                                                style={{ 
                                                                    border: `1px solid ${isReserving ? '#fde68a' : '#e2e8f0'}`, 
                                                                    background: isReserving ? '#fffdf7' : '#ffffff',
                                                                    borderRadius: '10px', 
                                                                    padding: '12px 14px',
                                                                    display: 'flex', 
                                                                    flexDirection: 'column', 
                                                                    gap: '8px' 
                                                                }}
                                                            >
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                                                                    <div>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                            <Link 
                                                                                to={`/deals?deal_id=${d.deal_id}`} 
                                                                                style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text-main)', textDecoration: 'none' }}
                                                                                title={isRTL ? 'فتح تفاصيل الصفقة' : 'Open Deal'}
                                                                            >
                                                                                {d.deal_title}
                                                                            </Link>
                                                                            <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--primary)', background: '#eff6ff', padding: '2px 8px', borderRadius: '6px' }}>
                                                                                <span className="num-en">{Number(d.value || 0).toLocaleString('en-US')}</span> {t('realEstate.common.currencySuffix')}
                                                                            </span>
                                                                            <span style={{ fontSize: '11px', fontWeight: 800, color: '#334155', background: '#f1f5f9', padding: '2px 8px', borderRadius: '6px' }}>
                                                                                {d.pipeline_stage}
                                                                            </span>
                                                                            {isReserving && (
                                                                                <span style={{ fontSize: '10px', fontWeight: 800, background: '#fef3c7', color: '#b45309', padding: '2px 8px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                                                                                    {isRTL ? 'حاجز الوحدة' : 'Unit Reserver'}
                                                                                </span>
                                                                            )}
                                                                            <span style={{
                                                                                fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px',
                                                                                background: d.deal_status === 'won' ? '#dcfce7' : d.deal_status === 'lost' ? '#fee2e2' : '#e0e7ff',
                                                                                color: d.deal_status === 'won' ? '#15803d' : d.deal_status === 'lost' ? '#b91c1c' : '#3730a3'
                                                                            }}>
                                                                                {d.deal_status.toUpperCase()}
                                                                            </span>
                                                                        </div>

                                                                        <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', gap: '12px', marginTop: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                                                                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                                <User size={13} />
                                                                                <strong>{isRTL ? 'العميل:' : 'Customer:'}</strong>{' '}
                                                                                <Link 
                                                                                    to={`/customers?customer360=${d.customer_id}`} 
                                                                                    style={{ color: '#0284c7', fontWeight: 700, textDecoration: 'none' }}
                                                                                    title={isRTL ? 'فتح Customer 360' : 'Open Customer 360'}
                                                                                >
                                                                                    {d.customer_name}
                                                                                </Link>
                                                                                {d.customer_phone && <span className="num-en" style={{ color: '#64748b' }}>({d.customer_phone})</span>}
                                                                            </span>
                                                                            <span>•</span>
                                                                            <span>
                                                                                <strong>{isRTL ? 'المسؤول:' : 'Owner:'}</strong> {d.sales_rep_name}
                                                                            </span>
                                                                            <span>•</span>
                                                                            <span style={{ color: '#0369a1', fontWeight: 600 }}>
                                                                                {d.source}
                                                                            </span>
                                                                        </div>
                                                                    </div>

                                                                    <div style={{ display: 'flex', gap: '6px' }}>
                                                                        <Link
                                                                            to={`/customers?customer360=${d.customer_id}`}
                                                                            style={{ padding: '5px 10px', background: '#f0f9ff', color: '#0284c7', borderRadius: '6px', fontSize: '11px', fontWeight: 800, textDecoration: 'none', border: '1px solid #bae6fd' }}
                                                                        >
                                                                            360°
                                                                        </Link>
                                                                        <Link
                                                                            to={`/deals?deal_id=${d.deal_id}`}
                                                                            style={{ padding: '5px 10px', background: '#f8fafc', color: 'var(--text-main)', borderRadius: '6px', fontSize: '11px', fontWeight: 800, textDecoration: 'none', border: '1px solid #cbd5e1' }}
                                                                        >
                                                                            Deal
                                                                        </Link>
                                                                    </div>
                                                                </div>

                                                                {/* Last & Next Follow-up row */}
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.02)', padding: '6px 10px', borderRadius: '6px', fontSize: '11px', color: '#64748b', flexWrap: 'wrap', gap: '8px' }}>
                                                                    <div>
                                                                        <span>{isRTL ? 'آخر متابعة:' : 'Last Activity:'}</span>{' '}
                                                                        <span className="num-en">{d.last_followup_at ? new Date(d.last_followup_at).toLocaleDateString('en-GB') : '—'}</span>
                                                                        {d.last_followup_summary && <span style={{ marginLeft: '4px', fontStyle: 'italic' }}>({d.last_followup_summary.length > 40 ? d.last_followup_summary.slice(0, 40) + '...' : d.last_followup_summary})</span>}
                                                                    </div>
                                                                    <div>
                                                                        <span>{isRTL ? 'المتابعة القادمة:' : 'Next SLA:'}</span>{' '}
                                                                        <span className="num-en" style={{ fontWeight: 700, color: d.is_overdue ? '#dc2626' : '#16a34a' }}>
                                                                            {d.next_followup_at ? new Date(d.next_followup_at).toLocaleDateString('en-GB') : (isRTL ? 'مستقرة' : 'On Track')}
                                                                        </span>
                                                                        {d.is_overdue && (
                                                                            <span style={{ marginLeft: '4px', color: '#dc2626', fontWeight: 800 }}>
                                                                                [{isRTL ? 'متأخرة' : 'OVERDUE'}]
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>

                                        <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <UserCheck size={13}/> {t('realEstate.unitsRegistry.employeeAssignment')}
                                            </div>
                                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                                <select
                                                    value={assigningEmployee}
                                                    onChange={e => setAssigningEmployee(e.target.value)}
                                                    style={{ flex: 1, padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, background: 'white', cursor: 'pointer' }}
                                                >
                                                    <option value="">{t('realEstate.unitsRegistry.optOpenEmployee')}</option>
                                                    {(users || []).map(u => (
                                                        <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                                                    ))}
                                                </select>
                                                <button
                                                    onClick={() => handleAssignEmployee(selectedUnit.id, assigningEmployee)}
                                                    style={{ padding: '10px 16px', borderRadius: '8px', background: 'var(--primary)', color: 'white', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                                >
                                                    Save
                                                </button>
                                            </div>
                                            {selectedUnit.assigned_to && (
                                                <div style={{ marginTop: '8px', fontSize: '12px', color: '#16a34a', fontWeight: 600 }}>
                                                    {t('realEstate.unitsRegistry.currentlyAssigned', { name: selectedUnit.assigned_to_name || users.find(u => String(u.id) === String(selectedUnit.assigned_to))?.name || t('realEstate.common.confirmed') })}
                                                </div>
                                            )}
                                        </div>

                                        {/* Team Dedication (Ali 2026-11-25) */}
                                        <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Users size={13}/> {isRTL ? 'إسناد الوحدة لفريق' : 'Team Dedication'}
                                            </div>
                                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                                <select
                                                    value={assigningTeam}
                                                    onChange={e => setAssigningTeam(e.target.value)}
                                                    style={{ flex: 1, padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, background: 'white', cursor: 'pointer' }}
                                                >
                                                    <option value="">{isRTL ? 'بدون فريق (مشتركة)' : 'No team (shared)'}</option>
                                                    {(salesTeams || []).map(tm => (
                                                        <option key={tm.id} value={tm.id}>{tm.name}</option>
                                                    ))}
                                                </select>
                                                <button
                                                    onClick={() => handleAssignTeam(selectedUnit.id, assigningTeam)}
                                                    style={{ padding: '10px 16px', borderRadius: '8px', background: 'var(--primary)', color: 'white', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                                >
                                                    Save
                                                </button>
                                            </div>
                                            {selectedUnit.assigned_team_id && (
                                                <div style={{ marginTop: '8px', fontSize: '12px', color: '#0369a1', fontWeight: 600 }}>
                                                    {isRTL
                                                        ? `مخصصة حاليا لفريق: ${selectedUnit.assigned_team_name || salesTeams.find(tm => String(tm.id) === String(selectedUnit.assigned_team_id))?.name || ''}`
                                                        : `Currently dedicated to team: ${selectedUnit.assigned_team_name || salesTeams.find(tm => String(tm.id) === String(selectedUnit.assigned_team_id))?.name || ''}`}
                                                </div>
                                            )}
                                            {selectedUnit.assigned_to && selectedUnit.assigned_team_id && (
                                                <div style={{ marginTop: '6px', fontSize: '11px', color: '#b45309', fontWeight: 600 }}>
                                                    {isRTL ? 'الموظف المسند له أولوية على الفريق (الأكثر تحديدا)' : 'The assigned employee takes precedence over the team (most specific)'}
                                                </div>
                                            )}
                                        </div>

                                        {/* Responsible Person (rental alerts) */}
                                        <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <UserCheck size={13}/> {t('realEstate.unitsRegistry.lblResponsiblePerson')}
                                            </div>
                                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                                <select
                                                    value={responsiblePerson}
                                                    onChange={e => setResponsiblePerson(e.target.value)}
                                                    style={{ flex: 1, padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, background: 'white', cursor: 'pointer' }}
                                                >
                                                    <option value="">{t('realEstate.unitsRegistry.optNoResponsiblePerson')}</option>
                                                    {(users || []).map(u => (
                                                        <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                                                    ))}
                                                </select>
                                                <button
                                                    onClick={() => handleSetResponsible(selectedUnit.id, responsiblePerson)}
                                                    style={{ padding: '10px 16px', borderRadius: '8px', background: 'var(--primary)', color: 'white', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                                >
                                                    {t('realEstate.common.save')}
                                                </button>
                                            </div>
                                            <div style={{ marginTop: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>{t('realEstate.unitsRegistry.responsibleHint')}</div>
                                        </div>

                                        {/* Property Finder Integration Panel */}
                                        <div style={{ background: '#f0f9ff', padding: '16px', borderRadius: '12px', border: '1px solid #bae6fd', marginBottom: '16px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                                <div style={{ fontSize: '11px', color: '#0369a1', fontWeight: 800, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <Globe size={13}/> {t('realEstate.unitsRegistry.pfTitle')}
                                                </div>
                                                <span style={{
                                                    fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '10px',
                                                    background: selectedUnit.pf_publication_status === 'published' ? '#dcfce7' : selectedUnit.pf_publication_status === 'draft' ? '#fef3c7' : selectedUnit.pf_publication_status === 'rejected' ? '#fee2e2' : selectedUnit.pf_publication_status === 'pending_publication' ? '#fef3c7' : '#f1f5f9',
                                                    color: selectedUnit.pf_publication_status === 'published' ? '#15803d' : selectedUnit.pf_publication_status === 'rejected' ? '#b91c1c' : selectedUnit.pf_publication_status === 'pending_publication' ? '#b45309' : '#64748b'
                                                }}>
                                                    {selectedUnit.pf_publication_status ? (pfBadge(selectedUnit)?.l || '').toUpperCase() : t('realEstate.unitsRegistry.pfNotPublished')}
                                                </span>
                                            </div>
                                            {selectedUnit.pf_rejection_reason && (
                                                <div style={{ fontSize: '11px', color: '#b91c1c', marginBottom: '8px', padding: '6px 8px', background: '#fef2f2', borderRadius: '6px' }}>
                                                    {t('realEstate.unitsRegistry.pfRejection', { reason: selectedUnit.pf_rejection_reason })}
                                                </div>
                                            )}
                                            {selectedUnit.pf_external_listing_id && (
                                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                                                    {['published', 'unpublished'].filter(st => st !== selectedUnit.pf_publication_status).map(st => (
                                                        <button
                                                            key={st}
                                                            type="button"
                                                            disabled={pfBusy}
                                                            onClick={async () => {
                                                                const label = st === 'published' ? text('نشر لايف', 'publish live') : text('إيقاف النشر', 'unpublish');
                                                                if (!window.confirm(text(`تأكيد ${label} على Property Finder؟`, `Confirm ${label} on Property Finder?`))) return;
                                                                setPfBusy(true);
                                                                try {
                                                                    await api.post(`/propertyfinder/units/${selectedUnit.id}/status`, { status: st });
                                                                    toast.success(text('تم تحديث حالة PF', 'Property Finder status updated'));
                                                                    fetchUnits();
                                                                    setSelectedUnit(prev => ({ ...prev, pf_publication_status: st }));
                                                                } catch (err) {
                                                                    toast.error(err.response?.data?.message || text('فشل تحديث حالة PF', 'Failed to update PF status'));
                                                                } finally { setPfBusy(false); }
                                                            }}
                                                            style={{ flex: 1, minWidth: '120px', padding: '8px 12px', background: st === 'published' ? '#16a34a' : '#64748b', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                                        >
                                                            {st === 'published' ? text('نشر لايف على PF', 'Make Live on PF') : text('إيقاف على PF', 'Unpublish on PF')}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                            <div style={{ display: 'flex', gap: '8px' }}>
                                                {!selectedUnit.pf_external_listing_id && <button
                                                    type="button"
                                                    onClick={async () => {
                                                        try {
                                                            await api.post(`/propertyfinder/units/${selectedUnit.id}/publish`);
                                                            toast.success(t('realEstate.unitsRegistry.toastPfPublishSuccess'));
                                                            fetchUnits();
                                                            setSelectedUnit(prev => ({ ...prev, pf_publication_status: 'pending_publication' }));
                                                        } catch (err) {
                                                            toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastPfPublishError'));
                                                        }
                                                    }}
                                                    style={{ flex: 1, padding: '8px 12px', background: '#0284c7', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                                                >
                                                    <UploadCloud size={13}/> {selectedUnit.pf_publication_status === 'published' ? t('realEstate.unitsRegistry.btnUpdatePf') : t('realEstate.unitsRegistry.btnPublishPf')}
                                                </button>}
                                                {false && selectedUnit.pf_publication_status === 'published' && (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            try {
                                                                await api.post(`/propertyfinder/units/${selectedUnit.id}/unpublish`);
                                                                toast.success(t('realEstate.unitsRegistry.toastPfUnpublishSuccess'));
                                                                fetchUnits();
                                                                setSelectedUnit(prev => ({ ...prev, pf_publication_status: 'unpublished' }));
                                                            } catch (err) {
                                                                toast.error(err.response?.data?.message || t('realEstate.unitsRegistry.toastPfUnpublishError'));
                                                            }
                                                        }}
                                                        style={{ padding: '8px 12px', background: '#64748b', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                                    >
                                                        Unpublish
                                                    </button>
                                                )}
                                                {selectedUnit.pf_portal_url && (
                                                    <a
                                                        href={selectedUnit.pf_portal_url}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        style={{ padding: '8px 12px', background: '#e0f2fe', color: '#0369a1', borderRadius: '8px', fontWeight: 700, fontSize: '12px', textDecoration: 'none', display: 'flex', alignItems: 'center' }}
                                                        title={t('realEstate.unitsRegistry.pfOpenTooltip')}
                                                    >
                                                        <ExternalLink size={13}/>
                                                    </a>
                                                )}
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                            <div style={{ display: 'flex', gap: '12px' }}>
                                                <button 
                                                    type="button"
                                                    onClick={() => handleOpenMatchBuyers(selectedUnit)}
                                                    className="btn-primary-premium"
                                                    style={{ flex: 1, justifyContent: 'center', background: '#3b82f6', boxShadow: '0 4px 12px rgba(59, 130, 246, 0.2)' }}
                                                >
                                                    <Sparkles size={16} /> {t('realEstate.unitsRegistry.btnMatchBuyers')}
                                                </button>
                                                <button 
                                                    type="button"
                                                    onClick={() => {
                                                        handleDelete(selectedUnit.id);
                                                        setSelectedUnit(null);
                                                    }}
                                                    className="btn-primary-premium"
                                                    style={{ flex: 1, justifyContent: 'center', background: 'var(--danger)', boxShadow: '0 4px 12px rgba(239, 68, 68, 0.2)' }}
                                                >
                                                    <Trash2 size={16} /> {t('realEstate.unitsRegistry.btnDisableDelete')}
                                                </button>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedUnit(null)}
                                                style={{
                                                    width: '100%',
                                                    padding: '12px',
                                                    borderRadius: '10px',
                                                    border: '1.5px solid var(--border)',
                                                    background: '#f8fafc',
                                                    color: 'var(--text-main)',
                                                    fontWeight: 800,
                                                    fontSize: '13px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.2s',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '8px'
                                                }}
                                                onMouseEnter={(e) => { e.currentTarget.style.background = '#e2e8f0'; }}
                                                onMouseLeave={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
                                            >
                                                <X size={16} /> {t('common.close') || 'إغلاق'}
                                            </button>
                                        </div>
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                </div>,
                document.body
            )}

            {/* 🎯 Matched Buyer Leads Modal */}
            {showMatchBuyersModal && matchedBuyersUnit && createPortal(
                <div 
                    dir={isRTL ? 'rtl' : 'ltr'}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowMatchBuyersModal(false);
                    }}
                    style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}
                >
                    <div className="ap-card" style={{ width: '100%', maxWidth: '750px', maxHeight: 'min(90vh, 800px)', overflowY: 'auto', padding: '28px', background: 'white', borderRadius: '16px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px', gap: '16px' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 900, color: 'var(--text-main)', margin: '0 0 6px 0', display: 'flex', alignItems: 'center', gap: '8px', wordBreak: 'break-word' }}>
                                    <Sparkles size={20} color="#eab308" /> {t('realEstate.unitsRegistry.matchBuyersTitle')}
                                </h3>
                                <div style={{ fontSize: '13px', color: '#64748b', wordBreak: 'break-word' }}>
                                    <span>{t('realEstate.unitsRegistry.matchBuyersDesc', { unit: matchedBuyersUnit.unit_number, project: matchedBuyersUnit.project_name || t('realEstate.unitsRegistry.individual'), price: Number(matchedBuyersUnit.price).toLocaleString('en-US'), area: matchedBuyersUnit.area_sqm, rooms: matchedBuyersUnit.rooms })}</span>
                                </div>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setShowMatchBuyersModal(false)} 
                                title={t('common.close') || 'Close'}
                                style={{ background: '#f1f5f9', border: 'none', borderRadius: '8px', padding: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {loadingMatchedBuyers ? (
                            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                                {t('realEstate.unitsRegistry.analyzingBuyers')}
                            </div>
                        ) : matchedBuyersError ? (
                            <div role="alert" style={{ padding: '40px', textAlign: 'center', color: '#b91c1c' }}>
                                {matchedBuyersError}
                            </div>
                        ) : matchedBuyersList.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', background: '#f8fafc', borderRadius: '12px', color: '#64748b', fontSize: '14px' }}>
                                {t('realEstate.unitsRegistry.noMatchedBuyers')}
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {matchedBuyersList.some(m => missingMatchInputs(m.customer).length > 0) && (
                                    <div role="alert" style={{ padding: '10px 12px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '8px', color: '#92400e', fontSize: '12px', fontWeight: 600 }}>
                                        ⚠️ {t('realEstate.unitsRegistry.buyersMissingInputsNotice', { count: matchedBuyersList.filter(m => missingMatchInputs(m.customer).length > 0).length })}
                                    </div>
                                )}
                                {matchedBuyersList.map(({ customer, match_score, match_grade, breakdown, has_requirements }) => {
                                    const isExpanded = expandedBuyerId === customer.id;
                                    const noPrefs = has_requirements === false;
                                    const gradeColor = noPrefs ? '#64748b' : match_score >= 85 ? '#16a34a' : match_score >= 65 ? '#2563eb' : match_score >= 45 ? '#d97706' : '#64748b';
                                    const gradeBg = noPrefs ? '#f1f5f9' : match_score >= 85 ? '#dcfce7' : match_score >= 65 ? '#dbeafe' : match_score >= 45 ? '#fef3c7' : '#f1f5f9';

                                    return (
                                        <div key={customer.id} style={{ border: `1px solid ${isExpanded ? gradeColor : '#e2e8f0'}`, borderRadius: '12px', background: 'white', overflow: 'hidden', transition: 'all 0.2s' }}>
                                            <div 
                                                onClick={() => setExpandedBuyerId(isExpanded ? null : customer.id)}
                                                style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', background: isExpanded ? `${gradeBg}30` : 'white' }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                                    <div style={{ textAlign: 'center', minWidth: '55px', padding: '5px 8px', borderRadius: '8px', background: gradeBg, color: gradeColor, fontWeight: 900 }}>
                                                        {noPrefs ? (
                                                            <div style={{ fontSize: '16px', lineHeight: '1' }}>-</div>
                                                        ) : (
                                                            <>
                                                                <div style={{ fontSize: '16px', lineHeight: '1' }}>{match_score}%</div>
                                                                <div style={{ fontSize: '9px', textTransform: 'uppercase' }}>{match_grade}</div>
                                                            </>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <div style={{ fontWeight: 800, fontSize: '15px', color: 'var(--text-main)' }}>{customer.name}</div>
                                                        <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', gap: '8px', marginTop: '2px', flexWrap: 'wrap' }}>
                                                            {customer.phone && <span>📞 {customer.phone}</span>}
                                                            {has_requirements === false && <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>{t('realEstate.unitsRegistry.noStatedPreferences')}</span>}
                                                            {customer.preferred_location && <span>📍 {customer.preferred_location}</span>}
                                                            {missingMatchInputs(customer).length > 0 && <span style={{ color: '#b45309', background: '#fef3c7', borderRadius: '6px', padding: '0 6px', fontWeight: 700 }}>{t('realEstate.unitsRegistry.buyerMissingInputs', { fields: missingMatchInputs(customer).map(k => k === 'budget' ? t('customers.missingMaxBudget') : t('customers.missingLocation')).join(' / ') })}</span>}
                                                            {Number(customer.budget_max) > 0 && <span>{t('realEstate.unitsRegistry.maxBudgetLabel', { amount: Number(customer.budget_max).toLocaleString('en-US') })}</span>}
                                                            {Number(customer.preferred_rooms) > 0 && <span>{t('realEstate.unitsRegistry.roomsLabel', { count: customer.preferred_rooms })}</span>}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <Link 
                                                        to={`/deals?new=1&client_id=${customer.id}&unit_id=${matchedBuyersUnit.id}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                        style={{ padding: '7px 14px', borderRadius: '8px', background: 'var(--primary)', color: 'white', textDecoration: 'none', fontSize: '12px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px' , flexShrink: 0, whiteSpace: 'nowrap'}}
                                                    >
                                                        {t('realEstate.unitsRegistry.btnCreateDeal')} <ArrowRight size={13} />
                                                    </Link>
                                                    {isExpanded ? <ChevronUp size={16} color="#94a3b8" /> : <ChevronDown size={16} color="#94a3b8" />}
                                                </div>
                                            </div>

                                            {isExpanded && !noPrefs && (
                                                <div style={{ padding: '12px 18px', borderTop: '1px solid #f1f5f9', background: '#fafafa', fontSize: '12px' }}>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                                        <div style={{ background: 'white', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{t('realEstate.unitsRegistry.scoreBudget')} {t('realEstate.unitsRegistry.ptsScore', { score: breakdown.budget.score, max: breakdown.budget.max })}</div>
                                                            <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>{breakdown.budget.reason}</div>
                                                        </div>
                                                        <div style={{ background: 'white', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{t('realEstate.unitsRegistry.scoreArea')} {t('realEstate.unitsRegistry.ptsScore', { score: breakdown.area.score, max: breakdown.area.max })}</div>
                                                            <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>{breakdown.area.reason}</div>
                                                        </div>
                                                        <div style={{ background: 'white', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{t('realEstate.unitsRegistry.scoreLocation')} {t('realEstate.unitsRegistry.ptsScore', { score: breakdown.location.score, max: breakdown.location.max })}</div>
                                                            <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>{breakdown.location.reason}</div>
                                                        </div>
                                                        <div style={{ background: 'white', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{t('realEstate.unitsRegistry.scoreRooms')} {t('realEstate.unitsRegistry.ptsScore', { score: breakdown.rooms.score, max: breakdown.rooms.max })}</div>
                                                            <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>{breakdown.rooms.reason}</div>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>,
                document.body
            )}

            {/* Quick Add Developer Modal */}
            {showQuickDevModal && createPortal(
                <Modal isOpen={true} closeOnEscape={false} onClose={() => setShowQuickDevModal(false)} variant="form" className="unit-quick-editor" title={t('realEstate.unitsRegistry.devModalTitle')} footer={<div style={{ display: 'flex', gap: '12px' }}>
                                <button type="submit" form="unit-developer-editor" disabled={creatingDev} className="btn-primary-premium" style={{ flex: 1, height: '46px', justifyContent: 'center' }}>
                                    {creatingDev ? t('realEstate.unitsRegistry.saving') : t('realEstate.unitsRegistry.btnConfirmDev')}
                                </button>
                                <button type="button" onClick={() => setShowQuickDevModal(false)} style={{ padding: '0 20px', borderRadius: '10px', border: '1px solid var(--border)', background: 'white', fontWeight: 700, color: 'var(--text-muted)', cursor: 'pointer' }}>
                                    Cancel
                                </button>
                            </div>}><p className="unit-quick-subtitle">{t('realEstate.unitsRegistry.devModalSubtitle')}</p><form id="unit-developer-editor" onSubmit={handleCreateDeveloper}>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblDevName')}</label>
                                <input 
                                    className="ap-input" 
                                    required 
                                    placeholder={t('realEstate.unitsRegistry.placeholderDevName')} 
                                    value={newDevForm.name} 
                                    onChange={e => setNewDevForm({ ...newDevForm, name: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblContactPerson')}</label>
                                <input 
                                    className="ap-input" 
                                    placeholder={t('realEstate.unitsRegistry.placeholderContactPerson')} 
                                    value={newDevForm.contact_person} 
                                    onChange={e => setNewDevForm({ ...newDevForm, contact_person: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblPhone')}</label>
                                <input 
                                    className="ap-input" 
                                    placeholder={t('realEstate.unitsRegistry.placeholderPhone')} 
                                    value={newDevForm.phone} 
                                    onChange={e => setNewDevForm({ ...newDevForm, phone: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '24px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblEmail')}</label>
                                <input 
                                    className="ap-input" 
                                    type="email" 
                                    placeholder={t('realEstate.unitsRegistry.placeholderEmail')} 
                                    value={newDevForm.email} 
                                    onChange={e => setNewDevForm({ ...newDevForm, email: e.target.value })} 
                                />
                            </div>

                        </form></Modal>,
                document.body
            )}

            {/* Quick Add Project Modal */}
            {showQuickProjModal && createPortal(
                <Modal isOpen={true} closeOnEscape={false} onClose={() => setShowQuickProjModal(false)} variant="form" className="unit-quick-editor" title={t('realEstate.unitsRegistry.projModalTitle')} footer={<div style={{ display: 'flex', gap: '12px' }}>
                                <button type="submit" form="unit-project-editor" disabled={creatingProj} className="btn-primary-premium" style={{ flex: 1, height: '46px', justifyContent: 'center' }}>
                                    {creatingProj ? t('realEstate.unitsRegistry.saving') : t('realEstate.unitsRegistry.btnConfirmProj')}
                                </button>
                                <button type="button" onClick={() => setShowQuickProjModal(false)} style={{ padding: '0 20px', borderRadius: '10px', border: '1px solid var(--border)', background: 'white', fontWeight: 700, color: 'var(--text-muted)', cursor: 'pointer' }}>
                                    Cancel
                                </button>
                            </div>}><p className="unit-quick-subtitle">{t('realEstate.unitsRegistry.projModalSubtitle')}</p><form id="unit-project-editor" onSubmit={handleCreateProject}>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblProjName')}</label>
                                <input 
                                    className="ap-input" 
                                    required 
                                    placeholder={t('realEstate.unitsRegistry.placeholderProjName')} 
                                    value={newProjForm.name} 
                                    onChange={e => setNewProjForm({ ...newProjForm, name: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">Developer (Optional)</label>
                                <select 
                                    className="ap-input"
                                    value={newProjForm.developer_id}
                                    onChange={e => setNewProjForm({ ...newProjForm, developer_id: e.target.value })}
                                >
                                    <option value="">{t('realEstate.unitsRegistry.optNoDevDirect')}</option>
                                    {(hierarchyTree.developers || []).map(d => (
                                        <option key={d.id} value={d.id}>{d.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblLocation')}</label>
                                <input 
                                    className="ap-input" 
                                    placeholder={t('realEstate.unitsRegistry.placeholderLocation')} 
                                    value={newProjForm.location} 
                                    onChange={e => setNewProjForm({ ...newProjForm, location: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '24px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblDescription')}</label>
                                <textarea 
                                    className="ap-input" 
                                    rows={2}
                                    placeholder={t('realEstate.unitsRegistry.placeholderDescription')} 
                                    value={newProjForm.description} 
                                    onChange={e => setNewProjForm({ ...newProjForm, description: e.target.value })} 
                                />
                            </div>

                        </form></Modal>,
                document.body
            )}

            {/* Bulk Import from Excel Modal (Ali 2026-11-29) */}
            {showImportModal && createPortal(
                <Modal isOpen={true} closeOnEscape={false} onClose={() => { setShowImportModal(false); resetImportState(); }} variant="form" title={text('استيراد عقارات من Excel', 'Import properties from Excel')}
                    footer={<div className="procurement-editor-footer">
                        <button type="button" onClick={handleRunImport} disabled={!importRows?.length || importing} className="btn-primary-premium" style={{ flex: 1, justifyContent: 'center', height: '56px', opacity: (!importRows?.length || importing) ? 0.6 : 1 }}>
                            {importing
                                ? text('جاري الاستيراد ورفع الصور...', 'Importing and uploading photos...')
                                : text(`تسجيل ${importRows?.length || 0} وحدة`, `Register ${importRows?.length || 0} units`)}
                        </button>
                        <button type="button" onClick={() => { setShowImportModal(false); resetImportState(); }} style={{ padding: '0 32px', borderRadius: '12px', border: '2px solid var(--border)', fontWeight: 800, color: 'var(--text-muted)' }}>
                            {text('إغلاق', 'Close')}
                        </button>
                    </div>}>
                    <div>
                        {/* Step 1: template */}
                        <div className="ap-card" style={{ padding: 16, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                            <div style={{ flex: 1, minWidth: 220 }}>
                                <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>{text('1) حمّل التمبلت واملاه', '1) Download the template and fill it')}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{text('فيه كل حقول شاشة إضافة العقار + عمود لأسماء ملفات الصور، وورقة تعليمات.', 'It has every field of the add-property form plus a photo-files column, and an instructions sheet.')}</div>
                            </div>
                            <button type="button" onClick={handleDownloadImportTemplate} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, border: '2px solid var(--border)', background: 'white', color: 'var(--primary)', fontWeight: 800, cursor: 'pointer' }}>
                                <FileText size={17} /> {text('تحميل التمبلت', 'Download template')}
                            </button>
                        </div>

                        {/* Step 2: upload the filled sheet */}
                        <div className="ap-card" style={{ padding: 16, marginBottom: 16 }}>
                            <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>{text('2) ارفع الملف بعد ما تملاه', '2) Upload the filled file')}</div>
                            <label style={{ border: '2px dashed #cbd5e1', borderRadius: 12, padding: '18px 14px', textAlign: 'center', background: '#f8fafc', cursor: 'pointer', display: 'block' }}>
                                <UploadCloud size={22} style={{ color: 'var(--primary)', marginBottom: 6 }} />
                                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>
                                    {importFileName || text('اضغط لاختيار ملف Excel (.xlsx)', 'Click to choose an Excel file (.xlsx)')}
                                </div>
                                <input type="file" accept=".xlsx,.xls" onChange={handleImportFileSelected} style={{ display: 'none' }} />
                            </label>
                            {importParseError && <div role="alert" style={{ marginTop: 10, padding: 12, borderRadius: 10, background: '#fef2f2', color: '#991b1b', fontSize: 13, fontWeight: 700 }}>{importParseError}</div>}
                            {importRows && (
                                <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: '#f0fdf4', color: '#166534', fontSize: 13, fontWeight: 700 }}>
                                    {text(`تم قراءة ${importRows.length} وحدة من الملف.`, `Read ${importRows.length} units from the file.`)}
                                </div>
                            )}
                        </div>

                        {/* Step 3: photos */}
                        {importRows && (
                            <div className="ap-card" style={{ padding: 16, marginBottom: 16 }}>
                                <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: 6 }}>{text('3) اختر صور الوحدات (اختياري)', '3) Choose the unit photos (optional)')}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                                    {text('المتصفح مش بيعرف يقرا مسارات الملفات من الشيت، فاكتب أسماء الملفات في عمود "ملفات الصور" واختر الصور نفسها أو المجلد اللي فيه كل الصور — هنطابق بالاسم ونرفع لكل وحدة صورها (حتى 5MB للصورة).', 'The browser cannot read file paths from the sheet, so write the file names in the "photo files" column and pick the photos themselves, or the folder holding them all. We match by name and upload each unit\'s photos (up to 5MB each).')}
                                </div>
                                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 12, border: '2px solid var(--border)', background: 'white', color: 'var(--primary)', fontWeight: 800, cursor: 'pointer', fontSize: 13 }}>
                                        <ImageIcon size={16} /> {text('اختيار صور', 'Choose photos')}
                                        <input type="file" multiple accept="image/*" onChange={handleImportPhotosSelected} style={{ display: 'none' }} />
                                    </label>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 12, border: '2px solid var(--border)', background: 'white', color: 'var(--primary)', fontWeight: 800, cursor: 'pointer', fontSize: 13 }}>
                                        <Camera size={16} /> {text('اختيار مجلد الصور', 'Choose photo folder')}
                                        <input type="file" multiple {...{ webkitdirectory: '', directory: '' }} onChange={handleImportPhotosSelected} style={{ display: 'none' }} />
                                    </label>
                                </div>
                                {importPhotoFiles.length > 0 && (() => {
                                    const m = buildPhotoMatch(importRows, importPhotoFiles);
                                    const wanted = importRows.reduce((n, r) => n + (r.photo_list?.length || 0), 0);
                                    const matchedCount = Array.from(m.perRow.values()).reduce((n, arr) => n + arr.length, 0);
                                    return (
                                        <div style={{ marginTop: 10, fontSize: 13 }}>
                                            <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                                                {text(`تم اختيار ${importPhotoFiles.length} ملف — مطابقة ${matchedCount} من ${wanted} صورة مذكورة في الشيت.`, `${importPhotoFiles.length} files picked — matched ${matchedCount} of ${wanted} photos referenced in the sheet.`)}
                                            </div>
                                            {m.missing.length > 0 && (
                                                <div style={{ marginTop: 6, color: '#b45309' }}>
                                                    {text(`أسماء لم يتم العثور لها على ملف (${m.missing.length}): `, `Names with no matching file (${m.missing.length}): `)}
                                                    {m.missing.slice(0, 8).map(x => x.name).join('، ')}{m.missing.length > 8 ? '…' : ''}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>
                        )}

                        {/* Preview */}
                        {importRows && !importResult && (
                            <div className="ap-card" style={{ padding: 16, marginBottom: 16 }}>
                                <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>{text('معاينة أول الصفوف', 'Preview of the first rows')}</div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                        <thead>
                                            <tr>
                                                {[text('صف', 'Row'), text('المشروع', 'Project'), text('رقم الوحدة', 'Unit'), text('النوع', 'Type'), text('المساحة', 'Area'), text('السعر', 'Price'), text('الصور', 'Photos')].map(h => (
                                                    <th key={h} style={{ textAlign: isRTL ? 'right' : 'left', padding: '6px 8px', borderBottom: '2px solid var(--border)', color: 'var(--text-muted)' }}>{h}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {importRows.slice(0, 8).map(r => (
                                                <tr key={r.row}>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{r.row}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.project || '')}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.unit_number || '')}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.type || '')}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.area_sqm || '')}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{String(r.price || '')}</td>
                                                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>{(r.photo_list || []).length}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {importRows.length > 8 && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>{text(`…و ${importRows.length - 8} صف إضافي`, `…and ${importRows.length - 8} more rows`)}</div>}
                                </div>
                            </div>
                        )}

                        {/* Result */}
                        {importResult && (
                            <div className="ap-card" style={{ padding: 16 }}>
                                <div style={{ fontWeight: 900, color: 'var(--text-main)', marginBottom: 10, fontSize: 15 }}>{text('نتيجة الاستيراد', 'Import result')}</div>
                                <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                                    <div style={{ color: '#166534', fontWeight: 800 }}>✅ {text(`تم تسجيل ${importResult.created.length} وحدة من ${importResult.total}`, `Registered ${importResult.created.length} of ${importResult.total} units`)}</div>
                                    {(importResult.skippedDuplicates || []).length > 0 && (
                                        <div style={{ color: '#b45309' }}>
                                            ⚠️ {text(`صفوف اتخطت لأنها مكررة (${importResult.skippedDuplicates.length}) — نفس كود الوحدة موجود بالفعل في نفس المشروع أو متكرر جوه الملف: `, `Rows skipped as duplicates (${importResult.skippedDuplicates.length}) — same unit code already exists in the same project or repeats inside the file: `)}
                                            {importResult.skippedDuplicates.slice(0, 10).map(d => `${d.unit_number || ''}${d.project ? ' / ' + d.project : ''} (${text('صف', 'row')} ${d.row})`).join('، ')}{importResult.skippedDuplicates.length > 10 ? '…' : ''}
                                        </div>
                                    )}
                                    {importResult.photoUnitsDone > 0 && <div style={{ color: '#166534' }}>📷 {text(`تم رفع ${importResult.photoFilesDone} صورة لـ ${importResult.photoUnitsDone} وحدة`, `Uploaded ${importResult.photoFilesDone} photos for ${importResult.photoUnitsDone} units`)}</div>}
                                    {importResult.photoFailedUnits.length > 0 && <div style={{ color: '#b45309' }}>⚠️ {text(`فشل رفع الصور للوحدات: ${importResult.photoFailedUnits.join('، ')} (يمكن رفعها من شاشة الوحدة)`, `Photo upload failed for units: ${importResult.photoFailedUnits.join(', ')} (you can upload them from the unit screen)`)}</div>}
                                    {importResult.missingPhotos.length > 0 && <div style={{ color: '#b45309' }}>⚠️ {text(`صور مذكورة في الشيت ولم يتم اختيار ملفاتها (${importResult.missingPhotos.length}): `, `Photos referenced in the sheet but not picked (${importResult.missingPhotos.length}): `)}{importResult.missingPhotos.slice(0, 10).map(x => `${x.name} (${text('صف', 'row')} ${x.row})`).join('، ')}{importResult.missingPhotos.length > 10 ? '…' : ''}</div>}
                                    {importResult.skippedOversize.length > 0 && <div style={{ color: '#b45309' }}>⚠️ {text(`ملفات تم تخطيها (ليست صورة أو أكبر من 5MB): `, `Files skipped (not an image or over 5MB): `)}{importResult.skippedOversize.slice(0, 10).join('، ')}</div>}
                                    {importResult.errors.length > 0 && (
                                        <div style={{ marginTop: 8 }}>
                                            <div style={{ color: '#991b1b', fontWeight: 800, marginBottom: 6 }}>❌ {text(`صفوف فشلت (${importResult.errors.length}):`, `Failed rows (${importResult.errors.length}):`)}</div>
                                            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'grid', gap: 4 }}>
                                                {importResult.errors.map((er, idx) => (
                                                    <div key={idx} style={{ padding: '8px 10px', borderRadius: 8, background: '#fef2f2', color: '#991b1b', fontSize: 12 }}>
                                                        <strong>{text('صف', 'Row')} {er.row}{er.unit_number ? ` (${er.unit_number})` : ''}:</strong> {er.message}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </Modal>,
                document.body
            )}

            {/* Quick Add Phase Modal */}
            {showQuickPhaseModal && createPortal(
                <Modal isOpen={true} closeOnEscape={false} onClose={() => setShowQuickPhaseModal(false)} variant="form" className="unit-quick-editor" title={t('realEstate.unitsRegistry.phaseModalTitle')} footer={<div style={{ display: 'flex', gap: '12px' }}>
                                <button type="submit" form="unit-phase-editor" disabled={creatingPhase} className="btn-primary-premium" style={{ flex: 1, height: '46px', justifyContent: 'center' }}>
                                    {creatingPhase ? t('realEstate.unitsRegistry.saving') : t('realEstate.unitsRegistry.btnConfirmPhase')}
                                </button>
                                <button type="button" onClick={() => setShowQuickPhaseModal(false)} style={{ padding: '0 20px', borderRadius: '10px', border: '1px solid var(--border)', background: 'white', fontWeight: 700, color: 'var(--text-muted)', cursor: 'pointer' }}>
                                    Cancel
                                </button>
                            </div>}><p className="unit-quick-subtitle">{t('realEstate.unitsRegistry.phaseModalSubtitle')}</p><form id="unit-phase-editor" onSubmit={handleCreatePhase}>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblProjSelect')}</label>
                                <select 
                                    className="ap-input" 
                                    required
                                    value={newPhaseForm.project_id}
                                    onChange={e => setNewPhaseForm({ ...newPhaseForm, project_id: e.target.value })}
                                >
                                    <option value="">{t('realEstate.unitsRegistry.optSelectProject')}</option>
                                    {(hierarchyTree.projects || []).map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '24px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblPhaseName')}</label>
                                <input 
                                    className="ap-input" 
                                    required 
                                    placeholder={t('realEstate.unitsRegistry.placeholderPhaseName')} 
                                    value={newPhaseForm.name} 
                                    onChange={e => setNewPhaseForm({ ...newPhaseForm, name: e.target.value })} 
                                />
                            </div>

                        </form></Modal>,
                document.body
            )}

            {/* Quick Add Building Modal */}
            {showQuickBuildingModal && createPortal(
                <Modal isOpen={true} closeOnEscape={false} onClose={() => setShowQuickBuildingModal(false)} variant="form" className="unit-quick-editor" title={t('realEstate.unitsRegistry.buildingModalTitle')} footer={<div style={{ display: 'flex', gap: '12px' }}>
                                <button type="submit" form="unit-building-editor" disabled={creatingBuilding} className="btn-primary-premium" style={{ flex: 1, height: '46px', justifyContent: 'center' }}>
                                    {creatingBuilding ? t('realEstate.unitsRegistry.saving') : t('realEstate.unitsRegistry.btnConfirmBuilding')}
                                </button>
                                <button type="button" onClick={() => setShowQuickBuildingModal(false)} style={{ padding: '0 20px', borderRadius: '10px', border: '1px solid var(--border)', background: 'white', fontWeight: 700, color: 'var(--text-muted)', cursor: 'pointer' }}>
                                    Cancel
                                </button>
                            </div>}><p className="unit-quick-subtitle">{t('realEstate.unitsRegistry.buildingModalSubtitle')}</p><form id="unit-building-editor" onSubmit={handleCreateBuilding}>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">Project / Compound *</label>
                                <select 
                                    className="ap-input" 
                                    required
                                    value={newBuildingForm.project_id}
                                    onChange={e => setNewBuildingForm({ ...newBuildingForm, project_id: e.target.value, phase_id: '' })}
                                >
                                    <option value="">-- Select Project --</option>
                                    {(hierarchyTree.projects || []).map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">Phase (Optional)</label>
                                <select 
                                    className="ap-input" 
                                    value={newBuildingForm.phase_id}
                                    onChange={e => setNewBuildingForm({ ...newBuildingForm, phase_id: e.target.value })}
                                >
                                    <option value="">{t('realEstate.unitsRegistry.optNoPhaseDirect')}</option>
                                    {(hierarchyTree.projects?.find(p => String(p.id) === String(newBuildingForm.project_id))?.phases || []).map(ph => (
                                        <option key={ph.id} value={ph.id}>{ph.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '14px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblBuildingName')}</label>
                                <input 
                                    className="ap-input" 
                                    required 
                                    placeholder={t('realEstate.unitsRegistry.placeholderBuildingName')} 
                                    value={newBuildingForm.name} 
                                    onChange={e => setNewBuildingForm({ ...newBuildingForm, name: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '24px' }}>
                                <label className="ap-label">{t('realEstate.unitsRegistry.lblFloorsCount')}</label>
                                <input 
                                    type="number"
                                    min="1"
                                    className="ap-input" 
                                    placeholder="1" 
                                    value={newBuildingForm.floors_count} 
                                    onChange={e => setNewBuildingForm({ ...newBuildingForm, floors_count: e.target.value })} 
                                />
                            </div>
                            <div className="ap-form-group" style={{ marginBottom: '24px' }}>
                                <label className="ap-label">{isRTL ? 'مالك العمارة' : 'Building owner'}</label>
                                <select
                                    className="ap-input"
                                    value={newBuildingForm.owner_id}
                                    onChange={e => setNewBuildingForm({ ...newBuildingForm, owner_id: e.target.value })}
                                >
                                    <option value="">{isRTL ? '-- بدون مالك --' : '-- No owner --'}</option>
                                    {(vendors || []).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                                </select>
                            </div>

                        </form></Modal>,
                document.body
            )}

            {/* Full Developers & Projects Management Modal */}
            {showManageHierarchyModal && createPortal(
                <div role="dialog" aria-modal="true" aria-label={text('إدارة بيانات العقارات','Property management')} data-testid="hierarchy-dialog"
                    dir={isRTL ? 'rtl' : 'ltr'}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) closeHierarchy();
                    }}
                    style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: 'rgba(2, 6, 23, 0.65)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}
                >
                    <div className="ap-card" style={{ width: '100%', maxWidth: '850px', padding: '0', background: 'white', position: 'relative', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: '16px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)' }}>
                        {/* Header */}
                        <div style={{ padding: '24px 32px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <h2 style={{ fontSize: '22px', fontWeight: 900, margin: '0 0 4px 0', color: 'var(--text-main)' }}>{t('realEstate.unitsRegistry.catalogTitle')}</h2>
                                <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>{t('realEstate.unitsRegistry.catalogSubtitle')}</p>
                            </div>
                            <button 
                                onClick={() => closeHierarchy()}
                                style={{ padding: '8px', borderRadius: '50%', background: 'var(--bg-main)', color: 'var(--text-muted)', cursor: 'pointer', border: 'none' }}
                            >
                                <X size={18}/>
                            </button>
                        </div>

                        {/* Tabs */}
                        <div style={{ padding: '16px 24px 0 24px', display: 'flex', flexWrap:'wrap', gap: '8px', borderBottom: '1px solid var(--border)', alignItems: 'center' }}>
                            <button 
                                onClick={() => setHierarchyTab('projects')}
                                style={{ padding: '10px 18px', border: 'none', background: 'transparent', fontWeight: 800, fontSize: '14px', cursor: 'pointer', borderBottom: hierarchyTab === 'projects' ? '3px solid var(--primary)' : '3px solid transparent', color: hierarchyTab === 'projects' ? 'var(--primary)' : 'var(--text-muted)' }}
                            >
                                {t('realEstate.unitsRegistry.tabProjects', { count: (hierarchyTree.projects || []).length })}
                            </button>
                            <button 
                                onClick={() => setHierarchyTab('developers')}
                                style={{ padding: '10px 18px', border: 'none', background: 'transparent', fontWeight: 800, fontSize: '14px', cursor: 'pointer', borderBottom: hierarchyTab === 'developers' ? '3px solid var(--primary)' : '3px solid transparent', color: hierarchyTab === 'developers' ? 'var(--primary)' : 'var(--text-muted)' }}
                            >
                                {t('realEstate.unitsRegistry.tabDevelopers', { count: (hierarchyTree.developers || []).length })}
                            </button>
                            <div style={{ flex: 1 }} />
                            <button 
                                onClick={() => {
                                    if (hierarchyTab === 'developers') setShowQuickDevModal(true);
                                    else setShowQuickProjModal(true);
                                }}
                                className="btn-primary-premium"
                                style={{ height: '36px', fontSize: '12px', padding: '0 14px' }}
                            >
                                <Plus size={14} strokeWidth={3} />
                                {hierarchyTab === 'developers' ? t('realEstate.unitsRegistry.btnNewDev') : t('realEstate.unitsRegistry.btnNewProj')}
                            </button>
                        </div>

                        {hierarchyError&&<div role="alert" style={{padding:16,color:'#991b1b'}}>{text('تعذر تحميل بيانات الإدارة. أعد المحاولة.','Management data could not be loaded. Retry.')} <button onClick={fetchHierarchy}>{text('إعادة المحاولة','Retry')}</button></div>}
                        {/* Tab Content */}
                        <div style={{ padding: '24px 32px', overflowY: 'auto', flex: 1 }}>
                            {hierarchyError ? null : hierarchyTab === 'projects' ? (
                                (hierarchyTree.projects || []).length === 0 ? (
                                    <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                                        <Building2 size={40} style={{ opacity: 0.3, marginBottom: '12px' }} />
                                        <p style={{ fontWeight: 700, margin: '0 0 12px 0' }}>{t('realEstate.unitsRegistry.noProjectsRegistered')}</p>
                                        <button onClick={() => setShowQuickProjModal(true)} className="btn-primary-premium" style={{ height: '38px', fontSize: '13px' }}>
                                            <Plus size={14} /> {t('realEstate.unitsRegistry.btnCreateFirstProj')}
                                        </button>
                                    </div>
                                ) : (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: '16px' }}>
                                        {(hierarchyTree.projects || []).map(p => {
                                            const isExpanded = expandedProjectId === p.id;
                                            const phasesList = p.phases || [];
                                            const buildingsList = p.buildings || [];
                                            return (
                                                <div key={p.id} style={{ padding: '18px', borderRadius: '14px', border: '1px solid var(--border)', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                                    <div>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                            <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 900, color: 'var(--text-main)' }}>{p.name}</h4>
                                                            <button 
                                                                onClick={() => handleDeleteProject(p.id, p.name)}
                                                                style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                                                                title={t('realEstate.unitsRegistry.btnDeleteProjTitle')}
                                                            >
                                                                <Trash2 size={15}/>
                                                            </button>
                                                        </div>
                                                        {p.developer_name && (
                                                            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--primary)', marginBottom: '4px' }}>
                                                                🏢 {p.developer_name}
                                                            </div>
                                                        )}
                                                        {p.location && (
                                                            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                                                📍 {p.location}
                                                            </div>
                                                        )}
                                                        {p.description && (
                                                            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '6px', fontStyle: 'italic' }}>
                                                                {p.description}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Quick Actions & Summary */}
                                                    <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                            <button 
                                                                type="button"
                                                                onClick={() => setExpandedProjectId(isExpanded ? null : p.id)}
                                                                style={{ border: 'none', background: 'transparent', padding: 0, fontSize: '12px', fontWeight: 800, color: 'var(--text-main)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                                                            >
                                                                <span>{t('realEstate.unitsRegistry.summaryPhasesBuildings', { phases: phasesList.length, buildings: buildingsList.length })}</span>
                                                                {isExpanded ? <ChevronUp size={14} color="var(--primary)" /> : <ChevronDown size={14} color="var(--text-muted)" />}
                                                            </button>
                                                            <div style={{ display: 'flex', gap: '6px' }}>
                                                                <button 
                                                                    type="button"
                                                                    onClick={() => openAddPhaseModal(p.id, p.name)}
                                                                    className="btn-secondary-modern"
                                                                    style={{ height: '28px', padding: '0 8px', fontSize: '11px', fontWeight: 800, borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                                    title={t('realEstate.unitsRegistry.addPhaseToProj')}
                                                                >
                                                                    <Plus size={11} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnPhaseInline')}
                                                                </button>
                                                                <button 
                                                                    type="button"
                                                                    onClick={() => openAddBuildingModal(p.id, p.name)}
                                                                    className="btn-secondary-modern"
                                                                    style={{ height: '28px', padding: '0 8px', fontSize: '11px', fontWeight: 800, borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                                    title={t('realEstate.unitsRegistry.addBuildingToProj')}
                                                                >
                                                                    <Plus size={11} strokeWidth={3} /> {t('realEstate.unitsRegistry.btnBuildingInline')}
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {/* Expanded Structure Details */}
                                                        {isExpanded && (
                                                            <div style={{ marginTop: '4px', padding: '12px', background: 'white', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                                {/* Phases list */}
                                                                <div>
                                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                                        <span style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.05em' }}>{t('realEstate.unitsRegistry.phasesHeading', { count: phasesList.length })}</span>
                                                                        <button 
                                                                            type="button" 
                                                                            onClick={() => openAddPhaseModal(p.id, p.name)}
                                                                            style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                                                                        >
                                                                            {text('+ إضافة','+ Add')}
                                                                        </button>
                                                                    </div>
                                                                    {phasesList.length === 0 ? (
                                                                        <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>{t('realEstate.unitsRegistry.noPhasesDefined')}</span>
                                                                    ) : (
                                                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                                            {phasesList.map(ph => (
                                                                                <span key={ph.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(99, 102, 241, 0.08)', color: 'var(--primary)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700 }}>
                                                                                    {ph.name}
                                                                                    <button 
                                                                                        type="button"
                                                                                        onClick={() => handleDeletePhase(ph.id, ph.name)}
                                                                                        style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
                                                                                        title={t('realEstate.unitsRegistry.deletePhaseTitle', { name: ph.name })}
                                                                                    >
                                                                                        <X size={12}/>
                                                                                    </button>
                                                                                </span>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                {/* Buildings list */}
                                                                <div>
                                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                                        <span style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.05em' }}>{t('realEstate.unitsRegistry.buildingsHeading', { count: buildingsList.length })}</span>
                                                                        <button 
                                                                            type="button" 
                                                                            onClick={() => openAddBuildingModal(p.id, p.name)}
                                                                            style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                                                                        >
                                                                            {text('+ إضافة','+ Add')}
                                                                        </button>
                                                                    </div>
                                                                    {buildingsList.length === 0 ? (
                                                                        <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>{t('realEstate.unitsRegistry.noBuildingsDefined')}</span>
                                                                    ) : (
                                                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                                            {buildingsList.map(b => (
                                                                                <span key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#f1f5f9', color: 'var(--text-main)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, border: '1px solid #e2e8f0' }}>
                                                                                    🏢 {b.name} {b.floors_count ? `(${b.floors_count}F)` : ''}
                                                                                    <select
                                                                                        value={b.owner_id || ''}
                                                                                        onChange={e => handleBuildingOwnerChange(b.id, e.target.value)}
                                                                                        title={isRTL ? 'مالك العمارة' : 'Building owner'}
                                                                                        style={{ fontSize: '11px', maxWidth: '130px', border: '1px solid var(--border)', borderRadius: '4px', background: 'white' }}
                                                                                    >
                                                                                        <option value="">{isRTL ? 'بدون مالك' : 'No owner'}</option>
                                                                                        {(vendors || []).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                                                                                    </select>
                                                                                    <button 
                                                                                        type="button"
                                                                                        onClick={() => handleDeleteBuilding(b.id, b.name)}
                                                                                        style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
                                                                                        title={t('realEstate.unitsRegistry.deleteBuildingTitle', { name: b.name })}
                                                                                    >
                                                                                        <X size={12}/>
                                                                                    </button>
                                                                                </span>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            ) : (
                                (hierarchyTree.developers || []).length === 0 ? (
                                    <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                                        <Building size={40} style={{ opacity: 0.3, marginBottom: '12px' }} />
                                        <p style={{ fontWeight: 700, margin: '0 0 12px 0' }}>{t('realEstate.unitsRegistry.noDevelopersRegistered')}</p>
                                        <button onClick={() => setShowQuickDevModal(true)} className="btn-primary-premium" style={{ height: '38px', fontSize: '13px' }}>
                                            <Plus size={14} /> {t('realEstate.unitsRegistry.btnCreateFirstDev')}
                                        </button>
                                    </div>
                                ) : (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: '16px' }}>
                                        {(hierarchyTree.developers || []).map(d => (
                                            <div key={d.id} style={{ padding: '18px', borderRadius: '12px', border: '1px solid var(--border)', background: '#f8fafc', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
                                                <div>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                        <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 900, color: 'var(--text-main)' }}>{d.name}</h4>
                                                        <button 
                                                            onClick={() => handleDeleteDeveloper(d.id, d.name)}
                                                            style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                                                            title={t('realEstate.unitsRegistry.deleteDevTitle')}
                                                        >
                                                            <Trash2 size={15}/>
                                                        </button>
                                                    </div>
                                                    {d.contact_person && (
                                                        <div style={{ fontSize: '12px', color: 'var(--text-main)', fontWeight: 600, marginBottom: '2px' }}>
                                                            👤 {d.contact_person}
                                                        </div>
                                                    )}
                                                    {d.phone && (
                                                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                                            📞 {d.phone}
                                                        </div>
                                                    )}
                                                    {d.email && (
                                                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                                            ✉️ {d.email}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Photo Lightbox / Full-Screen Carousel Modal */}
            {lightboxIndex !== null && lightboxPhotos[lightboxIndex] && createPortal(
                <div 
                    onClick={() => setLightboxIndex(null)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        width: '100vw',
                        height: '100vh',
                        background: 'rgba(5, 8, 16, 0.94)',
                        backdropFilter: 'blur(12px)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        zIndex: 100000,
                        padding: '20px 24px',
                        userSelect: 'none'
                    }}
                >
                    {/* Lightbox Top Header */}
                    <div 
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%',
                            maxWidth: '1200px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            zIndex: 10
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <span style={{ 
                                background: 'rgba(255, 255, 255, 0.15)', 
                                color: 'white', 
                                padding: '4px 12px', 
                                borderRadius: '20px', 
                                fontSize: '12px', 
                                fontWeight: 800,
                                backdropFilter: 'blur(6px)'
                            }}>
                                <span className="num-en">{lightboxIndex + 1}</span> / <span className="num-en">{lightboxPhotos.length}</span>
                            </span>
                            <span style={{ color: 'rgba(255, 255, 255, 0.85)', fontSize: '13px', fontWeight: 600, maxWidth: '400px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {lightboxPhotos[lightboxIndex].original_name}
                            </span>
                        </div>

                        <button
                            type="button"
                            onClick={() => setLightboxIndex(null)}
                            style={{
                                background: 'rgba(255,255,255,0.15)',
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '50%',
                                width: '40px',
                                height: '40px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'white',
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                                backdropFilter: 'blur(6px)'
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.3)'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; }}
                            title={t('common.close') || 'Close (Esc)'}
                        >
                            <X size={20} />
                        </button>
                    </div>

                    {/* Main Stage with Navigation Arrows */}
                    <div 
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            position: 'relative',
                            width: '100%',
                            maxWidth: '1200px',
                            flex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            margin: '12px 0'
                        }}
                    >
                        {/* Prev Button */}
                        {lightboxPhotos.length > 1 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setLightboxIndex(prev => (prev - 1 + lightboxPhotos.length) % lightboxPhotos.length);
                                }}
                                style={{
                                    position: 'absolute',
                                    left: '8px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    width: '52px',
                                    height: '52px',
                                    borderRadius: '50%',
                                    background: 'rgba(255,255,255,0.15)',
                                    backdropFilter: 'blur(8px)',
                                    border: '1px solid rgba(255,255,255,0.25)',
                                    color: 'white',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    zIndex: 20,
                                    transition: 'all 0.2s',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.transform = 'translateY(-50%) scale(1.08)'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; e.currentTarget.style.transform = 'translateY(-50%) scale(1)'; }}
                                title="Previous Photo (Left Arrow)"
                            >
                                <ChevronLeft size={28} />
                            </button>
                        )}

                        {/* Image Viewport */}
                        <div 
                            style={{ 
                                width: '100%', 
                                height: '100%', 
                                display: 'flex', 
                                alignItems: 'center', 
                                justifyContent: 'center',
                                padding: '0 64px'
                            }}
                        >
                            <img 
                                key={lightboxPhotos[lightboxIndex].id || lightboxIndex}
                                src={getFileUrl(lightboxPhotos[lightboxIndex]?.file_path || lightboxPhotos[lightboxIndex]?.filename)}
                                alt={lightboxPhotos[lightboxIndex].original_name || 'Unit Photo'}
                                onError={(e) => {
                                    e.currentTarget.onerror = null;
                                    e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3Cline x1='2' y1='2' x2='22' y2='22' stroke='%23ef4444' stroke-width='1.5'%3E%3C/line%3E%3C/svg%3E";
                                }}
                                style={{
                                    maxWidth: '100%',
                                    maxHeight: 'calc(100vh - 180px)',
                                    objectFit: 'contain',
                                    borderRadius: '12px',
                                    boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)'
                                }}
                            />
                        </div>

                        {/* Next Button */}
                        {lightboxPhotos.length > 1 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setLightboxIndex(prev => (prev + 1) % lightboxPhotos.length);
                                }}
                                style={{
                                    position: 'absolute',
                                    right: '8px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    width: '52px',
                                    height: '52px',
                                    borderRadius: '50%',
                                    background: 'rgba(255,255,255,0.15)',
                                    backdropFilter: 'blur(8px)',
                                    border: '1px solid rgba(255,255,255,0.25)',
                                    color: 'white',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    zIndex: 20,
                                    transition: 'all 0.2s',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.transform = 'translateY(-50%) scale(1.08)'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; e.currentTarget.style.transform = 'translateY(-50%) scale(1)'; }}
                                title="Next Photo (Right Arrow)"
                            >
                                <ChevronRight size={28} />
                            </button>
                        )}
                    </div>

                    {/* Bottom Thumbnail Strip */}
                    {lightboxPhotos.length > 1 && (
                        <div 
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                display: 'flex',
                                gap: '8px',
                                maxWidth: '100%',
                                overflowX: 'auto',
                                padding: '6px 12px',
                                background: 'rgba(0, 0, 0, 0.45)',
                                backdropFilter: 'blur(10px)',
                                borderRadius: '14px',
                                border: '1px solid rgba(255,255,255,0.1)',
                                zIndex: 10
                            }}
                        >
                            {lightboxPhotos.map((p, pIdx) => {
                                const isActive = pIdx === lightboxIndex;
                                const thumbUrl = getFileUrl(p.file_path || p.filename);
                                return (
                                    <button
                                        key={p.id || pIdx}
                                        type="button"
                                        onClick={() => setLightboxIndex(pIdx)}
                                        style={{
                                            width: '56px',
                                            height: '46px',
                                            borderRadius: '8px',
                                            overflow: 'hidden',
                                            border: isActive ? '2px solid var(--primary)' : '1px solid rgba(255,255,255,0.2)',
                                            padding: 0,
                                            background: '#1e293b',
                                            cursor: 'pointer',
                                            opacity: isActive ? 1 : 0.5,
                                            transform: isActive ? 'scale(1.06)' : 'scale(1)',
                                            transition: 'all 0.2s',
                                            flexShrink: 0
                                        }}
                                        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.opacity = '0.9'; }}
                                        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.opacity = '0.5'; }}
                                    >
                                        <img 
                                            src={thumbUrl} 
                                            alt={`Thumb ${pIdx + 1}`} 
                                            onError={(e) => {
                                                e.currentTarget.onerror = null;
                                                e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3C/svg%3E";
                                            }}
                                            style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>,
                document.body
            )}

            {/* WhatsApp Share Modal */}
            {showWhatsAppShareModal && shareTargetUnit && createPortal(
                <div 
                    onClick={() => setShowWhatsAppShareModal(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 9999,
                        background: 'rgba(15, 23, 42, 0.75)',
                        backdropFilter: 'blur(8px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px'
                    }}
                >
                    <div 
                        onClick={(e) => e.stopPropagation()}
                        dir={isRTL ? 'rtl' : 'ltr'}
                        style={{
                            background: '#ffffff',
                            borderRadius: '20px',
                            width: '100%',
                            maxWidth: '540px',
                            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                            border: '1px solid #e2e8f0',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column'
                        }}
                    >
                        {/* Modal Header */}
                        <div style={{
                            padding: '18px 24px',
                            background: 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
                            color: 'white',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '36px',
                                    height: '36px',
                                    borderRadius: '10px',
                                    background: 'rgba(255,255,255,0.2)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <MessageCircle size={20} color="white" />
                                </div>
                                <div>
                                    <div style={{ fontSize: '16px', fontWeight: 900 }}>
                                        {t('realEstate.unitsRegistry.modalShareTitle') || 'مشاركة ألبوم صور الوحدة عبر واتساب'}
                                    </div>
                                    <div style={{ fontSize: '12px', opacity: 0.9 }}>
                                        {shareTargetUnit.name || shareTargetUnit.unit_number} {shareTargetUnit.project_name ? `• ${shareTargetUnit.project_name}` : ''}
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowWhatsAppShareModal(false)}
                                style={{
                                    background: 'rgba(255,255,255,0.15)',
                                    border: 'none',
                                    color: 'white',
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '50%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer'
                                }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                            {/* Direct Gallery Link Box */}
                            <div style={{
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                borderRadius: '12px',
                                padding: '14px 16px'
                            }}>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>{t('realEstate.unitsRegistry.shareGalleryDirectLink') || 'رابط ألبوم الصور المباشر للعميل'}</span>
                                    <span style={{ fontSize: '11px', color: '#16a34a', fontWeight: 700, background: '#dcfce7', padding: '2px 8px', borderRadius: '10px' }}>
                                        {isRTL ? 'خاص بالصور فقط • بدون لوحة تحكم' : 'Photos only • no control panel'}
                                    </span>
                                </div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input 
                                        type="text"
                                        readOnly
                                        value={`${window.location.origin}/public/units/${shareTargetUnit.id}/gallery`}
                                        style={{
                                            flex: 1,
                                            padding: '8px 12px',
                                            borderRadius: '8px',
                                            border: '1px solid #cbd5e1',
                                            background: '#ffffff',
                                            fontSize: '12px',
                                            color: '#64748b',
                                            direction: 'ltr',
                                            textAlign: 'left'
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={handleCopyShareLink}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            background: copiedShareLink ? '#16a34a' : 'white',
                                            color: copiedShareLink ? 'white' : '#334155',
                                            border: '1px solid #cbd5e1',
                                            borderRadius: '8px',
                                            padding: '8px 12px',
                                            fontSize: '12px',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            transition: 'all 0.2s',
                                            flexShrink: 0
                                        }}
                                        title={t('realEstate.unitsRegistry.btnCopyLink') || 'نسخ الرابط'}
                                    >
                                        {copiedShareLink ? <Check size={14} /> : <Copy size={14} />}
                                        <span>{copiedShareLink ? (t('realEstate.unitsRegistry.linkCopied') || 'تم النسخ!') : (t('realEstate.unitsRegistry.btnCopyLink') || 'نسخ')}</span>
                                    </button>
                                    <a
                                        href={`/public/units/${shareTargetUnit.id}/gallery`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            background: 'white',
                                            color: '#6366f1',
                                            border: '1px solid #c7d2fe',
                                            borderRadius: '8px',
                                            padding: '8px 12px',
                                            fontSize: '12px',
                                            fontWeight: 700,
                                            textDecoration: 'none',
                                            cursor: 'pointer',
                                            flexShrink: 0
                                        }}
                                        title={t('realEstate.unitsRegistry.btnPreviewLink') || 'معاينة الرابط'}
                                    >
                                        <ExternalLink size={14} />
                                    </a>
                                </div>
                            </div>

                            {/* Recipient Phone Input */}
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                                    {t('realEstate.unitsRegistry.recipientPhone') || 'رقم هاتف العميل (المستلم)'} <span style={{ color: '#ef4444' }}>*</span>
                                </label>
                                <div style={{ position: 'relative' }}>
                                    <input 
                                        type="tel"
                                        placeholder={isRTL ? "مثال: 01001234567 أو +201001234567" : "e.g. 01001234567 or +201001234567"}
                                        value={shareRecipientPhone}
                                        onChange={(e) => setShareRecipientPhone(e.target.value)}
                                        style={{
                                            width: '100%',
                                            padding: '10px 14px',
                                            borderRadius: '10px',
                                            border: '1px solid #cbd5e1',
                                            fontSize: '14px',
                                            color: '#0f172a',
                                            outline: 'none',
                                            boxSizing: 'border-box'
                                        }}
                                    />
                                </div>
                            </div>

                            {/* Connected Meta WhatsApp Account Info */}
                            {connectedMetaAccounts.length > 0 && (
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#64748b', marginBottom: '6px' }}>
                                        {t('realEstate.unitsRegistry.connectedMetaAccount') || 'حساب واتساب المتصل بميتا (المرسل)'}
                                    </label>
                                    <select
                                        value={selectedMetaAccountId}
                                        onChange={(e) => setSelectedMetaAccountId(e.target.value)}
                                        style={{
                                            width: '100%',
                                            padding: '8px 12px',
                                            borderRadius: '8px',
                                            border: '1px solid #cbd5e1',
                                            fontSize: '13px',
                                            color: '#334155',
                                            background: '#f8fafc',
                                            boxSizing: 'border-box'
                                        }}
                                    >
                                        {connectedMetaAccounts.map(acc => (
                                            <option key={acc.id} value={acc.id}>
                                                {acc.display_phone_number || acc.phone_number_id} {acc.is_default ? (isRTL ? '(الافتراضي)' : '(Default)') : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* Message Customization */}
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                                    {isRTL ? 'ملاحظة إضافية للعميل (اختياري)' : 'Additional note for the customer (optional)'}
                                </label>
                                <textarea 
                                    rows={2}
                                    placeholder={isRTL ? "أضف أي رسالة تود كتابتها للعميل مع رابط الصور..." : "Add any message you want to send to the customer with the photos link..."}
                                    value={shareCustomMessage}
                                    onChange={(e) => setShareCustomMessage(e.target.value)}
                                    style={{
                                        width: '100%',
                                        padding: '10px 14px',
                                        borderRadius: '10px',
                                        border: '1px solid #cbd5e1',
                                        fontSize: '13px',
                                        color: '#0f172a',
                                        outline: 'none',
                                        resize: 'vertical',
                                        boxSizing: 'border-box'
                                    }}
                                />
                            </div>
                        </div>

                        {/* Modal Footer / Actions */}
                        <div style={{
                            padding: '16px 24px',
                            background: '#f8fafc',
                            borderTop: '1px solid #e2e8f0',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px'
                        }}>
                            <button
                                type="button"
                                onClick={handleOpenInWhatsAppWeb}
                                style={{
                                    border: '1px solid #cbd5e1',
                                    background: 'white',
                                    color: '#334155',
                                    padding: '10px 16px',
                                    borderRadius: '10px',
                                    fontSize: '13px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px'
                                }}
                                title={isRTL ? "فتح محادثة مباشرة في واتساب ويب أو التطبيق" : "Open a direct chat in WhatsApp Web or the app"}
                            >
                                <ExternalLink size={15} />
                                <span>{t('realEstate.unitsRegistry.btnOpenWhatsAppWeb') || 'فتح في واتساب'}</span>
                            </button>

                            <button
                                type="button"
                                disabled={sendingWhatsApp}
                                onClick={handleSendWhatsAppGallery}
                                style={{
                                    border: 'none',
                                    background: sendingWhatsApp ? '#94a3b8' : 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
                                    color: 'white',
                                    padding: '10px 22px',
                                    borderRadius: '10px',
                                    fontSize: '13px',
                                    fontWeight: 800,
                                    cursor: sendingWhatsApp ? 'not-allowed' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    boxShadow: '0 4px 14px rgba(22, 163, 74, 0.35)',
                                    transition: 'all 0.2s'
                                }}
                            >
                                <Send size={15} />
                                <span>{sendingWhatsApp ? (t('common.sending') || 'جاري الإرسال...') : (t('realEstate.unitsRegistry.btnSendMetaWhatsApp') || 'إرسال عبر واتساب الرسمي')}</span>
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default UnitsRegistry;
