'use strict';
const $=id=>document.getElementById(id);
let token='',activeStatus='open',busy=false;
const labels={open:'مفتوحة',in_review:'قيد المراجعة',resolved:'تم حلها',rejected:'مرفوضة'};
const roleLabels={carrier:'شركة شحن',courier:'مندوب',customer:'عميل'};
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
async function api(path,options={}){
 const response=await fetch(path,{...options,cache:'no-store',credentials:'same-origin',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(options.headers||{})}});
 const data=await response.json().catch(()=>({error:'invalid_response'}));
 if(!response.ok)throw new Error(data.error||'http_'+response.status);
 return data;
}
function notice(message,error=false){$('adminNotice').textContent=message||'';$('adminNotice').style.color=error?'#a33b3b':'#28724b'}
function date(value){if(!value)return '—';const parsed=new Date(value);return Number.isNaN(parsed.getTime())?'—':parsed.toLocaleString('ar-EG')}
function render(items){
 const host=$('disputeList');
 if(!items.length){host.innerHTML='<div class="empty">لا توجد نزاعات في هذه الحالة.</div>';return}
 host.innerHTML=items.map(d=>{
  const closed=['resolved','rejected'].includes(d.status);
  return '<article class="dispute-card"><div class="dispute-meta"><span>رقم الشحنة: '+esc(d.tracking_code)+'</span><span>الطرف: '+esc(d.opened_by_name)+'</span><span>الصفة: '+esc(roleLabels[d.opened_by_role]||d.opened_by_role)+'</span><span>تاريخ الفتح: '+esc(date(d.created_at))+'</span></div><h3>'+esc(d.subject)+'</h3><p><strong>التصنيف:</strong> '+esc(d.category)+'</p><p>'+esc(d.description)+'</p><p><strong>الحالة:</strong> '+esc(labels[d.status]||d.status)+'</p>'+(d.resolution_note?'<p><strong>آخر ملاحظة:</strong> '+esc(d.resolution_note)+'</p>':'')+(closed?'':'<form class="review-form" data-review-form="'+esc(d.id)+'"><label>الإجراء<select name="status" required>'+(d.status==='open'?'<option value="in_review">بدء المراجعة</option>':'')+'<option value="resolved">حل النزاع</option><option value="rejected">رفض النزاع</option></select></label><label>ملاحظة المشرف<textarea name="note" minlength="5" maxlength="1000" required placeholder="اكتب ملخص المراجعة أو سبب القرار"></textarea></label><div class="review-actions"><button class="primary" type="submit">حفظ القرار</button></div><p class="error" data-review-error></p></form>')+'</article>';
 }).join('');
}
async function load(){
 if(!token||busy)return;
 busy=true;notice('جارٍ تحميل القائمة…');
 try{const result=await api('/v1/admin/disputes?status='+encodeURIComponent(activeStatus));render(result.disputes||[]);notice('تم تحديث القائمة. عدد الحالات: '+(result.disputes||[]).length)}
 catch(error){notice('تعذر تحميل النزاعات: '+error.message,true);$('disputeList').innerHTML='<div class="empty">تعذر تحميل البيانات. تحقق من الاتصال وصلاحية الحساب.</div>'}
 finally{busy=false}
}
$('adminLoginForm').addEventListener('submit',async event=>{
 event.preventDefault();$('adminLoginError').textContent='';
 const button=event.currentTarget.querySelector('button');button.disabled=true;let issuedToken='';
 try{
  const result=await api('/v1/auth/login',{method:'POST',body:JSON.stringify({identity:$('adminIdentityInput').value.trim(),password:$('adminPassword').value,device_label:'لوحة إدارة نزاعات المجد'})});
  issuedToken=result.token||'';
  if(result.actor?.kind!=='shipping_admin'||result.actor?.state!=='approved')throw new Error('يلزم حساب مشرف شحن معتمد.');
  token=issuedToken;$('adminPassword').value='';$('adminIdentity').textContent=result.actor.display_name||'مشرف الشحن';$('adminLogin').hidden=true;$('adminWorkspace').hidden=false;$('adminLogout').hidden=false;await load();
 }catch(error){token='';if(issuedToken)try{await fetch('/v1/auth/logout',{method:'POST',headers:{authorization:'Bearer '+issuedToken},cache:'no-store'})}catch{}$('adminLoginError').textContent='تعذر الدخول: '+error.message}
 finally{button.disabled=false}
});
document.querySelectorAll('[data-status]').forEach(button=>button.addEventListener('click',()=>{activeStatus=button.dataset.status;document.querySelectorAll('[data-status]').forEach(item=>item.classList.toggle('active',item===button));load()}));
$('adminRefresh').addEventListener('click',load);
$('disputeList').addEventListener('submit',async event=>{
 const form=event.target.closest('[data-review-form]');if(!form)return;event.preventDefault();
 const submit=form.querySelector('button[type="submit"]'),errorNode=form.querySelector('[data-review-error]');
 const data=new FormData(form),status=String(data.get('status')||''),note=String(data.get('note')||'').trim();
 if(!['in_review','resolved','rejected'].includes(status)||note.length<5||note.length>1000){errorNode.textContent='اختر إجراءً واكتب ملاحظة من 5 إلى 1000 حرف.';return}
 submit.disabled=true;errorNode.textContent='';
 try{await api('/v1/admin/disputes/'+encodeURIComponent(form.dataset.reviewForm)+'/review',{method:'POST',body:JSON.stringify({status,note})});notice('تم حفظ قرار المراجعة بنجاح.');await load()}
 catch(error){errorNode.textContent='تعذر حفظ القرار: '+error.message;submit.disabled=false}
});
$('adminLogout').addEventListener('click',async()=>{
 const current=token;token='';
 if(current)try{await fetch('/v1/auth/logout',{method:'POST',headers:{authorization:'Bearer '+current},cache:'no-store'})}catch{}
 $('adminWorkspace').hidden=true;$('adminLogin').hidden=false;$('adminLogout').hidden=true;$('adminIdentity').textContent='غير مسجل';$('disputeList').innerHTML='';notice('');$('adminIdentityInput').value='';$('adminPassword').value='';
});
