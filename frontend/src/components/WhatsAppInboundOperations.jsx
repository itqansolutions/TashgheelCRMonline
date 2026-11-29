import React, { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
export default function WhatsAppInboundOperations({ accountId, accountLabel, requestContext, resolutionEnabled=false }) {
 const { isRTL } = useLanguage();
 const [state,setState]=useState({loading:false,data:null,error:null});
 const request=useRef(0);
 const contextNow=()=>JSON.stringify([accountId,requestContext||'',localStorage.getItem('branch_id'),localStorage.getItem('token')]);
 const context=contextNow();
 useEffect(()=>{request.current++;setState({loading:false,data:null,error:null});},[context]);
 const labels={prepared:(isRTL ? 'تم تجهيز خطوة البوت' : 'Bot step prepared'),dispatching:(isRTL ? 'محاولة إرسال البوت' : 'Bot send attempt'),review:(isRTL ? 'تحتاج مراجعة' : 'Needs review'),captured:(isRTL ? 'بانتظار التجهيز' : 'Waiting to be prepared'),staged:(isRTL ? 'تم تجهيز الدفعة' : 'Batch prepared'),pending:(isRTL ? 'بانتظار المعالجة' : 'Waiting to be processed'),processing:(isRTL ? 'جار المعالجة' : 'Processing'),applied:(isRTL ? 'تمت المعالجة' : 'Processed'),quarantined:(isRTL ? 'تحتاج مراجعة' : 'Needs review'),EVENT_IDENTITY_CONFLICT:(isRTL ? 'تعارض في بيانات الحدث' : 'Event data conflict'),TARGET_CONTEXT_CHANGED:(isRTL ? 'تغير ربط الحساب' : 'Account link changed'),INBOX_SCHEMA_UNSUPPORTED:(isRTL ? 'صيغة دفعة غير مدعومة' : 'Unsupported batch format'),OPERATION_SCHEMA_UNSUPPORTED:(isRTL ? 'صيغة حدث غير مدعومة' : 'Unsupported event format'),MANUAL_REVIEW_REQUIRED:(isRTL ? 'مراجعة يدوية مطلوبة' : 'Manual review required'),awaiting_outbound_target:(isRTL ? 'بانتظار ربط حالة التسليم بالرسالة المرسلة' : 'Waiting to match the delivery status to the sent message'),manual_review_required:(isRTL ? 'مراجعة يدوية مطلوبة' : 'Manual review required'),BOT_DISPATCH_OUTCOME_REQUIRES_REVIEW:(isRTL ? 'نتيجة إرسال البوت تحتاج مراجعة' : 'Bot send result needs review'),BOT_TURN_MANUAL_REVIEW:(isRTL ? 'خطوة بوت تحتاج مراجعة' : 'Bot step needs review')};
 const label=code=>labels[code]||(isRTL ? 'حالة تحتاج مراجعة' : 'Status needs review');
 async function refresh(){
  const generation=++request.current,capturedContext=contextNow();
  setState({loading:true,data:null,error:null,context:capturedContext});
  try{const response=await api.get(`/whatsapp/coexistence/verified/operations/accounts/${accountId}`,{assertRequestContext:()=>contextNow()===capturedContext});if(request.current===generation&&contextNow()===capturedContext)setState({loading:false,data:response.data.data,error:null,context:capturedContext});}
  catch{if(request.current===generation&&contextNow()===capturedContext)setState({loading:false,data:null,error:(isRTL ? 'تعذر تحميل حالة الاستقبال. لا تعتبر عدم ظهور التنبيهات تأكيداً بأن كل الرسائل اتعالجت.' : 'Could not load the inbound status. Do not treat missing alerts as confirmation that all messages were processed.')});}
 }
 async function finalizeAccepted(turn){
  if(!resolutionEnabled||!window.confirm((isRTL ? 'تأكيد استكمال حالة البوت بعد إرسال مؤكد؟ لن يتم إرسال أي رسالة جديدة.' : 'Complete the bot state after a confirmed send? No new message will be sent.')))return;
  const generation=++request.current,capturedContext=contextNow();
  setState({loading:true,data:null,error:null,context:capturedContext});
  try{await api.post(`/whatsapp/coexistence/verified/operations/accounts/${accountId}/turns/${turn.id}/finalize-accepted`,{confirm:true},{assertRequestContext:()=>contextNow()===capturedContext});if(request.current===generation&&contextNow()===capturedContext)await refresh();}
  catch{if(request.current===generation&&contextNow()===capturedContext)setState({loading:false,data:null,error:(isRTL ? 'تعذر استكمال الخطوة. لم نطلب إرسال رسالة جديدة. راجع حالة الربط والسجل قبل المحاولة.' : 'Could not complete the step. No new message was requested. Check the link status and the log before trying again.'),context:capturedContext});}
 }
 const d=state.context===context?state.data:null;
 return <section dir={isRTL?'rtl':'ltr'} aria-label={isRTL ? "حالة استقبال واتساب" : "WhatsApp inbound status"} style={{padding:16,marginTop:16,border:'1px solid #cbd5e1',borderRadius:8,background:'#f8fafc',color:'#0f172a',lineHeight:1.7}}>
  <strong>{isRTL ? 'حالة استقبال واتساب: ' : 'WhatsApp inbound status: '}<bdi>{accountLabel||`#${accountId}`}</bdi></strong>
  <p style={{margin:'4px 0'}}>{resolutionEnabled?(isRTL ? 'متابعة واستكمال حالة البوت بعد تأكيد الإرسال فقط، بدون إرسال جديد.' : 'Follow up and complete the bot state after a confirmed send only, with no new sending.'):(isRTL ? 'عرض للمتابعة فقط. الرسائل التي تحتاج مراجعة لا يتم إرسالها من جديد تلقائياً.' : 'View only. Messages that need review are not resent automatically.')}</p>
  <button type="button" disabled={state.loading} onClick={refresh} style={{padding:'7px 14px',border:'1px solid #94a3b8',borderRadius:6,background:'white',cursor:'pointer'}}>{state.loading?(isRTL ? 'جار التحميل...' : 'Loading...'):(isRTL ? 'تحديث حالة الاستقبال' : 'Refresh inbound status')}</button>
  {!d&&!state.loading&&!state.error&&<p role="status">{isRTL ? 'اضغط تحديث لعرض الحالة للرقم والفرع الحالي. تم إخفاء أي نتيجة سابقة عند تغيير السياق.' : 'Click Refresh to see the status for the current number and branch. Any earlier result is hidden when the context changes.'}</p>}
  {state.error&&<p role="alert" style={{color:'#b91c1c',fontWeight:600}}>{state.error}</p>}
  {d&&<div>
   <p>{isRTL ? 'حالة دفعات الاستقبال: ' : 'Inbound batch status: '}{d.inbox.length?d.inbox.map(x=>`${label(x.state)}: ${x.count}`).join(' | '):(isRTL ? 'لا توجد دفعات مسجلة لهذا الرقم والفرع' : 'No batches recorded for this number and branch')}</p>
   <p>{isRTL ? 'حالة المعالجة: ' : 'Processing status: '}{d.queue.length?d.queue.map(x=>`${label(x.state)}: ${x.count}`).join(' | '):(isRTL ? 'لا توجد مهام مسجلة' : 'No tasks recorded')}</p>
   <p>{isRTL ? 'جهات اتصال واتساب للربط الحالي: ' : 'WhatsApp contacts for the current link: '}{d.contacts.total}{isRTL ? '، منها المحذوفة من دفتر العناوين: ' : ', of which removed from the address book: '}{d.contacts.removed}{isRTL ? '. لا يحذف هذا عملاء CRM.' : '. This does not delete CRM customers.'}</p>
   {(d.inboxReview.length>0||d.review.length>0)&&<div role="status" style={{background:'#fffbeb',padding:12,border:'1px solid #fcd34d',borderRadius:6}}>
    <strong>{isRTL ? 'توجد عناصر تحتاج متابعة' : 'Items need follow-up'}</strong>
    <ul>{d.inboxReview.map(x=><li key={'i'+x.id}>{isRTL ? 'دفعة #' : 'Batch #'}{x.id}: {label(x.reason)} <small dir="ltr">({x.reason})</small></li>)}{d.review.map(x=><li key={'w'+x.id}>{isRTL ? 'مهمة #' : 'Task #'}{x.id}: {label(x.reason)} <small dir="ltr">({x.reason})</small></li>)}</ul>
    <p>{isRTL ? 'لا تعِد إرسال رسالة من هنا. المراجعة اليدوية مطلوبة قبل أي إعادة معالجة غير مؤكدة.' : 'Do not resend a message from here. Manual review is required before any unconfirmed reprocessing.'}</p>
   </div>}
   {d.botTurns?.available&&<div><p>{isRTL ? 'خطوات البوت: ' : 'Bot steps: '}{d.botTurns.states.map(x=>`${label(x.state)}: ${x.count}`).join(' | ')||(isRTL ? 'لا توجد خطوات مسجلة' : 'No steps recorded')}</p>{d.botTurns.review.map(x=><p key={x.id}>{label(x.reason)} <small dir="ltr">({x.id})</small>{isRTL ? '، مرجع الإرسال: ' : ', send reference: '}<bdi>{x.journal_id}</bdi>. {isRTL ? 'لا تُعِد الإرسال تلقائياً.' : 'Do not resend automatically.'} {resolutionEnabled&&x.can_finalize_accepted&&<button type="button" disabled={state.loading} onClick={()=>finalizeAccepted(x)}>{isRTL ? 'استكمال حالة البوت فقط، بدون إرسال' : 'Complete the bot state only, without sending'}</button>}</p>)}</div>}
   <small>{isRTL ? 'نسبة الدفعة للفرع محفوظة وقت الاستقبال. صلاحية العرض تعتمد على حسابك والفرع الحالي، وليست موافقة على إعادة التشغيل.' : 'The batch\'s branch attribution is saved at receive time. View permission depends on your account and the current branch, and is not approval to rerun.'}</small>
  </div>}
 </section>;
}
