import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, addDoc, serverTimestamp, Timestamp, runTransaction, collection, getDocs, query, where, orderBy, onSnapshot, limit, increment } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { resolveFirebaseEnvironment } from "./firebase-environment.mjs";

const firebaseEnvironment = resolveFirebaseEnvironment(window.location.search);
const firebaseConfigModule = await import(firebaseEnvironment === "staging"
  ? "./firebase-config.staging.js"
  : "./firebase-config.js");
const { firebaseConfig } = firebaseConfigModule;
if (firebaseEnvironment === "staging" && firebaseConfig.projectId !== "elmaged-staging-30153") {
  throw new Error("رفض تشغيل Staging: معرّف مشروع Firebase لا يطابق مشروع الاختبار المعتمد.");
}
import L from "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/+esm";

const required=["apiKey","authDomain","projectId","appId"];
if(required.some(k=>!firebaseConfig[k]||firebaseConfig[k].startsWith("REPLACE_"))) {
  document.querySelector("#authMessage").textContent="يلزم إعداد firebase-config.js بقيم Web App الصحيحة من مشروع Firebase.";
  throw new Error("Firebase web config is incomplete");
}
const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getFirestore(app);
const $=id=>document.getElementById(id);
const environmentLabel=$("identity");
if(environmentLabel) environmentLabel.textContent=firebaseEnvironment === "staging"
 ? "بيئة الاختبار: " + firebaseConfig.projectId
 : "بيئة الإنتاج";
let user=null, profile=null, captainLocation=null, captainLocationUpdatedAt=0, captainWatchId=null, captainRefreshTimer=null, lastCaptainLocationAt=0, pickup=null, destination=null, selectedVehicleType="car", selectionMode="pickup", requestMap=null, requestMarkers={}, activeTrip=null, stopOwnTrips=null, stopAvailableTrips=null, stopLocations=null, stopChat=null, stopOffers=null, chatTripId=null, watchId=null, watchTripId=null, lastGpsAt=0, gpsWritePending=false, gpsShareRequested=false, gpsShareButton=null, registrationInProgress=false, liveMap=null, liveMapTripId=null, liveMapHasFit=false, liveMarkers={}, phoneSaveWarning=false;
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
const offerPriceDirect=async(tripId,price)=>{
 const tripRef=doc(db,"trips",tripId), captainRef=doc(db,"captains",user.uid), offerRef=doc(db,"trips",tripId,"offers",user.uid);
 await runTransaction(db,async tx=>{
  // Do not read the private trip document before customer selection.
  const [captain,old]=await Promise.all([tx.get(captainRef),tx.get(offerRef)]);
  if(!captain.exists()||captain.data().role!=="captain"||captain.data().verificationStatus!=="verified"||captain.data().availability!=="online")throw new Error("تقديم العروض متاح للكباتن المعتمدين والمتصلين فقط.");
  if(old.exists()){if(old.data().captainId===user.uid)return;throw new Error("سبق إرسال عرض لهذه الرحلة من حسابك.");}
  // Firestore rules validate the current trip state and the atomic revision bump via get/getAfter.
  tx.update(tripRef,{offersRevision:increment(1)});
  tx.set(offerRef,{captainId:user.uid,captainName:String(captain.data().displayName||"كابتن").slice(0,100),price:Math.round(price*100)/100,status:"pending",requestId:requestId(),createdAt:serverTimestamp()});
 });
};
const respondToOfferDirect=async(tripId,captainId,decision)=>{
 const tripRef=doc(db,"trips",tripId), offerRef=doc(db,"trips",tripId,"offers",captainId), eventRef=doc(db,"tripEvents",tripId,"events","offer_"+captainId+"_"+decision), captainRef=doc(db,"captains",captainId), locationRef=doc(db,"tripLocations",tripId);
 for(let attempt=0;attempt<4;attempt++){
  const [offersSnapshot,tripSnapshot]=await Promise.all([getDocs(query(collection(db,"trips",tripId,"offers"))),getDoc(tripRef)]);
  if(!tripSnapshot.exists())throw new Error("الرحلة غير موجودة.");
  const capturedRevision=Number(tripSnapshot.data().offersRevision||0);
  try{
   await runTransaction(db,async tx=>{
    const [trip,offer,event,...allOffers]=await Promise.all([tx.get(tripRef),tx.get(offerRef),tx.get(eventRef),...offersSnapshot.docs.map(item=>tx.get(item.ref))]);
    if(!trip.exists()||trip.data().customerId!==user.uid)throw new Error("الرد متاح لصاحب الرحلة فقط."); const d=trip.data();
    if(event.exists()){if(event.data().actorId===user.uid&&event.data().captainId===captainId)return;throw new Error("سبق تسجيل الرد على هذا العرض.");}
    if(d.state!=="requested"||d.captainId||!offer.exists()||offer.data().status!=="pending")throw new Error("العرض لم يعد متاحًا.");
    if(decision==="reject"){tx.update(offerRef,{status:"rejected",respondedAt:serverTimestamp()});tx.set(eventRef,{actorId:user.uid,captainId,from:"offer_pending",to:"offer_rejected",at:serverTimestamp()});return;}
    if(Number(d.offersRevision||0)!==capturedRevision){const stale=new Error("تغيرت قائمة العروض؛ جاري تحديثها.");stale.code="offers/stale-snapshot";throw stale;}
    const captain=await tx.get(captainRef); if(!captain.exists()||captain.data().role!=="captain"||captain.data().verificationStatus!=="verified")throw new Error("حساب الكابتن لم يعد معتمدًا.");
    const price=offer.data().price;
    tx.update(tripRef,{captainId,state:"accepted",agreedPrice:price,acceptedAt:serverTimestamp(),acceptedOfferId:captainId,offersStatus:"closed"});
    allOffers.forEach(item=>{if(item.id===captainId)tx.update(item.ref,{status:"accepted",respondedAt:serverTimestamp()});else if(item.data().status==="pending")tx.update(item.ref,{status:"closed",respondedAt:serverTimestamp()});});
    tx.set(eventRef,{actorId:user.uid,captainId,price,from:"requested",to:"accepted",at:serverTimestamp()});
    tx.set(locationRef,{customerId:user.uid,captainId,updatedAt:serverTimestamp()},{merge:true});
   });
   return;
  }catch(error){if(error.code==="offers/stale-snapshot"&&attempt<3)continue;throw error;}
 }
 throw new Error("تغيرت العروض أكثر من مرة؛ حدّث القائمة وحاول مجددًا.");
};
const point=(lat,lng)=>({lat:Number(lat),lng:Number(lng)});
const validPoint=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=-90&&p.lat<=90&&p.lng>=-180&&p.lng<=180;
const mapLink=p=>`https://www.google.com/maps?q=${encodeURIComponent(p.lat+","+p.lng)}`;
const distanceKm=(a,b)=>{const rad=x=>x*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng),v=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;return 6371*2*Math.atan2(Math.sqrt(v),Math.sqrt(1-v));};
function stopCaptainLocationUpdates(){if(captainWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(captainWatchId);if(captainRefreshTimer!==null)clearInterval(captainRefreshTimer);captainWatchId=null;captainRefreshTimer=null;}
function startCaptainLocationUpdates(){
 if(!navigator.geolocation||captainRefreshTimer!==null)return;
 captainRefreshTimer=setInterval(()=>{
  if(profile?.role!=="captain"||profile.availability!=="online"||!user)return;
  navigator.geolocation.getCurrentPosition(async pos=>{
   const next=point(pos.coords.latitude,pos.coords.longitude);if(!validPoint(next))return;
   const movedKm=validPoint(captainLocation)?distanceKm(captainLocation,next):Infinity;
   captainLocation=next;lastCaptainLocationAt=Date.now();
   try{
     await setDoc(doc(db,"captainLocations",user.uid),{captainId:user.uid,...next,updatedAt:serverTimestamp()});
     const saved=await getDoc(doc(db,"captainLocations",user.uid));
     captainLocationUpdatedAt=saved.data()?.updatedAt?.toMillis?.()??0;
     subscribeCaptainTrips();
    }
   catch(e){console.warn("Captain location refresh failed:",e.code||e.message);}
  },()=>{}, {enableHighAccuracy:false,maximumAge:30000,timeout:15000});
 },60000);
}
function stopLive(){if(stopOffers){stopOffers();stopOffers=null;}if(stopChat){stopChat();stopChat=null;}chatTripId=null;if(watchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(watchId);watchId=null;watchTripId=null;gpsShareRequested=false;gpsShareButton=null;if(stopLocations){stopLocations();stopLocations=null;}liveMarkers={};liveMapTripId=null;liveMapHasFit=false;if(liveMap){liveMap.remove();liveMap=null;}}
function setBusy(btn,busy){btn.disabled=busy;}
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

let requestedAuthMode="login";
$("authForm").querySelectorAll('button[type="submit"][name="authMode"]').forEach(button=>{
 button.addEventListener("click",()=>{requestedAuthMode=button.value;});
});
$("authForm").addEventListener("submit",async e=>{
 e.preventDefault();
 const mode=e.submitter?.value||requestedAuthMode||"login";
 const btn=e.submitter||$("authForm").querySelector('button[type="submit"][value="'+mode+'"]');
 requestedAuthMode="login";
 if(btn)setBusy(btn,true);
 msg("authMessage",""); registrationInProgress=true; phoneSaveWarning=false;
 try{
  const email=$("email").value.trim(), password=$("password").value, role=$("role").value, name=$("displayName").value.trim();
  if(mode==="register"&&!name)throw new Error("اكتب الاسم الكامل لإنشاء الحساب.");
  let credential;
  if(mode==="register"){
   credential=await createUserWithEmailAndPassword(auth,email,password);
   const u=credential.user;
   if(role==="captain"){
    await setDoc(doc(db,"captains",u.uid),{displayName:name,role:"captain",verificationStatus:"pending",availability:"offline",createdAt:serverTimestamp()});
   }else{
    await setDoc(doc(db,"users",u.uid),{displayName:name,role:"customer",createdAt:serverTimestamp()});
   }
  }else{
   credential=await signInWithEmailAndPassword(auth,email,password);
  }
  const u=credential.user, userRef=doc(db,"users",u.uid), snap=await getDoc(userRef), captainSnap=await getDoc(doc(db,"captains",u.uid));
  if(!snap.exists()&&captainSnap.exists()&&role!=="captain")throw new Error("هذا الحساب مسجل ككابتن؛ اختر نوع الحساب الصحيح.");
  if(!snap.exists()&&!captainSnap.exists())throw new Error("لا يوجد ملف حساب مرتبط بهذا البريد. اختر «إنشاء حساب جديد» أولًا.");
  if(snap.exists()&&snap.data().role!==role)throw new Error("نوع الحساب لا يطابق الحساب المسجل. اختر النوع الصحيح.");
  const contactPhone=$("contactPhone").value.trim();
  if(contactPhone){try{await saveContactPhone(u.uid,contactPhone,role);}catch(phoneError){phoneSaveWarning=true;console.warn("WhatsApp number could not be saved:",phoneError.code||phoneError.message);}}
  registrationInProgress=false;
  await hydrateUser(u);
 }catch(err){
  registrationInProgress=false;
  const messages={"auth/invalid-credential":"البريد الإلكتروني أو كلمة المرور غير صحيحة. إذا لم يكن لديك حساب، اختر «إنشاء حساب جديد».","auth/user-not-found":"لا يوجد حساب بهذا البريد. اختر «إنشاء حساب جديد».","auth/wrong-password":"كلمة المرور غير صحيحة.","auth/email-already-in-use":"هذا البريد مسجل بالفعل. استخدم «تسجيل الدخول».","auth/weak-password":"كلمة المرور ضعيفة؛ استخدم 8 أحرف على الأقل.","auth/invalid-email":"صيغة البريد الإلكتروني غير صحيحة.","auth/operation-not-allowed":"تسجيل البريد وكلمة المرور غير مفعّل في Firebase Authentication."};
  msg("authMessage",messages[err.code]||err.message||"تعذر إتمام العملية.");
 }finally{if(btn)setBusy(btn,false);}
});
$("signOut").onclick=()=>signOut(auth);
$("captainOnline").onclick=async()=>{const next=profile?.availability==="online"?"offline":"online";$("captainOnline").disabled=true;try{if(next==="online"){if(!navigator.geolocation)throw new Error("يلزم السماح بتحديد موقعك لعرض الرحلات القريبة.");const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:60000}));captainLocation=point(pos.coords.latitude,pos.coords.longitude);if(!validPoint(captainLocation))throw new Error("تعذر قراءة موقع صالح.");await setDoc(doc(db,"captainLocations",user.uid),{captainId:user.uid,...captainLocation,updatedAt:serverTimestamp()});
 const saved=await getDoc(doc(db,"captainLocations",user.uid));
 captainLocationUpdatedAt=saved.data()?.updatedAt?.toMillis?.()??0;
 lastCaptainLocationAt=captainLocationUpdatedAt;}await updateDoc(doc(db,"captains",user.uid),{availability:next,updatedAt:serverTimestamp()});profile.availability=next;msg("captainStatus",next==="online"?"متصل — استقبال طلبات الاختبار يعتمد على تشغيل موزّع Staging المحلي.":"غير متصل — لن تصلك طلبات جديدة");$("captainOnline").textContent=next==="online"?"إيقاف استقبال الرحلات":"تفعيل استقبال الرحلات";if(next==="online"){startCaptainLocationUpdates();subscribeCaptainTrips();}else{stopCaptainLocationUpdates();if(stopAvailableTrips){stopAvailableTrips();stopAvailableTrips=null;}}}catch(e){alert(e.message||"تعذر تغيير حالة الإتاحة.");}finally{$("captainOnline").disabled=false;}};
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
  tx.set(tripRef,{customerId:user.uid,captainId:null,pickup,pickupLat:pickup.lat,pickupLng:pickup.lng,destination,vehicleType:selectedVehicleType,state:"requested",offersRevision:0,requestedAt:serverTimestamp()});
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
 el.innerHTML=`<strong>حالة الرحلة: ${names[t.state]||t.state}</strong><p>نوع المركبة: ${{car:"سيارة",motorcycle:"موتوسيكل",large_car:"سيارة كبيرة"}[t.vehicleType]||"غير محدد"}</p><p>رقم الرحلة: ${t.id}</p>${t.agreedPrice!=null?`<p>السعر المتفق عليه: ${t.agreedPrice} جنيه</p>`:""}<p>نقطة الانطلاق: <a target="_blank" rel="noopener" href="${mapLink(t.pickup)}">فتح على الخريطة</a></p><p>الوجهة: <a target="_blank" rel="noopener" href="${mapLink(t.destination)}">فتح على الخريطة</a></p>`;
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
 const heading=document.createElement("h3");heading.textContent="التواصل مع الطرف الآخر";section.append(heading);
 const note=document.createElement("p");note.className="muted";
 note.textContent="مشاركة أرقام الهاتف والاتصال المباشر متوقفة في النسخة التجريبية دون خادم. استخدم الدردشة الداخلية داخل التطبيق.";
 section.append(note);el.append(section);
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

async function transitionTripDirect(tripId,nextState){
 const tripRef=doc(db,"trips",tripId), eventRef=doc(db,"tripEvents",tripId,"events","state_"+nextState);
 await runTransaction(db,async tx=>{
  const [trip,event]=await Promise.all([tx.get(tripRef),tx.get(eventRef)]);
  if(!trip.exists())throw new Error("الرحلة غير موجودة.");
  const d=trip.data();
  if(event.exists())throw new Error("تم تسجيل هذا الانتقال من قبل.");
  const customerCancel=nextState==="cancelled"&&d.customerId===user.uid&&["requested","accepted","arrived"].includes(d.state);
  const captainAdvance=d.captainId===user.uid&&profile?.role==="captain"&&
   ((d.state==="accepted"&&nextState==="arrived")||(d.state==="arrived"&&nextState==="started")||(d.state==="started"&&nextState==="finished"));
  if(!customerCancel&&!captainAdvance)throw new Error("هذا الانتقال غير مسموح لهذا الحساب أو لحالة الرحلة الحالية.");
  tx.update(tripRef,{state:nextState,stateUpdatedAt:serverTimestamp()});
  tx.set(eventRef,{actorId:user.uid,from:d.state,to:nextState,at:serverTimestamp()});
 });
}
function addAction(el,label,nextState){
 const btn=document.createElement("button");btn.type="button";btn.textContent=label;
 btn.onclick=async()=>{btn.disabled=true;try{await transitionTripDirect(activeTrip.id,nextState);await loadTrip(activeTrip.id);}
 catch(e){btn.disabled=false;alert(e.message||"تعذر تحديث حالة الرحلة.");}};
 el.append(btn);
}
function beginTripGpsSharing(tripId,shareButton){
 gpsShareRequested=true;gpsShareButton=shareButton||gpsShareButton;
 if(!navigator.geolocation){gpsShareRequested=false;msg("liveStatus","هذا الجهاز أو المتصفح لا يدعم تحديد الموقع.");return;}
 if(watchId!==null&&watchTripId===tripId){msg("liveStatus","مشاركة موقعك مفعّلة لهذه الرحلة.");return;}
 if(watchId!==null)navigator.geolocation.clearWatch(watchId);
 watchTripId=tripId;lastGpsAt=0;
 msg("liveStatus","بانتظار إذن الموقع وتحديد أول نقطة...");
 watchId=navigator.geolocation.watchPosition(async pos=>{
  if(!activeTrip||activeTrip.id!==tripId||!["accepted","arrived","started"].includes(activeTrip.state))return;
  const now=Date.now();if(now-lastGpsAt<5000||gpsWritePending)return;
  const lat=pos.coords.latitude,lng=pos.coords.longitude,accuracy=Number(pos.coords.accuracy||0);
  if(!validPoint({lat,lng})||accuracy>10000)return;
  gpsWritePending=true;lastGpsAt=now;
  try{
   await setDoc(doc(db,"tripLocations",tripId,"positions",user.uid),{
    actorId:user.uid,lat,lng,accuracy,updatedAt:serverTimestamp(),expiresAt:Timestamp.fromDate(new Date(Date.now()+24*60*60*1000))
   },{merge:true});
   msg("liveStatus","مشاركة موقعك المباشر مفعّلة للطرف الآخر في الرحلة.");
  }catch(e){
   const transient=["unavailable","deadline-exceeded"].includes(e.code);
   if(transient)msg("liveStatus","الاتصال بالخادم متوقف مؤقتًا؛ سنحاول استئناف مشاركة الموقع عند عودة الاتصال.");
   else{gpsShareRequested=false;msg("liveStatus","تعذر إرسال الموقع: "+(e.message||"تحقق من صلاحية الرحلة."));}
   if(watchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(watchId);
   watchId=null;watchTripId=null;
   if(shareButton){shareButton.disabled=false;shareButton.textContent=transient?"إعادة الاتصال ومتابعة المشاركة":"إعادة محاولة مشاركة موقعي";}
  }finally{gpsWritePending=false;}
 },err=>{
  const reason=err.code===1?"لم تسمح بإذن الموقع.":err.code===2?"تعذر تحديد موقع الجهاز.":"انتهت مهلة تحديد الموقع.";
  msg("liveStatus",reason+" يمكنك مراجعة إذن الموقع من إعدادات المتصفح.");
  if(watchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(watchId);
  watchId=null;watchTripId=null;gpsShareRequested=false;
  if(shareButton){shareButton.disabled=false;shareButton.textContent="إعادة محاولة مشاركة موقعي";}
 },{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
}
window.addEventListener("offline",()=>{if(gpsShareRequested)msg("liveStatus","الاتصال بالإنترنت منقطع؛ سيُستأنف إرسال الموقع عند عودته.");});
window.addEventListener("online",()=>{
 if(gpsShareRequested&&watchId===null&&activeTrip&&["accepted","arrived","started"].includes(activeTrip.state)){
  msg("liveStatus","عاد الاتصال؛ جارٍ استئناف مشاركة الموقع...");
  beginTripGpsSharing(activeTrip.id,gpsShareButton);
 }
});
function initLiveMap(tripId){
 if(liveMap&&liveMapTripId===tripId){setTimeout(()=>liveMap?.invalidateSize(),100);return;}
 if(liveMap){liveMap.remove();liveMap=null;}
 liveMarkers={};liveMapHasFit=false;liveMapTripId=tripId;
 liveMap=L.map("liveMap").setView([30.0444,31.2357],11);
 L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(liveMap);
 setTimeout(()=>liveMap?.invalidateSize(),150);
}
function startLocationTracking(){
 if(!activeTrip||!["accepted","arrived","started"].includes(activeTrip.state)){stopLive();return;}
 if(watchId!==null&&watchTripId!==activeTrip.id){navigator.geolocation.clearWatch(watchId);watchId=null;watchTripId=null;}
 if(stopLocations)stopLocations();
 initLiveMap(activeTrip.id);
 const el=$("locations");el.replaceChildren();
 const share=document.createElement("button");share.type="button";share.textContent=watchId!==null&&watchTripId===activeTrip.id?"مشاركة موقعي مفعّلة":"مشاركة موقعي المباشر";share.disabled=watchId!==null&&watchTripId===activeTrip.id;
 share.onclick=()=>{share.disabled=true;beginTripGpsSharing(activeTrip.id,share);share.textContent="مشاركة موقعي مفعّلة";};
 const note=document.createElement("p");note.className="muted";note.textContent="لا يبدأ إرسال موقعك إلا بعد ضغط الزر والسماح للموقع من المتصفح. يراه العميل والكابتن المرتبطان بهذه الرحلة فقط، أثناء الرحلة النشطة.";
 el.append(share,note);
 const positionData={},positionUnsubs=[],expiryTimers={};
 const renderPositions=()=>{
  for(const old of el.querySelectorAll("[data-position-row]"))old.remove();
  const bounds=[],visible=new Set();
  Object.entries(positionData).forEach(([uid,d])=>{
   if(!d||!d.expiresAt?.toMillis||d.expiresAt.toMillis()<=Date.now()||!validPoint(d)||d.actorId!==uid)return;
   visible.add(uid);
   const isCaptain=uid===activeTrip.captainId,label=isCaptain?"موقع الكابتن":"موقع العميل";
   const pos=[Number(d.lat),Number(d.lng)];bounds.push(pos);
   const color=isCaptain?"#d4af37":"#0f2040";
   if(liveMarkers[uid])liveMarkers[uid].setLatLng(pos);
   else liveMarkers[uid]=L.circleMarker(pos,{radius:9,color,weight:3,fillColor:color,fillOpacity:.8}).addTo(liveMap).bindPopup(label);
   const row=document.createElement("p");row.className="muted";row.dataset.positionRow="1";
   row.textContent=label+" — دقة تقريبية "+Math.round(Number(d.accuracy||0))+" متر ";
   const link=document.createElement("a");link.href="https://www.openstreetmap.org/?mlat="+encodeURIComponent(d.lat)+"&mlon="+encodeURIComponent(d.lng)+"#map=16/"+encodeURIComponent(d.lat)+"/"+encodeURIComponent(d.lng);link.target="_blank";link.rel="noopener noreferrer";link.textContent="فتح الخريطة";row.append(link);el.append(row);
  });
  Object.keys(liveMarkers).forEach(uid=>{if(!visible.has(uid)){liveMarkers[uid].remove();delete liveMarkers[uid];}});
  if(bounds.length&&!liveMapHasFit){liveMap.fitBounds(bounds,{padding:[35,35],maxZoom:16});liveMapHasFit=true;}
  if(!bounds.length)msg("liveStatus","الخريطة جاهزة. لا توجد نقاط مشاركة صالحة بعد؛ اطلب من الطرفين تفعيل مشاركة الموقع.");
 };
 const positionIds=[activeTrip.customerId,activeTrip.captainId].filter(Boolean);
 positionIds.forEach(uid=>{
  positionUnsubs.push(onSnapshot(doc(db,"tripLocations",activeTrip.id,"positions",uid),snap=>{
   const d=snap.exists()?snap.data():null;positionData[uid]=d;
   if(expiryTimers[uid])clearTimeout(expiryTimers[uid]);
   if(d?.expiresAt?.toMillis){
    const delay=Math.max(0,d.expiresAt.toMillis()-Date.now());
    expiryTimers[uid]=setTimeout(()=>{positionData[uid]=null;renderPositions();},delay+25);
   }
   renderPositions();
  },err=>msg("liveStatus","تعذر تحميل مواقع الرحلة: "+err.message)));
 });
 stopLocations=()=>{positionUnsubs.forEach(unsub=>unsub());Object.values(expiryTimers).forEach(clearTimeout);};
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
   const state=document.createElement("p");state.className="muted";state.textContent=d.status==="pending"?"متاح للاختيار":d.status==="accepted"?"تم اختيار هذا العرض":"العرض مرفوض أو غير متاح";row.append(title,amount,state);
   if(d.status==="pending"&&t.state==="requested"){
    const accept=document.createElement("button");accept.textContent="اختيار هذا السعر";accept.onclick=async()=>{if(!confirm("تأكيد اختيار الكابتن بهذا السعر؟ بعد التأكيد يصبح السعر هو المتفق عليه للرحلة."))return;accept.disabled=true;try{await respondToOfferDirect(t.id,item.id,"accept");await loadTrip(t.id);}catch(e){accept.disabled=false;alert(e.message||"تعذر اختيار العرض.");}};
    const reject=document.createElement("button");reject.textContent="رفض";reject.className="secondary";reject.onclick=async()=>{reject.disabled=true;try{await respondToOfferDirect(t.id,item.id,"reject");}catch(e){reject.disabled=false;alert(e.message||"تعذر رفض العرض.");}};row.append(accept,reject);
   } host.append(row);
  });
 },err=>{const p=document.createElement("p");p.textContent="تعذر تحميل العروض: "+err.message;host.append(p);});
}

function validDispatchInboxItem(value,expectedCaptainUid,nowMs=Date.now()){
 if(!value||typeof value!=="object"||value.captainUid!==expectedCaptainUid||typeof value.tripId!=="string"||!value.tripId.trim())return false;
 const p=value.pickup, keys=p&&typeof p==="object"?Object.keys(p):[];
 if(!p||keys.length!==2||!keys.includes("lat")||!keys.includes("lng")||!validPoint(p))return false;
 const locationAt=value.captainLocationUpdatedAt?.toMillis?.();
 if(!Number.isFinite(value.requestedAtMs)||!Number.isFinite(value.expiresAtMs)||!Number.isFinite(locationAt)||value.requestedAtMs>nowMs||nowMs-value.requestedAtMs>300000||value.expiresAtMs<=nowMs||value.expiresAtMs-nowMs>300000||value.expiresAtMs<=value.requestedAtMs||locationAt>nowMs||nowMs-locationAt>120000)return false;
 if(value.vehicleType!==undefined&&(typeof value.vehicleType!=="string"||!value.vehicleType.trim()||value.vehicleType.length>40))return false;
 if(value.distanceKm!==undefined&&(!Number.isFinite(value.distanceKm)||value.distanceKm<0||value.distanceKm>15.001))return false;
 return Object.keys(value).every(k=>["tripId","captainUid","pickup","requestedAtMs","expiresAtMs","captainLocationUpdatedAt","vehicleType","distanceKm"].includes(k));
}
function subscribeCaptainTrips(){
 if(stopAvailableTrips){stopAvailableTrips();stopAvailableTrips=null;}
 const el=$("availableTrips");if(!el)return;
 el.textContent="جاري انتظار الطلبات الآمنة…";
 if(!Number.isFinite(captainLocationUpdatedAt)||captainLocationUpdatedAt<=0){el.textContent="يتم تحديث موقع الكابتن قبل تحميل الطلبات.";return;}
 const inbox=query(collection(db,"captainDispatchInbox",user.uid,"items"),
  where("captainUid","==",user.uid),
  where("captainLocationUpdatedAt","==",Timestamp.fromMillis(captainLocationUpdatedAt)),
  where("expiresAtMs",">",Date.now()));
 stopAvailableTrips=onSnapshot(inbox,snapshot=>{
  el.replaceChildren();
  const now=Date.now(),items=snapshot.docs.map(d=>({id:d.id,data:d.data()}))
   .filter(x=>validDispatchInboxItem(x.data,user.uid,now)&&x.id===x.data.tripId)
   .sort((a,b)=>b.data.requestedAtMs-a.data.requestedAtMs);
  if(!items.length){el.textContent="لا توجد طلبات قريبة متاحة حاليًا.";return;}
  items.forEach(({id,data})=>{
   const row=document.createElement("article");row.className="trip";
   const title=document.createElement("strong");title.textContent="طلب رحلة قريب";
   const pickupText=document.createElement("p");pickupText.textContent="نقطة الاستلام التقريبية للطلب: "+data.pickup.lat.toFixed(5)+", "+data.pickup.lng.toFixed(5);
   const vehicle=document.createElement("p");vehicle.className="muted";vehicle.textContent="نوع المركبة: "+(data.vehicleType||"غير محدد");
   const expiry=document.createElement("p");expiry.className="muted";expiry.textContent="ينتهي الطلب خلال "+Math.max(0,Math.ceil((data.expiresAtMs-Date.now())/1000))+" ثانية";
   const price=document.createElement("input");price.type="number";price.min="1";price.max="1000000";price.step="0.01";price.placeholder="السعر بالجنيه";
   const offer=document.createElement("button");offer.textContent="إرسال عرض السعر";
   offer.onclick=async()=>{const amount=Number(price.value);if(!Number.isFinite(amount)||amount<=0||amount>1000000){alert("أدخل سعرًا صحيحًا أكبر من صفر.");return;}offer.disabled=true;try{await offerPriceDirect(id,amount);offer.textContent="تم إرسال العرض";price.disabled=true;}catch(error){offer.disabled=false;alert(error.message||"تعذر إرسال العرض.");}};
   row.append(title,pickupText,vehicle,expiry,price,offer);el.append(row);
  });
 },error=>{el.textContent="تعذر تحميل صندوق الطلبات الآمن: "+(error.message||"خطأ غير معروف");});
}
async function hydrateUser(u){
 user=u;if(!u){stopCaptainLocationUpdates();stopLive();if(stopOwnTrips)stopOwnTrips();if(stopAvailableTrips)stopAvailableTrips();stopOwnTrips=null;stopAvailableTrips=null;activeTrip=null;profile=null;show("auth",true);show("app",false);return;}
 try{
  const us=await getDoc(doc(db,"users",u.uid));const cs=await getDoc(doc(db,"captains",u.uid));
  const captainLoc=cs.exists()?await getDoc(doc(db,"captainLocations",u.uid)):null;
  captainLocation=captainLoc?.exists()?{lat:captainLoc.data().lat,lng:captainLoc.data().lng}:null;const locationTime=captainLoc?.exists()&&captainLoc.data().updatedAt?.toMillis?captainLoc.data().updatedAt.toMillis():0;captainLocationUpdatedAt=locationTime;lastCaptainLocationAt=locationTime; if(Date.now()-locationTime>120000)captainLocation=null;
  profile=us.exists()?us.data():cs.exists()?{role:"captain",...cs.data()}:null;
  if(profile?.blocked===true){msg("authMessage","هذا الحساب موقوف. تواصل مع إدارة المجد.");await signOut(auth);return;}
  if(!profile){msg("authMessage","لم يكتمل إعداد الحساب. سجّل خروجًا ثم أعد المحاولة.");await signOut(auth);return;}
  show("auth",false);show("app",true);msg("welcome","مرحبًا "+(profile.displayName||u.email)+(phoneSaveWarning?" — تعذر حفظ رقم واتساب؛ يمكنك إعادة إدخاله لاحقًا.":""));
  if(profile.role==="customer"){show("customerBox",true);initRequestMap();setTimeout(()=>requestMap.invalidateSize(),150);show("captainBox",false);msg("accountState","حساب عميل");}
  else {show("customerBox",false);show("captainBox",true);msg("accountState","حساب كابتن");if(profile.verificationStatus!=="verified"){msg("captainStatus","حسابك قيد مراجعة الإدارة. لن تظهر الرحلات قبل اعتمادك.");$("captainOnline").disabled=true;return;}$("captainOnline").disabled=false;$("captainOnline").textContent=profile.availability==="online"?"إيقاف استقبال الرحلات":"تفعيل استقبال الرحلات";if(profile.availability==="online"&&validPoint(captainLocation)){msg("captainStatus","متصل — ستظهر طلبات الاختبار عند تشغيل موزّع Staging المحلي.");startCaptainLocationUpdates();subscribeCaptainTrips();}else if(profile.availability==="online"){msg("captainStatus","حالة الاتصال محفوظة، لكن يلزم تحديث موقعك. أوقف الاستقبال ثم فعّله مجددًا.");}else{msg("captainStatus","غير متصل — فعّل استقبال الرحلات عند الاستعداد.");}}
  const field=profile.role==="customer"?"customerId":"captainId";
  const q=query(collection(db,"trips"),where(field,"==",u.uid),orderBy("requestedAt","desc"));
  if(stopOwnTrips)stopOwnTrips();stopOwnTrips=onSnapshot(q,s=>{const d=s.docs[0];if(d)loadTrip(d.id);});
 }catch(e){msg("authMessage",e.message||"تعذر تحميل الحساب.");}
}
onAuthStateChanged(auth,u=>{if(registrationInProgress)return;hydrateUser(u);});