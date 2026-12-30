'use strict';
const $=id=>document.getElementById(id);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tokenPattern=/^[A-Za-z0-9_-]{40,60}$/;
let activeRequestId='',activeToken='';
async function call(path,options={}){
 const response=await fetch(path,{...options,cache:'no-store',credentials:'same-origin',headers:{accept:'application/json','content-type':'application/json',...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok){const errors={rate_limited:'تم تجاوز عدد المحاولات المسموح به. حاول لاحقًا.',customer_access_required:'رمز الوصول مطلوب أو غير صالح.',quote_request_not_found:'لم يتم العثور على الطلب أو رمز الوصول غير صحيح.',quote_request_not_open:'انتهت صلاحية الطلب أو تم اختيار عرض بالفعل.',valid_quote_offer_not_found:'هذا العرض لم يعد متاحًا.'};throw new Error(errors[data.error]||'تعذر إتمام الطلب ('+response.status+').');}
 return data;
}
function show(id,message,error=false){const node=$(id);node.textContent=message;node.classList.toggle('error',error);}
function value(form,name){return String(new FormData(form).get(name)||'').trim();}
$('requestForm').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.currentTarget,button=$('submitRequest');button.disabled=true;show('requestMessage','جارٍ إرسال طلبك…');
 const body={
  sender:{name:value(form,'senderName'),phone:value(form,'senderPhone')},
  recipient:{name:value(form,'recipientName'),phone:value(form,'recipientPhone')},
  pickup:{label:value(form,'pickup')},destination:{label:value(form,'destination')},
  packageDescription:value(form,'packageDescription'),codAmount:Number(value(form,'codAmount')||0)
 };
 try{
  const data=await call('/v1/customer/quote-requests',{method:'POST',body:JSON.stringify(body)});
  if(!data.request?.id||!tokenPattern.test(data.customerAccessToken||''))throw new Error('تم إنشاء الطلب لكن استجابة بيانات الوصول غير مكتملة. احتفظ برقم الطلب من الدعم قبل مغادرة الصفحة.');
  activeRequestId=data.request.id;activeToken=data.customerAccessToken;
  $('createdRequestId').value=activeRequestId;$('createdToken').value=activeToken;$('createdAccess').classList.remove('hidden');
  $('lookupRequestId').value=activeRequestId;$('lookupToken').value=activeToken;
  show('requestMessage','تم إرسال طلب التسعير بنجاح. احفظ بيانات الوصول قبل مغادرة الصفحة.');
 }catch(error){show('requestMessage',error.message||'تعذر إرسال الطلب.',true)}
 finally{button.disabled=false}
});
$('copyCredentials').addEventListener('click',async()=>{
 const text='رقم طلب الشحن: '+$('createdRequestId').value+'\nرمز الوصول: '+$('createdToken').value;
 try{await navigator.clipboard.writeText(text);show('requestMessage','تم نسخ رقم الطلب ورمز الوصول. احفظهما في مكان آمن.')}
 catch{show('requestMessage','تعذر النسخ التلقائي؛ انسخ رقم الطلب ورمز الوصول يدويًا من الحقلين.',true)}
});
function renderOffers(data){
 const root=$('offers');root.replaceChildren();
 const request=data.request||{};
 const summary=document.createElement('p');summary.className='muted';
 summary.textContent='حالة الطلب: '+(request.status==='open'?'بانتظار العروض':request.status==='awarded'?'تم اختيار عرض':'منتهي')+' · ينتهي: '+(request.expires_at?new Date(request.expires_at).toLocaleString('ar-EG'):'غير متاح');root.append(summary);
 if(!Array.isArray(data.offers)||!data.offers.length){const empty=document.createElement('p');empty.textContent='لا توجد عروض متاحة حتى الآن. أعد التحقق لاحقًا.';root.append(empty);return}
 for(const offer of data.offers){
  const card=document.createElement('article');card.className='offer';
  const carrier=document.createElement('strong');carrier.textContent=offer.carrier_name||'شركة شحن معتمدة';
  const amount=document.createElement('p');amount.textContent='قيمة العرض: '+Number(offer.amount).toLocaleString('ar-EG')+' جنيه';
  const note=document.createElement('p');note.textContent=offer.note||'لا توجد تفاصيل إضافية.';
  const status=document.createElement('p');status.className='muted';status.textContent=offer.status==='accepted'?'تم قبول هذا العرض':offer.status==='offered'?'عرض متاح للاختيار':'غير متاح';
  card.append(carrier,amount,note,status);
  if(offer.status==='offered'&&request.status==='open'){
   const button=document.createElement('button');button.type='button';button.textContent='قبول العرض وإنشاء الشحنة';
   button.addEventListener('click',()=>acceptOffer(offer.id,button));card.append(button);
  }
  root.append(card);
 }
}
 if(request.status==='awarded'){
  $('customerDisputePanel').classList.remove('hidden');
  loadCustomerDisputes();
 }else{
  $('customerDisputePanel').classList.add('hidden');
 }
}
async function loadCustomerDisputes(){
 if(!activeRequestId||!activeToken)return;
 try{
  const data=await call('/v1/customer/quote-requests/'+encodeURIComponent(activeRequestId)+'/disputes',{headers:{'x-customer-access-token':activeToken}});
  const root=$('customerDisputeHistory');root.replaceChildren();
  if(!Array.isArray(data.disputes)||!data.disputes.length){root.textContent='لا توجد شكاوى مسجلة لهذه الشحنة.';return}
  const labels={open:'مفتوح',in_review:'قيد المراجعة',resolved:'تم الحل',rejected:'مرفوض'};
  for(const item of data.disputes){
   const card=document.createElement('article');card.className='offer';
   const title=document.createElement('strong');title.textContent=item.subject;
   const status=document.createElement('p');status.textContent='الحالة: '+(labels[item.status]||item.status);
   const note=document.createElement('p');note.textContent=item.resolution_note||'لا توجد ملاحظة إدارية بعد.';
   card.append(title,status,note);root.append(card);
  }
 }catch(error){show('customerDisputeMessage',error.message||'تعذر تحميل الشكاوى.',true)}
}
$('customerDisputeForm').addEventListener('submit',async event=>{
 event.preventDefault();if(!activeRequestId||!activeToken)return;
 const button=$('customerDisputeSubmit');button.disabled=true;show('customerDisputeMessage','جارٍ إرسال الشكوى…');
 try{
  const data=await call('/v1/customer/quote-requests/'+encodeURIComponent(activeRequestId)+'/disputes',{
   method:'POST',headers:{'x-customer-access-token':activeToken},
   body:JSON.stringify({category:$('customerDisputeCategory').value,subject:$('customerDisputeSubject').value.trim(),description:$('customerDisputeDescription').value.trim()})
  });
  show('customerDisputeMessage','تم تسجيل الشكوى. رقمها: '+data.dispute.id);
  $('customerDisputeForm').reset();await loadCustomerDisputes();
 }catch(error){show('customerDisputeMessage',error.message||'تعذر إرسال الشكوى.',true)}
 finally{button.disabled=false}
});
async function acceptOffer(offerId,button){
 if(!activeRequestId||!activeToken)return;
 if(!window.confirm('هل تريد قبول هذا العرض وإنشاء شحنة بناءً عليه؟'))return;
 button.disabled=true;show('lookupMessage','جارٍ قبول العرض وإنشاء الشحنة…');
 try{
  const data=await call('/v1/customer/quote-requests/'+encodeURIComponent(activeRequestId)+'/accept',{method:'POST',headers:{'x-customer-access-token':activeToken},body:JSON.stringify({offerId})});
  if(!data.shipment?.tracking_code)throw new Error('لم تصل بيانات رقم التتبع في الاستجابة.');
  show('lookupMessage','تم قبول العرض وإنشاء الشحنة. رقم التتبع: '+data.shipment.tracking_code);
  const link=document.createElement('a');link.href='/shipping-app/track.html?code='+encodeURIComponent(data.shipment.tracking_code);link.textContent='فتح صفحة تتبع الشحنة';link.target='_blank';link.rel='noopener';
  $('offers').prepend(link);
  await lookupOffers(false);
 }catch(error){show('lookupMessage',error.message||'تعذر قبول العرض.',true)}
 finally{button.disabled=false}
}
async function lookupOffers(showLoading=true){
 const requestId=$('lookupRequestId').value.trim().toLowerCase(),accessToken=$('lookupToken').value.trim();
 if(!uuid.test(requestId)||!tokenPattern.test(accessToken)){show('lookupMessage','تحقق من رقم الطلب ورمز الوصول.',true);return}
 activeRequestId=requestId;activeToken=accessToken;
 if(showLoading)show('lookupMessage','جارٍ تحميل العروض…');
 $('lookupButton').disabled=true;
 try{const data=await call('/v1/customer/quote-requests/'+encodeURIComponent(requestId)+'/offers',{headers:{'x-customer-access-token':accessToken}});renderOffers(data);if(showLoading)show('lookupMessage','تم تحديث العروض.')}
 catch(error){show('lookupMessage',error.message||'تعذر تحميل العروض.',true);$('offers').replaceChildren()}
 finally{$('lookupButton').disabled=false}
}
$('lookupForm').addEventListener('submit',event=>{event.preventDefault();lookupOffers()});
