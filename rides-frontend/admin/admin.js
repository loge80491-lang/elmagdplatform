import {initializeApp} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {getFirestore,collection,doc,getDoc,getDocs,query,orderBy,limit,runTransaction,serverTimestamp} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import {resolveFirebaseEnvironment} from "../firebase-environment.mjs";
const firebaseEnvironment=resolveFirebaseEnvironment(window.location.search);
const firebaseConfigModule=await import(firebaseEnvironment==="staging"?"../firebase-config.staging.js":"../firebase-config.js");
const {firebaseConfig}=firebaseConfigModule;
if(firebaseEnvironment==="staging"&&firebaseConfig.projectId!=="elmaged-staging-30153"){
  throw new Error("رفض تشغيل لوحة Staging: معرّف مشروع Firebase غير مطابق.");
}
const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app);
const $=id=>document.getElementById(id);let data=null,checking=false;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const adminRef=uid=>doc(db,"adminUsers",uid);
async function isAdminUser(user){
  if(!user)return false;
  const snap=await getDoc(adminRef(user.uid));
  const d=snap.exists()?snap.data():{};
  return d.enabled===true&&d.role==="admin"&&String(d.email||"").toLowerCase()===String(user.email||"").toLowerCase();
}
$("loginBtn").onclick=async()=>{$("loginMsg").textContent="جارٍ التحقق…";try{await signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value);await checkAdmin();}catch(e){$("loginMsg").textContent="تعذر الدخول: "+(e.code||e.message);}};
async function checkAdmin(){
  if(checking||!auth.currentUser)return;checking=true;
  try{if(!(await isAdminUser(auth.currentUser))){$("loginMsg").textContent="هذا الحساب غير مسجل كمسؤول في سجل الصلاحيات.";await signOut(auth);return;}
    $("login").hidden=true;$("dashboard").hidden=false;$("logout").hidden=false;await refresh();
  }catch(e){$("loginMsg").textContent="تعذر التحقق من صلاحية الإدارة: "+e.message;await signOut(auth);}
  finally{checking=false;}
}
onAuthStateChanged(auth,async u=>{if(!u){$("login").hidden=false;$("dashboard").hidden=true;$("logout").hidden=true;}else await checkAdmin();});
$("logout").onclick=()=>signOut(auth);$("refresh").onclick=refresh;
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.hidden=true);$(b.dataset.tab).hidden=false;});
async function refresh(){
  $("status").textContent="تحميل البيانات…";
  try{
    const [captains,users,trips,settings]=await Promise.all([
      getDocs(query(collection(db,"captains"),limit(250))),
      getDocs(query(collection(db,"users"),limit(250))),
      getDocs(query(collection(db,"trips"),orderBy("requestedAt","desc"),limit(250))),
      getDoc(doc(db,"adminSettings","main"))
    ]);
    const rows=s=>s.docs.map(d=>({id:d.id,...d.data()}));
    const settingData=settings.exists()?settings.data():{};
    data={captains:rows(captains),users:rows(users),trips:rows(trips),commissionPercent:settingData.commissionPercent??0,
      tariff:{tariffEnabled:false}};
    render();$("status").textContent="تم تحديث البيانات من Firestore.";
  }catch(e){$("status").textContent="تعذر تحميل البيانات: "+e.message;}
}
async function adminTransaction(action,targetId,patch,extra={}){
  const actor=auth.currentUser.uid,audit=doc(collection(db,"adminAudit"));
  await runTransaction(db,async tx=>{
    const target=doc(db,action==="captain_status"?"captains":"users",targetId);
    const snap=await tx.get(target);if(!snap.exists())throw new Error("الحساب غير موجود");
    tx.update(target,{...patch,adminUpdatedBy:actor});
    tx.set(audit,{actor,action,targetId,...extra,at:serverTimestamp()});
  });
}
function render(){
  renderCaptains();renderAccounts();renderTrips();renderFinance();
}
function renderCaptains(){
  const el=$("captains");
  el.innerHTML="<h2>طلبات الكباتن وإدارتهم</h2>"+(data.captains||[]).map(c=>`<div class="item"><b>${esc(c.displayName||c.id)}</b> <span class="pill">${esc(c.verificationStatus||"pending")}</span><p>UID: ${esc(c.id)} · ${esc(c.phone||"لا يوجد هاتف")}</p><div class="actions"><button data-cap="${esc(c.id)}" data-state="verified">موافقة</button><button class="secondary" data-cap="${esc(c.id)}" data-state="rejected">رفض</button><button class="danger" data-cap="${esc(c.id)}" data-state="suspended">إيقاف</button></div></div>`).join("")||"<p>لا توجد حسابات كباتن.</p>";
  el.querySelectorAll("[data-cap]").forEach(b=>b.onclick=async()=>{if(!confirm("تأكيد تغيير حالة الكابتن؟"))return;try{await adminTransaction("captain_status",b.dataset.cap,{verificationStatus:b.dataset.state,availability:"offline",adminUpdatedAt:serverTimestamp()},{status:b.dataset.state});await refresh();}catch(e){alert(e.message);}});
}
function renderAccounts(){
  const el=$("accounts"),items=[...(data.users||[]).map(x=>({...x,kind:"customer"})),...(data.captains||[]).map(x=>({...x,kind:"captain"}))];
  el.innerHTML="<h2>حظر وإلغاء حظر الحسابات</h2>"+items.map(x=>`<div class="item"><b>${esc(x.displayName||x.id)}</b> <span class="pill">${x.blocked?"محظور":"نشط"}</span><p>${x.kind==="captain"?"كابتن":"عميل"} · UID: ${esc(x.id)}</p><button class="${x.blocked?"secondary":"danger"}" data-user="${esc(x.id)}" data-kind="${x.kind}" data-block="${!x.blocked}">${x.blocked?"إلغاء الحظر":"حظر الحساب"}</button></div>`).join("");
  el.querySelectorAll("[data-user]").forEach(b=>b.onclick=async()=>{
    const reason=prompt("سبب الإجراء (اختياري):")||"",blocked=b.dataset.block==="true",kind=b.dataset.kind;
    try{
      const actor=auth.currentUser.uid,audit=doc(collection(db,"adminAudit")),target=doc(db,kind==="captain"?"captains":"users",b.dataset.user);
      await runTransaction(db,async tx=>{const snap=await tx.get(target);if(!snap.exists())throw new Error("الحساب غير موجود");
        const patch={blocked,blockedReason:reason.slice(0,250),blockedAt:serverTimestamp(),adminUpdatedBy:actor};
        if(kind==="captain")patch.availability="offline";
        tx.update(target,patch);tx.set(audit,{actor,action:"account_block",targetId:b.dataset.user,accountType:kind,blocked,reason:reason.slice(0,250),at:serverTimestamp()});
      });await refresh();
    }catch(e){alert(e.message);}
  });
}
function renderTrips(){
  const el=$("trips");
  el.innerHTML="<h2>متابعة الرحلات</h2>"+(data.trips||[]).map(t=>`<div class="item"><b>رحلة ${esc(t.id)}</b><span class="pill">${esc(t.state)}</span><p>العميل: ${esc(t.customerId)} · الكابتن: ${esc(t.captainId||"لم يُعيّن")}</p><p>الأجرة: ${esc(t.fare?.status==="tariff_not_active"?"التعريفة غير مفعّلة":(t.fare?.total??t.agreedPrice??"غير محددة"))} ${t.fare?.total!=null||t.agreedPrice!=null?"جنيه":""}</p></div>`).join("")||"<p>لا توجد رحلات.</p>";
}
function renderFinance(){
  const el=$("finance");
  el.innerHTML=`<h2>نظام تسعير الرحلات</h2>
    <p class="muted">لا توجد تعريفة تلقائية. كل كابتن يرسل السعر الذي يحدده، والعميل يختار العرض المناسب. السعر المختار يُثبت في الرحلة.</p>
    <hr><h2>العمولة</h2><label>نسبة العمولة %<input id="commission" type="number" min="0" max="50" step="0.1" value="${esc(data.commissionPercent)}"></label><button id="saveCommission">حفظ النسبة</button>
    <hr><h2>المحافظ</h2><p class="muted">الشحن المالي وتعديل الأرصدة معطلان في هذه النسخة.</p>`;
  el.querySelector("#saveCommission").onclick=async()=>{
    const value=Number($("commission").value);if(!Number.isFinite(value)||value<0||value>50){alert("النسبة يجب أن تكون بين 0 و50.");return;}
    const actor=auth.currentUser.uid,ref=doc(db,"adminSettings","main"),audit=doc(collection(db,"adminAudit"));
    try{await runTransaction(db,async tx=>{tx.set(ref,{commissionPercent:value,updatedAt:serverTimestamp(),updatedBy:actor},{merge:true});tx.set(audit,{actor,action:"commission_update",commissionPercent:value,at:serverTimestamp()});});await refresh();}
    catch(e){alert(e.message);}
  };
}
