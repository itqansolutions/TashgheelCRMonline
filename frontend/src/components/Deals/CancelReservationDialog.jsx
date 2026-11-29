import React, { useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useLanguage } from '../../context/LanguageContext';
import Modal from '../Common/Modal';

const ERRORS = {
  REASON_REQUIRED: ['اكتب سبب إلغاء الحجز (3 حروف على الأقل).', 'Enter a reason for cancelling the reservation (at least 3 characters).'],
  REASON_TOO_LONG: ['سبب الإلغاء طويل، اختصره في 500 حرف.', 'The reason is too long. Keep it within 500 characters.'],
  NO_ACTIVE_RESERVATION: ['مفيش حجز شغال على الوحدة دي للصفقة دي.', 'There is no active reservation on this unit for this deal.'],
  CONTRACT_EXISTS: ['الصفقة دي عليها عقد، استخدم إلغاء الصفقة وتحرير الوحدة بدل إلغاء الحجز.', 'This deal has a contract. Use cancel deal and release unit instead of cancelling the reservation.']
};

/**
 * Cancels ONLY the reservation: unit goes back to Available, the deal stays open.
 * deal: { id, title, unit_number, unit_project }
 */
const CancelReservationDialog = ({ deal, onClose, onDone }) => {
  const { isRTL } = useLanguage();
  const errText = (code) => (ERRORS[code] ? ERRORS[code][isRTL ? 0 : 1] : null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!deal) return null;

  const submit = async () => {
    const clean = reason.trim();
    if (clean.length < 3) return toast.error(errText('REASON_REQUIRED'));
    setBusy(true);
    try {
      await api.post(`/deals/${deal.id}/cancel-reservation`, { reason: clean });
      toast.success((isRTL ? 'تم إلغاء الحجز. الوحدة بقت متاحة والصفقة لسه مفتوحة.' : 'Reservation cancelled. The unit is available again and the deal is still open.'));
      setReason('');
      onDone && onDone();
    } catch (err) {
      const code = err.response?.data?.code;
      toast.error(errText(code) || err.response?.data?.message || (isRTL ? 'تعذر إلغاء الحجز' : 'Failed to cancel the reservation'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={busy ? () => {} : onClose}
      title={isRTL ? "إلغاء الحجز" : "Cancel reservation"}
      footer={(
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-cancel" onClick={onClose} disabled={busy}>{isRTL ? 'رجوع' : 'Back'}</button>
          <button type="button" className="btn-save" onClick={submit} disabled={busy || reason.trim().length < 3} style={{ background: '#dc2626' }}>
            {busy ? (isRTL ? 'جاري الإلغاء...' : 'Cancelling...') : (isRTL ? 'تأكيد إلغاء الحجز' : 'Confirm cancel reservation')}
          </button>
        </div>
      )}
    >
      <div dir={isRTL ? 'rtl' : 'ltr'} style={{ textAlign: isRTL ? 'right' : 'left' }}>
        <p style={{ fontSize: '13px', marginTop: 0 }}>
          {isRTL ? 'هتلغي حجز الوحدة' : 'You are about to cancel the reservation of unit'} <strong>{deal.unit_project ? `${deal.unit_project} • ` : ''}<span dir="ltr" style={{ display: 'inline-block', unicodeBidi: 'isolate' }}>{deal.unit_number || ''}</span></strong> {isRTL ? 'للصفقة' : 'on deal'} <strong>{deal.title}</strong>.
          {isRTL ? 'الوحدة هترجع متاحة، والصفقة هتفضل مفتوحة ومش هتتلغي.' : 'The unit will become available again. The deal stays open and is not cancelled.'}
        </p>
        <label style={{ fontWeight: 700, fontSize: '13px', display: 'block', marginBottom: '6px' }}>{isRTL ? 'سبب إلغاء الحجز (مطلوب)' : 'Reason for cancelling the reservation (required)'}</label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder={isRTL ? "مثال: العميل طلب يأجل القرار" : "e.g. The customer asked to postpone the decision"}
          style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
        />
      </div>
    </Modal>
  );
};

export default CancelReservationDialog;
