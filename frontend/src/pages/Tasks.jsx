import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import api from '../services/api';
import toast from 'react-hot-toast';
import { 
  Plus, CheckSquare, Calendar, Flag, User, Clock, 
  AlertTriangle, CheckCircle2, Circle, PlayCircle,
  ChevronDown, ChevronUp, Filter, LayoutGrid, List,
  Building, Briefcase, Tag, Trash2, Edit3, X, Users, Paperclip, FileText, Eye
} from 'lucide-react';
import Modal from '../components/Common/Modal';
import ActivityTimeline from '../components/Common/ActivityTimeline';

const PRIORITY_CONFIG = {
  urgent: { bg: '#fef2f2', color: '#dc2626', border: '#fecaca', key: 'urgent', icon: '🔴' },
  high:   { bg: '#fff7ed', color: '#ea580c', border: '#fed7aa', key: 'high',   icon: '🟠' },
  medium: { bg: '#fefce8', color: '#ca8a04', border: '#fde68a', key: 'medium', icon: '🟡' },
  low:    { bg: '#f0fdf4', color: '#16a34a', border: '#bbf7d0', key: 'low',    icon: '🟢' },
};

const getDueDateStatus = (due_date, t) => {
  if (!due_date) return null;
  const today = new Date();
  const due = new Date(due_date);
  const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { label: t('tasks.dueOverdue', { days: Math.abs(diffDays) }), color: '#dc2626', bg: '#fef2f2' };
  if (diffDays === 0) return { label: t('tasks.dueToday'), color: '#ea580c', bg: '#fff7ed' };
  if (diffDays <= 3) return { label: t('tasks.dueLeft', { days: diffDays }), color: '#ca8a04', bg: '#fefce8' };
  return { label: t('tasks.dueDays', { days: diffDays }), color: '#64748b', bg: '#f1f5f9' };
};

const TaskCard = ({ task, onView, onEdit, onDelete, onStatusChange, taskStatuses, onCreateDeal, getParentLabel }) => {
  const { t } = useLanguage();
  const priority = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.medium;
  const status = taskStatuses.find(s => s.id === task.status_id) || { name: 'Todo', color: '#64748b' };
  const dueStat = getDueDateStatus(task.due_date, t);
  const parentLabel = getParentLabel ? getParentLabel(task.parent_type, task.parent_id) : task.parent_type;

  return (
    <div style={{
      background: 'white', border: `1px solid #e2e8f0`, borderRadius: '12px',
      padding: '16px', marginBottom: '10px', cursor: 'pointer',
      borderLeft: `3px solid ${priority.color}`,
      transition: 'all 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
    }}
    onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.1)'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
    onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)'; e.currentTarget.style.transform = 'none'; }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
        <div style={{ flex: 1 }}>
          <span style={{ fontSize: '11px', fontWeight: 800, color: priority.color, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {priority.icon} {t(`tasks.priorities.${priority.key}`) || priority.key}
          </span>
          <h4 style={{ margin: '4px 0 0', fontSize: '14px', fontWeight: 700, color: '#1e293b', lineHeight: 1.3 }}>{task.title}</h4>
        </div>
        <div style={{ display: 'flex', gap: '4px', marginLeft: '8px' }}>
          {task.can_make_deal && (
            <button onClick={(e) => { e.stopPropagation(); onCreateDeal(task); }} 
              style={{ padding: '4px', background: '#dbeafe', color: '#1e40af', border: 'none', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', fontSize: '11px', fontWeight: 700 }} title="Convert to Deal">
              <Briefcase size={13} style={{ marginRight: '4px' }}/> {t('tasks.btnDeal')}
            </button>
          )}
          <button onClick={(e) => { e.stopPropagation(); onView(task); }} title="View"
            style={{ padding: '4px', background: 'transparent', color: '#94a3b8', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
            <Eye size={13}/>
          </button>
          {task.can_edit && (
            <button onClick={(e) => { e.stopPropagation(); onEdit(task); }} 
              style={{ padding: '4px', background: 'transparent', color: '#94a3b8', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
              <Edit3 size={13}/>
            </button>
          )}
          {task.can_delete && (
            <button onClick={(e) => { e.stopPropagation(); onDelete(task.id); }}
              style={{ padding: '4px', background: 'transparent', color: '#94a3b8', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
              <Trash2 size={13}/>
            </button>
          )}
        </div>
      </div>
      {task.description && (
        <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 10px', lineHeight: 1.5, 
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {task.description}
        </p>
      )}

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {task.in_charge_name && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#f1f5f9', padding: '3px 8px', borderRadius: '20px' }}>
              <User size={11} color="#64748b"/>
              <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>{task.in_charge_name}</span>
            </div>
          )}
          {(task.links || []).slice(0, 2).map(l => (
            <div key={`${l.type}-${l.id}`} style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#eff6ff', padding: '3px 8px', borderRadius: '20px' }}>
              {l.type === 'unit' ? <Building size={11} color="#2563eb"/> : <Briefcase size={11} color="#2563eb"/>}
              <span style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb' }}>{getParentLabel ? getParentLabel(l.type, l.id) : l.type}</span>
            </div>
          ))}
          {(task.links || []).length > 2 && (<span style={{ fontSize: '11px', fontWeight: 700, color: '#2563eb' }}>+{task.links.length - 2}</span>)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {dueStat && (
            <span className="num-en" style={{ fontSize: '10px', fontWeight: 800, color: dueStat.color, background: dueStat.bg, padding: '2px 8px', borderRadius: '20px' }}>
              <Calendar size={9} style={{ display: 'inline', marginRight: '3px' }}/>{dueStat.label}
            </span>
          )}
          <select
            value={task.status_id || ''}
            onChange={(e) => { e.stopPropagation(); onStatusChange(task.id, parseInt(e.target.value)); }}
            onClick={(e) => e.stopPropagation()}
            disabled={!task.can_edit}
            style={{ opacity: task.can_edit ? 1 : 0.7, fontSize: '10px', fontWeight: 800, color: 'white', background: status.color, border: 'none', borderRadius: '6px', padding: '3px 6px', cursor: task.can_edit ? 'pointer' : 'not-allowed' }}
          >
            <option value="" disabled>{t('tasks.optSelectStatus')}</option>
            {taskStatuses.map(ts => (
              <option key={ts.id} value={ts.id}>{ts.name}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
};

const Tasks = () => {
  const { t, isRTL } = useLanguage();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const activityTypeParam = searchParams.get('type') || '';
  const { customers, deals, users, taskStatuses, fetchCustomers, fetchDeals, fetchUsers, fetchTaskStatuses } = useData();
  const [tasks, setTasks] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [viewMode, setViewMode] = useState('kanban'); // 'kanban' | 'list'
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterAssignee, setFilterAssignee] = useState('all');

  const [formData, setFormData] = useState({
    title: '', description: '', priority: 'medium', status_id: '',
    due_date: '', assigned_to: '', director_id: '', follower_ids: [],
    parent_type: '', parent_id: '', links: []
  });
  const [pendingFiles, setPendingFiles] = useState([]);
  const [existingFiles, setExistingFiles] = useState([]);
  const [linkPick, setLinkPick] = useState({ type: '', id: '' });
  const [saving, setSaving] = useState(false);
  const [viewingTask, setViewingTask] = useState(null);

  const taskIdParam = searchParams.get('task_id');
  useEffect(() => {
    if (!taskIdParam) return;
    const found = tasks.find(x => String(x.id) === String(taskIdParam));
    if (found) { setViewingTask(found); return; }
    api.get(`/tasks/${taskIdParam}`).then(r => { if (r.data?.data) setViewingTask(r.data.data); }).catch(() => {});
  }, [taskIdParam, tasks.length]);

  const fetchTasks = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const res = await api.get('/tasks');
      setTasks(res.data?.data || []);
    } catch (err) {
      toast.error(t('tasks.toastLoadError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
    if (customers.length === 0) fetchCustomers(false);
    if (deals.length === 0) fetchDeals(false);
    if (users.length === 0) fetchUsers(false);
    if (taskStatuses.length === 0) fetchTaskStatuses(false);
    api.get('/re-units').then(r => setUnits(r.data?.data || [])).catch(() => {});
  }, []);

  const getParentLabel = (type, id) => {
    if (!type || !id) return null;
    if (type === 'customer') {
      const c = (customers || []).find(x => String(x.id) === String(id));
      return c ? `Client: ${c.name}` : `Customer #${id}`;
    }
    if (type === 'deal') {
      const d = (deals || []).find(x => String(x.id) === String(id));
      return d ? `Deal: ${d.title}` : `Deal #${id}`;
    }
    if (type === 'unit') {
      const u = (units || []).find(x => String(x.id) === String(id));
      return u ? `${u.project_name || ''} Unit ${u.unit_number}` : `Unit #${String(id).slice(0, 6)}`;
    }
    return `${type} #${id}`;
  };

  const handleOpenModal = (task = null) => {
    if (task) {
      setEditingTask(task);
      setFormData({
        title: task.title || '', description: task.description || '',
        priority: task.priority || 'medium', status_id: task.status_id || '',
        due_date: task.due_date ? new Date(task.due_date).toISOString().split('T')[0] : '',
        assigned_to: task.assigned_to || '', director_id: task.director_id || '',
        follower_ids: task.followers ? task.followers.map(f => f.user_id) : [],
        parent_type: task.parent_type || '', parent_id: task.parent_id || '',
        links: (task.links && task.links.length) ? task.links : ((task.parent_type && task.parent_id) ? [{ type: task.parent_type, id: String(task.parent_id) }] : [])
      });
      setPendingFiles([]); setExistingFiles([]); setLinkPick({ type: '', id: '' });
      api.get(`/files/task/${task.id}`).then(r => setExistingFiles(r.data?.data || [])).catch(() => {});
    } else {
      setEditingTask(null);
      const defaultStatus = taskStatuses.find(s => s.order_index === 0) || taskStatuses[0];
      setFormData({ title: '', description: '', priority: 'medium', status_id: defaultStatus ? defaultStatus.id : '', due_date: '', assigned_to: '', director_id: '', follower_ids: [], parent_type: '', parent_id: '', links: [] });
      setPendingFiles([]); setExistingFiles([]); setLinkPick({ type: '', id: '' });
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) return toast.error(t('tasks.toastTitleReq'));
    if (saving) return;
    setSaving(true);
    try {
      const cleanData = {
        ...formData,
        assigned_to: formData.assigned_to || null,
        director_id: formData.director_id || null,
        parent_id: formData.links[0]?.id || null,
        parent_type: formData.links[0]?.type || null,
        links: formData.links,
        due_date: formData.due_date || null,
      };
      let taskId = editingTask?.id;
      if (editingTask) {
        await api.put(`/tasks/${editingTask.id}`, cleanData);
      } else {
        const created = await api.post('/tasks', cleanData);
        taskId = created.data?.data?.id;
      }
      if (taskId && pendingFiles.length) {
        try {
          const fd = new FormData();
          fd.append('linked_type', 'task');
          fd.append('linked_id', String(taskId));
          pendingFiles.forEach(f => fd.append('files', f));
          await api.post('/files/upload-multiple', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        } catch (upErr) {
          toast.error(upErr.response?.data?.message || 'Task saved, but attachments failed to upload');
          fetchTasks(false);
          setSaving(false);
          return;
        }
      }
      toast.success(t('tasks.toastSaved'));
      fetchTasks(false);
      setIsModalOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.message || t('tasks.toastLoadError'));
    } finally {
      setSaving(false);
    }
  };

  const addLink = () => {
    if (!linkPick.type || !linkPick.id) return;
    if (formData.links.some(l => l.type === linkPick.type && String(l.id) === String(linkPick.id))) return;
    setFormData({ ...formData, links: [...formData.links, { type: linkPick.type, id: String(linkPick.id) }] });
    setLinkPick({ type: linkPick.type, id: '' });
  };
  const removeLink = (i) => setFormData({ ...formData, links: formData.links.filter((_, x) => x !== i) });
  const onPickFiles = (e) => {
    const files = Array.from(e.target.files || []);
    const ok = []; 
    files.forEach(f => { if (f.size > 5 * 1024 * 1024) toast.error(`${f.name}: > 5MB`); else ok.push(f); });
    setPendingFiles(prev => [...prev, ...ok].slice(0, 20));
    e.target.value = '';
  };
  const removeExistingFile = async (id) => {
    if (!window.confirm(t('tasks.confirmDelete'))) return;
    try { await api.delete(`/files/${id}`); setExistingFiles(prev => prev.filter(f => f.id !== id)); }
    catch (err) { toast.error(err.response?.data?.message || t('tasks.toastLoadError')); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm(t('tasks.confirmDelete'))) return;
    await api.delete(`/tasks/${id}`);
    fetchTasks(false);
    toast.success(t('tasks.toastDeleted'));
  };

  const handleStatusChange = async (id, newStatusId) => {
    try {
      await api.put(`/tasks/${id}`, { status_id: newStatusId });
      setTasks(prev => prev.map(tTask => tTask.id === id ? { ...tTask, status_id: newStatusId } : tTask));
    } catch (err) {
      toast.error(t('tasks.toastLoadError'));
    }
  };

  const handleCreateDealFromTask = (task) => {
    localStorage.setItem('convert_task_to_deal', JSON.stringify(task));
    window.location.href = '/deals';
  };

  const filteredTasks = useMemo(() => tasks.filter(tTask => {
    if (activityTypeParam) {
      const matchType = (tTask.title || '').toLowerCase().includes(activityTypeParam.replace('_', ' ')) ||
                        (tTask.description || '').toLowerCase().includes(activityTypeParam.replace('_', ' ')) ||
                        (tTask.parent_type || '').toLowerCase() === activityTypeParam.toLowerCase();
      if (!matchType) return false;
    }
    if (filterStatus !== 'all' && String(tTask.status_id) !== filterStatus) return false;
    if (filterPriority !== 'all' && tTask.priority !== filterPriority) return false;
    if (filterAssignee !== 'all' && String(tTask.assigned_to) !== filterAssignee) return false;
    return true;
  }), [tasks, activityTypeParam, filterStatus, filterPriority, filterAssignee]);

  const stats = useMemo(() => {
    const finalStatuses = taskStatuses.filter(ts => ts.is_final).map(ts => ts.id);
    const firstStatus = taskStatuses.find(ts => ts.order_index === 0)?.id;
    return {
      total: tasks.length,
      todo: tasks.filter(tTask => tTask.status_id === firstStatus).length,
      done: tasks.filter(tTask => finalStatuses.includes(tTask.status_id)).length,
      overdue: tasks.filter(tTask => tTask.due_date && new Date(tTask.due_date) < new Date() && !finalStatuses.includes(tTask.status_id)).length,
    }
  }, [tasks, taskStatuses]);

  return (
    <div style={{ padding: '32px', maxWidth: '1600px', margin: '0 auto' }} dir={isRTL ? 'rtl' : 'ltr'}>
      <style>{`
        .task-form-group { margin-bottom: 16px; }
        .task-form-group label { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 600; color: #475569; }
        .task-form-group input, .task-form-group select, .task-form-group textarea { 
          width: 100%; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 8px; 
          font-size: 14px; background: #fff; outline: none; transition: border-color 0.2s; 
        }
        .task-form-group input:focus, .task-form-group select:focus, .task-form-group textarea:focus { border-color: var(--primary); }
        .kanban-col { background: #f8fafc; border-radius: 16px; padding: 16px; min-height: 300px; flex: 1; min-width: 220px; }
        .kanban-col-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 2px solid #e2e8f0; }
      `}</style>

      {/* Hero Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '32px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', boxShadow: '0 8px 20px rgba(102, 126, 234, 0.3)' }}>
              <CheckSquare size={24}/>
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 900, color: '#1e293b', letterSpacing: '-0.02em' }}>{t('tasks.title')}</h1>
              <p style={{ margin: 0, color: '#94a3b8', fontSize: '14px', fontWeight: 600 }}>{t('tasks.subtitle')}</p>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          {/* View Toggle */}
          <div style={{ display: 'flex', background: '#f1f5f9', padding: '4px', borderRadius: '10px' }}>
            <button onClick={() => setViewMode('kanban')} style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '13px', background: viewMode === 'kanban' ? 'white' : 'transparent', color: viewMode === 'kanban' ? 'var(--primary)' : '#64748b', boxShadow: viewMode === 'kanban' ? '0 1px 4px rgba(0,0,0,0.1)' : 'none', display: 'flex', alignItems: 'center', gap: '6px', transition: '0.2s' }}>
              <LayoutGrid size={15}/> {t('tasks.viewKanban')}
            </button>
            <button onClick={() => setViewMode('list')} style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '13px', background: viewMode === 'list' ? 'white' : 'transparent', color: viewMode === 'list' ? 'var(--primary)' : '#64748b', boxShadow: viewMode === 'list' ? '0 1px 4px rgba(0,0,0,0.1)' : 'none', display: 'flex', alignItems: 'center', gap: '6px', transition: '0.2s' }}>
              <List size={15}/> {t('tasks.viewList')}
            </button>
          </div>
          <button onClick={() => handleOpenModal()} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', color: 'white', padding: '10px 20px', borderRadius: '12px', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '14px', boxShadow: '0 4px 12px rgba(102, 126, 234, 0.3)' }}>
            <Plus size={18} strokeWidth={3}/> {t('tasks.btnCreate')}
          </button>
        </div>
      </div>

      {/* Stats Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '16px', marginBottom: '28px' }}>
        {[
          { label: t('tasks.filterAll'), value: stats.total, color: '#6366f1', bg: '#eef2ff' },
          { label: t('tasks.statuses.todo'), value: stats.todo, color: '#64748b', bg: '#f1f5f9' },
          { label: t('tasks.statuses.done'), value: stats.done, color: '#10b981', bg: '#d1fae5' },
          { label: t('tasks.dueOverdue', { days: '' }).replace(/[0-9]/g, '').trim(), value: stats.overdue, color: '#dc2626', bg: '#fef2f2' },
        ].map((stat) => (
          <div key={stat.label} style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#94a3b8', marginBottom: '4px' }}>{stat.label}</div>
              <div className="num-en" style={{ fontSize: '28px', fontWeight: 900, color: stat.color }}>{stat.value}</div>
            </div>
            <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: stat.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontSize: '20px', color: stat.color, fontWeight: 900 }}>{stat.value > 0 ? '●' : '○'}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '12px 16px', marginBottom: '24px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <Filter size={16} color="#94a3b8"/>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, color: '#475569', background: '#f8fafc' }}>
          <option value="all">{t('tasks.filterStatus')}: {t('tasks.filterAll')}</option>
          {taskStatuses.map(ts => <option key={ts.id} value={ts.id}>{ts.name}</option>)}
        </select>
        <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, color: '#475569', background: '#f8fafc' }}>
          <option value="all">{t('tasks.filterPriority')}: {t('tasks.filterAll')}</option>
          {Object.entries(PRIORITY_CONFIG).map(([k, v]) => <option key={k} value={k}>{v.icon} {t(`tasks.priorities.${k}`)}</option>)}
        </select>
        <select value={filterAssignee} onChange={e => setFilterAssignee(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px', fontWeight: 600, color: '#475569', background: '#f8fafc', minWidth: '160px' }}>
          <option value="all">{t('tasks.colAssigned')}: {t('tasks.filterAll')}</option>
          {(users || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        {(filterStatus !== 'all' || filterPriority !== 'all' || filterAssignee !== 'all') && (
          <button onClick={() => { setFilterStatus('all'); setFilterPriority('all'); setFilterAssignee('all'); }} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <X size={12}/> Clear
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '80px', color: '#94a3b8' }}>
          <CheckSquare size={40} opacity={0.2} style={{ marginBottom: '12px' }}/>
          <p style={{ fontWeight: 600 }}>...</p>
        </div>
      ) : viewMode === 'kanban' ? (
        /* KANBAN VIEW */
        <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', overflowX: 'auto', paddingBottom: '16px' }}>
          {taskStatuses.map(statusCfg => {
            const colTasks = filteredTasks.filter(tTask => (taskStatuses.some(x => x.id === tTask.status_id) ? tTask.status_id === statusCfg.id : statusCfg.id === taskStatuses[0]?.id));
            return (
              <div key={statusCfg.id} className="kanban-col">
                <div className="kanban-col-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: statusCfg.color || '#64748b' }}></span>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#1e293b' }}>{statusCfg.name}</span>
                  </div>
                  <span className="num-en" style={{ background: '#f1f5f9', color: '#64748b', padding: '2px 8px', borderRadius: '20px', fontSize: '11px', fontWeight: 800 }}>
                    {colTasks.length}
                  </span>
                </div>
                {colTasks.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '32px 16px', color: '#cbd5e1' }}>
                    <Circle size={28} opacity={0.3} style={{ marginBottom: '8px' }}/>
                    <p style={{ fontSize: '12px', fontWeight: 600 }}>{t('tasks.noTasks')}</p>
                  </div>
                ) : (
                  colTasks.map(task => (
                    <TaskCard key={task.id} task={task} taskStatuses={taskStatuses} onView={setViewingTask} onEdit={handleOpenModal} onDelete={handleDelete} onStatusChange={handleStatusChange} onCreateDeal={handleCreateDealFromTask} getParentLabel={getParentLabel}/>
                  ))
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW */
        <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
          <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                {[
                  t('tasks.colTask'),
                  t('tasks.colAssigned'),
                  t('tasks.colPriority'),
                  t('tasks.colStatus'),
                  t('tasks.colDueDate'),
                  t('tasks.colActions')
                ].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: isRTL ? 'right' : 'left', fontSize: '12px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredTasks.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '48px', color: '#94a3b8' }}>{t('tasks.noTasks')}</td></tr>
              ) : filteredTasks.map((task, i) => {
                const priority = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.medium;
                const status = taskStatuses.find(s => s.id === task.status_id) || { name: 'Todo', color: '#64748b' };
                const dueStat = getDueDateStatus(task.due_date, t);
                const parentLabel = getParentLabel(task.parent_type, task.parent_id);
                return (
                  <tr key={task.id} style={{ borderBottom: '1px solid #f1f5f9', background: i % 2 === 0 ? 'white' : '#fafafa' }}>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '14px', marginBottom: '2px' }}>{task.title}</div>
                      {(task.links || []).map(l => (
                        <div key={`${l.type}-${l.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#eff6ff', color: '#2563eb', padding: '1px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: 700, marginBottom: '4px', marginInlineEnd: '4px' }}>
                          {l.type === 'unit' ? <Building size={10} color="#2563eb"/> : <Briefcase size={10} color="#2563eb"/>}
                          <span>{getParentLabel(l.type, l.id)}</span>
                        </div>
                      ))}
                      {task.description && <div style={{ fontSize: '12px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '280px' }}>{task.description}</div>}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', fontSize: '11px', fontWeight: 800 }}>
                          {task.in_charge_name?.[0] || '?'}
                        </div>
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#475569' }}>{task.in_charge_name || '—'}</span>
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span style={{ background: priority.bg, color: priority.color, padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800 }}>{priority.icon} {t(`tasks.priorities.${priority.key}`)}</span>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span style={{ background: status.color, color: 'white', padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800 }}>{status.name}</span>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {dueStat ? <span className="num-en" style={{ background: dueStat.bg, color: dueStat.color, padding: '3px 8px', borderRadius: '20px', fontSize: '11px', fontWeight: 800 }}>{dueStat.label}</span> : <span style={{ color: '#cbd5e1', fontSize: '12px' }}>—</span>}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {task.can_make_deal && (
                          <button onClick={() => handleCreateDealFromTask(task)} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1e40af', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>{t('tasks.btnDeal')}</button>
                        )}
                        <button onClick={() => setViewingTask(task)} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', background: 'white', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>{isRTL ? 'عرض' : 'View'}</button>
                        {task.can_edit && <button onClick={() => handleOpenModal(task)} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', background: 'white', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>{t('tasks.btnEdit')}</button>}
                        {task.can_delete && <button onClick={() => handleDelete(task.id)} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>{t('tasks.btnDelete')}</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </div>
      )}

      {/* View Task Modal (read-only, available to everyone who can see the task) */}
      <Modal variant="form"
        isOpen={!!viewingTask}
        onClose={() => setViewingTask(null)}
        title={viewingTask ? viewingTask.title : ''}
        footer={<button onClick={() => setViewingTask(null)} style={{ padding: '10px 20px', borderRadius: '10px', border: '1px solid #e2e8f0', background: 'white', color: '#64748b', fontWeight: 700, cursor: 'pointer' }}>{t('common.cancel')}</button>}
      >
        {viewingTask && (
          <div dir={isRTL ? 'rtl' : 'ltr'} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '13px', color: '#334155' }}>
            <div><b>{t('tasks.lblAssignee')}:</b> {viewingTask.in_charge_name || '—'}</div>
            <div><b>{isRTL ? 'أنشأها' : 'Created by'}:</b> {viewingTask.creator_name || '—'}</div>
            <div><b>{t('tasks.lblPriority')}:</b> {viewingTask.priority}</div>
            <div><b>{isRTL ? 'الحالة' : 'Status'}:</b> {viewingTask.status_name || '—'}</div>
            <div><b>{t('tasks.lblDueDate')}:</b> {viewingTask.due_date ? String(viewingTask.due_date).slice(0, 10) : '—'}</div>
            <div><b>{isRTL ? 'المدير' : 'Director'}:</b> {viewingTask.director_name || '—'}</div>
            <div style={{ gridColumn: 'span 2', whiteSpace: 'pre-wrap' }}>{viewingTask.description || '—'}</div>
            {(viewingTask.links || []).length > 0 && (
              <div style={{ gridColumn: 'span 2' }}>{(viewingTask.links || []).map(l => getParentLabel(l.type, l.id)).join(' • ')}</div>
            )}
          </div>
        )}
      </Modal>

      {/* Add/Edit Task Modal */}
      <Modal variant="form"
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingTask ? t('tasks.modalEdit') : t('tasks.modalCreate')}
        footer={
          <>
            <button onClick={() => setIsModalOpen(false)} style={{ padding: '10px 20px', borderRadius: '10px', border: '1px solid #e2e8f0', background: 'white', color: '#64748b', fontWeight: 700, cursor: 'pointer' }}>{t('common.cancel')}</button>
            <button onClick={handleSubmit} disabled={saving} style={{ opacity: saving ? 0.6 : 1, padding: '10px 24px', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', color: 'white', fontWeight: 700, cursor: 'pointer' }}>{editingTask ? t('tasks.modalEdit') : t('tasks.btnCreate')}</button>
          </>
        }
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }} dir={isRTL ? 'rtl' : 'ltr'}>
          <div className="task-form-group" style={{ gridColumn: 'span 2' }}>
            <label>{t('tasks.lblTitle')}</label>
            <input type="text" placeholder={t('tasks.placeholderTitle')} value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} required/>
          </div>
          <div className="task-form-group">
            <label>{t('tasks.lblAssignee')}</label>
            <select value={formData.assigned_to} onChange={e => setFormData({...formData, assigned_to: e.target.value})}>
              <option value="">{t('tasks.optSelectAssignee')}</option>
              {(users || []).map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
            </select>
          </div>
          <div className="task-form-group">
            <label>{t('tasks.lblPriority')}</label>
            <select value={formData.priority} onChange={e => setFormData({...formData, priority: e.target.value})}>
              {Object.entries(PRIORITY_CONFIG).map(([k, v]) => <option key={k} value={k}>{v.icon} {t(`tasks.priorities.${k}`)}</option>)}
            </select>
          </div>
          <div className="task-form-group">
            <label>{t('tasks.lblDueDate')}</label>
            <input type="date" value={formData.due_date} onChange={e => setFormData({...formData, due_date: e.target.value})}/>
          </div>
          <div className="task-form-group" style={{ gridColumn: 'span 2' }}>
            <label>{t('tasks.lblParentType', 'Link To (Optional)')}</label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <select style={{ flex: '1 1 140px' }} value={linkPick.type} onChange={e => setLinkPick({ type: e.target.value, id: '' })}>
                <option value="">{t('tasks.noLink', '-- General / No Link --')}</option>
                <option value="customer">{t('tasks.linkCustomer', 'Customer')}</option>
                <option value="deal">{t('tasks.linkDeal', 'Deal')}</option>
                <option value="unit">{t('tasks.linkUnit', 'Property Unit')}</option>
              </select>
              <select style={{ flex: '2 1 220px' }} value={linkPick.id} disabled={!linkPick.type} onChange={e => setLinkPick({ ...linkPick, id: e.target.value })}>
                <option value="">{t('tasks.optSelectRecord', '-- Select Linked Record --')}</option>
                {linkPick.type === 'customer' && (customers || []).map(c => (<option key={c.id} value={c.id}>{c.name} {c.phone ? `(${c.phone})` : ''}</option>))}
                {linkPick.type === 'deal' && (deals || []).map(d => (<option key={d.id} value={d.id}>{d.title} ({d.pipeline_stage})</option>))}
                {linkPick.type === 'unit' && (units || []).map(u => (<option key={u.id} value={u.id}>{u.project_name || 'Individual'} - Unit {u.unit_number} ({u.status})</option>))}
              </select>
              <button type="button" onClick={addLink} disabled={!linkPick.id} style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: linkPick.id ? '#2563eb' : '#cbd5e1', color: 'white', fontWeight: 700, cursor: linkPick.id ? 'pointer' : 'default' }}>
                <Plus size={14} style={{ verticalAlign: 'middle' }}/> {isRTL ? 'إضافة' : 'Add'}
              </button>
            </div>
            {formData.links.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                {formData.links.map((l, i) => (
                  <span key={`${l.type}-${l.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#eff6ff', color: '#2563eb', padding: '4px 10px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}>
                    {l.type === 'unit' ? <Building size={12}/> : <Briefcase size={12}/>}
                    {getParentLabel(l.type, l.id)}
                    <button type="button" onClick={() => removeLink(i)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#2563eb', padding: 0, display: 'flex' }}><X size={12}/></button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="task-form-group" style={{ gridColumn: 'span 2' }}>
            <label>{t('tasks.lblDescription')}</label>
            <textarea rows="3" placeholder={t('tasks.placeholderDescription')} value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} style={{ resize: 'vertical' }}></textarea>
          </div>
          <div className="task-form-group" style={{ gridColumn: 'span 2' }}>
            <label><Paperclip size={13} style={{ verticalAlign: 'middle' }}/> {isRTL ? 'المرفقات (صور / إكسيل / PDF / Word - حتى 5MB للملف)' : 'Attachments (images / Excel / PDF / Word, up to 5MB each)'}</label>
            <input type="file" multiple accept="image/*,.xlsx,.xls,.csv,.pdf,.doc,.docx" onChange={onPickFiles}/>
            {(existingFiles.length > 0 || pendingFiles.length > 0) && (
              <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {existingFiles.map(f => (
                  <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '6px 10px', fontSize: '13px' }}>
                    {String(f.mime_type || '').startsWith('image/') ? <img src={f.file_path} alt="" style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 4 }}/> : <FileText size={16}/>}
                    <a href={f.file_path} download={f.original_name} target="_blank" rel="noreferrer" style={{ flex: 1, color: '#2563eb', fontWeight: 600, wordBreak: 'break-all' }}>{f.original_name || f.filename}</a>
                    <button type="button" onClick={() => removeExistingFile(f.id)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#dc2626' }}><Trash2 size={14}/></button>
                  </div>
                ))}
                {pendingFiles.map((f, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '6px 10px', fontSize: '13px' }}>
                    <FileText size={16}/><span style={{ flex: 1, wordBreak: 'break-all' }}>{f.name}</span>
                    <button type="button" onClick={() => setPendingFiles(prev => prev.filter((_, x) => x !== i))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#dc2626' }}><X size={14}/></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {editingTask && (
          <div style={{ marginTop: '24px', paddingTop: '24px', borderTop: '1px solid #e2e8f0' }}>
            <ActivityTimeline entityType="task" entityId={editingTask.id} />
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Tasks;
