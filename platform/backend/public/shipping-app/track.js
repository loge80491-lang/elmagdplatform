'use strict';
const $=id=>document.getElementById(id);
const states={created:'تم إنشاء الشحنة',assigned:'تم إسناد المندوب',picked_up:'تم الاستلام',in_transit:'الشحنة في الطريق',delivered:'تم التسليم',failed:'تعذر التسليم',returned:'تم إرجاع الشحنة'};
const events={'shipment.created':'تم إنشاء الشحنة','shipment.created_from_quote':'تم إنشاء الشحنة بعد قبول عرض السعر','shipment.courier_assigned':'تم إسناد المندوب','shipment.assigned':'تم إسناد الشحنة','shipment.picked_up':'تم استلام الشحنة','shipment.in_transit':'الشحنة في الطريق','shipment.delivered':'تم تسليم الشحنة','shipment.failed':'تعذر تسليم الشحنة','shipment.returned':'تم إرجاع الشحنة'};
const formatDate=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?'غير متاح':date.toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'});};
function showError(message){$('trackingMessage').textContent=message;$('trackingResult').hidden=true;}
async function track(code){
 $('trackButton').disabled=true;$('trackingMessage').textContent='جارٍ البحث عن الشحنة…';$('trackingResult').hidden=true;
 try{
  const response=await fetch('/v1/tracking/'+encodeURIComponent(code),{method:'GET',cache:'no-store',credentials:'same-origin',headers:{accept:'application/json'}});
  const data=await response.json().catch(()=>({}));
  if(response.status===404)throw new Error('لم نعثر على شحنة بهذا الرقم. راجع رقم التتبع وحاول مرة أخرى.');
  if(!response.ok)throw new Error('تعذر إتمام التتبع حاليًا. حاول مرة أخرى لاحقًا.');
  const item=data.tracking;
  if(!item||item.tracking_code!==code||!Array.isArray(item.events))throw new Error('استجابة التتبع غير مكتملة.');
  $('trackingState').textContent=states[item.state]||'حالة الشحنة: '+item.state;
  $('trackingNumber').textContent=item.tracking_code;
  $('trackingUpdated').textContent=formatDate(item.updated_at||item.created_at);
  const list=$('trackingEvents');list.replaceChildren();
  if(!item.events.length){const li=document.createElement('li');li.className='empty';li.textContent='لا توجد تحديثات مسجلة بعد.';list.append(li);}
  for(const event of item.events){
   const li=document.createElement('li'),title=document.createElement('strong'),time=document.createElement('time');
   title.textContent=events[event.event_type]||states[event.to_state]||'تحديث حالة الشحنة';
   time.textContent=formatDate(event.created_at);li.append(title,time);list.append(li);
  }
  $('trackingMessage').textContent='تم العثور على الشحنة.';
  $('trackingMessage').style.color='#28724b';$('trackingResult').hidden=false;
 }catch(error){$('trackingMessage').style.color='#a33b3b';showError(error.message||'حدث خطأ غير متوقع.');}
 finally{$('trackButton').disabled=false;}
}
$('trackingForm').addEventListener('submit',event=>{
 event.preventDefault();const code=$('trackingCode').value.trim().toUpperCase();
 if(!/^MG[A-F0-9]{24}$/.test(code)){showError('رقم التتبع يجب أن يبدأ بـ MG ويتبعه 24 خانة من الأرقام أو الحروف A-F.');return;}
 $('trackingCode').value=code;track(code);
});
const initial=new URLSearchParams(location.search).get('code');
if(initial){$('trackingCode').value=initial.toUpperCase();$('trackingForm').requestSubmit();}
