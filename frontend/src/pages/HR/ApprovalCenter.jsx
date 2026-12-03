import React, { useState, useEffect } from 'react';
import { Calendar, Check, X, AlertOctagon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import HRSubNav from '../../components/HR/HRSubNav';
import { useLanguage } from '../../context/LanguageContext';

const ApprovalCenter = () => {
    const { t, isRTL } = useLanguage();
    const [leaves, setLeaves] = useState([]);
    const [loading, setLoading] = useState(true);
    const [params] = useSearchParams();
    const [tab, setTab] = useState(params.get('tab') === 'numbers' ? 'numbers' : 'leaves');
    const [numReqs, setNumReqs] = useState([]);
    const [numFilter, setNumFilter] = useState('pending');
    const fetchNumberRequests = async () => {
        try {
            const res = await api.get('/sensitive-requests', { params: { scope: 'all', type: 'owner_number' } });
            setNumReqs(res.data?.data || []);
        } catch (err) {
            toast.error(isRTL ? 'تعذر تحميل طلبات الأرقام' : 'Failed to load number requests.');
        }
    };
    const decideNumber = async (id, what) => {
        try {
            await api.post(`/sensitive-requests/${id}/${what}`, {});
            toast.success(what === 'approve' ? (isRTL ? 'تمت الموافقة، الطالب هيوصله إشعار' : 'Approved, requester notified') : (isRTL ? 'تم الرفض' : 'Rejected'));
            fetchNumberRequests();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error');
        }
    };

    const fetchAllLeaves = async () => {
        try {
            const res = await api.get('/hr/leaves');
            setLeaves(res.data?.data || []);
        } catch (err) {
            toast.error(t('hr.approvalCenter.fetchError', 'Failed to load leave requests.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAllLeaves();
        fetchNumberRequests();
    }, []);

    const handleAction = async (id, status) => {
        const confirmMsg = t('hr.approvalCenter.confirmStatusChange', {
            status: status === 'approved' ? t('hr.myRequests.statuses.approved', 'Approved') : t('hr.myRequests.statuses.rejected', 'Rejected'),
            defaultValue: `Are you sure you want to mark this request as ${status.toUpperCase()}?`
        });
        if (!window.confirm(confirmMsg)) return;
        
        try {
            await api.put(`/hr/leaves/${id}/status`, { status });
            toast.success(t('hr.approvalCenter.actionSuccess', {
                status: status === 'approved' ? t('hr.myRequests.statuses.approved', 'Approved') : t('hr.myRequests.statuses.rejected', 'Rejected'),
                defaultValue: `Request ${status} successfully.`
            }));
            fetchAllLeaves(); // Refresh the list
        } catch (err) {
            toast.error(err.response?.data?.message || t('hr.approvalCenter.actionFailed', {
                status: status,
                defaultValue: `Failed to ${status} request.`
            }));
        }
    };

    const getLeaveTypeName = (type) => {
        if (type === 'annual') return t('hr.myRequests.types.annual', 'Annual Leave (Paid)');
        if (type === 'sick') return t('hr.myRequests.types.sick', 'Sick Leave');
        if (type === 'unpaid') return t('hr.myRequests.types.unpaid', 'Unpaid Personal Leave');
        return type;
    };

    return (
        <div dir={isRTL ? 'rtl' : 'ltr'}>
            <HRSubNav />
            <div className="approval-center-page" style={{ padding: '0 24px 24px' }}>
                <style>{`
                    .approval-center-page .approval-header { margin-bottom: 24px; text-align: ${isRTL ? 'right' : 'left'}; }
                    .approval-center-page .approval-table { width: 100%; border-collapse: collapse; background: var(--bg-card); border-radius: 12px; overflow: hidden; border: 1px solid var(--glass-border); }
                    .approval-center-page .approval-table th, .approval-center-page .approval-table td { padding: 16px; text-align: ${isRTL ? 'right' : 'left'}; border-bottom: 1px solid var(--glass-border); }
                    .approval-center-page .approval-table th { background: rgba(0,0,0,0.02); font-weight: 600; color: var(--text-muted); font-size: 13px; text-transform: uppercase; }
                    .approval-center-page .approval-table tr:hover { background: rgba(255,255,255,0.02); }
                    
                    .approval-center-page .badge { padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; text-transform: capitalize;}
                    .approval-center-page .badge-success { background: rgba(16, 185, 129, 0.1); color: #10b981; }
                    .approval-center-page .badge-danger { background: rgba(239, 68, 68, 0.1); color: #ef4444; }
                    .approval-center-page .badge-pending { background: rgba(245, 158, 11, 0.1); color: #f59e0b; }

                    .approval-center-page .action-btn { background: transparent; border: 1px solid var(--glass-border); padding: 6px 12px; border-radius: 6px; cursor: pointer; color: var(--text-main); font-weight: 600; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; ${isRTL ? 'margin-left: 8px;' : 'margin-right: 8px;'} transition: 0.2s; }
                    .approval-center-page .btn-approve { background: rgba(16, 185, 129, 0.1); color: #10b981; border-color: rgba(16, 185, 129, 0.2); }
                    .approval-center-page .btn-approve:hover { background: rgba(16, 185, 129, 0.2); }
                    .approval-center-page .btn-reject { background: rgba(239, 68, 68, 0.1); color: #ef4444; border-color: rgba(239, 68, 68, 0.2); }
                    .approval-center-page .btn-reject:hover { background: rgba(239, 68, 68, 0.2); }
                `}</style>
                
                <div className="approval-header">
                    <h2 style={{ margin: 0, fontSize: '24px', fontWeight: '800' }}>{t('hr.approvalCenter.title', 'Approval Center')}</h2>
                    <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)' }}>{t('hr.approvalCenter.subtitle', 'Manage branch-wide leave and operational requests.')}</p>
                </div>

                <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                    {[['leaves', isRTL ? 'الإجازات والطلبات' : 'Leave & operational'], ['numbers', (isRTL ? 'طلبات أرقام الملاك' : 'Owner number requests') + (numReqs.filter(r => r.status === 'pending').length ? ` (${numReqs.filter(r => r.status === 'pending').length})` : '')]].map(([k, label]) => (
                        <button key={k} type="button" onClick={() => setTab(k)} className="action-btn" style={{ background: tab === k ? 'var(--primary)' : undefined, color: tab === k ? '#fff' : undefined }}>{label}</button>
                    ))}
                </div>

                {tab === 'numbers' && (
                    <div>
                        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                            {[['pending', isRTL ? 'بانتظار الموافقة' : 'Pending'], ['approved', isRTL ? 'موافق عليها' : 'Approved'], ['rejected', isRTL ? 'مرفوضة' : 'Rejected'], ['all', isRTL ? 'الكل' : 'All']].map(([k, label]) => (
                                <button key={k} type="button" onClick={() => setNumFilter(k)} className="action-btn" style={{ background: numFilter === k ? 'rgba(79,70,229,0.12)' : undefined, borderColor: numFilter === k ? '#4f46e5' : undefined }}>
                                    {label} <span className="num-en">({k === 'all' ? numReqs.length : numReqs.filter(r => r.status === k).length})</span>
                                </button>
                            ))}
                        </div>
                        <div className="responsive-table-region" role="region" tabIndex={0}><table className="approval-table">
                            <thead><tr>
                                <th>{isRTL ? 'الموظف الطالب' : 'Requester'}</th>
                                <th>{isRTL ? 'المالك' : 'Owner'}</th>
                                <th>{isRTL ? 'تاريخ الطلب' : 'Requested'}</th>
                                <th>{t('hr.approvalCenter.colStatus', 'Status')}</th>
                                <th>{isRTL ? 'القرار' : 'Decision'}</th>
                                <th>{t('hr.approvalCenter.colActions', 'Actions')}</th>
                            </tr></thead>
                            <tbody>
                                {numReqs.filter(r => numFilter === 'all' || r.status === numFilter).length === 0 ? (
                                    <tr><td colSpan="6" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{isRTL ? 'مفيش طلبات' : 'No requests'}</td></tr>
                                ) : numReqs.filter(r => numFilter === 'all' || r.status === numFilter).map(r => (
                                    <tr key={r.id}>
                                        <td style={{ fontWeight: 600 }}>{r.requester_name || r.requester_id}</td>
                                        <td style={{ fontWeight: 600 }}>{r.target_label || '—'}</td>
                                        <td><span className="num-en">{new Date(r.created_at).toLocaleString(isRTL ? 'ar-EG' : 'en-US')}</span></td>
                                        <td>
                                            {r.status === 'approved' ? <span className="badge badge-success">{r.revealed_at ? (isRTL ? 'موافق عليه، اتعرض مرة' : 'Approved, shown once') : (isRTL ? 'موافق عليه' : 'Approved')}</span> :
                                             r.status === 'rejected' ? <span className="badge badge-danger">{t('hr.myRequests.statuses.rejected', 'Rejected')}</span> :
                                             <span className="badge badge-pending">{t('hr.myRequests.statuses.pending', 'Pending')}</span>}
                                        </td>
                                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.decided_by_name ? `${r.decided_by_name} · ${new Date(r.decided_at).toLocaleString(isRTL ? 'ar-EG' : 'en-US')}` : '—'}</td>
                                        <td>
                                            {r.status === 'pending' ? (<>
                                                <button className="action-btn btn-approve" onClick={() => decideNumber(r.id, 'approve')}><Check size={14} /> {t('hr.approvalCenter.btnApprove', 'Approve')}</button>
                                                <button className="action-btn btn-reject" onClick={() => decideNumber(r.id, 'reject')}><X size={14} /> {t('hr.approvalCenter.btnReject', 'Reject')}</button>
                                            </>) : <div style={{ fontSize: 12, color: 'var(--text-muted)' }}><AlertOctagon size={14}/> {t('hr.approvalCenter.resolved', 'Resolved')}</div>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table></div>
                    </div>
                )}

                {tab === 'leaves' && (
                <div className="responsive-table-region" role="region" tabIndex={0}><table className="approval-table">
                    <thead>
                        <tr>
                            <th>{t('hr.approvalCenter.colEmployee', 'Employee')}</th>
                            <th>{t('hr.approvalCenter.colType', 'Type')}</th>
                            <th>{t('hr.approvalCenter.colDuration', 'Duration')}</th>
                            <th>{t('hr.approvalCenter.colRequestedDays', 'Requested Days')}</th>
                            <th>{t('hr.approvalCenter.colStatus', 'Status')}</th>
                            <th>{t('hr.approvalCenter.colActions', 'Actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr><td colSpan="6" style={{ textAlign: 'center', padding: '32px' }}>{t('hr.approvalCenter.loading', 'Loading Request Matrix...')}</td></tr>
                        ) : leaves.length === 0 ? (
                            <tr><td colSpan="6" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('hr.approvalCenter.noRecords', 'No requests found in this branch.')}</td></tr>
                        ) : leaves.map(leave => (
                            <tr key={leave.id}>
                                <td style={{ fontWeight: 600 }}>
                                    {leave.employee_name}
                                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500, marginTop: '2px' }}>
                                        {t('hr.approvalCenter.submitted', { date: new Date(leave.created_at).toLocaleDateString(), defaultValue: `Submitted: ${new Date(leave.created_at).toLocaleDateString()}` })}
                                    </div>
                                </td>
                                <td style={{ fontWeight: 600 }}>
                                    {getLeaveTypeName(leave.type)}
                                    {leave.reason && (
                                        <div style={{ fontSize: '11px', color: '#9ca3af', marginTop: '4px', fontStyle: 'italic', maxWidth: '200px' }}>
                                            "{leave.reason}"
                                        </div>
                                    )}
                                </td>
                                <td style={{ fontWeight: 500 }}>
                                    <span className="num-en">{new Date(leave.start_date).toLocaleDateString()}</span> <span style={{ color: 'var(--text-muted)' }}>{isRTL ? '←' : '→'}</span> <span className="num-en">{new Date(leave.end_date).toLocaleDateString()}</span>
                                </td>
                                <td style={{ fontWeight: 800, color: 'var(--primary)' }}>
                                    <span className="num-en">{leave.days}</span> {t('hr.approvalCenter.colRequestedDays', 'Days')}
                                </td>
                                <td>
                                    {leave.status === 'approved' ? <span className="badge badge-success">{t('hr.myRequests.statuses.approved', 'Approved')}</span> : 
                                     leave.status === 'rejected' ? <span className="badge badge-danger">{t('hr.myRequests.statuses.rejected', 'Rejected')}</span> : 
                                     <span className="badge badge-pending">{t('hr.myRequests.statuses.pending', 'Pending')}</span>}
                                </td>
                                <td>
                                    {leave.status === 'pending' ? (
                                        <>
                                            <button className="action-btn btn-approve" onClick={() => handleAction(leave.id, 'approved')}>
                                                <Check size={14} /> {t('hr.approvalCenter.btnApprove', 'Approve')}
                                            </button>
                                            <button className="action-btn btn-reject" onClick={() => handleAction(leave.id, 'rejected')}>
                                                <X size={14} /> {t('hr.approvalCenter.btnReject', 'Reject')}
                                            </button>
                                        </>
                                    ) : (
                                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <AlertOctagon size={14}/> {t('hr.approvalCenter.resolved', 'Resolved')}
                                        </div>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table></div>
                )}
            </div>
        </div>
    );
};

export default ApprovalCenter;
