import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { canTransition, type TripState } from "./trip-state";

initializeApp();
const db = getFirestore();
type State = TripState;
const uid = (r: any) => {
  if (!r.auth?.uid) throw new HttpsError("unauthenticated", "تسجيل الدخول مطلوب");
  return r.auth.uid as string;
};
const pointOk = (p: any) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
  && p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180;
const km = (a: any,b: any) => {
  const rad=(n:number)=>n*Math.PI/180, d1=rad(b.lat-a.lat), d2=rad(b.lng-a.lng);
  const h=Math.sin(d1/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(d2/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
};
// Development placeholder only. Replace with an approved tariff and road-route distance before launch.
const fare = (distance:number, minutes:number) => ({
  currency:"EGP", tariffVersion:"DEV_ONLY", base:15, distance:distance*5,
  time:minutes*0.5, total:Math.max(20,Math.round((15+distance*5+minutes*.5)*100)/100)
});

export const createTrip = onCall(async r => {
  const customerId=uid(r), {pickup,destination,requestId}=r.data ?? {};
  if (!pointOk(pickup)||!pointOk(destination)||typeof requestId!=="string"||requestId.length<12)
    throw new HttpsError("invalid-argument","بيانات الرحلة أو requestId غير صحيحة");
  const ref=db.collection("trips").doc(requestId);
  const userRef=db.collection("users").doc(customerId);
  await db.runTransaction(async tx=>{
    const [user,old]=await Promise.all([tx.get(userRef),tx.get(ref)]);
    if(!user.exists||user.data()?.role!=="customer"||user.data()?.blocked===true)
      throw new HttpsError("permission-denied","إنشاء الرحلات متاح لحسابات العملاء فقط");
    if(old.exists) {
      const d=old.data()!;
      if(d.customerId!==customerId) throw new HttpsError("already-exists","معرّف مستخدم");
      if(JSON.stringify(d.pickup)!==JSON.stringify(pickup)||JSON.stringify(d.destination)!==JSON.stringify(destination))
        throw new HttpsError("already-exists","requestId مستخدم لطلب مختلف");
      return;
    }
    tx.create(ref,{customerId,captainId:null,pickup,destination,state:"requested" as State,requestedAt:FieldValue.serverTimestamp()});
    tx.create(db.collection("tripEvents").doc(requestId).collection("events").doc("created"),
      {actorId:customerId,from:null,to:"requested",at:FieldValue.serverTimestamp()});
    // Create the initial location record atomically with the trip to avoid racing an immediate captain acceptance.
    tx.create(db.collection("tripLocations").doc(requestId),{
      customerId,captainId:null,createdAt:FieldValue.serverTimestamp()
    });
  });
  return {tripId:requestId,state:"requested"};
});

export const acceptTrip = onCall(async r=>{
  const captainId=uid(r), {tripId,requestId}=r.data??{};
  if(typeof tripId!=="string"||typeof requestId!=="string"||requestId.length<8)
    throw new HttpsError("invalid-argument","بيانات القبول غير صحيحة");
  const trip=db.collection("trips").doc(tripId);
  const event=db.collection("tripEvents").doc(tripId).collection("events").doc(requestId);
  const locations=db.collection("tripLocations").doc(tripId);
  await db.runTransaction(async tx=>{
    const [t,e,c]=await Promise.all([tx.get(trip),tx.get(event),tx.get(db.collection("captains").doc(captainId))]);
    if(!t.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    if(e.exists) {
      const d=t.data()!;
      if(e.data()?.actorId===captainId && d.captainId===captainId && d.state!=="requested")
        return;
      throw new HttpsError("already-exists","معرّف طلب القبول مستخدم");
    }
    if(t.data()?.state!=="requested"||t.data()?.captainId)
      throw new HttpsError("failed-precondition","الرحلة لم تعد متاحة");
    if(!c.exists||c.data()?.role!=="captain"||c.data()?.blocked===true||c.data()?.verificationStatus!=="verified"||c.data()?.availability!=="online")
      throw new HttpsError("permission-denied","الكابتن غير معتمد أو غير متاح");
    tx.update(trip,{captainId,state:"accepted",acceptedAt:FieldValue.serverTimestamp()});
    tx.create(event,{actorId:captainId,from:"requested",to:"accepted",at:FieldValue.serverTimestamp()});
    // Bind the captain to the location document in the same transaction as acceptance.
    tx.set(locations,{
      customerId:t.data()!.customerId,captainId,updatedAt:FieldValue.serverTimestamp()
    },{merge:true});
  });
  return {tripId,state:"accepted"};
});

export const advanceTrip = onCall(async r=>{
  const actor=uid(r), {tripId,nextState,requestId}=r.data??{};
  const allowed:State[]=["arrived","started","finished","cancelled"];
  if(typeof tripId!=="string"||typeof requestId!=="string"||requestId.length<8||!allowed.includes(nextState))
    throw new HttpsError("invalid-argument","أمر غير صالح");
  const trip=db.collection("trips").doc(tripId);
  const event=db.collection("tripEvents").doc(tripId).collection("events").doc(requestId);
  let output:any;
  await db.runTransaction(async tx=>{
    const [t,e]=await Promise.all([tx.get(trip),tx.get(event)]);
    if(!t.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    const d=t.data()!, state=d.state as State;
    if(d.customerId!==actor&&d.captainId!==actor) throw new HttpsError("permission-denied","ليست رحلتك");
    if(e.exists) {
      if(e.data()?.actorId!==actor||e.data()?.to!==nextState)
        throw new HttpsError("already-exists","معرّف الطلب مستخدم لأمر مختلف");
      output={tripId,state,repeated:true}; return;
    }
    if(!canTransition(state,nextState)) throw new HttpsError("failed-precondition","انتقال حالة غير مسموح");
    if(nextState!=="cancelled"&&d.captainId!==actor) throw new HttpsError("permission-denied","الإجراء للكابتن فقط");
    const patch:any={state:nextState};
    if(nextState==="arrived") patch.arrivedAt=FieldValue.serverTimestamp();
    if(nextState==="started") patch.startedAt=FieldValue.serverTimestamp();
    if(nextState==="finished"){
      patch.finishedAt=FieldValue.serverTimestamp();
      const start=d.startedAt?.toMillis?.() ?? Date.now();
      patch.fare=fare(km(d.pickup,d.destination),Math.max(0,(Date.now()-start)/60000));
    }
    if(nextState==="cancelled") patch.cancelledAt=FieldValue.serverTimestamp();
    tx.update(trip,patch);
    tx.create(event,{actorId:actor,from:state,to:nextState,at:FieldValue.serverTimestamp()});
    output={tripId,state:nextState};
  });
  if(output?.state==="finished"||output?.state==="cancelled") {
    await db.collection("tripLocations").doc(tripId).delete();
  }
  return output;
});

/**
 * Captains publish GPS through this callable only. Firestore rules deny direct client writes.
 * The client should send updates only while an assigned trip is active.
 */
export const updateCaptainLocation = onCall(async r=>{
  const captainId=uid(r), {tripId,location}=r.data??{};
  if(typeof tripId!=="string"||!pointOk(location))
    throw new HttpsError("invalid-argument","بيانات الموقع غير صحيحة");
  await db.runTransaction(async tx=>{
    const trip=await tx.get(db.collection("trips").doc(tripId));
    if(!trip.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    const d=trip.data()!;
    if(d.captainId!==captainId)
      throw new HttpsError("permission-denied","الموقع متاح للكابتن المعيّن فقط");
    if(!["accepted","arrived","started"].includes(d.state))
      throw new HttpsError("failed-precondition","تحديث الموقع غير متاح في حالة الرحلة الحالية");
    tx.set(db.collection("tripLocations").doc(tripId),{
      captainId, customerId:d.customerId,
      captain:{lat:location.lat,lng:location.lng,updatedAt:FieldValue.serverTimestamp()}
    },{merge:true});
  });
  return {tripId,updated:true};
});


/** A captain may request access, but only a trusted administrator may verify or enable the account. */
export const requestCaptainAccess = onCall(async r=>{
  const captainId=uid(r), displayName=String(r.data?.displayName??"").trim();
  if(displayName.length<2||displayName.length>100)
    throw new HttpsError("invalid-argument","الاسم مطلوب وبطول صحيح");
  const ref=db.collection("captains").doc(captainId);
  const userRef=db.collection("users").doc(captainId);
  let status="pending";
  await db.runTransaction(async tx=>{
    const [snap,user]=await Promise.all([tx.get(ref),tx.get(userRef)]);
    if(user.exists) throw new HttpsError("failed-precondition","حساب العميل لا يمكن تحويله إلى كابتن");
    if(snap.exists){
      const d=snap.data()!;
      status=String(d.verificationStatus??"pending");
      if(status==="verified") return;
      tx.update(ref,{displayName,updatedAt:FieldValue.serverTimestamp()});
    } else {
      tx.create(ref,{displayName,role:"captain",verificationStatus:"pending",availability:"offline",createdAt:FieldValue.serverTimestamp()});
    }
  });
  return {verificationStatus:status};
});

/** Customers publish only their own GPS while their trip is active. */
export const updateCustomerLocation = onCall(async r=>{
  const customerId=uid(r), {tripId,location}=r.data??{};
  if(typeof tripId!=="string"||!pointOk(location))
    throw new HttpsError("invalid-argument","بيانات الموقع غير صحيحة");
  await db.runTransaction(async tx=>{
    const trip=await tx.get(db.collection("trips").doc(tripId));
    if(!trip.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    const d=trip.data()!;
    if(d.customerId!==customerId)
      throw new HttpsError("permission-denied","الموقع متاح لصاحب الرحلة فقط");
    if(!["accepted","arrived","started"].includes(d.state))
      throw new HttpsError("failed-precondition","تحديث الموقع غير متاح في حالة الرحلة الحالية");
    tx.set(db.collection("tripLocations").doc(tripId),{
      customerId, captainId:d.captainId,
      customer:{lat:location.lat,lng:location.lng,updatedAt:FieldValue.serverTimestamp()}
    },{merge:true});
  });
  return {tripId,updated:true};
});


/** A verified captain controls only their own availability. */
export const setCaptainAvailability = onCall(async r=>{
  const captainId=uid(r), availability=r.data?.availability;
  if(availability!=="online"&&availability!=="offline")
    throw new HttpsError("invalid-argument","حالة الإتاحة غير صحيحة");
  const ref=db.collection("captains").doc(captainId);
  await db.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists||snap.data()?.role!=="captain"||snap.data()?.verificationStatus!=="verified")
      throw new HttpsError("permission-denied","اعتماد الكابتن مطلوب قبل تفعيل الإتاحة");
    tx.update(ref,{availability,updatedAt:FieldValue.serverTimestamp()});
  });
  return {availability};
});


/** A verified, online captain submits one private price offer for an open trip. */
export const offerPrice = onCall(async r => {
  const captainId=uid(r), {tripId,price,requestId}=r.data??{};
  if(typeof tripId!=="string"||tripId.length<8||typeof requestId!=="string"||requestId.length<8
    ||!Number.isFinite(price)||price<=0||price>1000000)
    throw new HttpsError("invalid-argument","بيانات عرض السعر غير صحيحة");
  const tripRef=db.collection("trips").doc(tripId);
  const captainRef=db.collection("captains").doc(captainId);
  const offerRef=tripRef.collection("offers").doc(captainId);
  await db.runTransaction(async tx=>{
    const [trip,captain,old]=await Promise.all([tx.get(tripRef),tx.get(captainRef),tx.get(offerRef)]);
    if(!trip.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    if(trip.data()?.state!=="requested"||trip.data()?.captainId)
      throw new HttpsError("failed-precondition","الرحلة لم تعد متاحة");
    if(!captain.exists||captain.data()?.role!=="captain"||captain.data()?.blocked===true||captain.data()?.verificationStatus!=="verified"||captain.data()?.availability!=="online")
      throw new HttpsError("permission-denied","تقديم العروض متاح للكباتن المعتمدين والمتصلين فقط");
    if(old.exists) {
      if(old.data()?.requestId===requestId&&old.data()?.captainId===captainId) return;
      throw new HttpsError("already-exists","سبق إرسال عرض لهذه الرحلة من حسابك");
    }
    tx.create(offerRef,{captainId,captainName:String(captain.data()?.displayName??"كابتن"),price:Math.round(price*100)/100,status:"pending",requestId,createdAt:FieldValue.serverTimestamp()});
  });
  return {tripId,status:"pending"};
});

/** Only the trip's customer may accept or reject a captain's offer. Acceptance is atomic. */
export const respondToOffer = onCall(async r => {
  const customerId=uid(r), {tripId,captainId,decision,requestId}=r.data??{};
  if(typeof tripId!=="string"||typeof captainId!=="string"||typeof requestId!=="string"||requestId.length<8
    ||!["accept","reject"].includes(decision))
    throw new HttpsError("invalid-argument","بيانات الرد على العرض غير صحيحة");
  const tripRef=db.collection("trips").doc(tripId);
  const offerRef=tripRef.collection("offers").doc(captainId);
  const eventRef=db.collection("tripEvents").doc(tripId).collection("events").doc(requestId);
  const locationRef=db.collection("tripLocations").doc(tripId);
  await db.runTransaction(async tx=>{
    const [trip,offer,event,captain,allOffers]=await Promise.all([
      tx.get(tripRef),tx.get(offerRef),tx.get(eventRef),tx.get(db.collection("captains").doc(captainId)),
      tx.get(tripRef.collection("offers"))
    ]);
    if(!trip.exists||trip.data()?.customerId!==customerId)
      throw new HttpsError("permission-denied","الرد متاح لصاحب الرحلة فقط");
    if(!offer.exists||offer.data()?.status!=="pending")
      throw new HttpsError("failed-precondition","العرض لم يعد متاحًا");
    if(event.exists) throw new HttpsError("already-exists","تم استخدام requestId من قبل");
    const d=trip.data()!;
    if(d.state!=="requested"||d.captainId)
      throw new HttpsError("failed-precondition","الرحلة لم تعد متاحة للاختيار");
    if(decision==="reject") {
      tx.update(offerRef,{status:"rejected",respondedAt:FieldValue.serverTimestamp()});
      tx.create(eventRef,{actorId:customerId,from:"offer_pending",to:"offer_rejected",captainId,at:FieldValue.serverTimestamp()});
      return;
    }
    if(!captain.exists||captain.data()?.role!=="captain"||captain.data()?.verificationStatus!=="verified")
      throw new HttpsError("failed-precondition","حساب الكابتن لم يعد معتمدًا");
    const price=offer.data()!.price;
    tx.update(tripRef,{captainId,state:"accepted",agreedPrice:price,acceptedAt:FieldValue.serverTimestamp(),acceptedOfferId:captainId});
    tx.update(offerRef,{status:"accepted",respondedAt:FieldValue.serverTimestamp()});
    tx.create(eventRef,{actorId:customerId,from:"requested",to:"accepted",captainId,price,at:FieldValue.serverTimestamp()});
    tx.set(locationRef,{customerId,captainId,updatedAt:FieldValue.serverTimestamp()},{merge:true});
    allOffers.docs.forEach(docSnap=>{if(docSnap.id!==captainId&&docSnap.data().status==="pending")tx.update(docSnap.ref,{status:"rejected",respondedAt:FieldValue.serverTimestamp()});});
  });
  return {tripId,state:decision==="accept"?"accepted":"requested"};
});

/** Save the signed-in account owner's WhatsApp number through a trusted callable. */
export const saveContactPhone = onCall(async r => {
  const actor=uid(r), raw=r.data?.phone;
  if(typeof raw!=="string") throw new HttpsError("invalid-argument","رقم واتساب مطلوب");
  let phone=raw.replace(/[^0-9]/g,"");
  if(phone.startsWith("0")) phone="20"+phone.slice(1);
  if(phone.length<10||phone.length>15) throw new HttpsError("invalid-argument","رقم واتساب يجب أن يكون من 10 إلى 15 رقمًا مع كود الدولة");
  const userRef=db.collection("users").doc(actor), captainRef=db.collection("captains").doc(actor);
  await db.runTransaction(async tx=>{
    const [u,c]=await Promise.all([tx.get(userRef),tx.get(captainRef)]);
    if(u.exists) tx.update(userRef,{phone,phoneUpdatedAt:FieldValue.serverTimestamp()});
    else if(c.exists) tx.update(captainRef,{phone,phoneUpdatedAt:FieldValue.serverTimestamp()});
    else throw new HttpsError("failed-precondition","ملف الحساب غير موجود");
  });
  return {saved:true};
});

/** Reveal WhatsApp contacts only to both parties after a trip is accepted. */
export const getTripContacts = onCall(async r => {
  const actor=uid(r), tripId=r.data?.tripId;
  if(typeof tripId!=="string") throw new HttpsError("invalid-argument","رقم الرحلة غير صحيح");
  const trip=await db.collection("trips").doc(tripId).get();
  if(!trip.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
  const d=trip.data()!;
  if(!["accepted","arrived","started"].includes(d.state)||(d.customerId!==actor&&d.captainId!==actor))
    throw new HttpsError("permission-denied","بيانات التواصل متاحة لطرفي الرحلة بعد القبول فقط");
  const [customer,captain]=await Promise.all([db.collection("users").doc(d.customerId).get(),db.collection("captains").doc(d.captainId).get()]);
  const clean=(v:any)=>({name:String(v?.displayName??"").slice(0,100),phone:String(v?.phone??"")});
  return {customer:clean(customer.data()),captain:clean(captain.data())};
});


/** Admin-only operations. Access is granted only by a Firebase custom claim set out-of-band. */
function requireAdmin(r:any) {
  uid(r);
  if (r.auth?.token?.admin !== true) throw new HttpsError("permission-denied","لوحة الإدارة مخصصة لحساب الإدارة المعتمد فقط");
  return r.auth.uid as string;
}
export const adminOverview = onCall(async r => {
  requireAdmin(r);
  const [captains,users,trips,settings] = await Promise.all([
    db.collection("captains").limit(250).get(),
    db.collection("users").limit(250).get(),
    db.collection("trips").orderBy("requestedAt","desc").limit(250).get(),
    db.collection("adminSettings").doc("main").get()
  ]);
  const clean=(s:any)=>s.docs.map((d:any)=>({id:d.id,...d.data()}));
  return {captains:clean(captains),users:clean(users),trips:clean(trips),commissionPercent:settings.data()?.commissionPercent??0};
});
export const adminSetCaptainStatus = onCall(async r => {
  const actor=requireAdmin(r), {captainId,status}=r.data??{};
  if(typeof captainId!=="string"||!["verified","rejected","suspended","pending"].includes(status))
    throw new HttpsError("invalid-argument","بيانات اعتماد الكابتن غير صحيحة");
  const ref=db.collection("captains").doc(captainId);
  await db.runTransaction(async tx=>{
    const s=await tx.get(ref); if(!s.exists) throw new HttpsError("not-found","الكابتن غير موجود");
    tx.update(ref,{verificationStatus:status,availability:"offline",adminUpdatedAt:FieldValue.serverTimestamp(),adminUpdatedBy:actor});
    tx.create(db.collection("adminAudit").doc(),{actor,action:"captain_status",targetId:captainId,status,at:FieldValue.serverTimestamp()});
  });
  return {updated:true};
});
export const adminSetAccountBlocked = onCall(async r => {
  const actor=requireAdmin(r), {accountId,accountType,blocked,reason}=r.data??{};
  if(typeof accountId!=="string"||!["customer","captain"].includes(accountType)||typeof blocked!=="boolean")
    throw new HttpsError("invalid-argument","بيانات الحظر غير صحيحة");
  const col=accountType==="captain"?"captains":"users", ref=db.collection(col).doc(accountId);
  await db.runTransaction(async tx=>{
    const s=await tx.get(ref); if(!s.exists) throw new HttpsError("not-found","الحساب غير موجود");
    tx.update(ref,{blocked,blockedReason:String(reason??"").slice(0,250),blockedAt:FieldValue.serverTimestamp(),adminUpdatedBy:actor,availability:accountType==="captain"?"offline":FieldValue.delete()});
    tx.create(db.collection("adminAudit").doc(),{actor,action:"account_block",targetId:accountId,accountType,blocked,reason:String(reason??"").slice(0,250),at:FieldValue.serverTimestamp()});
  });
  return {updated:true};
});
export const adminSetCommission = onCall(async r => {
  const actor=requireAdmin(r), value=r.data?.commissionPercent;
  if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>50)
    throw new HttpsError("invalid-argument","العمولة يجب أن تكون بين 0 و50 بالمئة");
  await db.collection("adminSettings").doc("main").set({commissionPercent:value,updatedAt:FieldValue.serverTimestamp(),updatedBy:actor},{merge:true});
  await db.collection("adminAudit").add({actor,action:"commission_update",commissionPercent:value,at:FieldValue.serverTimestamp()});
  return {commissionPercent:value};
});
export const adminConfirmWalletTopUp = onCall(async r => {
  const actor=requireAdmin(r), {captainId,amount,paymentReference,requestId}=r.data??{};
  if(typeof captainId!=="string"||typeof amount!=="number"||!Number.isFinite(amount)||amount<=0||amount>100000
    ||typeof paymentReference!=="string"||paymentReference.trim().length<4||typeof requestId!=="string"||requestId.length<12)
    throw new HttpsError("invalid-argument","أدخل مبلغًا ومرجع دفع ومعرّف عملية صحيحًا");
  const captain=db.collection("captains").doc(captainId), wallet=db.collection("wallets").doc(captainId), ledger=db.collection("walletLedger").doc(requestId);
  await db.runTransaction(async tx=>{
    const [c,w,l]=await Promise.all([tx.get(captain),tx.get(wallet),tx.get(ledger)]);
    if(!c.exists||c.data()?.role!=="captain") throw new HttpsError("not-found","الكابتن غير موجود");
    if(l.exists) return;
    const balance=Number(w.data()?.balance??0);
    tx.set(wallet,{balance:Math.round((balance+amount)*100)/100,updatedAt:FieldValue.serverTimestamp()},{merge:true});
    tx.create(ledger,{captainId,amount,type:"admin_topup",paymentReference:paymentReference.trim().slice(0,120),confirmedBy:actor,createdAt:FieldValue.serverTimestamp(),requestId});
    tx.create(db.collection("adminAudit").doc(),{actor,action:"wallet_topup_confirmed",targetId:captainId,amount,paymentReference:paymentReference.trim().slice(0,120),at:FieldValue.serverTimestamp()});
  });
  return {confirmed:true};
});
