import Modal from '../../components/Common/Modal';
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import SalesSubNav from '../../components/Sales/SalesSubNav';
import {
  Users, Plus, Edit2, Award, Phone, Mail, MapPin, DollarSign,
  X, Eye, Calendar, Building2, TrendingUp, CheckCircle2, AlertTriangle,
  Clock, FileText, Home, ArrowRight, ShieldCheck, ChevronRight, UserPlus,
  Sliders, UserCheck, UserX, Briefcase, Shuffle, RefreshCw, Layers,
  ExternalLink, ArrowUpRight, Search, Handshake, AlertCircle, Filter
} from 'lucide-react';

const PERIOD_VALUES = [
  '2026-10', '2026-11', '2026-12', '2026-09',
  '2026-Q4', '2026-Q3', '2026-Q2', '2026-Q1', '2026'
];

const VALID_MAIN_TABS = ['teams', 'salesmen'];

const Salesmen = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialMainTab = VALID_MAIN_TABS.includes(tabParam) ? tabParam : 'teams';

  const { user } = useAuth();
  const { t, isRTL, language } = useLanguage();
  const isRealEstate = user?.template_name === 'real_estate';
  const currency = t('common.currency') || 'ج.م';
  const canManageTeams = ['admin', 'manager', 'supervisor'].includes(user?.role);

  // Main View Switcher ('teams' | 'salesmen')
  const [activeMainTab, setActiveMainTab] = useState(initialMainTab);

  useEffect(() => {
    if (tabParam && VALID_MAIN_TABS.includes(tabParam) && tabParam !== activeMainTab) {
      setActiveMainTab(tabParam);
    }
  }, [tabParam]);

  const handleMainTabChange = (newTab) => {
    setActiveMainTab(newTab);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('tab', newTab);
      return next;
    }, { replace: true });
  };

  // Salesmen State
  const [salesmen, setSalesmen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState('2026-10');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('ALL');

  // Sales Teams State
  const [teams, setTeams] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [branches, setBranches] = useState([]);
  const [eligibleEmployees, setEligibleEmployees] = useState([]);

  // Team Modal (Create / Edit Team)
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [savingTeam, setSavingTeam] = useState(false);
  const [pfRules, setPfRules] = useState([]);
  const [teamForm, setTeamForm] = useState({
    name: '',
    description: '',
    department_id: '',
    branch_id: '',
    manager_id: '',
    leader_id: '',
    distribution_method: 'least_loaded',
    max_active_leads_per_rep: 20
  });

  // Team Members Drawer State
  const [showMembersDrawer, setShowMembersDrawer] = useState(false);
  const [activeTeam, setActiveTeam] = useState(null);
  const [teamMembersLoading, setTeamMembersLoading] = useState(false);
  const [newMemberUserId, setNewMemberUserId] = useState('');
  const [newMemberQuota, setNewMemberQuota] = useState(5);
  const [addingMember, setAddingMember] = useState(false);

  // 360° Drawer State
  const [showDrawer, setShowDrawer] = useState(false);
  const [activeSalesman, setActiveSalesman] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');

  // Drawer Datasets
  const [rePerformance, setRePerformance] = useState(null);
  const [reCommissions, setReCommissions] = useState([]);
  const [genTarget, setGenTarget] = useState(null);
  const [genCommissions, setGenCommissions] = useState([]);
  const [genSettlements, setGenSettlements] = useState([]);

  // Salesman Deals Dossier State
  const [salesmanDeals, setSalesmanDeals] = useState([]);
  const [dealStageFilter, setDealStageFilter] = useState('ALL');
  const [dealSearchTerm, setDealSearchTerm] = useState('');

  const formatDealDuration = (daysSinceUpdate, daysSinceCreated) => {
    const days = Math.max(0, Math.round(Number(daysSinceUpdate) || 0));
    const totalAge = Math.max(0, Math.round(Number(daysSinceCreated) || 0));

    let stageText = '';
    if (days === 0) {
      stageText = isRTL ? 'اليوم (أقل من 24 ساعة)' : 'Today (< 24h)';
    } else if (days === 1) {
      stageText = isRTL ? 'منذ يوم واحد' : '1 day in stage';
    } else if (days === 2) {
      stageText = isRTL ? 'منذ يومين' : '2 days in stage';
    } else if (days >= 3 && days <= 10) {
      stageText = isRTL ? `منذ ${days} أيام` : `${days} days in stage`;
    } else {
      stageText = isRTL ? `منذ ${days} يوماً` : `${days} days in stage`;
    }

    let ageText = '';
    if (totalAge === 0) {
      ageText = isRTL ? 'أُنشئت اليوم' : 'Created today';
    } else if (totalAge === 1) {
      ageText = isRTL ? 'العمر: يوم واحد' : 'Age: 1 day';
    } else if (totalAge === 2) {
      ageText = isRTL ? 'العمر: يومان' : 'Age: 2 days';
    } else if (totalAge >= 3 && totalAge <= 10) {
      ageText = isRTL ? `العمر: ${totalAge} أيام` : `Age: ${totalAge} days`;
    } else {
      ageText = isRTL ? `العمر: ${totalAge} يوماً` : `Age: ${totalAge} days`;
    }

    return { stageText, ageText, days, totalAge };
  };

  const getStageBadgeInfo = (stage) => {
    const s = String(stage || '').trim().toLowerCase();
    const rawKey = s.replace(/[\s-]/g, '_');
    const translated = t(`deals.stages.${rawKey}`, stage || 'Lead');

    if (['won', 'closed', 'closed won', 'closed_won', 'مغلقة رابحة', 'فوز'].includes(s)) {
      return {
        bg: '#ecfdf5',
        color: '#065f46',
        border: '#a7f3d0',
        label: translated || (isRTL ? 'مغلقة رابحة' : 'Won')
      };
    }
    if (['lost', 'closed lost', 'closed_lost', 'cancelled', 'خسارة', 'ملغاة'].includes(s)) {
      return {
        bg: '#fef2f2',
        color: '#991b1b',
        border: '#fecaca',
        label: translated || (isRTL ? 'خاسرة / ملغاة' : 'Lost')
      };
    }
    if (['reserved', 'reservation', 'حجز'].includes(s)) {
      return {
        bg: '#f0fdf4',
        color: '#166534',
        border: '#bbf7d0',
        label: translated || (isRTL ? 'حجز وحدة' : 'Reserved')
      };
    }
    if (['negotiation', 'تفاوض', 'عقد', 'proposal', 'quote'].includes(s)) {
      return {
        bg: '#fffbeb',
        color: '#92400e',
        border: '#fde68a',
        label: translated || (isRTL ? 'تفاوض وعرض' : 'Negotiation')
      };
    }
    if (['site_visit', 'visit', 'معاينة', 'meeting'].includes(s)) {
      return {
        bg: '#f5f3ff',
        color: '#5b21b6',
        border: '#ddd6fe',
        label: translated || (isRTL ? 'معاينة ومقابلة' : 'Site Visit')
      };
    }
    if (['contacted', 'qualifying', 'تواصل', 'مؤهل'].includes(s)) {
      return {
        bg: '#eef2ff',
        color: '#3730a3',
        border: '#c7d2fe',
        label: translated || (isRTL ? 'تم التواصل' : 'Contacted')
      };
    }
    return {
      bg: '#f0f9ff',
      color: '#0369a1',
      border: '#bae6fd',
      label: translated || (isRTL ? 'مبدئي / فرصة' : 'Lead')
    };
  };

  const getPeriodLabel = (val) => {
    switch (val) {
      case '2026-10': return isRTL ? '2026-10 (أكتوبر 2026 - الحالي)' : '2026-10 (October 2026 - Current)';
      case '2026-11': return isRTL ? '2026-11 (نوفمبر 2026)' : '2026-11 (November 2026)';
      case '2026-12': return isRTL ? '2026-12 (ديسمبر 2026)' : '2026-12 (December 2026)';
      case '2026-09': return isRTL ? '2026-09 (سبتمبر 2026)' : '2026-09 (September 2026)';
      case '2026-Q4': return isRTL ? '2026-Q4 (الربع الرابع)' : '2026-Q4 (Q4)';
      case '2026-Q3': return isRTL ? '2026-Q3 (الربع الثالث)' : '2026-Q3 (Q3)';
      case '2026-Q2': return isRTL ? '2026-Q2 (الربع الثاني)' : '2026-Q2 (Q2)';
      case '2026-Q1': return isRTL ? '2026-Q1 (الربع الأول)' : '2026-Q1 (Q1)';
      case '2026': return isRTL ? 'Full Year 2026 (سنوي)' : 'Full Year 2026 (Annual)';
      default: return val;
    }
  };

  // Fetch Salesmen List
  const fetchSalesmen = async () => {
    setLoading(true);
    try {
      const endpoint = isRealEstate ? '/re-targets/salesmen' : '/sales/salesmen';
      const res = await api.get(endpoint);
      const list = res.data?.data || [];
      setSalesmen(list);
    } catch (err) {
      console.error('[Salesmen] Error loading salesmen:', err);
      toast.error(t('sales.salesmen.toasts.loadError') || 'Failed to load salesmen');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Sales Teams List
  const fetchTeams = async () => {
    setTeamsLoading(true);
    try {
      const res = await api.get('/sales-teams');
      setTeams(res.data?.data || []);
    } catch (err) {
      console.error('[Salesmen] Error loading sales teams:', err);
    } finally {
      setTeamsLoading(false);
    }
  };

  // Fetch Departments, Branches & Eligible Employees for Team Assignment
  const fetchAuxiliaryData = async () => {
    try {
      const [deptRes, branchRes, empRes] = await Promise.all([
        api.get('/departments').catch(() => ({ data: { data: [] } })),
        api.get('/branches').catch(() => ({ data: { data: [] } })),
        api.get('/sales-teams/eligible-employees').catch(() => ({ data: { data: [] } }))
      ]);
      setDepartments(deptRes.data?.data || []);
      setBranches(branchRes.data?.data || []);
      setEligibleEmployees(empRes.data?.data || []);
    } catch (err) {
      console.error('[Salesmen] Error loading auxiliary data:', err);
    }
  };

  useEffect(() => {
    fetchSalesmen();
    fetchTeams();
    if (canManageTeams) {
      fetchAuxiliaryData();
    }
  }, [isRealEstate]);

  // Open Team Modal (Create or Edit)
  const handleOpenTeamModal = (team = null) => {
    if (team) {
      setEditingTeamId(team.id);
      setTeamForm({
        name: team.name || '',
        description: team.description || '',
        department_id: team.department_id || '',
        branch_id: team.branch_id || '',
        manager_id: team.manager_id || '',
        leader_id: team.leader_id || '',
        distribution_method: team.distribution_method || 'least_loaded',
        max_active_leads_per_rep: team.max_active_leads_per_rep || 20
      });
    } else {
      setEditingTeamId(null);
      setTeamForm({
        name: '',
        description: '',
        department_id: departments[0]?.id || '',
        branch_id: '',
        manager_id: '',
        leader_id: '',
        distribution_method: 'least_loaded',
        max_active_leads_per_rep: 20
      });
    }
    setPfRules([]);
    if (team) {
      api.get(`/sales-teams/${team.id}/pf-rules`)
        .then((r) => setPfRules(r.data?.data || []))
        .catch(() => setPfRules([]));
    }
    setShowTeamModal(true);
  };

  // Submit Team Form
  const handleTeamSubmit = async (e) => {
    e.preventDefault();
    if (!teamForm.name.trim()) {
      return toast.error(isRTL ? 'اسم الفريق مطلوب' : 'Team name is required');
    }
    if (!teamForm.department_id) {
      return toast.error(isRTL ? 'القسم الإداري مطلوب' : 'Department is required');
    }

    setSavingTeam(true);
    try {
      if (editingTeamId) {
        await api.put(`/sales-teams/${editingTeamId}`, teamForm);
        await api.put(`/sales-teams/${editingTeamId}/pf-rules`, { rules: pfRules });
        toast.success(isRTL ? 'تم تحديث فريق المبيعات بنجاح' : 'Sales team updated successfully');
      } else {
        const created = await api.post('/sales-teams', teamForm);
        const newId = created.data?.data?.id;
        if (newId && pfRules.length > 0) {
          await api.put(`/sales-teams/${newId}/pf-rules`, { rules: pfRules });
        }
        toast.success(isRTL ? 'تم إنشاء فريق المبيعات بنجاح' : 'Sales team created successfully');
      }
      setShowTeamModal(false);
      fetchTeams();
    } catch (err) {
      const msg = err.response?.data?.message || (isRTL ? 'حدث خطأ أثناء حفظ الفريق' : 'Failed to save sales team');
      toast.error(msg);
    } finally {
      setSavingTeam(false);
    }
  };

  // Archive / Deactivate Team Safely
  const handleArchiveTeam = async (team) => {
    const confirmMsg = t('sales.teams.archiveTeamConfirm') || 'Archive this sales team? Team will be deactivated without affecting existing deals.';
    if (!window.confirm(confirmMsg)) return;

    try {
      await api.delete(`/sales-teams/${team.id}`);
      toast.success(isRTL ? 'تم أرشفة وتعطيل الفريق بنجاح' : 'Sales team archived successfully');
      fetchTeams();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to archive team');
    }
  };

  // Open Manage Members Drawer
  const handleOpenMembersDrawer = async (team) => {
    setActiveTeam(team);
    setShowMembersDrawer(true);
    setTeamMembersLoading(true);
    setNewMemberUserId('');
    setNewMemberQuota(5);

    try {
      const res = await api.get(`/sales-teams/${team.id}`);
      setActiveTeam(res.data?.data || team);
    } catch (err) {
      console.error('[Salesmen] Error loading team details:', err);
      toast.error(isRTL ? 'فشل تحميل أعضاء الفريق' : 'Failed to load team members');
    } finally {
      setTeamMembersLoading(false);
    }
  };

  // Add Existing Employee to Team
  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!newMemberUserId) {
      return toast.error(t('sales.teams.selectEmployee') || 'Please select an existing employee');
    }

    setAddingMember(true);
    try {
      await api.post(`/sales-teams/${activeTeam.id}/members`, {
        user_id: newMemberUserId,
        daily_lead_quota: newMemberQuota,
        is_active: true
      });
      toast.success(isRTL ? 'تمت إضافة الموظف للفريق بنجاح' : 'Employee added to team successfully');
      setNewMemberUserId('');
      // Refresh team details
      const res = await api.get(`/sales-teams/${activeTeam.id}`);
      setActiveTeam(res.data?.data || activeTeam);
      fetchTeams();
    } catch (err) {
      const msg = err.response?.data?.message || (isRTL ? 'فشل إضافة الموظف للفريق' : 'Failed to add member to team');
      toast.error(msg);
    } finally {
      setAddingMember(false);
    }
  };

  // Toggle Member Receiving Leads Status
  const handleToggleMemberStatus = async (member) => {
    try {
      await api.patch(`/sales-teams/${activeTeam.id}/members/${member.user_id}`, {
        is_active: !member.receiving_leads
      });
      toast.success(isRTL ? 'تم تحديث حالة استلام الليدات للعضو' : 'Member lead status updated');
      const res = await api.get(`/sales-teams/${activeTeam.id}`);
      setActiveTeam(res.data?.data || activeTeam);
      fetchTeams();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update member status');
    }
  };

  // Remove Member from Team (Non-destructive)
  const handleRemoveMember = async (member) => {
    const confirmMsg = t('sales.teams.removeMemberConfirm') || 'Remove this employee from the team? (User account and deals will NOT be deleted)';
    if (!window.confirm(confirmMsg)) return;

    try {
      await api.delete(`/sales-teams/${activeTeam.id}/members/${member.user_id}`);
      toast.success(isRTL ? 'تمت إزالة الموظف من الفريق دون المساس بحسابه أو صفقاته' : 'Member removed from team. Account & deals preserved.');
      const res = await api.get(`/sales-teams/${activeTeam.id}`);
      setActiveTeam(res.data?.data || activeTeam);
      fetchTeams();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove member');
    }
  };

  // Open 360° Drawer and fetch detailed performance, commissions & assigned deals
  const handleOpen360Drawer = async (rep) => {
    setActiveSalesman(rep);
    setShowDrawer(true);
    setDrawerLoading(true);
    setDrawerError(null);
    setActiveTab('overview');
    setDealStageFilter('ALL');
    setDealSearchTerm('');

    setRePerformance(null);
    setReCommissions([]);
    setGenTarget(null);
    setGenCommissions([]);
    setGenSettlements([]);
    setSalesmanDeals([]);

    try {
      // 1. Fetch 360 profile which includes all deals with current pipeline stage & elapsed time
      const res360Promise = api.get(`/sales-management/salesman/${rep.id}/360?period=${encodeURIComponent(selectedPeriod)}`)
        .catch(err => {
          console.warn('[Salesmen 360 Dossier] Could not load salesman 360 deals:', err.message);
          return { data: { data: { deals: [] } } };
        });

      if (isRealEstate) {
        const [perfRes, commRes, res360] = await Promise.all([
          api.get(`/re-targets/salesmen/${rep.id}/performance?period=${encodeURIComponent(selectedPeriod)}`)
            .catch(err => {
              if (err.response?.status === 403) throw new Error('FORBIDDEN');
              return { data: { data: null } };
            }),
          api.get(`/re-commissions?beneficiary_user_id=${rep.id}`)
            .catch(err => {
              if (err.response?.status === 403) throw new Error('FORBIDDEN');
              return { data: { data: [] } };
            }),
          res360Promise
        ]);
        setRePerformance(perfRes.data?.data || null);
        setReCommissions(commRes.data?.data || []);
        setSalesmanDeals(res360.data?.data?.deals || []);
      } else {
        const [targetRes, commRes, settleRes, res360] = await Promise.all([
          api.get(`/sales/targets?user_id=${rep.id}&period=${encodeURIComponent(selectedPeriod)}`)
            .catch(err => {
              if (err.response?.status === 403) throw new Error('FORBIDDEN');
              return { data: { data: [] } };
            }),
          api.get(`/sales/commissions?user_id=${rep.id}`)
            .catch(err => {
              if (err.response?.status === 403) throw new Error('FORBIDDEN');
              return { data: { data: [] } };
            }),
          api.get(`/sales/commissions/settlements?user_id=${rep.id}`)
            .catch(err => {
              if (err.response?.status === 403) throw new Error('FORBIDDEN');
              return { data: { data: [] } };
            }),
          res360Promise
        ]);
        const targetList = targetRes.data?.data || [];
        setGenTarget(targetList.length > 0 ? targetList[0] : null);
        setGenCommissions(commRes.data?.data || []);
        setGenSettlements(settleRes.data?.data || []);
        setSalesmanDeals(res360.data?.data?.deals || []);
      }
    } catch (err) {
      console.error('[Salesmen] Error loading drawer details:', err);
      if (err.message === 'FORBIDDEN') {
        setDrawerError(t('sales.salesmen.toasts.forbiddenError'));
      } else {
        setDrawerError(t('sales.salesmen.toasts.performanceLoadError'));
      }
    } finally {
      setDrawerLoading(false);
    }
  };

  // Branch filter options
  const branchOptions = Array.from(new Set(salesmen.map(s => s.branch_name).filter(Boolean)));

  // Filtered salesmen based on search and branch
  const filteredSalesmen = salesmen.filter(s => {
    const matchesSearch =
      (s.name && s.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.email && s.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.phone && s.phone.includes(searchQuery)) ||
      (s.department_name && s.department_name.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesBranch = selectedBranch === 'ALL' || s.branch_name === selectedBranch;
    return matchesSearch && matchesBranch;
  });

  // Filtered teams based on search
  const filteredTeams = teams.filter(tm => {
    const matchesSearch =
      (tm.name && tm.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (tm.department_name && tm.department_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (tm.manager_name && tm.manager_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (tm.leader_name && tm.leader_name.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesBranch = selectedBranch === 'ALL' || tm.branch_name === selectedBranch;
    return matchesSearch && matchesBranch;
  });

  // Eligible employees not yet in active team
  const availableEmployeesToAdd = eligibleEmployees.filter(emp => {
    if (!activeTeam?.members) return true;
    return !activeTeam.members.some(m => m.user_id === emp.id);
  });

  const renderDealsSection = () => {
    const sDeals = salesmanDeals || [];

    // Categorize
    const activeDeals = sDeals.filter(d => !['won', 'lost', 'cancelled', 'closed', 'closed won', 'closed lost'].includes((d.pipeline_stage || '').toLowerCase()));
    const wonDeals = sDeals.filter(d => ['won', 'closed', 'closed won', 'closed_won', 'مغلقة رابحة', 'فوز'].includes((d.pipeline_stage || '').toLowerCase()));
    const attentionDeals = sDeals.filter(d => d.is_stagnant || d.is_overdue);
    const lostDeals = sDeals.filter(d => ['lost', 'closed lost', 'closed_lost', 'cancelled', 'خسارة', 'ملغاة'].includes((d.pipeline_stage || '').toLowerCase()));

    const filteredDeals = sDeals.filter(d => {
      const s = String(d.pipeline_stage || '').toLowerCase();
      const isWon = ['won', 'closed', 'closed won', 'closed_won', 'مغلقة رابحة', 'فوز'].includes(s);
      const isLost = ['lost', 'closed lost', 'closed_lost', 'cancelled', 'خسارة', 'ملغاة'].includes(s);
      const isActive = !isWon && !isLost;

      if (dealStageFilter === 'ACTIVE' && !isActive) return false;
      if (dealStageFilter === 'WON' && !isWon) return false;
      if (dealStageFilter === 'ATTENTION' && !(d.is_stagnant || d.is_overdue)) return false;
      if (dealStageFilter === 'LOST' && !isLost) return false;

      if (dealSearchTerm.trim()) {
        const q = dealSearchTerm.toLowerCase();
        const matchTitle = (d.title || '').toLowerCase().includes(q);
        const matchCustomer = (d.customer_name || '').toLowerCase().includes(q);
        const matchPhone = (d.customer_phone || '').toLowerCase().includes(q);
        const matchUnit = (d.unit_number || '').toLowerCase().includes(q);
        const matchProject = (d.unit_project || '').toLowerCase().includes(q);
        const matchProduct = (d.product_name || '').toLowerCase().includes(q);
        const matchStage = (d.pipeline_stage || '').toLowerCase().includes(q);
        return matchTitle || matchCustomer || matchPhone || matchUnit || matchProject || matchProduct || matchStage;
      }
      return true;
    });

    const totalFilteredValue = filteredDeals.reduce((sum, d) => sum + (parseFloat(d.value) || 0), 0);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Top Control Bar: Filters & Search */}
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between',
          alignItems: 'center', background: '#f8fafc', padding: '12px 14px', borderRadius: '12px',
          border: '1px solid #e2e8f0'
        }}>
          {/* Filter Pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {[
              { id: 'ALL', label: isRTL ? 'كل الصفقات' : 'All Deals', count: sDeals.length, color: '#0284c7' },
              { id: 'ACTIVE', label: isRTL ? 'قيد المتابعة' : 'Active Pipeline', count: activeDeals.length, color: '#2563eb' },
              { id: 'WON', label: isRTL ? 'مغلقة رابحة' : 'Won Deals', count: wonDeals.length, color: '#16a34a' },
              { id: 'ATTENTION', label: isRTL ? 'تحتاج انتباه (SLA/ركود)' : 'Needs Attention', count: attentionDeals.length, color: '#d97706' },
              { id: 'LOST', label: isRTL ? 'خاسرة / ملغاة' : 'Lost / Cancelled', count: lostDeals.length, color: '#dc2626' }
            ].map(pill => (
              <button
                key={pill.id}
                onClick={() => setDealStageFilter(pill.id)}
                style={{
                  padding: '5px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800,
                  cursor: 'pointer', transition: 'all 0.15s ease',
                  background: dealStageFilter === pill.id ? pill.color : 'white',
                  color: dealStageFilter === pill.id ? 'white' : '#475569',
                  border: `1px solid ${dealStageFilter === pill.id ? pill.color : '#cbd5e1'}`
                }}
              >
                {pill.label} ({pill.count})
              </button>
            ))}
          </div>

          {/* Quick Search */}
          <div style={{ position: 'relative', minWidth: '200px', flex: '1 1 auto', maxWidth: '280px' }}>
            <Search size={14} style={{ position: 'absolute', top: '9px', [isRTL ? 'right' : 'left']: '10px', color: '#94a3b8' }} />
            <input
              type="text"
              value={dealSearchTerm}
              onChange={(e) => setDealSearchTerm(e.target.value)}
              placeholder={isRTL ? 'بحث بالصفقة، العميل، الوحدة...' : 'Search deal, customer, unit...'}
              style={{
                width: '100%', padding: '6px 10px',
                [isRTL ? 'paddingRight' : 'paddingLeft']: '30px',
                borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px',
                outline: 'none', background: 'white'
              }}
            />
          </div>
        </div>

        {/* Subtotal Stats Bar */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          fontSize: '12px', color: '#64748b', padding: '0 4px', flexWrap: 'wrap', gap: '8px'
        }}>
          <div>
            <span>{isRTL ? 'الصفقات المعروضة:' : 'Showing:'} </span>
            <strong style={{ color: '#0f172a' }}>{filteredDeals.length}</strong>
            <span> • </span>
            <span>{isRTL ? 'إجمالي القيمة:' : 'Total Value:'} </span>
            <strong style={{ color: '#0284c7' }} className="num-en">{totalFilteredValue.toLocaleString()}</strong> {currency}
          </div>
          <span style={{ fontSize: '11px', color: '#94a3b8' }}>
            {isRTL ? '💡 اضغط على أي صفقة لفتحها مباشرة في مساحة عمل الصفقات' : '💡 Click any deal to open its dedicated workspace'}
          </span>
        </div>

        {/* Deals Cards List */}
        {filteredDeals.length === 0 ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', borderRadius: '12px', border: '1px dashed #cbd5e1' }}>
            <Briefcase size={36} style={{ margin: '0 auto 10px', color: '#94a3b8' }} />
            <p style={{ margin: 0, fontWeight: 700, fontSize: '14px', color: '#64748b' }}>
              {t('sales.salesmen.noDeals', 'لا توجد صفقات تطابق المعايير المحددة')}
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filteredDeals.map(deal => {
              const stageBadge = getStageBadgeInfo(deal.pipeline_stage);
              const durationInfo = formatDealDuration(deal.days_since_update, deal.days_since_created);

              return (
                <div
                  key={deal.id}
                  onClick={() => navigate(`/deals?deal_id=${deal.id}`)}
                  style={{
                    padding: '16px', borderRadius: '12px', cursor: 'pointer',
                    background: deal.is_overdue ? '#fef2f2' : (deal.is_stagnant ? '#fffbeb' : '#ffffff'),
                    border: `1.5px solid ${deal.is_overdue ? '#fca5a5' : (deal.is_stagnant ? '#fde68a' : '#e2e8f0')}`,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                    transition: 'all 0.18s ease',
                    display: 'flex', flexDirection: 'column', gap: '10px'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = isRealEstate ? '#0284c7' : '#10b981';
                    e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)';
                    e.currentTarget.style.transform = 'translateY(-1px)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = deal.is_overdue ? '#fca5a5' : (deal.is_stagnant ? '#fde68a' : '#e2e8f0');
                    e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.05)';
                    e.currentTarget.style.transform = 'translateY(0)';
                  }}
                >
                  {/* Card Header: Title, Value, Open Button */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 300px' }}>
                      <div style={{
                        width: '34px', height: '34px', borderRadius: '8px',
                        background: isRealEstate ? '#e0f2fe' : '#dcfce7',
                        color: isRealEstate ? '#0284c7' : '#15803d',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Handshake size={18} />
                      </div>
                      <div>
                        <h4 style={{
                          margin: 0, fontSize: '15px', fontWeight: 800, color: '#1e293b',
                          display: 'flex', alignItems: 'center', gap: '6px'
                        }}>
                          <span>{deal.title}</span>
                          <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>#{deal.id}</span>
                        </h4>
                        {deal.customer_name && (
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Users size={12} className="text-slate-400" />
                            <strong>{deal.customer_name}</strong>
                            {deal.customer_company && <span>({deal.customer_company})</span>}
                            {deal.customer_phone && <span className="num-en" style={{ direction: 'ltr' }}>• {deal.customer_phone}</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <div style={{ textAlign: isRTL ? 'left' : 'right' }}>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: isRealEstate ? '#0284c7' : '#059669' }}>
                          <span className="num-en">{parseFloat(deal.value || 0).toLocaleString()}</span> {currency}
                        </div>
                        {deal.probability > 0 && (
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {isRTL ? 'احتمالية الفوز:' : 'Probability:'} <strong className="num-en">{deal.probability}%</strong>
                          </div>
                        )}
                      </div>

                      {/* Direct Navigation Button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/deals?deal_id=${deal.id}`);
                        }}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: '5px',
                          padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 800,
                          background: isRealEstate ? '#0284c7' : '#10b981', color: 'white',
                          border: 'none', cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                        }}
                        title={t('sales.salesmen.openDeal', 'فتح الصفقة')}
                      >
                        <ExternalLink size={13} />
                        <span>{t('sales.salesmen.openDeal', 'فتح الصفقة')}</span>
                      </button>

                      {/* Open In New Tab */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          window.open(`/deals?deal_id=${deal.id}`, '_blank');
                        }}
                        style={{
                          width: '30px', height: '30px', borderRadius: '8px',
                          background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                        }}
                        title={t('sales.salesmen.openInNewTab', 'فتح في نافذة جديدة')}
                      >
                        <ArrowUpRight size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Badges Row: Stage, Duration, Alerts */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', paddingTop: '4px' }}>
                    {/* Pipeline Stage Badge */}
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px',
                      padding: '3px 10px', borderRadius: '20px', fontSize: '11.5px', fontWeight: 800,
                      background: stageBadge.bg, color: stageBadge.color, border: `1px solid ${stageBadge.border}`
                    }}>
                      <span>{t('sales.salesmen.dealStage', 'المرحلة')}:</span>
                      <strong>{stageBadge.label}</strong>
                    </span>

                    {/* Time in Stage ("وبقالها قد ايه") */}
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: '4px',
                      padding: '3px 10px', borderRadius: '20px', fontSize: '11.5px', fontWeight: 700,
                      background: deal.is_stagnant ? '#fef3c7' : '#f1f5f9',
                      color: deal.is_stagnant ? '#b45309' : '#334155',
                      border: `1px solid ${deal.is_stagnant ? '#fde68a' : '#cbd5e1'}`
                    }}>
                      <Clock size={12} />
                      <span>{t('sales.salesmen.dealDuration', 'المدة في المرحلة')}:</span>
                      <strong className="num-en">{durationInfo.stageText}</strong>
                    </span>

                    {/* Total Deal Age */}
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: '4px',
                      padding: '3px 9px', borderRadius: '20px', fontSize: '11px', fontWeight: 600,
                      background: '#f8fafc', color: '#64748b', border: '1px solid #e2e8f0'
                    }}>
                      <Calendar size={11} />
                      <span>{durationInfo.ageText}</span>
                    </span>

                    {/* SLA Overdue Warning */}
                    {deal.is_overdue && (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        padding: '3px 9px', borderRadius: '20px', fontSize: '11px', fontWeight: 800,
                        background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5'
                      }}>
                        <AlertCircle size={12} />
                        <span>{t('sales.salesmen.overdueDeal', 'متأخرة عن المتابعة (SLA Overdue)')}</span>
                      </span>
                    )}

                    {/* Stagnant Warning */}
                    {deal.is_stagnant && (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                        padding: '3px 9px', borderRadius: '20px', fontSize: '11px', fontWeight: 800,
                        background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a'
                      }}>
                        <AlertTriangle size={12} />
                        <span>{t('sales.salesmen.stagnantDeal', 'راكدة')} ({Math.round(deal.days_since_update)} {isRTL ? 'يوم بدون تحديث' : 'days inactive'})</span>
                      </span>
                    )}
                  </div>

                  {/* Metadata & Context footer (Property Unit, Product, Dates) */}
                  {(deal.unit_number || deal.product_name || deal.expected_close_date || deal.lost_reason || deal.blocker_reason) && (
                    <div style={{
                      display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center',
                      paddingTop: '8px', borderTop: '1px solid #f1f5f9', fontSize: '11.5px', color: '#64748b'
                    }}>
                      {deal.unit_number && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#0369a1' }}>
                          <Home size={12} />
                          <span>{deal.unit_project ? `${deal.unit_project} • ` : ''}{t('sales.salesmen.unitSuffix', 'وحدة')} <strong className="num-en">{deal.unit_number}</strong></span>
                        </div>
                      )}
                      {deal.product_name && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#059669' }}>
                          <Briefcase size={12} />
                          <span>{deal.product_name}</span>
                        </div>
                      )}
                      {deal.expected_close_date && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>{isRTL ? 'تاريخ إغلاق متوقع:' : 'Expected Close:'}</span>
                          <span className="num-en font-bold text-slate-700">{new Date(deal.expected_close_date).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US')}</span>
                        </div>
                      )}
                      {deal.lost_reason && (
                        <div style={{ color: '#dc2626', fontWeight: 700 }}>
                          <span>{isRTL ? 'سبب الخسارة:' : 'Loss Reason:'} {deal.lost_reason}</span>
                        </div>
                      )}
                      {deal.blocker_reason && (
                        <div style={{ color: '#d97706', fontWeight: 700 }}>
                          <span>{isRTL ? 'العائق:' : 'Blocker:'} {deal.blocker_reason}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} style={{ padding: '24px', maxWidth: '1350px', margin: '0 auto', fontFamily: 'inherit' }}>
      {/* Sales Navigation */}
      <SalesSubNav />

      {/* Quick Context Switcher / Breadcrumb to Daily Sales */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', fontSize: '12px', color: '#64748b', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontWeight: 600, color: '#94a3b8' }}>{t('sales.sections.management', 'Sales Management')}</span>
          <span>/</span>
          <span style={{ fontWeight: 700, color: '#334155' }}>{t('sales.teams.title', 'Sales Teams & Organization')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ color: '#94a3b8', fontWeight: 500 }}>{t('sales.sections.dailyWork', 'Daily Sales Work')}:</span>
          <button
            onClick={() => navigate('/customers')}
            style={{ background: 'none', border: 'none', padding: 0, color: '#4f46e5', fontWeight: 600, cursor: 'pointer' }}
          >
            {t('sales.subNav.customers', 'Customers')}
          </button>
          <span style={{ color: '#cbd5e1' }}>•</span>
          <button
            onClick={() => navigate('/deals')}
            style={{ background: 'none', border: 'none', padding: 0, color: '#4f46e5', fontWeight: 600, cursor: 'pointer' }}
          >
            {t('deals.title', 'Deals')}
          </button>
          <span style={{ color: '#cbd5e1' }}>•</span>
          <button
            onClick={() => navigate('/tasks')}
            style={{ background: 'none', border: 'none', padding: 0, color: '#4f46e5', fontWeight: 600, cursor: 'pointer' }}
          >
            {t('sales.subNav.tasks', 'My Tasks')}
          </button>
        </div>
      </div>

      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '42px', height: '42px', borderRadius: '12px',
              background: isRealEstate ? 'linear-gradient(135deg, #0284c7, #0369a1)' : 'linear-gradient(135deg, #10b981, #059669)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white'
            }}>
              {isRealEstate ? <Home size={22} /> : <Users size={22} />}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: '#1e293b' }}>
                {t('sales.teams.title') || 'Sales Teams & Organization'}
              </h2>
              <span style={{
                display: 'inline-block', marginTop: '4px', padding: '2px 8px', borderRadius: '6px',
                fontSize: '11px', fontWeight: 700,
                background: isRealEstate ? '#e0f2fe' : '#dcfce7',
                color: isRealEstate ? '#0369a1' : '#15803d'
              }}>
                {isRealEstate ? t('sales.salesmen.badgeRealEstate') : t('sales.salesmen.badgeCommercial')}
              </span>
            </div>
          </div>
        </div>

        {/* Action Controls & Period Selector */}
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          {activeMainTab === 'salesmen' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Calendar size={16} style={{ color: '#64748b' }} />
              <select
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                style={{
                  padding: '9px 14px', borderRadius: '10px',
                  border: `1.5px solid ${isRealEstate ? '#0284c7' : '#10b981'}`,
                  fontWeight: 700, outline: 'none',
                  background: isRealEstate ? '#f0f9ff' : '#ecfdf5',
                  color: isRealEstate ? '#0369a1' : '#047857',
                  fontSize: '13px'
                }}
              >
                {PERIOD_VALUES.map((val) => (
                  <option key={val} value={val}>{getPeriodLabel(val)}</option>
                ))}
              </select>
            </div>
          )}

          {canManageTeams && (
            <button
              onClick={() => handleOpenTeamModal()}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px',
                background: isRealEstate
                  ? 'linear-gradient(135deg, #0284c7, #0369a1)'
                  : 'linear-gradient(135deg, #10b981, #059669)',
                color: 'white', border: 'none', borderRadius: '10px', fontWeight: 800,
                cursor: 'pointer', boxShadow: '0 4px 12px rgba(2,132,199,0.25)', fontSize: '13px'
              }}
            >
              <Plus size={16} /> {t('sales.teams.createTeam') || 'Create Sales Team'}
            </button>
          )}
        </div>
      </div>

      {/* Main Tabs Switcher: Teams vs Representatives */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
        <button
          onClick={() => handleMainTabChange('teams')}
          style={{
            display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 20px',
            borderRadius: '10px', fontWeight: 800, fontSize: '14px', cursor: 'pointer', border: 'none',
            background: activeMainTab === 'teams' ? (isRealEstate ? '#0284c7' : '#10b981') : '#f1f5f9',
            color: activeMainTab === 'teams' ? 'white' : '#475569',
            boxShadow: activeMainTab === 'teams' ? '0 4px 12px rgba(2,132,199,0.25)' : 'none',
            transition: 'all 0.2s'
          }}
        >
          <ShieldCheck size={18} /> {t('sales.teams.tabTeams') || 'Sales Teams'} ({teams.length})
        </button>
        <button
          onClick={() => handleMainTabChange('salesmen')}
          style={{
            display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 20px',
            borderRadius: '10px', fontWeight: 800, fontSize: '14px', cursor: 'pointer', border: 'none',
            background: activeMainTab === 'salesmen' ? (isRealEstate ? '#0284c7' : '#10b981') : '#f1f5f9',
            color: activeMainTab === 'salesmen' ? 'white' : '#475569',
            boxShadow: activeMainTab === 'salesmen' ? '0 4px 12px rgba(16,185,129,0.25)' : 'none',
            transition: 'all 0.2s'
          }}
        >
          <Users size={18} /> {t('sales.teams.tabReps') || 'Sales Representatives'} ({salesmen.length})
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div style={{
        background: 'white', padding: '14px 18px', borderRadius: '14px',
        border: '1px solid #e2e8f0', marginBottom: '22px', display: 'flex',
        justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px'
      }}>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flex: 1, minWidth: '280px' }}>
          <input
            type="text"
            placeholder={activeMainTab === 'teams' ? (isRTL ? 'بحث باسم الفريق، القسم، أو القائد...' : 'Search by team name, department, or leader...') : t('sales.salesmen.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%', maxWidth: '420px', padding: '9px 14px', borderRadius: '8px',
              border: '1.5px solid #e2e8f0', fontSize: '13px', outline: 'none', background: '#f8fafc'
            }}
          />
        </div>

        {branchOptions.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={16} style={{ color: '#64748b' }} />
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#475569' }}>{t('sales.salesmen.branchLabel')}</span>
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              style={{
                padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                fontSize: '13px', fontWeight: 600, outline: 'none', background: 'white'
              }}
            >
              <option value="ALL">{t('sales.salesmen.allBranches')}</option>
              {branchOptions.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ── TAB 1: SALES TEAMS VIEW ── */}
      {activeMainTab === 'teams' && (
        <>
          {teamsLoading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8', background: 'white', borderRadius: '16px' }}>
              {t('sales.salesmen.loading') || 'Loading teams...'}
            </div>
          ) : filteredTeams.length === 0 ? (
            <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '60px', textAlign: 'center' }}>
              <ShieldCheck size={48} style={{ color: '#cbd5e1', marginBottom: '16px' }} />
              <h3 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
                {t('sales.teams.noTeamsTitle') || 'No Sales Teams Found'}
              </h3>
              <p style={{ margin: '0 0 20px 0', color: '#64748b', fontSize: '14px' }}>
                {t('sales.teams.noTeamsDesc') || 'Create sales teams and organize existing employees into specialized selling groups.'}
              </p>
              {canManageTeams && (
                <button
                  onClick={() => handleOpenTeamModal()}
                  style={{
                    padding: '10px 20px', borderRadius: '10px', background: '#0284c7',
                    color: 'white', border: 'none', fontWeight: 800, cursor: 'pointer'
                  }}
                >
                  <Plus size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
                  {t('sales.teams.createTeam')}
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 380px), 1fr))', gap: '20px' }}>
              {filteredTeams.map((tm) => (
                <div
                  key={tm.id}
                  style={{
                    background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0',
                    padding: '20px', boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
                    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                    opacity: tm.is_active ? 1 : 0.65
                  }}
                >
                  <div>
                    {/* Team Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>{tm.name}</h3>
                          <span style={{
                            padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 800,
                            background: tm.is_active ? '#dcfce7' : '#fee2e2',
                            color: tm.is_active ? '#15803d' : '#b91c1c'
                          }}>
                            {tm.is_active ? (isRTL ? 'نشط' : 'Active') : (isRTL ? 'مؤرشف' : 'Archived')}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                          {tm.department_name && (
                            <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '6px', background: '#f1f5f9', color: '#475569', fontWeight: 700 }}>
                              {tm.department_name}
                            </span>
                          )}
                          {tm.branch_name && (
                            <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '6px', background: '#eff6ff', color: '#1d4ed8', fontWeight: 700 }}>
                              {tm.branch_name}
                            </span>
                          )}
                          <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '6px', background: '#fef3c7', color: '#b45309', fontWeight: 700 }}>
                            {tm.distribution_method === 'least_loaded' ? (isRTL ? 'أقل عبئاً' : 'Least Loaded') :
                             tm.distribution_method === 'round_robin' ? (isRTL ? 'دوري' : 'Round Robin') : (isRTL ? 'يدوي' : 'Manual')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {tm.description && (
                      <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#64748b', lineHeight: '1.4' }}>
                        {tm.description}
                      </p>
                    )}

                    {/* Leaders & Members Info Card */}
                    <div style={{
                      background: '#f8fafc', padding: '14px', borderRadius: '12px',
                      marginBottom: '14px', border: '1px solid #f1f5f9',
                      display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.teams.supervisingManager')}</span>
                        <span style={{ fontWeight: 700, color: '#334155' }}>
                          {tm.manager_name || (isRTL ? 'غير محدد' : 'Unassigned')}
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.teams.teamLeader')}</span>
                        <span style={{ fontWeight: 700, color: '#0284c7' }}>
                          {tm.leader_name || (isRTL ? 'غير محدد' : 'Unassigned')}
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e2e8f0', paddingTop: '8px', marginTop: '4px' }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{isRTL ? 'أعضاء الفريق' : 'Team Members'}</span>
                        <span style={{ fontWeight: 800, color: '#15803d' }}>
                          {tm.total_members || 0} {isRTL ? 'أعضاء' : 'members'} ({tm.active_members || 0} {isRTL ? 'يستقبلون ليدات' : 'receiving'})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Actions */}
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid #f1f5f9' }}>
                    <button
                      onClick={() => handleOpenMembersDrawer(tm)}
                      style={{
                        flex: 1, padding: '9px 14px',
                        background: isRealEstate ? '#f0f9ff' : '#ecfdf5',
                        color: isRealEstate ? '#0284c7' : '#059669',
                        border: `1px solid ${isRealEstate ? '#bae6fd' : '#a7f3d0'}`,
                        borderRadius: '8px', fontWeight: 800, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '13px'
                      }}
                    >
                      <Users size={15} /> {t('sales.teams.manageMembers')}
                    </button>

                    {canManageTeams && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => handleOpenTeamModal(tm)}
                          style={{ padding: '8px 10px', background: '#f1f5f9', border: 'none', borderRadius: '8px', color: '#475569', fontWeight: 700, cursor: 'pointer' }}
                          title={t('common.edit') || 'Edit'}
                        >
                          <Edit2 size={14} />
                        </button>
                        {tm.is_active && (
                          <button
                            onClick={() => handleArchiveTeam(tm)}
                            style={{ padding: '8px 10px', background: '#fef2f2', border: 'none', borderRadius: '8px', color: '#dc2626', fontWeight: 700, cursor: 'pointer' }}
                            title={t('sales.teams.archiveTeam') || 'Archive'}
                          >
                            <UserX size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── TAB 2: SALES REPRESENTATIVES VIEW ── */}
      {activeMainTab === 'salesmen' && (
        <>
          {loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8', background: 'white', borderRadius: '16px' }}>
              {t('sales.salesmen.loading')}
            </div>
          ) : filteredSalesmen.length === 0 ? (
            <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '60px', textAlign: 'center' }}>
              <Users size={48} style={{ color: '#cbd5e1', marginBottom: '16px' }} />
              <h3 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
                {t('sales.salesmen.noSalesmenTitle')}
              </h3>
              <p style={{ margin: '0 0 20px 0', color: '#64748b', fontSize: '14px' }}>
                {t('sales.salesmen.noSalesmenDesc')}
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))', gap: '20px' }}>
              {filteredSalesmen.map((s) => (
                <div
                  key={s.id}
                  style={{
                    background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0',
                    padding: '20px', boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
                    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                    transition: 'transform 0.15s ease, box-shadow 0.15s ease'
                  }}
                >
                  <div>
                    {/* Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                        <div style={{
                          width: '46px', height: '46px', borderRadius: '12px',
                          background: isRealEstate ? '#e0f2fe' : '#dcfce7',
                          color: isRealEstate ? '#0369a1' : '#15803d',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: '18px', fontWeight: 800
                        }}>
                          {s.name?.charAt(0) || 'U'}
                        </div>
                        <div>
                          <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#1e293b' }}>{s.name}</h3>
                          <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                            <span style={{
                              fontSize: '11px', padding: '2px 8px', borderRadius: '6px',
                              background: '#f1f5f9', color: '#475569', fontWeight: 700
                            }}>
                              {t(`sales.salesmen.roles.${s.role}`) || s.role}
                            </span>
                            {s.branch_name && (
                              <span style={{
                                fontSize: '11px', padding: '2px 8px', borderRadius: '6px',
                                background: '#eff6ff', color: '#1d4ed8', fontWeight: 700
                              }}>
                                {s.branch_name}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span style={{
                        padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800,
                        background: s.is_active !== false ? '#dcfce7' : '#fee2e2',
                        color: s.is_active !== false ? '#15803d' : '#b91c1c'
                      }}>
                        {s.is_active !== false ? t('sales.salesmen.active') : t('sales.salesmen.disabled')}
                      </span>
                    </div>

                    {/* Performance & Department Card */}
                    <div style={{
                      background: '#f8fafc', padding: '14px', borderRadius: '12px',
                      marginBottom: '14px', border: '1px solid #f1f5f9',
                      display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px'
                    }}>
                      {s.department_name && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.salesmen.department')}</span>
                          <span style={{ fontWeight: 700, color: '#334155' }}>{s.department_name}</span>
                        </div>
                      )}

                      {!isRealEstate && (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.salesmen.totalClosedSales')}</span>
                            <span style={{ fontWeight: 800, color: '#0ea5e9' }}>
                              <span className="num-en">{(s.total_sales || 0).toLocaleString()}</span> {currency}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.salesmen.activeDealsCount')}</span>
                            <span style={{ fontWeight: 800, color: '#f59e0b' }}>
                              <span className="num-en">{s.active_deals || 0}</span> {t('sales.salesmen.dealsCountSuffix')}
                            </span>
                          </div>
                        </>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: '6px', marginTop: '2px' }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.salesmen.phone')}</span>
                        <span style={{ fontWeight: 700, color: '#334155' }} className="num-en">
                          {s.phone || t('sales.salesmen.notRegistered')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{t('sales.salesmen.email')}</span>
                        <span style={{ fontWeight: 700, color: '#334155', fontSize: '12px' }} className="num-en">
                          {s.email}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Actions */}
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid #f1f5f9' }}>
                    <button
                      onClick={() => handleOpen360Drawer(s)}
                      style={{
                        flex: 1, padding: '8px 14px',
                        background: isRealEstate ? '#f0f9ff' : '#ecfdf5',
                        color: isRealEstate ? '#0284c7' : '#059669',
                        border: `1px solid ${isRealEstate ? '#bae6fd' : '#a7f3d0'}`,
                        borderRadius: '8px', fontWeight: 800, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px'
                      }}
                    >
                      <Eye size={15} /> {t('sales.salesmen.view360')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── 360° DRAWER (SLIDE-IN PERFORMANCE & COMMISSIONS HUB) ── */}
      {/* SALESMEN 360° DRAWER (SLIDE-IN PERFORMANCE & COMMISSIONS HUB) */}
      {/* ───────────────────────────────────────────────────────────── */}
      {showDrawer && activeSalesman && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(6px)',
          zIndex: 1200, display: 'flex', justifyContent: isRTL ? 'flex-start' : 'flex-end'
        }}>
          <div style={{
            width: '100%', maxWidth: '820px', height: '100%', background: 'white',
            boxShadow: isRTL ? '8px 0 30px rgba(0,0,0,0.15)' : '-8px 0 30px rgba(0,0,0,0.15)',
            display: 'flex', flexDirection: 'column',
            overflowY: 'auto'
          }}>
            {/* Drawer Header */}
            <div style={{
              padding: '20px 24px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '42px', height: '42px', borderRadius: '12px',
                    background: isRealEstate ? '#0284c7' : '#10b981', color: 'white',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '18px'
                  }}>
                    {activeSalesman.name?.charAt(0)}
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
                      {t('sales.salesmen.drawerTitle', { name: activeSalesman.name })}
                    </h3>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '4px', fontSize: '12px', color: '#64748b' }}>
                      <span>{activeSalesman.branch_name || t('sales.salesmen.noBranch')}</span>
                      <span>•</span>
                      <span>{activeSalesman.department_name || t('sales.salesmen.noDepartment')}</span>
                      <span>•</span>
                      <span>
                        {t('sales.salesmen.periodLabel', { period: '' })}
                        <strong style={{ color: '#0f172a' }} className="num-en">{selectedPeriod}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setShowDrawer(false)}
                style={{
                  width: '36px', height: '36px', borderRadius: '8px', border: 'none',
                  background: '#e2e8f0', color: '#475569', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Drawer Body */}
            <div style={{ padding: '24px', flex: 1 }}>
              {drawerLoading ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8' }}>
                  {t('sales.salesmen.drawerLoading')}
                </div>
              ) : drawerError ? (
                <div style={{
                  background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px',
                  padding: '24px', textAlign: 'center', color: '#b91c1c'
                }}>
                  <AlertTriangle size={36} style={{ marginBottom: '10px' }} />
                  <p style={{ margin: 0, fontWeight: 700, fontSize: '15px' }}>{drawerError}</p>
                </div>
              ) : (
                <div>
                  {/* REAL ESTATE VERTICAL DRAWER CONTENT */}
                  {isRealEstate && rePerformance && (
                    <div>
                      {/* Summary KPI Cards Grid */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: '14px', marginBottom: '24px' }}>
                        <div style={{ background: '#f0f9ff', padding: '16px', borderRadius: '12px', border: '1px solid #bae6fd' }}>
                          <span style={{ fontSize: '12px', color: '#0369a1', fontWeight: 700 }}>{t('sales.salesmen.netContractValue')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#0c4a6e', marginTop: '6px' }}>
                            <span className="num-en">{(rePerformance.summary?.total_contract_value || 0).toLocaleString()}</span> {currency}
                          </div>
                          <span style={{ fontSize: '11px', color: '#0284c7', fontWeight: 600 }}>
                            {t('sales.salesmen.achievement')}: <span className="num-en">{rePerformance.summary?.contracts_achievement_pct || 0}%</span>
                          </span>
                        </div>

                        <div style={{ background: '#ecfdf5', padding: '16px', borderRadius: '12px', border: '1px solid #a7f3d0' }}>
                          <span style={{ fontSize: '12px', color: '#047857', fontWeight: 700 }}>{t('sales.salesmen.contractedUnits')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#064e3b', marginTop: '6px' }}>
                            <span className="num-en">{rePerformance.summary?.units_contracted_count || 0}</span> {t('sales.salesmen.unitSuffix')}
                          </div>
                          <span style={{ fontSize: '11px', color: '#059669', fontWeight: 600 }}>
                            {t('sales.salesmen.quotaLabel')}: <span className="num-en">{rePerformance.target?.target_units || 0}</span> {t('sales.salesmen.unitSuffix')}
                          </span>
                        </div>

                        <div style={{ background: '#f5f3ff', padding: '16px', borderRadius: '12px', border: '1px solid #ddd6fe' }}>
                          <span style={{ fontSize: '12px', color: '#6d28d9', fontWeight: 700 }}>{t('sales.salesmen.actualCashCollected')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#4c1d95', marginTop: '6px' }}>
                            <span className="num-en">{(rePerformance.summary?.total_collected_amount || 0).toLocaleString()}</span> {currency}
                          </div>
                          <span style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                            {t('sales.salesmen.downPayments')}: <span className="num-en">{(rePerformance.summary?.total_down_payment || 0).toLocaleString()}</span> {currency}
                          </span>
                        </div>

                        <div style={{ background: '#fffbeb', padding: '16px', borderRadius: '12px', border: '1px solid #fde68a' }}>
                          <span style={{ fontSize: '12px', color: '#b45309', fontWeight: 700 }}>{t('sales.salesmen.activeReservations')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#78350f', marginTop: '6px' }}>
                            <span className="num-en">{rePerformance.summary?.active_reservations_count || 0}</span> {t('sales.salesmen.reservationSuffix')}
                          </div>
                          <span style={{ fontSize: '11px', color: '#d97706', fontWeight: 600 }}>
                            {t('sales.salesmen.cancellations')}: <span className="num-en">{rePerformance.summary?.cancellations_count || 0}</span>
                          </span>
                        </div>
                      </div>

                      {/* Navigation Tabs */}
                      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', marginBottom: '18px', overflowX: 'auto' }}>
                        {[
                          { key: 'overview', label: t('sales.salesmen.tabs.overview', 'العقود المبرمة') },
                          { key: 'deals', label: `${t('sales.salesmen.tabs.deals', isRTL ? 'الصفقات ومراحلها' : 'Deals Pipeline')} (${salesmanDeals.length})` },
                          { key: 'collections', label: t('sales.salesmen.tabs.collections', 'التحصيلات النقدية') },
                          { key: 'reservations', label: t('sales.salesmen.tabs.reservations', 'الحجوزات والتسويات') },
                          { key: 'commissions', label: `${t('sales.salesmen.tabs.commissions', 'العمولات')} (${reCommissions.length})` }
                        ].map(tb => (
                          <button
                            key={tb.key}
                            onClick={() => setActiveTab(tb.key)}
                            style={{
                              padding: '10px 16px', border: 'none', background: 'transparent',
                              borderBottom: activeTab === tb.key ? '2.5px solid #0284c7' : '2.5px solid transparent',
                              color: activeTab === tb.key ? '#0284c7' : '#64748b', fontWeight: 800,
                              cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap'
                            }}
                          >
                            {tb.label}
                          </button>
                        ))}
                      </div>

                      {/* Tab 1: Contracts & Overview */}
                      {activeTab === 'overview' && (
                        <div>
                          {/* Quick Deals Pipeline Snapshot */}
                          <div style={{
                            background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '12px',
                            padding: '14px 16px', marginBottom: '18px', display: 'flex', justifyContent: 'space-between',
                            alignItems: 'center', flexWrap: 'wrap', gap: '10px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{
                                width: '36px', height: '36px', borderRadius: '10px',
                                background: '#0284c7', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center'
                              }}>
                                <Handshake size={18} />
                              </div>
                              <div>
                                <div style={{ fontWeight: 800, fontSize: '13px', color: '#0369a1' }}>
                                  {isRTL ? 'الصفقات ومراحل المتابعة (Pipeline)' : 'Assigned Deals Pipeline'}
                                </div>
                                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                                  <span>{salesmanDeals.filter(d => !['won', 'lost', 'cancelled', 'closed', 'closed won', 'closed lost'].includes((d.pipeline_stage || '').toLowerCase())).length} {isRTL ? 'صفقة نشطة قيد المتابعة' : 'active deals'}</span>
                                  <span> • </span>
                                  <span>{isRTL ? 'إجمالي قيمة البايبلاين:' : 'Total Value:'} </span>
                                  <strong style={{ color: '#0284c7' }} className="num-en">{salesmanDeals.reduce((sum, d) => sum + (parseFloat(d.value) || 0), 0).toLocaleString()}</strong> {currency}
                                  {salesmanDeals.some(d => d.is_stagnant || d.is_overdue) && (
                                    <span style={{ color: '#dc2626', fontWeight: 800 }}>
                                      {' • '}
                                      {salesmanDeals.filter(d => d.is_stagnant || d.is_overdue).length} {isRTL ? 'تحتاج تدخل (SLA/ركود)' : 'need attention'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTab('deals')}
                              style={{
                                padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 800,
                                background: '#0284c7', color: 'white', border: 'none', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '5px'
                              }}
                            >
                              <Eye size={13} />
                              <span>{isRTL ? 'عرض الصفقات ومراحلها' : 'View Deals & Stages'} ({salesmanDeals.length})</span>
                            </button>
                          </div>

                          {rePerformance.contracts?.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noContracts')}
                            </div>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.contractNo')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.customer')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.projectAndUnit')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.contractValue')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.status')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rePerformance.contracts?.map(c => (
                                  <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px', fontWeight: 700 }} className="num-en">{c.contract_number}</td>
                                    <td style={{ padding: '10px' }}>{c.customer_name}</td>
                                    <td style={{ padding: '10px' }}>{c.project_name} - {c.unit_number}</td>
                                    <td style={{ padding: '10px', fontWeight: 800, color: '#0284c7' }}>
                                      <span className="num-en">{parseFloat(c.contract_value || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px' }}>
                                      <span style={{ padding: '3px 8px', borderRadius: '12px', fontSize: '11px', background: '#dcfce7', color: '#15803d', fontWeight: 700 }}>
                                        {c.contract_status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}

                      {/* Tab: Deals Pipeline */}
                      {activeTab === 'deals' && renderDealsSection()}

                      {/* Tab 2: Collections */}
                      {activeTab === 'collections' && (
                        <div>
                          {rePerformance.collections?.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noCollections')}
                            </div>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.refNo')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.type')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.contractAndUnit')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.collectedAmount')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.paymentDate')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rePerformance.collections?.map(col => (
                                  <tr key={col.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px', fontWeight: 700 }} className="num-en">{col.reference_number}</td>
                                    <td style={{ padding: '10px' }}>{col.collection_type_label}</td>
                                    <td style={{ padding: '10px' }}>{col.contract_number} ({col.unit_number})</td>
                                    <td style={{ padding: '10px', fontWeight: 800, color: '#059669' }}>
                                      <span className="num-en">{parseFloat(col.amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px', color: '#64748b' }} className="num-en">
                                      {col.payment_date ? new Date(col.payment_date).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}

                      {/* Tab 3: Reservations & Cancellations */}
                      {activeTab === 'reservations' && (
                        <div>
                          <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: '#1e293b' }}>{t('sales.salesmen.activeReservations')}:</h4>
                          {rePerformance.reservations?.length === 0 ? (
                            <p style={{ color: '#94a3b8', fontSize: '13px' }}>{t('sales.salesmen.noReservations')}</p>
                          ) : (
                            <div style={{ display: 'grid', gap: '8px', marginBottom: '20px' }}>
                              {rePerformance.reservations.map(r => (
                                <div key={r.id} style={{ padding: '10px 14px', background: '#f8fafc', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                                  <span>{r.title} ({r.project_name} - {r.unit_number})</span>
                                  <strong style={{ color: '#d97706' }}>
                                    <span className="num-en">{parseFloat(r.value || 0).toLocaleString()}</span> {currency}
                                  </strong>
                                </div>
                              ))}
                            </div>
                          )}

                          <h4 style={{ margin: '14px 0 10px 0', fontSize: '14px', color: '#1e293b' }}>{t('sales.salesmen.cancellations')}:</h4>
                          {rePerformance.cancellations?.length === 0 ? (
                            <p style={{ color: '#94a3b8', fontSize: '13px' }}>{t('sales.salesmen.noCancellations')}</p>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#fef2f2', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #fee2e2' }}>
                                  <th style={{ padding: '8px' }}>{t('sales.salesmen.columns.contractNo')}</th>
                                  <th style={{ padding: '8px' }}>{t('sales.salesmen.columns.settlementType')}</th>
                                  <th style={{ padding: '8px' }}>{t('sales.salesmen.columns.totalPaid')}</th>
                                  <th style={{ padding: '8px' }}>{t('sales.salesmen.columns.deduction')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rePerformance.cancellations?.map(canc => (
                                  <tr key={canc.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '8px', fontWeight: 700 }} className="num-en">{canc.contract_number}</td>
                                    <td style={{ padding: '8px', color: '#dc2626' }}>{canc.settlement_type_label}</td>
                                    <td style={{ padding: '8px' }}>
                                      <span className="num-en">{canc.total_paid_amount?.toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '8px', fontWeight: 800, color: '#dc2626' }}>
                                      <span className="num-en">{canc.deduction_amount?.toLocaleString()}</span> {currency}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}

                      {/* Tab 4: Commissions */}
                      {activeTab === 'commissions' && (
                        <div>
                          {reCommissions.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noCommissions')}
                            </div>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.dealContract')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.rate')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.calculatedAmount')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.paid')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.status')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {reCommissions.map(comm => (
                                  <tr key={comm.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px' }}>
                                      <div style={{ fontWeight: 700 }}>{comm.deal_title || t('sales.salesmen.roles.agent')}</div>
                                      <div style={{ fontSize: '11px', color: '#64748b' }}>
                                        {t('sales.salesmen.columns.contractNo')}: <span className="num-en">{comm.contract_number || '—'}</span>
                                      </div>
                                    </td>
                                    <td style={{ padding: '10px' }} className="num-en">{comm.rate}%</td>
                                    <td style={{ padding: '10px', fontWeight: 800, color: '#0284c7' }}>
                                      <span className="num-en">{parseFloat(comm.calculated_amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px', fontWeight: 700, color: '#16a34a' }}>
                                      <span className="num-en">{parseFloat(comm.paid_amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px' }}>
                                      <span style={{
                                        padding: '4px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 800,
                                        background: comm.status === 'Clawback' ? '#fee2e2' : comm.status === 'Paid' ? '#dcfce7' : '#eff6ff',
                                        color: comm.status === 'Clawback' ? '#dc2626' : comm.status === 'Paid' ? '#15803d' : '#1d4ed8'
                                      }}>
                                        {comm.status === 'Clawback' ? t('sales.salesmen.clawback') : comm.status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {isRealEstate && !rePerformance && (
                    <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8' }}>
                      <AlertTriangle size={36} style={{ marginBottom: '10px', color: '#cbd5e1' }} />
                      <p style={{ margin: 0, fontWeight: 700, fontSize: '15px', color: '#64748b' }}>
                        {t('sales.salesmen.noPerfData', { period: selectedPeriod })}
                      </p>
                    </div>
                  )}

                  {/* GENERAL BUSINESS VERTICAL DRAWER CONTENT */}
                  {!isRealEstate && (
                    <div>
                      {/* Summary KPI Cards Grid */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '14px', marginBottom: '24px' }}>
                        <div style={{ background: '#ecfdf5', padding: '16px', borderRadius: '12px', border: '1px solid #a7f3d0' }}>
                          <span style={{ fontSize: '12px', color: '#047857', fontWeight: 700 }}>{t('sales.salesmen.tabs.targets')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#064e3b', marginTop: '6px' }}>
                            {genTarget ? (
                              <><span className="num-en">{parseFloat(genTarget.target_amount || 0).toLocaleString()}</span> {currency}</>
                            ) : '—'}
                          </div>
                          <span style={{ fontSize: '11px', color: '#059669', fontWeight: 600 }}>
                            {t('sales.salesmen.achievement')}: <span className="num-en">{genTarget?.progress_percentage || 0}%</span>
                          </span>
                        </div>

                        <div style={{ background: '#f0f9ff', padding: '16px', borderRadius: '12px', border: '1px solid #bae6fd' }}>
                          <span style={{ fontSize: '12px', color: '#0369a1', fontWeight: 700 }}>{t('sales.salesmen.totalClosedSales')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#0c4a6e', marginTop: '6px' }}>
                            <span className="num-en">{(activeSalesman.total_sales || 0).toLocaleString()}</span> {currency}
                          </div>
                          <span style={{ fontSize: '11px', color: '#0284c7', fontWeight: 600 }}>{t('sales.salesmen.invoicedTotal')}</span>
                        </div>

                        <div style={{ background: '#f5f3ff', padding: '16px', borderRadius: '12px', border: '1px solid #ddd6fe' }}>
                          <span style={{ fontSize: '12px', color: '#6d28d9', fontWeight: 700 }}>{t('sales.salesmen.calculatedCommissions')}</span>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: '#4c1d95', marginTop: '6px' }}>
                            <span className="num-en">
                              {genCommissions.reduce((sum, c) => sum + (parseFloat(c.calculated_amount) || 0), 0).toLocaleString()}
                            </span> {currency}
                          </div>
                          <span style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                            {t('sales.salesmen.transactionCount', { count: genCommissions.length })}
                          </span>
                        </div>
                      </div>

                      {/* Navigation Tabs */}
                      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', marginBottom: '18px', overflowX: 'auto' }}>
                        {[
                          { key: 'overview', label: t('sales.salesmen.tabs.targetOverview', 'التارجت والإنجاز') },
                          { key: 'deals', label: `${t('sales.salesmen.tabs.deals', isRTL ? 'الصفقات ومراحلها' : 'Deals Pipeline')} (${salesmanDeals.length})` },
                          { key: 'commissions', label: `${t('sales.salesmen.tabs.commissionsLedger', 'سجل العمولات')} (${genCommissions.length})` },
                          { key: 'settlements', label: `${t('sales.salesmen.tabs.monthlySettlements', 'التسويات الشهرية')} (${genSettlements.length})` }
                        ].map(tb => (
                          <button
                            key={tb.key}
                            onClick={() => setActiveTab(tb.key)}
                            style={{
                              padding: '10px 16px', border: 'none', background: 'transparent',
                              borderBottom: activeTab === tb.key ? '2.5px solid #10b981' : '2.5px solid transparent',
                              color: activeTab === tb.key ? '#059669' : '#64748b', fontWeight: 800,
                              cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap'
                            }}
                          >
                            {tb.label}
                          </button>
                        ))}
                      </div>

                      {/* Tab 1: Target Overview */}
                      {activeTab === 'overview' && (
                        <div>
                          {/* Quick Deals Pipeline Snapshot */}
                          <div style={{
                            background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px',
                            padding: '14px 16px', marginBottom: '18px', display: 'flex', justifyContent: 'space-between',
                            alignItems: 'center', flexWrap: 'wrap', gap: '10px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{
                                width: '36px', height: '36px', borderRadius: '10px',
                                background: '#10b981', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center'
                              }}>
                                <Handshake size={18} />
                              </div>
                              <div>
                                <div style={{ fontWeight: 800, fontSize: '13px', color: '#166534' }}>
                                  {isRTL ? 'الصفقات ومراحل المتابعة (Pipeline)' : 'Assigned Deals Pipeline'}
                                </div>
                                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                                  <span>{salesmanDeals.filter(d => !['won', 'lost', 'cancelled', 'closed', 'closed won', 'closed lost'].includes((d.pipeline_stage || '').toLowerCase())).length} {isRTL ? 'صفقة نشطة قيد المتابعة' : 'active deals'}</span>
                                  <span> • </span>
                                  <span>{isRTL ? 'إجمالي قيمة البايبلاين:' : 'Total Value:'} </span>
                                  <strong style={{ color: '#059669' }} className="num-en">{salesmanDeals.reduce((sum, d) => sum + (parseFloat(d.value) || 0), 0).toLocaleString()}</strong> {currency}
                                  {salesmanDeals.some(d => d.is_stagnant || d.is_overdue) && (
                                    <span style={{ color: '#dc2626', fontWeight: 800 }}>
                                      {' • '}
                                      {salesmanDeals.filter(d => d.is_stagnant || d.is_overdue).length} {isRTL ? 'تحتاج تدخل (SLA/ركود)' : 'need attention'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTab('deals')}
                              style={{
                                padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 800,
                                background: '#059669', color: 'white', border: 'none', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '5px'
                              }}
                            >
                              <Eye size={13} />
                              <span>{isRTL ? 'عرض الصفقات ومراحلها' : 'View Deals & Stages'} ({salesmanDeals.length})</span>
                            </button>
                          </div>

                          {genTarget ? (
                            <div style={{ background: '#f8fafc', padding: '18px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                                <span style={{ fontWeight: 700, color: '#1e293b' }}>{t('sales.salesmen.targetQuotaLabel')}</span>
                                <strong style={{ color: '#10b981', fontSize: '16px' }}>
                                  <span className="num-en">{parseFloat(genTarget.target_amount || 0).toLocaleString()}</span> {currency}
                                </strong>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                                <span style={{ fontWeight: 700, color: '#1e293b' }}>{t('sales.salesmen.actualCollectedLabel')}</span>
                                <strong style={{ color: '#0ea5e9', fontSize: '16px' }}>
                                  <span className="num-en">{parseFloat(genTarget.achieved_amount || 0).toLocaleString()}</span> {currency}
                                </strong>
                              </div>
                              <div style={{ background: '#e2e8f0', height: '8px', borderRadius: '4px', overflow: 'hidden', margin: '14px 0' }}>
                                <div style={{
                                  width: `${Math.min(parseFloat(genTarget.progress_percentage || 0), 100)}%`,
                                  background: '#10b981', height: '100%'
                                }} />
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b' }}>
                                <span>{t('sales.salesmen.achievementRateLabel')} <span className="num-en">{genTarget.progress_percentage || 0}%</span></span>
                                <span>{t('sales.salesmen.targetPeriodLabel')} <span className="num-en">{genTarget.period}</span></span>
                              </div>
                            </div>
                          ) : (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noTargetPeriod', { period: selectedPeriod })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Tab: Deals Pipeline */}
                      {activeTab === 'deals' && renderDealsSection()}

                      {/* Tab 2: General Commissions */}
                      {activeTab === 'commissions' && (
                        <div>
                          {genCommissions.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noCommissions')}
                            </div>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.invoiceOrder')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.baseAmount')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.rate')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.calculatedAmount')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.status')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {genCommissions.map(comm => (
                                  <tr key={comm.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px', fontWeight: 700 }} className="num-en">
                                      {comm.invoice_number || comm.order_number || '—'}
                                    </td>
                                    <td style={{ padding: '10px' }}>
                                      <span className="num-en">{parseFloat(comm.base_amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px' }} className="num-en">{comm.applied_rate}%</td>
                                    <td style={{ padding: '10px', fontWeight: 800, color: '#10b981' }}>
                                      <span className="num-en">{parseFloat(comm.calculated_amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px' }}>
                                      <span style={{
                                        padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 700,
                                        background: comm.status === 'settled' ? '#dcfce7' : '#eff6ff',
                                        color: comm.status === 'settled' ? '#15803d' : '#1d4ed8'
                                      }}>
                                        {comm.status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}

                      {/* Tab 3: Monthly Settlements */}
                      {activeTab === 'settlements' && (
                        <div>
                          {genSettlements.length === 0 ? (
                            <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                              {t('sales.salesmen.noSettlements')}
                            </div>
                          ) : (
                            <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', textAlign: isRTL ? 'right' : 'left', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.period')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.grossCommission')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.bonus')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.netDue')}</th>
                                  <th style={{ padding: '10px' }}>{t('sales.salesmen.columns.payoutStatus')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {genSettlements.map(sett => (
                                  <tr key={sett.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px', fontWeight: 700 }} className="num-en">{sett.period}</td>
                                    <td style={{ padding: '10px' }}>
                                      <span className="num-en">{parseFloat(sett.gross_commission || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px', color: '#0ea5e9' }}>
                                      <span className="num-en">{parseFloat(sett.bonus_amount || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px', fontWeight: 800, color: '#10b981' }}>
                                      <span className="num-en">{parseFloat(sett.total_settlement || 0).toLocaleString()}</span> {currency}
                                    </td>
                                    <td style={{ padding: '10px' }}>
                                      <span style={{
                                        padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 700,
                                        background: sett.payout_status === 'paid' ? '#dcfce7' : '#fef3c7',
                                        color: sett.payout_status === 'paid' ? '#15803d' : '#b45309'
                                      }}>
                                        {sett.payout_status || sett.status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}

      {/* ── DRAWER: MANAGE TEAM MEMBERS ── */}
      {showMembersDrawer && activeTeam && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(6px)',
          zIndex: 1200, display: 'flex', justifyContent: isRTL ? 'flex-start' : 'flex-end'
        }}>
          <div style={{
            width: '100%', maxWidth: '640px', height: '100%', background: 'white',
            boxShadow: isRTL ? '8px 0 30px rgba(0,0,0,0.15)' : '-8px 0 30px rgba(0,0,0,0.15)',
            display: 'flex', flexDirection: 'column', overflowY: 'auto'
          }}>
            {/* Header */}
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
                  {activeTeam.name} — {t('sales.teams.manageMembers')}
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                  {activeTeam.department_name} {activeTeam.branch_name ? `• ${activeTeam.branch_name}` : ''}
                </p>
              </div>
              <button onClick={() => setShowMembersDrawer(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '24px' }}>
              {/* Add Existing Employee Section */}
              {canManageTeams && (
                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '16px', marginBottom: '24px' }}>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', fontWeight: 800, color: '#0369a1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <UserPlus size={16} /> {t('sales.teams.addMember')}
                  </h4>
                  <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: '#0c4a6e' }}>
                    {t('sales.teams.existingEmployeeOnly') || 'Only existing company employees can be added to teams.'}
                  </p>
                  <form onSubmit={handleAddMember} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div>
                      <select
                        value={newMemberUserId}
                        onChange={(e) => setNewMemberUserId(e.target.value)}
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', fontWeight: 600, background: 'white' }}
                        required
                      >
                        <option value="">{t('sales.teams.selectEmployee')}</option>
                        {availableEmployeesToAdd.map(emp => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} ({emp.role} {emp.department_name ? `— ${emp.department_name}` : ''})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                          {t('sales.teams.dailyQuota')}
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={newMemberQuota}
                          onChange={(e) => setNewMemberQuota(e.target.value)}
                          style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div style={{ paddingTop: '16px' }}>
                        <button
                          type="submit"
                          disabled={addingMember}
                          style={{
                            padding: '9px 18px', background: '#0284c7', color: 'white',
                            border: 'none', borderRadius: '8px', fontWeight: 800, fontSize: '13px', cursor: 'pointer'
                          }}
                        >
                          {addingMember ? '...' : (isRTL ? 'إضافة للفريق' : 'Add to Team')}
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              )}

              {/* Members List */}
              <h4 style={{ margin: '0 0 14px 0', fontSize: '15px', fontWeight: 800, color: '#1e293b' }}>
                {isRTL ? 'أعضاء الفريق الحاليين' : 'Current Team Members'} ({activeTeam.members?.length || 0})
              </h4>

              {teamMembersLoading ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>{t('sales.salesmen.loading')}</div>
              ) : (!activeTeam.members || activeTeam.members.length === 0) ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '12px' }}>
                  {isRTL ? 'لا يوجد أعضاء في هذا الفريق بعد.' : 'No members assigned to this team yet.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {activeTeam.members.map((m) => (
                    <div
                      key={m.user_id}
                      style={{
                        padding: '14px', borderRadius: '12px', border: '1px solid #e2e8f0',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        background: m.receiving_leads ? 'white' : '#f8fafc'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 800, color: '#1e293b', fontSize: '14px' }}>{m.name}</span>
                          <span style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '4px', background: '#f1f5f9', color: '#475569' }}>
                            {m.job_title_name || m.role}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
                          {m.email} {m.phone ? `• ${m.phone}` : ''}
                        </div>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '6px', fontSize: '12px' }}>
                          <span style={{ color: '#0284c7', fontWeight: 700 }}>
                            {m.active_deals_count || 0} {isRTL ? 'صفقات نشطة' : 'active deals'}
                          </span>
                          <span style={{ color: '#64748b' }}>
                            {isRTL ? `حصة: ${m.daily_lead_quota} ليد/يوم` : `Quota: ${m.daily_lead_quota}/day`}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          onClick={() => handleToggleMemberStatus(m)}
                          style={{
                            padding: '6px 10px', borderRadius: '8px', border: 'none',
                            fontSize: '11px', fontWeight: 800, cursor: 'pointer',
                            background: m.receiving_leads ? '#dcfce7' : '#f1f5f9',
                            color: m.receiving_leads ? '#15803d' : '#64748b'
                          }}
                          title={m.receiving_leads ? t('sales.teams.receivingLeads') : t('sales.teams.onLeave')}
                        >
                          {m.receiving_leads ? <UserCheck size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} /> : <UserX size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />}
                          {m.receiving_leads ? (isRTL ? 'نشط' : 'Active') : (isRTL ? 'إجازة' : 'Paused')}
                        </button>

                        {canManageTeams && (
                          <button
                            onClick={() => handleRemoveMember(m)}
                            style={{
                              padding: '6px 10px', borderRadius: '8px', border: 'none',
                              fontSize: '11px', fontWeight: 800, cursor: 'pointer',
                              background: '#fee2e2', color: '#dc2626'
                            }}
                            title={t('sales.teams.removeMember')}
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: CREATE / EDIT SALES TEAM ── */}
      <Modal isOpen={showTeamModal} onClose={() => setShowTeamModal(false)} variant="form" title={editingTeamId ? t('sales.teams.editTeam') : t('sales.teams.createTeam')} footer={<div className="procurement-editor-footer">
                <button
                  type="button"
                  onClick={() => setShowTeamModal(false)}
                  style={{ padding: '10px 18px', background: '#f1f5f9', border: 'none', borderRadius: '10px', color: '#475569', fontWeight: 700, cursor: 'pointer' }}
                >
                  {t('sales.salesmen.form.cancel') || 'Cancel'}
                </button>
                <button
                  type="submit" form="sales-team-editor"
                  disabled={savingTeam}
                  style={{
                    padding: '10px 22px',
                    background: isRealEstate
                      ? 'linear-gradient(135deg, #0284c7, #0369a1)'
                      : 'linear-gradient(135deg, #10b981, #059669)',
                    color: 'white', border: 'none', borderRadius: '10px', fontWeight: 800,
                    cursor: savingTeam ? 'not-allowed' : 'pointer'
                  }}
                >
                  {savingTeam ? '...' : editingTeamId ? (isRTL ? 'تحديث الفريق' : 'Update Team') : (isRTL ? 'حفظ الفريق' : 'Save Team')}
                </button>
              </div>}>
<form id="sales-team-editor" className="procurement-editor contact-team-editor" onSubmit={handleTeamSubmit}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                  {isRTL ? 'اسم الفريق *' : 'Team Name *'}
                </label>
                <input
                  type="text"
                  placeholder={isRTL ? 'مثال: فريق مبيعات التجمع والقاهرة الجديدة' : 'e.g. Luxury Sales Team'}
                  value={teamForm.name}
                  onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                  style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                  {isRTL ? 'وصف الفريق' : 'Description'}
                </label>
                <textarea
                  rows="2"
                  placeholder={isRTL ? 'تخصص الفريق أو نطاق عمله...' : 'Team focus or scope...'}
                  value={teamForm.description}
                  onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
                  style={{ width: '100%', padding: '8px 14px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {isRTL ? 'القسم الإداري *' : 'Department *'}
                  </label>
                  <select
                    value={teamForm.department_id}
                    onChange={(e) => setTeamForm({ ...teamForm, department_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                    required
                  >
                    <option value="">{isRTL ? '-- اختر القسم --' : '-- Select Department --'}</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {isRTL ? 'الفرع' : 'Branch'}
                  </label>
                  <select
                    value={teamForm.branch_id}
                    onChange={(e) => setTeamForm({ ...teamForm, branch_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                  >
                    <option value="">{isRTL ? '-- كافة الفروع / غير محدد --' : '-- All Branches / Unspecified --'}</option>
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {t('sales.teams.supervisingManager')}
                  </label>
                  <select
                    value={teamForm.manager_id}
                    onChange={(e) => setTeamForm({ ...teamForm, manager_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                  >
                    <option value="">{isRTL ? '-- غير محدد --' : '-- Unassigned --'}</option>
                    {eligibleEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.role})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {t('sales.teams.teamLeader')}
                  </label>
                  <select
                    value={teamForm.leader_id}
                    onChange={(e) => setTeamForm({ ...teamForm, leader_id: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                  >
                    <option value="">{isRTL ? '-- غير محدد --' : '-- Unassigned --'}</option>
                    {eligibleEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.role})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {t('sales.teams.distMethod')}
                  </label>
                  <select
                    value={teamForm.distribution_method}
                    onChange={(e) => setTeamForm({ ...teamForm, distribution_method: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', fontWeight: 600, outline: 'none', background: '#f8fafc', boxSizing: 'border-box' }}
                  >
                    <option value="least_loaded">{t('sales.teams.leastLoaded')}</option>
                    <option value="round_robin">{t('sales.teams.roundRobin')}</option>
                    <option value="manual">{t('sales.teams.manual')}</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                    {t('sales.teams.maxLeadsPerRep')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={teamForm.max_active_leads_per_rep}
                    onChange={(e) => setTeamForm({ ...teamForm, max_active_leads_per_rep: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ marginTop: '16px', padding: '12px', border: '1.5px dashed #cbd5e1', borderRadius: '12px', background: '#f8fafc' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  {isRTL ? 'قواعد استقبال Property Finder (اختياري)' : 'Property Finder routing rules (optional)'}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '10px' }}>
                  {isRTL
                    ? 'الليد اللي يطابق قاعدة يروح للفرق اللي قواعدها تطابقه. من غير قاعدة مطابقة يتوزع بالتساوي بين كل الفرق. السعر هو سعر الوحدة المعلن عنها.'
                    : 'A lead matching a rule goes to the teams whose rules match it. With no match it is split evenly across all teams. Price is the advertised unit price.'}
                </div>
                {pfRules.map((rule, idx) => {
                  const setRule = (patch) => setPfRules(pfRules.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
                  const inp = { width: '100%', padding: '8px 10px', border: '1.5px solid #e2e8f0', borderRadius: '8px', fontSize: '12px', boxSizing: 'border-box', background: '#fff' };
                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '10px', paddingBottom: '10px', borderBottom: '1px solid #e2e8f0' }}>
                      <input style={inp} placeholder={isRTL ? 'نوع العقار (مثال: Apartment)' : 'Property type (e.g. Apartment)'} value={rule.property_type || ''} onChange={(e) => setRule({ property_type: e.target.value })} />
                      <select style={inp} value={rule.transaction_type || ''} onChange={(e) => setRule({ transaction_type: e.target.value })}>
                        <option value="">{isRTL ? 'بيع/إيجار: أي' : 'Sale/Rent: any'}</option>
                        <option value="sale">{isRTL ? 'بيع' : 'Sale'}</option>
                        <option value="rent">{isRTL ? 'إيجار' : 'Rent'}</option>
                      </select>
                      <select style={inp} value={rule.branch_id || ''} onChange={(e) => setRule({ branch_id: e.target.value })}>
                        <option value="">{isRTL ? 'الفرع: أي' : 'Branch: any'}</option>
                        {branches.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
                      </select>
                      <input style={inp} type="number" min="0" placeholder={isRTL ? 'السعر من' : 'Price from'} value={rule.price_min ?? ''} onChange={(e) => setRule({ price_min: e.target.value })} />
                      <input style={inp} type="number" min="0" placeholder={isRTL ? 'السعر إلى' : 'Price to'} value={rule.price_max ?? ''} onChange={(e) => setRule({ price_max: e.target.value })} />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input style={inp} placeholder={isRTL ? 'المنطقة' : 'Area'} value={rule.area_text || ''} onChange={(e) => setRule({ area_text: e.target.value })} />
                        <button type="button" onClick={() => setPfRules(pfRules.filter((_, i) => i !== idx))} style={{ border: 'none', background: '#fee2e2', color: '#b91c1c', borderRadius: '8px', padding: '0 10px', cursor: 'pointer', fontWeight: 800 }}>×</button>
                      </div>
                    </div>
                  );
                })}
                <button type="button" onClick={() => setPfRules([...pfRules, {}])} style={{ border: '1.5px solid #cbd5e1', background: '#fff', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                  {isRTL ? '+ إضافة قاعدة' : '+ Add rule'}
                </button>
              </div>

            </form>
</Modal>
    </div>
  );
};

export default Salesmen;
