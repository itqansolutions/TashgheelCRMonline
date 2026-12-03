import React, { useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';

// Owner phone on unit screens. Same request / approval / one-time reveal flow as the Owners list
// (POST /sensitive-requests, /sensitive-requests/:id/reveal). Shows nothing when the backend sends no vendor_phone fields.
const pill = (c) => ({ fontSize: 11, fontWeight: 700, color: c.fg, background: c.bg, border: `1px solid ${c.bd}`, borderRadius: 999, padding: '2px 10px', cursor: 'pointer' });

export default function UnitOwnerNumber({ unit: rawUnit, isRTL, onChanged, who = 'owner' }) {
  const [state, setState] = useState(null); // local override: { st, id }
  const [shown, setShown] = useState(null);
  // who='keeper' reads the keeper_* fields of the unit through the same component (same request / approve / reveal flow).
  const unit = !rawUnit ? rawUnit : (who === 'keeper'
    ? { vendor_id: rawUnit.keeper_id, vendor_phone: rawUnit.keeper_phone, vendor_phone_hidden: rawUnit.keeper_phone_hidden, my_number_request: rawUnit.keeper_my_number_request, my_number_request_id: rawUnit.keeper_my_number_request_id }
    : rawUnit);
  if (!unit || !unit.vendor_id) return null;
  if (!unit.vendor_phone_hidden) {
    return unit.vendor_phone ? <span className="num-en" dir="ltr" style={{ fontWeight: 700, marginInlineStart: 6 }}>{unit.vendor_phone}</span> : null;
  }
  const st = state ? state.st : unit.my_number_request;
  const rid = state ? state.id : unit.my_number_request_id;
  const stop = (e) => { if (e && e.stopPropagation) e.stopPropagation(); };

  const request = async (e) => {
    stop(e);
    try {
      const r = await api.post('/sensitive-requests', { type: 'owner_number', customer_id: String(unit.vendor_id) });
      setState({ st: 'pending', id: r.data?.data?.id });
      toast.success(isRTL ? 'تم إرسال طلب الرقم للسيلز أدمن' : 'Number request sent to the sales admin');
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'تعذر إرسال الطلب' : 'Could not send the request'));
    }
  };
  const reveal = async (e) => {
    stop(e);
    if (!window.confirm(isRTL ? 'الرقم هيظهر مرة واحدة بس. تكمل؟' : 'The number is shown only once. Continue?')) return;
    try {
      const r = await api.post(`/sensitive-requests/${rid}/reveal`);
      setShown(r.data.data);
      setState({ st: 'used', id: rid });
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'الرقم مش متاح' : 'Number not available'));
    }
  };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginInlineStart: 6 }} onClick={stop}>
      <span className="num-en" style={{ letterSpacing: 2, color: '#94a3b8', direction: 'ltr' }}>•••• ••• ••••</span>
      {st === 'pending' ? (
        <span style={{ fontSize: 11, fontWeight: 700, color: '#b45309', background: '#fef3c7', borderRadius: 999, padding: '2px 8px' }}>{isRTL ? 'بانتظار الموافقة' : 'Awaiting approval'}</span>
      ) : st === 'approved' ? (
        <button type="button" onClick={reveal} style={pill({ fg: '#047857', bg: '#d1fae5', bd: '#6ee7b7' })}>{isRTL ? 'عرض الرقم (مرة واحدة)' : 'Show number (once)'}</button>
      ) : (
        <button type="button" onClick={request} style={pill({ fg: '#4338ca', bg: '#eef2ff', bd: '#c7d2fe' })}>{st === 'rejected' ? (isRTL ? 'اتـرفض - اطلب تاني' : 'Rejected - request again') : (isRTL ? 'طلب رقم' : 'Request number')}</button>
      )}
      {shown && (
        <div onClick={(e) => { stop(e); setShown(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={stop} style={{ background: '#fff', borderRadius: 14, padding: '24px 28px', minWidth: 280, textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,.25)' }}>
            <div style={{ fontSize: 13, color: '#64748b', marginBottom: 6 }}>{who === 'keeper' ? (isRTL ? 'رقم الكيبر (يظهر مرة واحدة)' : 'Keeper number (shown once)') : (isRTL ? 'رقم المالك (يظهر مرة واحدة)' : 'Owner number (shown once)')}</div>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>{shown.name}</div>
            <div className="num-en" dir="ltr" style={{ fontWeight: 900, fontSize: 22, letterSpacing: 1 }}>{shown.phone || '—'}</div>
            <button type="button" onClick={() => setShown(null)} style={{ marginTop: 16, padding: '8px 22px', borderRadius: 8, border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{isRTL ? 'إغلاق' : 'Close'}</button>
          </div>
        </div>
      )}
    </span>
  );
}
