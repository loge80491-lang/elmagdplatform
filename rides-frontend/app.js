import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocFromServer, enableNetwork, setDoc, updateDoc, addDoc, serverTimestamp, runTransaction, collection, query, where, orderBy, onSnapshot, limit } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-functions.js";
import { firebaseConfig } from "./firebase-config.js";
import { resolveLoginProfile } from "./auth-profile.mjs";
import L from "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/+esm";

const required=["apiKey","authDomain","projectId","appId"];
if(required.some(k=>!firebaseConfig[k]||firebaseConfig[k].startsWith("REPLACE_"))) {
  document.querySelector("#authMessage").textContent="يلزم إعداد firebase-config.js بقيم Web App الصحيحة من مشروع Firebase.";
  throw new Error("Firebase web config is incomplete");
}
const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getFirestore(app), functions=getFunctions(app);
async function readProfileDocuments(uid){
 await enableNetwork(db);
 const reads=await Promise.allSettled([
  getDocFromServer(doc(db,"users",uid)),
  getDocFromServer(doc(db,"captains",uid))
 ]);
 const failed=reads.find(result=>result.status==="rejected");
 if(failed){
  const cause=failed.reason||{};
  const error=new Error(cause.message||"Firestore profile read failed");
  error.code=cause.code||"firestore/read-failed";
  error.firestoreCause=cause;
  throw error;
 }
 return {userSnap:reads[0].value,captainSnap:reads[1].value};
}
const call=name=>async data=>{
 try{return await httpsCallable(functions,name)(data);}
 catch(error){
  if(["functions/internal","functions/not-found","functions/unavailable"].includes(error.code)){
   const blocked=new Error("خدمة الرحلات هذه تحتاج خادم Cloud Functions، وهو غير متاح على خطة Firebase Spark الحالية. تم تسجيل الدخول، لكن تنفيذ هذه العملية غير متاح حتى تجهيز خادم متوافق.");
   blocked.code=error.code;
   throw blocked;
  }
  throw error;
 }
};
const $=id=>document.getElementById(id);
let user=null, profile=null, pickup=null, destination=null, selectedVehicleType="car", selectionMode="pickup", requestMap=null, requestMarkers={}, activeTrip=null, stopOwnTrips=null, stopAvailableTrips=null, stopLocations=null, stopChat=null, stopOffers=null, chatTripId=null, watchId=null, watchTripId=null, presenceWatchId=null, lastPresenceGpsAt=0, lastGpsAt=0, registrationInProgress=false, adminLoginInProgress=false, requestedAuthMode="login", liveMap=null, liveMapTripId=null, liveMarkers={}, phoneSaveWarning=false;
const show=(id,on)=>$(id).classList.toggle("hidden",!on);
const msg=(id,s)=>$(id).textContent=s;
const requestId=()=>crypto.randomUUID();
async function saveContactPhone(uid,rawPhone,role){
 let phone=String(rawPhone).replace(/[^0-9]/g,"");
 if(phone.startsWith("0"))phone="20"+phone.slice(1);
 if(phone.length<10||phone.length>15)throw new Error("رقم واتساب يجب أن يكون من 10 إلى 15 رقمًا.");
 const collectionName=role==="captain"?"captains":"users";
 await updateDoc(doc(db,collectionName,uid),{phone,phoneUpdatedAt:serverTimestamp()});
}
const acceptTripDirect=async tripId=>{
 const tripRef=doc(db,"trips",tripId), captainRef=doc(db,"captains",user.uid), eventRef=doc(db,"tripEvents",tripId,"events","accept_"+user.uid), locationRef=doc(db,"tripLocations",tripId);
 await runTransaction(db,async tx=>{
  const [trip,captain,event]=await Promise.all([tx.get(tripRef),tx.get(captainRef),tx.get(eventRef)]);
  if(!trip.exists())throw new Error("الرحلة غير موجودة."); const d=trip.data();
  if(event.exists()){if(event.data().actorId===user.uid&&d.captainId===user.uid&&d.state!=="requested")return;throw new Error("سبق استخدام طلب القبول.");}
  if(d.state!=="requested"||d.captainId)throw new Error("الرحلة لم تعد متاحة.");
  if(!captain.exists()||captain.data().role!=="captain"||captain.data().verificationStatus!=="verified"||captain.data().availability!=="online")throw new Error("القبول متاح للكابتن المعتمد والمتصل فقط.");
  tx.update(tripRef,{captainId:user.uid,state:"accepted",acceptedAt:serverTimestamp()});
  tx.set(eventRef,{actorId:user.uid,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(locationRef,{customerId:d.customerId,captainId:user.uid,updatedAt:serverTimestamp()},{merge:true});
 });
};
const offerPriceDirect=async(tripId,price)=>{
 const tripRef=doc(db,"trips",tripId), captainRef=doc(db,"captains",user.uid), offerRef=doc(db,"trips",tripId,"offers",user.uid);
 await runTransaction(db,async tx=>{
  const [trip,captain,old]=await Promise.all([tx.get(tripRef),tx.get(captainRef),tx.get(offerRef)]);
  if(!trip.exists()||trip.data().state!=="requested"||trip.data().captainId)throw new Error("الرحلة لم تعد متاحة للعروض.");
  if(!captain.exists()||captain.data().role!=="captain"||captain.data().verificationStatus!=="verified"||captain.data().availability!=="online")throw new Error("تقديم العروض متاح للكباتن المعتمدين والمتصلين فقط.");
  if(old.exists()){if(old.data().captainId===user.uid)return;throw new Error("سبق إرسال عرض لهذه الرحلة من حسابك.");}
  tx.set(offerRef,{captainId:user.uid,captainName:String(captain.data().displayName||"كابتن").slice(0,100),price:Math.round(price*100)/100,status:"pending",requestId:requestId(),createdAt:serverTimestamp()});
 });
};
const respondToOfferDirect=async(tripId,captainId,decision)=>{
 const tripRef=doc(db,"trips",tripId), offerRef=doc(db,"trips",tripId,"offers",captainId), eventRef=doc(db,"tripEvents",tripId,"events","offer_"+captainId+"_"+decision), captainRef=doc(db,"captains",captainId), locationRef=doc(db,"tripLocations",tripId);
 await runTransaction(db,async tx=>{
  const [trip,offer,event]=await Promise.all([tx.get(tripRef),tx.get(offerRef),tx.get(eventRef)]);
  if(!trip.exists()||trip.data().customerId!==user.uid)throw new Error("الرد متاح لصاحب الرحلة فقط."); const d=trip.data();
  if(event.exists()){if(event.data().actorId===user.uid&&event.data().captainId===captainId)return;throw new Error("سبق تسجيل الرد على هذا العرض.");}
  if(d.state!=="requested"||d.captainId||!offer.exists()||offer.data().status!=="pending")throw new Error("العرض لم يعد متاحًا.");
  if(decision==="reject"){tx.update(offerRef,{status:"rejected",respondedAt:serverTimestamp()});tx.set(eventRef,{actorId:user.uid,captainId,from:"offer_pending",to:"offer_rejected",at:serverTimestamp()});return;}
  const captain=await tx.get(captainRef); if(!captain.exists()||captain.data().role!=="captain"||captain.data().verificationStatus!=="verified")throw new Error("حساب الكابتن لم يعد معتمدًا.");
  const price=offer.data().price;
  tx.update(tripRef,{captainId,state:"accepted",agreedPrice:price,acceptedAt:serverTimestamp(),acceptedOfferId:captainId});
  tx.update(offerRef,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(eventRef,{actorId:user.uid,captainId,price,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(locationRef,{customerId:user.uid,captainId,updatedAt:serverTimestamp()},{merge:true});
 });
};
const point=(lat,lng)=>({lat:Number(lat),lng:Number(lng)});
const validPoint=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=-90&&p.lat<=90&&p.lng>=-180&&p.lng<=180;
const mapLink=p=>`https://www.google.com/maps?q=${encodeURIComponent(p.lat+","+p.lng)}`;
function stopLive(){if(stopOffers){stopOffers();stopOffers=null;}if(stopChat){stopChat();stopChat=null;}chatTripId=null;if(watchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(watchId);watchId=null;watchTripId=null;if(stopLocations){stopLocations();stopLocations=null;}liveMarkers={};liveMapTripId=null;if(liveMap){liveMap.remove();liveMap=null;}}
function setBusy(btn,busy){if(btn)btn.disabled=busy;}
function updateRequestRoute(){
 if(requestMarkers.destination)requestMarkers.destination.remove();
 if(destination)requestMarkers.destination=L.marker([destination.lat,destination.lng]).addTo(requestMap).bindPopup("الوجهة");
 if(requestMarkers.pickup)requestMarkers.pickup.remove();
 if(pickup)requestMarkers.pickup=L.marker([pickup.lat,pickup.lng]).addTo(requestMap).bindPopup("نقطة الانطلاق");
 if(pickup&&destination)requestMap.fitBounds([[pickup.lat,pickup.lng],[destination.lat,destination.lng]],{padding:[35,35],maxZoom:16});
}
function initRequestMap(){
 if(requestMap)return;
 requestMap=L.map("requestMap").setView([30.0444,31.2357],11);
 L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(requestMap);
 requestMap.on("click",e=>{
  const selected=point(e.latlng.lat,e.latlng.lng);
  if(selectionMode==="pickup"){pickup=selected;msg("pickupStatus","تم تحديد نقطة الانطلاق من الخريطة.");}
  else{destination=selected;msg("pickupStatus","تم تحديد الوجهة من الخريطة.");}
  msg("selectionStatus",selectionMode==="pickup"?"تم حفظ نقطة الانطلاق. يمكنك الآن اختيار الوجهة.":"تم حفظ الوجهة. يمكنك تعديلها بالضغط على الخريطة.");
  updateRequestRoute();
 });
}
async function searchLocation(kind){
 const input=$(kind==="pickup"?"pickupAddress":"destinationAddress");
 const button=$(kind==="pickup"?"searchPickup":"searchDestination");
 const address=input.value.trim();
 if(address.length<3){msg("pickupStatus","اكتب اسم مكان أو شارع أو منطقة للبحث.");return;}
 button.disabled=true;msg("pickupStatus","جاري البحث عن "+(kind==="pickup"?"نقطة الانطلاق":"الوجهة")+"…");
 try{
  const url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=eg&q="+encodeURIComponent(address);
  const response=await fetch(url,{headers:{Accept:"application/json"}});
  if(!response.ok)throw new Error("تعذر الاتصال بخدمة البحث.");
  const results=await response.json();
  if(!results.length)throw new Error("لم نعثر على العنوان. جرّب اسمًا أوضح أو اختر النقطة من الخريطة.");
  const found=results[0], selected=point(found.lat,found.lon);
  if(kind==="pickup")pickup=selected;else destination=selected;
  msg("pickupStatus","تم العثور على: "+found.display_name);
  requestMap.setView([selected.lat,selected.lng],16);updateRequestRoute();
 }catch(error){msg("pickupStatus",error.message||"تعذر البحث عن العنوان.");}
 finally{button.disabled=false;}
}
document.querySelectorAll(".vehicle-card").forEach(card=>card.addEventListener("click",()=>{
 selectedVehicleType=card.dataset.vehicle;
 document.querySelectorAll(".vehicle-card").forEach(item=>{
  const selected=item===card;item.classList.toggle("selected",selected);item.setAttribute("aria-pressed",String(selected));
 });
}));
$("pickPickup").onclick=()=>{selectionMode="pickup";msg("selectionStatus","وضع اختيار نقطة الانطلاق: اضغط على المكان المطلوب في الخريطة.");};
$("pickDestination").onclick=()=>{selectionMode="destination";msg("selectionStatus","وضع اختيار الوجهة: اضغط على المكان المطلوب في الخريطة.");};
$("searchPickup").onclick=()=>searchLocation("pickup");
$("searchDestination").onclick=()=>searchLocation("destination");
$("pickupAddress").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();searchLocation("pickup");}});
$("destinationAddress").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();searchLocation("destination");}});

function setAuthMode(mode){
 requestedAuthMode=mode==="register"?"register":"login";
 const registering=requestedAuthMode==="register";
 $("contactPhone").required=registering;
 $("contactPhone").setAttribute("aria-required",String(registering));
 $("loginMode").classList.toggle("secondary",registering);
 $("registerMode").classList.toggle("secondary",!registering);
 $("loginMode").setAttribute("aria-pressed",String(!registering));
 $("registerMode").setAttribute("aria-pressed",String(registering));
 $("displayNameLabel").classList.toggle("hidden",!registering);
 $("displayName").required=registering;
 $("password").autocomplete=registering?"new-password":"current-password";
 $("authSubmit").textContent=registering?"إنشاء الحساب":"تسجيل الدخول";
 msg("authMessage","");
}
$("loginMode").addEventListener("click",()=>setAuthMode("login"));
$("registerMode").addEventListener("click",()=>setAuthMode("register"));
setAuthMode("login");
$("togglePassword").addEventListener("click",()=>{
 const field=$("password"), visible=field.type==="password";
 field.type=visible?"text":"password";
 $("togglePassword").textContent=visible?"إخفاء":"إظهار";
 $("togglePassword").setAttribute("aria-label",visible?"إخفاء كلمة المرور":"إظهار كلمة المرور");
 $("togglePassword").setAttribute("aria-pressed",String(visible));
});

// Run authentication directly from each button click. This avoids relying on WebView form submitter behavior.
async function handleAuth(mode,btn){
 if(registrationInProgress)return;
 if(!$("authForm").reportValidity())return;
 registrationInProgress=true;
 const authButtons=[...document.querySelectorAll('#authForm button[type="submit"]')];
 authButtons.forEach(button=>setBusy(button,true));
 try{
  const email=$("email").value.trim(), password=$("password").value, role=$("role").value, name=$("displayName").value.trim(), contactPhone=$("contactPhone").value.trim();
  if(mode==="register"){
   const digits=contactPhone.replace(/\D/g,"");
   if(digits.length<10||digits.length>15)throw new Error("أدخل رقم هاتف صحيحًا من 10 إلى 15 رقمًا قبل إنشاء الحساب.");
  }
  let credential;
  if(mode==="register"&&role==="admin")throw new Error("حساب الإدارة لا يُنشأ من التطبيق. استخدم حساب الإدارة المعتمد.");
  if(mode==="login"&&role==="admin"){
   adminLoginInProgress=true;
   credential=await signInWithEmailAndPassword(auth,email,password);
   const adminSnap=await getDoc(doc(db,"adminUsers",credential.user.uid));
   const adminData=adminSnap.exists()?adminSnap.data():{};
   const allowed=adminData.enabled===true&&adminData.role==="admin"&&String(adminData.email||"").toLowerCase()===String(credential.user.email||"").toLowerCase();
   if(!allowed){await signOut(auth);adminLoginInProgress=false;throw new Error("هذا الحساب غير معتمد كمسؤول في Firebase.");}
   window.location.replace("./admin/index.html");
   return;
  }
  if(mode==="register"&&!name)throw new Error("اكتب الاسم الكامل لإنشاء الحساب.");
  if(mode==="register"){
   try{
    credential=await createUserWithEmailAndPassword(auth,email,password);
   }catch(createError){
    // Recover an interrupted first registration: Auth may exist even if the profile write did not finish.
    if(createError.code!=="auth/email-already-in-use")throw createError;
    credential=await signInWithEmailAndPassword(auth,email,password);
   }
  }else{
   credential=await signInWithEmailAndPassword(auth,email,password);
  }
  const u=credential.user;
  let {userSnap:snap,captainSnap}=await readProfileDocuments(u.uid);
  let profilePlan=resolveLoginProfile({
   userProfile:snap.exists()?snap.data():null,
   captainProfile:captainSnap.exists()?captainSnap.data():null,
   selectedRole:role
  });
  if(profilePlan.action==="create-customer"){
   const recoveredName=name||u.displayName||email.split("@")[0]||"عميل";
   await setDoc(doc(db,"users",u.uid),{displayName:recoveredName,role:"customer",createdAt:serverTimestamp()});
   ({userSnap:snap,captainSnap}=await readProfileDocuments(u.uid));
   profilePlan=resolveLoginProfile({userProfile:snap.exists()?snap.data():null,captainProfile:captainSnap.exists()?captainSnap.data():null,selectedRole:role});
  }else if(profilePlan.action==="create-captain"){
   const recoveredName=name||u.displayName||email.split("@")[0]||"كابتن";
   await setDoc(doc(db,"captains",u.uid),{displayName:recoveredName,role:"captain",verificationStatus:"pending",availability:"offline",createdAt:serverTimestamp()});
   ({userSnap:snap,captainSnap}=await readProfileDocuments(u.uid));
   profilePlan=resolveLoginProfile({userProfile:snap.exists()?snap.data():null,captainProfile:captainSnap.exists()?captainSnap.data():null,selectedRole:role});
  }
  if(profilePlan.action==="missing")throw new Error("لا يوجد ملف حساب مرتبط بهذا البريد. اختر إنشاء حساب جديد أو تواصل مع الإدارة.");
  if(profilePlan.action==="role-mismatch")throw new Error("نوع الحساب لا يطابق الحساب المسجل. اختر النوع الصحيح.");
  if(profilePlan.action!=="use")throw new Error("تعذر استعادة ملف الحساب. أعد المحاولة بعد التأكد من الاتصال.");
  if(profilePlan.role!==role)throw new Error("هذا الحساب مسجل كـ"+(profilePlan.role==="captain"?"كابتن":"عميل")+"؛ اختر نوع الحساب الصحيح.");
  if(contactPhone){
   try{await saveContactPhone(u.uid,contactPhone,role);}
   catch(phoneError){
    phoneSaveWarning=true;
    console.warn("Contact phone could not be saved:",phoneError.code||phoneError.message);
    if(mode==="register")throw new Error("تم إنشاء بيانات الدخول، لكن تعذر حفظ رقم الهاتف. سجّل الدخول مرة أخرى ثم أضف الرقم.");
   }
  }
  await hydrateUser(u);
 }catch(err){
  adminLoginInProgress=false;
  registrationInProgress=false;
  if(err?.code==="unavailable"||err?.code==="permission-denied"||/client is offline|failed to get document/i.test(err?.message||"")){
   console.error("Firestore profile lookup failed:",err?.code,err?.message,err?.firestoreCause);
   const code=err?.code||"firestore/unknown";
   const explanation=code==="permission-denied"?"قواعد Firestore رفضت قراءة ملف الحساب.":"تعذر على التطبيق الوصول إلى Firestore.";
   msg("authMessage","تم التحقق من البريد وكلمة المرور، لكن "+explanation+"\nرمز التشخيص: "+code+"\nلا تغيّر كلمة المرور؛ أرسل رمز التشخيص للدعم.");
   return;
  }
  const messages={"auth/invalid-credential":"رفض Firebase بيانات الدخول. لا يمكن الجزم أن كلمة المرور وحدها هي السبب؛ تأكد من استخدام البريد نفسه الذي سُجل به الحساب في نسخة Staging، ومن اختيار نوع الحساب الصحيح.","auth/user-not-found":"لم يعثر Firebase على حساب بهذا البريد في مشروع Staging الحالي. تأكد من البريد المستخدم عند إنشاء الحساب.","auth/wrong-password":"Firebase أفاد بأن كلمة المرور غير صحيحة.","auth/email-already-in-use":"هذا البريد مسجل بالفعل. استخدم «تسجيل الدخول».","auth/weak-password":"كلمة المرور ضعيفة؛ استخدم 8 أحرف على الأقل.","auth/invalid-email":"صيغة البريد الإلكتروني غير صحيحة.","auth/operation-not-allowed":"تسجيل البريد وكلمة المرور غير مفعّل في Firebase Authentication."};
  const detail=err?.code?`\\nرمز التشخيص: ${err.code}`:"";
  msg("authMessage",(messages[err.code]||err.message||"تعذر إتمام العملية.")+detail);
 }finally{
  registrationInProgress=false;
  authButtons.forEach(button=>setBusy(button,false));
 }
}
$("authForm").addEventListener("submit",e=>{e.preventDefault();handleAuth(requestedAuthMode,$("authSubmit"));});
$("resetPassword").onclick=async()=>{
 const email=$("email").value.trim();
 if(!email){msg("authMessage","اكتب البريد الإلكتروني أولًا ثم اضغط «نسيت كلمة المرور؟».");$("email").focus();return;}
 const btn=$("resetPassword");setBusy(btn,true);
 try{await sendPasswordResetEmail(auth,email);msg("authMessage","إذا كان البريد مسجلًا، فسيصلك رابط إعادة تعيين كلمة المرور. افحص الوارد والرسائل غير المرغوب فيها.");}
 catch(err){const messages={"auth/invalid-email":"صيغة البريد الإلكتروني غير صحيحة.","auth/too-many-requests":"تمت محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.","auth/network-request-failed":"تعذر الاتصال بالإنترنت. أعد المحاولة بعد التأكد من الاتصال."};msg("authMessage",messages[err.code]||"تعذر إرسال رابط الاستعادة. حاول لاحقًا.");}
 finally{setBusy(btn,false);}
};
$("signOut").onclick=()=>signOut(auth);
$("captainOnline").onclick=async()=>{const next=profile?.availability==="online"?"offline":"online";$("captainOnline").disabled=true;try{if(next==="online"&&!navigator.geolocation)throw new Error("يلزم تفعيل خدمة الموقع لاستقبال الرحلات القريبة.");const r=await call("setCaptainAvailability")({availability:next});profile.availability=r.data.availability;msg("captainStatus",next==="online"?"متصل — جارٍ تحديد موقعك لاستقبال الرحلات القريبة":"غير متصل — لن تصلك طلبات جديدة");$("captainOnline").textContent=next==="online"?"إيقاف استقبال الرحلات":"تفعيل استقبال الرحلات";if(next==="online"){startCaptainPresenceWatch();subscribeCaptainTrips();}else{stopCaptainPresenceWatch();if(stopAvailableTrips){stopAvailableTrips();stopAvailableTrips=null;}}}catch(e){alert(e.message||"تعذر تغيير حالة الإتاحة.");}finally{$("captainOnline").disabled=false;}};
$("useMyLocation").onclick=()=>new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(pos=>{pickup=point(pos.coords.latitude,pos.coords.longitude);msg("pickupStatus","تم تحديد موقع الانطلاق من GPS.");if(requestMap){requestMap.setView([pickup.lat,pickup.lng],16);updateRequestRoute();}resolve();},reject,{enableHighAccuracy:true,timeout:15000})).catch(()=>msg("pickupStatus","تعذر تحديد الموقع. تحقق من إذن الموقع."));
$("requestTrip").onclick=async()=>{
 const btn=$("requestTrip");setBusy(btn,true);
 try{if(!pickup)throw new Error("اضغط «موقعي الحالي» لتحديد نقطة الانطلاق.");if(!validPoint(destination))throw new Error("ابحث عن الوجهة أو اضغط على موقعها في الخريطة.");
 const tripId=requestId();
 const tripRef=doc(db,"trips",tripId), eventRef=doc(db,"tripEvents",tripId,"events","created"), locationRef=doc(db,"tripLocations",tripId);
 await runTransaction(db,async tx=>{
  const existing=await tx.get(tripRef);
  if(existing.exists()){
   const current=existing.data();
   const samePoint=(a,b)=>a&&b&&Number(a.lat)===Number(b.lat)&&Number(a.lng)===Number(b.lng);
   if(current.customerId!==user.uid||!samePoint(current.pickup,pickup)||!samePoint(current.destination,destination))
    throw new Error("معرّف طلب الرحلة مستخدم لطلب مختلف.");
   return;
  }
  tx.set(tripRef,{customerId:user.uid,captainId:null,pickup,destination,vehicleType:selectedVehicleType,state:"requested",requestedAt:serverTimestamp()});
  tx.set(eventRef,{actorId:user.uid,from:null,to:"requested",at:serverTimestamp()});
  tx.set(locationRef,{customerId:user.uid,captainId:null,createdAt:serverTimestamp()});
 });
 await loadTrip(tripId);}
 catch(e){alert(e.message||"تعذر طلب الرحلة.");}finally{setBusy(btn,false);}
};
async function loadTrip(id){const snap=await getDoc(doc(db,"trips",id));if(!snap.exists())return;activeTrip={id,...snap.data()};renderTrip();}
function renderTrip(){
 if(!activeTrip)return;const customer=profile?.role==="customer", box=customer?"customerTrip":"captainTrip";show(box,true);
 const el=$(box), t=activeTrip, names={requested:"بانتظار كابتن",accepted:"تم قبول الرحلة",arrived:"الكابتن وصل",started:"الرحلة بدأت",finished:"انتهت الرحلة",cancelled:"أُلغيت الرحلة"};
 el.innerHTML=`<strong>حالة الرحلة: ${names[t.state]||t.state}</strong><p>نوع المركبة: ${{car:"سيارة",motorcycle:"موتوسيكل",large_car:"سيارة كبيرة"}[t.vehicleType]||"غير محدد"}</p><p>رقم الرحلة: ${t.id}</p>${t.agreedPrice!=null?`<p>السعر المتفق عليه: ${t.agreedPrice} جنيه</p>`:""}<p>نقطة الانطلاق: <a target="_blank" rel="noopener" href="${mapLink(t.pickup)}">فتح على الخريطة</a></p><p>الوجهة: <a target="_blank" rel="noopener" href="${mapLink(t.destination)}">فتح على الخريطة</a></p>${t.fare?`<p>الأجرة التجريبية: ${t.fare.total} ${t.fare.currency} — ليست تعريفة تشغيل معتمدة.</p>`:""}`;
 if(customer&&["requested","accepted","arrived"].includes(t.state))addAction(el,"إلغاء الرحلة","cancelled");
 if(!customer&&t.state==="accepted")addAction(el,"وصلت لموقع العميل","arrived");
 if(!customer&&t.state==="arrived")addAction(el,"بدء الرحلة","started");
 if(!customer&&t.state==="started")addAction(el,"إنهاء الرحلة","finished");
 if(customer&&t.state==="requested")subscribeCustomerOffers(t);else if(stopOffers){stopOffers();stopOffers=null;}
 if(["accepted","arrived","started"].includes(t.state))showTripContacts(el,t);
 renderTripChat(el,t);
 startLocationTracking();
}

async function showTripContacts(el,t){
 const section=document.createElement("section");section.className="trip-contacts";
 const heading=document.createElement("h3");heading.textContent="التواصل مع الطرف الآخر";section.append(heading);el.append(section);
 try{
  const result=await call("getTripContacts")({tripId:t.id});
  const other=profile?.role==="customer"?result.data.captain:result.data.customer;
  const label=profile?.role==="customer"?"الكابتن":"العميل";
  const name=document.createElement("p");name.textContent=label+": "+(other.name||"غير مسجل");section.append(name);
  if(other.phone){
   const phone=document.createElement("a");phone.href="tel:+"+other.phone;phone.textContent="اتصال هاتفي";phone.className="contact-link";section.append(phone);
   const link=document.createElement("a");link.href="https://wa.me/"+other.phone;link.target="_blank";link.rel="noopener noreferrer";link.textContent="محادثة واتساب";link.className="contact-link";section.append(link);
  }else{const note=document.createElement("p");note.className="muted";note.textContent="لا يوجد رقم هاتف مسجل للطرف الآخر.";section.append(note);}
  const chatNote=document.createElement("p");chatNote.className="muted";chatNote.textContent="استخدم الدردشة الداخلية للرسائل. قد تُطبق تكلفة شركة الاتصالات على الاتصال الهاتفي.";section.append(chatNote);
 }catch(e){const note=document.createElement("p");note.className="muted";note.textContent="تعذر تحميل بيانات التواصل: "+(e.message||"");section.append(note);}
}

function renderTripChat(el,t){
 if(stopChat){stopChat();stopChat=null;}chatTripId=null;
 const box=document.createElement("section");box.className="trip-chat";
 const heading=document.createElement("h3");heading.textContent="محادثة الرحلة";box.append(heading);
 const active=["accepted","arrived","started"].includes(t.state);
 if(!active){const note=document.createElement("p");note.className="muted";note.textContent="تُتاح المحادثة بعد قبول الرحلة، وتُغلق عند انتهائها أو إلغائها.";box.append(note);el.append(box);return;}
 const list=document.createElement("div");list.className="chat-messages";list.setAttribute("aria-live","polite");box.append(list);
 const form=document.createElement("form");form.className="chat-form";
 const input=document.createElement("input");input.type="text";input.maxLength=1000;input.autocomplete="off";input.placeholder="اكتب رسالة للطرف الآخر";input.setAttribute("aria-label","رسالة المحادثة");input.required=true;
 const send=document.createElement("button");send.type="submit";send.textContent="إرسال";form.append(input,send);box.append(form);el.append(box);
 chatTripId=t.id;
 const messagesQuery=query(collection(db,"trips",t.id,"messages"),orderBy("createdAt","desc"),limit(100));
 stopChat=onSnapshot(messagesQuery,snap=>{
  if(chatTripId!==t.id)return;
  list.replaceChildren();
  [...snap.docs].reverse().forEach(item=>{
   const data=item.data(), row=document.createElement("div");
   row.className="chat-message"+(data.senderId===user?.uid?" mine":"");
   const who=document.createElement("strong");who.textContent=data.senderId===user?.uid?"أنت":"الطرف الآخر";
   const body=document.createElement("p");body.textContent=typeof data.text==="string"?data.text:"";
   row.append(who,body);list.append(row);
  });
  list.scrollTop=list.scrollHeight;
 },err=>{const note=document.createElement("p");note.className="muted";note.textContent="تعذر تحميل المحادثة: "+err.message;list.replaceChildren(note);});
 form.addEventListener("submit",async event=>{
  event.preventDefault();const text=input.value.trim();if(!text||text.length>1000||chatTripId!==t.id)return;
  send.disabled=true;input.disabled=true;
  try{
   await addDoc(collection(db,"trips",t.id,"messages"),{senderId:user.uid,text,createdAt:serverTimestamp()});
   input.value="";input.focus();
  }catch(err){alert("تعذر إرسال الرسالة. تأكد أن الرحلة ما زالت نشطة. "+(err.message||""));}
  finally{send.disabled=false;input.disabled=false;}
 });
}

function addAction(el,label,nextState){const b=document.createElement("button");b.textContent=label;b.onclick=async()=>{b.disabled=true;try{const result=await call("advanceTrip")({tripId:activeTrip.id,nextState,requestId:requestId()});activeTrip.state=result.data.state;await loadTrip(activeTrip.id);}catch(e){alert(e.message||"تعذر تحديث حالة الرحلة.");b.disabled=false;}};el.append(b);}
function startLocationTracking(){
 if(!activeTrip||!["accepted","arrived","started"].includes(activeTrip.state)){stopLive();return;}
 if(watchId!==null&&watchTripId!==activeTrip.id){navigator.geolocation?.clearWatch(watchId);watchId=null;watchTripId=null;}
 if(stopLocations)stopLocations();
 stopLocations=onSnapshot(doc(db,"tripLocations",activeTrip.id),snap=>{
  const d=snap.exists()?snap.data():null;if(!d){msg("liveStatus","بانتظار أول تحديث للموقع.");return;}
  msg("liveStatus","تحديث مباشر لموقعي الطرفين عند توفر الإشارة.");
  const el=$("locations");el.replaceChildren();
  if(liveMap&&liveMapTripId!==activeTrip.id){liveMap.remove();liveMap=null;liveMarkers={};}if(!liveMap){liveMap=L.map("liveMap").setView([d.captain?.lat??d.customer?.lat??30.0444,d.captain?.lng??d.customer?.lng??31.2357],14);liveMapTripId=activeTrip.id;L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(liveMap);}
  for(const [key,label] of [["captain","موقع الكابتن"],["customer","موقع العميل"]])if(d[key]?.lat!=null){const pos=[d[key].lat,d[key].lng];if(!liveMarkers[key])liveMarkers[key]=L.marker(pos).addTo(liveMap).bindPopup(label);else liveMarkers[key].setLatLng(pos);const row=document.createElement("div");row.className="location";const a=document.createElement("a");a.href=mapLink(d[key]);a.target="_blank";a.rel="noopener";a.textContent=label+" — فتح على الخريطة";row.append(a);el.append(row);}
  const pts=["captain","customer"].map(k=>d[k]).filter(v=>v&&Number.isFinite(v.lat)&&Number.isFinite(v.lng)).map(v=>[v.lat,v.lng]);if(pts.length>1)liveMap.fitBounds(pts,{padding:[30,30],maxZoom:16});else if(pts.length===1)liveMap.setView(pts[0],15);
 });
 if(watchId===null&&navigator.geolocation){
  const trackingTripId=activeTrip.id;watchTripId=trackingTripId;
  watchId=navigator.geolocation.watchPosition(async pos=>{
   if(activeTrip?.id!==trackingTripId||!["accepted","arrived","started"].includes(activeTrip?.state))return;
   if(Date.now()-lastGpsAt<4000)return;lastGpsAt=Date.now();
   const location=point(pos.coords.latitude,pos.coords.longitude);
   try{await call(profile.role==="captain"?"updateCaptainLocation":"updateCustomerLocation")({tripId:trackingTripId,location});}catch(e){console.warn("Location update rejected",e.code||e.message);}
  },e=>{if(watchTripId===trackingTripId){if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;watchTripId=null;}msg("liveStatus","تعذر الحصول على الموقع: "+e.message);},{enableHighAccuracy:true,maximumAge:3000,timeout:12000});
 }
}
function subscribeCustomerOffers(t){
 if(stopOffers)stopOffers();
 const host=document.createElement("section");host.className="trip-offers";
 const heading=document.createElement("h3");heading.textContent="عروض أسعار الكباتن";host.append(heading);
 $("customerTrip").append(host);
 stopOffers=onSnapshot(query(collection(db,"trips",t.id,"offers"),orderBy("createdAt","asc")),snap=>{
  host.replaceChildren(heading);
  if(snap.empty){const p=document.createElement("p");p.className="muted";p.textContent="لم تصل عروض أسعار بعد.";host.append(p);return;}
  snap.forEach(item=>{const d=item.data(),row=document.createElement("div");row.className="trip";
   const title=document.createElement("strong");title.textContent=d.captainName||"كابتن";
   const amount=document.createElement("p");amount.textContent="السعر: "+Number(d.price).toFixed(2)+" جنيه";
   const state=document.createElement("p");state.className="muted";state.textContent=d.status==="pending"?"بانتظار قرارك":d.status==="accepted"?"تم قبول العرض":"العرض غير متاح";row.append(title,amount,state);
   if(d.status==="pending"&&t.state==="requested"){
    const accept=document.createElement("button");accept.textContent="قبول العرض";accept.onclick=async()=>{accept.disabled=true;try{await respondToOfferDirect(t.id,item.id,"accept");await loadTrip(t.id);}catch(e){accept.disabled=false;alert(e.message||"تعذر قبول العرض.");}};
    const reject=document.createElement("button");reject.textContent="رفض";reject.className="secondary";reject.onclick=async()=>{reject.disabled=true;try{await respondToOfferDirect(t.id,item.id,"reject");}catch(e){reject.disabled=false;alert(e.message||"تعذر رفض العرض.");}};row.append(accept,reject);
   } host.append(row);
  });
 },err=>{const p=document.createElement("p");p.textContent="تعذر تحميل العروض: "+err.message;host.append(p);});
}

function startCaptainPresenceWatch(){
 if(presenceWatchId!==null||!navigator.geolocation||profile?.role!=="captain"||profile?.availability!=="online")return;
 presenceWatchId=navigator.geolocation.watchPosition(async pos=>{
  if(profile?.role!=="captain"||profile?.availability!=="online")return;
  if(Date.now()-lastPresenceGpsAt<8000)return;
  lastPresenceGpsAt=Date.now();
  try{await call("updateCaptainPresence")({location:point(pos.coords.latitude,pos.coords.longitude)});}
  catch(e){console.warn("Captain presence update rejected",e.code||e.message);}
 },e=>msg("captainStatus","تعذر تحديد موقعك لاستقبال الرحلات: "+e.message),{enableHighAccuracy:true,maximumAge:5000,timeout:15000});
}
function stopCaptainPresenceWatch(){
 if(presenceWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(presenceWatchId);
 presenceWatchId=null;
}
function subscribeCaptainTrips(){
 if(stopAvailableTrips)stopAvailableTrips();
 let stopped=false,loading=false;
 const refresh=async()=>{
  if(stopped||loading)return;loading=true;
  try{
   const result=await call("listNearbyTrips")({});
   if(stopped)return;
   const el=$("availableTrips");el.replaceChildren();
   const trips=result.data.trips||[];
   if(!trips.length){el.textContent="لا توجد رحلات قريبة متاحة الآن.";return;}
   for(const t of trips){
    const card=document.createElement("div");card.className="trip";
    const title=document.createElement("strong");title.textContent="طلب رحلة قريب — "+Number(t.distanceKm).toFixed(1)+" كم";
    const p1=document.createElement("p");p1.textContent="نقطة الانطلاق: ";
    const a1=document.createElement("a");a1.target="_blank";a1.rel="noopener";a1.href=mapLink(t.pickup);a1.textContent="عرض الموقع";p1.append(a1);
    const p2=document.createElement("p");p2.textContent="الوجهة: ";
    const a2=document.createElement("a");a2.target="_blank";a2.rel="noopener";a2.href=mapLink(t.destination);a2.textContent="عرض الموقع";p2.append(a2);
    const controls=document.createElement("div");controls.className="actions";
    const accept=document.createElement("button");accept.textContent="قبول الرحلة";
    accept.onclick=async()=>{accept.disabled=true;try{await acceptTripDirect(t.id);await loadTrip(t.id);}catch(e){accept.disabled=false;alert(e.message||"لم تعد الرحلة متاحة.");}};
    const price=document.createElement("input");price.type="number";price.min="1";price.max="1000000";price.step="0.01";price.placeholder="السعر بالجنيه";
    const offer=document.createElement("button");offer.type="button";offer.textContent="عرض سعر";offer.className="secondary";
    offer.onclick=async()=>{const value=Number(price.value);if(!Number.isFinite(value)||value<=0||value>1000000){alert("أدخل سعرًا صحيحًا.");return;}offer.disabled=true;try{await offerPriceDirect(t.id,value);offer.textContent="تم إرسال العرض";price.disabled=true;}catch(e){offer.disabled=false;alert(e.message||"تعذر إرسال العرض.");}};
    controls.append(accept,price,offer);card.append(title,p1,p2,controls);el.append(card);
   }
  }catch(e){if(!stopped)msg("captainStatus","تعذر تحميل الرحلات القريبة: "+(e.message||""));}
  finally{loading=false;}
 };
 refresh();const timer=setInterval(refresh,10000);
 stopAvailableTrips=()=>{stopped=true;clearInterval(timer);};
}
async function hydrateUser(u){
 user=u;if(!u){stopLive();if(stopOwnTrips)stopOwnTrips();if(stopAvailableTrips)stopAvailableTrips();stopOwnTrips=null;stopAvailableTrips=null;activeTrip=null;profile=null;show("auth",true);show("app",false);return;}
 try{
  const {userSnap:us,captainSnap:cs}=await readProfileDocuments(u.uid);
  profile=us.exists()?us.data():cs.exists()?{role:"captain",...cs.data()}:null;
  if(profile?.blocked===true){msg("authMessage","هذا الحساب موقوف. تواصل مع إدارة المجد.");await signOut(auth);return;}
  if(!profile){show("auth",true);show("app",false);msg("authMessage","تم تسجيل الدخول، لكن ملف الحساب غير مكتمل. اختر «تسجيل الدخول» لإصلاح الملف تلقائيًا، أو تواصل مع الإدارة إذا كان الحساب لكابتن.");return;}
  show("auth",false);show("app",true);msg("welcome","مرحبًا "+(profile.displayName||u.email)+(phoneSaveWarning?" — تعذر حفظ رقم واتساب؛ يمكنك إعادة إدخاله لاحقًا.":""));
  if(profile.role==="customer"){show("customerBox",true);initRequestMap();setTimeout(()=>requestMap.invalidateSize(),150);show("captainBox",false);msg("accountState","حساب عميل");}
  else {show("customerBox",false);show("captainBox",true);msg("accountState","حساب كابتن");if(profile.verificationStatus!=="verified"){msg("captainStatus","حسابك قيد مراجعة الإدارة. لن تظهر الرحلات قبل اعتمادك.");$("captainOnline").disabled=true;return;}$("captainOnline").disabled=false;$("captainOnline").textContent=profile.availability==="online"?"إيقاف استقبال الرحلات":"تفعيل استقبال الرحلات";if(profile.availability==="online"){msg("captainStatus","متصل — جارٍ تحديد موقعك لاستقبال الرحلات القريبة");startCaptainPresenceWatch();subscribeCaptainTrips();}else{stopCaptainPresenceWatch();msg("captainStatus","غير متصل — فعّل استقبال الرحلات عند الاستعداد.");}}
  const field=profile.role==="customer"?"customerId":"captainId";
  const q=query(collection(db,"trips"),where(field,"==",u.uid),orderBy("requestedAt","desc"));
  if(stopOwnTrips)stopOwnTrips();stopOwnTrips=onSnapshot(q,s=>{const d=s.docs[0];if(d)loadTrip(d.id);});
 }catch(e){msg("authMessage",e.message||"تعذر تحميل الحساب.");}
}
onAuthStateChanged(auth,u=>{if(registrationInProgress||adminLoginInProgress)return;hydrateUser(u);});