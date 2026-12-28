import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, FieldPath, Timestamp } from "firebase-admin/firestore";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { buildCaptainDispatchPlan } from "./dispatch-plan.js";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { canTransition, type TripState } from "./trip-state";
import { canDispatchTripToCaptain } from "./dispatch-eligibility.js";
import { getTripEligibleZoneIds, resolveCaptainDispatchLocation, type ServiceArea } from "./dispatch-zones.js";

initializeApp();
const db = getFirestore();
type State = TripState;
const uid = (r: any) => {
  if (!r.auth?.uid) throw new HttpsError("unauthenticated", "تسجيل الدخول مطلوب");
  return r.auth.uid as string;
};
const pointOk = (p: any) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
  && p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180;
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

/** Legacy direct captain acceptance is disabled: only customer offer selection assigns a trip. */
export const acceptTrip = onCall(async r=>{
  uid(r);
  throw new HttpsError("failed-precondition","تم إيقاف القبول المباشر؛ يجب على الكابتن تقديم عرض سعر ويختار العميل العرض بنفسه.");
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
      if(typeof d.acceptedOfferId!=="string"||d.acceptedOfferId!==d.captainId
        ||!Number.isFinite(d.agreedPrice)||d.agreedPrice<=0)
        throw new HttpsError("failed-precondition","لا يمكن إنهاء الرحلة دون عرض سعر اختاره العميل");
      const acceptedOffer=await tx.get(trip.collection("offers").doc(d.acceptedOfferId));
      if(!acceptedOffer.exists||acceptedOffer.data()?.status!=="accepted"
        ||acceptedOffer.data()?.captainId!==d.captainId
        ||acceptedOffer.data()?.price!==d.agreedPrice)
        throw new HttpsError("failed-precondition","العرض المعتمد لا يطابق السعر المتفق عليه");
      const agreed=Math.round(Number(d.agreedPrice)*100)/100;
      patch.finishedAt=FieldValue.serverTimestamp();
      patch.fare={currency:"EGP",status:"agreed_offer",calculationMethod:"accepted_captain_offer",
        agreedPrice:agreed,total:agreed};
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
  const inboxRef=db.collection("captainDispatchInbox").doc(captainId).collection("items").doc(tripId);
  const locationRef=db.collection("captainLocations").doc(captainId);
  await db.runTransaction(async tx=>{
    const [trip,captain,old,inbox,location]=await Promise.all([
      tx.get(tripRef),tx.get(captainRef),tx.get(offerRef),tx.get(inboxRef),tx.get(locationRef)
    ]);
    if(!trip.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    const tripData=trip.data()!;
    if(tripData.state!=="requested"||tripData.captainId)
      throw new HttpsError("failed-precondition","الرحلة لم تعد متاحة");
    if(!captain.exists||captain.data()?.role!=="captain"||captain.data()?.blocked===true
      ||captain.data()?.verificationStatus!=="verified"||captain.data()?.availability!=="online")
      throw new HttpsError("permission-denied","تقديم العروض متاح للكباتن المعتمدين والمتصلين فقط");
    const inboxData=inbox.data();
    if(!inbox.exists||inboxData?.captainUid!==captainId||inboxData?.tripId!==tripId
      ||!Number.isFinite(inboxData?.expiresAtMs)||inboxData.expiresAtMs<=Date.now()
      ||inboxData?.pickup?.lat!==tripData.pickup?.lat
      ||inboxData?.pickup?.lng!==tripData.pickup?.lng)
      throw new HttpsError("failed-precondition","طلب الرحلة غير موجود في صندوقك أو انتهت صلاحيته");
    const locationData=location.data();
    const locationUpdatedAtMs=typeof locationData?.updatedAt?.toMillis==="function"
      ? locationData.updatedAt.toMillis()
      : locationData?.updatedAt instanceof Date ? locationData.updatedAt.getTime() : NaN;
    const eligible=canDispatchTripToCaptain({
      trip:{state:tripData.state,captainId:tripData.captainId,pickup:tripData.pickup},
      captain:{
        verified:captain.data()?.verificationStatus==="verified",
        online:captain.data()?.availability==="online",
        blocked:captain.data()?.blocked===true,
        location:locationData?{lat:locationData.lat,lng:locationData.lng}:null,
        locationUpdatedAtMs
      },
      nowMs:Date.now(),
      radiusKm:15
    });
    if(!eligible) throw new HttpsError("failed-precondition","موقعك غير حديث أو أصبحت خارج نطاق 15 كم من نقطة الانطلاق");
    if(old.exists) {
      if(old.data()?.requestId===requestId&&old.data()?.captainId===captainId) return;
      throw new HttpsError("already-exists","سبق إرسال عرض لهذه الرحلة من حسابك");
    }
    const revision=Number(tripData.offersRevision??0);
    if(!Number.isSafeInteger(revision)||revision<0) throw new HttpsError("failed-precondition","إصدار قائمة العروض غير صالح");
    tx.update(tripRef,{offersRevision:revision+1});
    tx.create(offerRef,{captainId,captainName:String(captain.data()?.displayName??"كابتن").slice(0,100),price:Math.round(price*100)/100,status:"pending",requestId,createdAt:FieldValue.serverTimestamp()});
  });
  return {tripId,status:"pending"};
});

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
    tx.update(tripRef,{captainId,state:"accepted",agreedPrice:price,acceptedAt:FieldValue.serverTimestamp(),acceptedOfferId:captainId,offersStatus:"closed"});
    tx.update(offerRef,{status:"accepted",respondedAt:FieldValue.serverTimestamp()});
    tx.create(eventRef,{actorId:customerId,from:"requested",to:"accepted",captainId,price,at:FieldValue.serverTimestamp()});
    tx.set(locationRef,{customerId,captainId,updatedAt:FieldValue.serverTimestamp()},{merge:true});
    allOffers.docs.forEach(docSnap=>{if(docSnap.id!==captainId&&docSnap.data().status==="pending")tx.update(docSnap.ref,{status:"closed",respondedAt:FieldValue.serverTimestamp()});});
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


/** One admin authority for the dashboard, Firestore rules, and callable functions. */
async function requireAdmin(r:any): Promise<string> {
  const actor=uid(r);
  const email=r.auth?.token?.email;
  if(typeof email!=="string"||!email.trim())
    throw new HttpsError("permission-denied","بريد حساب الإدارة غير متاح في رمز الدخول");
  const admin=await db.collection("adminUsers").doc(actor).get();
  const d=admin.data();
  if(!admin.exists||d?.role!=="admin"||d?.enabled!==true
    ||typeof d?.email!=="string"||d.email.trim().toLowerCase()!==email.trim().toLowerCase())
    throw new HttpsError("permission-denied","حساب الإدارة غير معتمد أو غير مفعّل");
  return actor;
}
export const adminOverview = onCall(async r => {
  await requireAdmin(r);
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
  const actor=await requireAdmin(r), {captainId,status}=r.data??{};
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
  const actor=await requireAdmin(r), {accountId,accountType,blocked,reason}=r.data??{};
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
  const actor=await requireAdmin(r), value=r.data?.commissionPercent;
  if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>50)
    throw new HttpsError("invalid-argument","العمولة يجب أن تكون بين 0 و50 بالمئة");
  await db.collection("adminSettings").doc("main").set({commissionPercent:value,updatedAt:FieldValue.serverTimestamp(),updatedBy:actor},{merge:true});
  await db.collection("adminAudit").add({actor,action:"commission_update",commissionPercent:value,at:FieldValue.serverTimestamp()});
  return {commissionPercent:value};
});
/** Real wallet funding is intentionally disabled in this release. */
export const adminConfirmWalletTopUp = onCall(async r => {
  await requireAdmin(r);
  throw new HttpsError("failed-precondition","الشحن المالي الحقيقي معطل في هذه النسخة؛ لا يتم إنشاء أرصدة أو قيود مالية.");
});


/**
 * Trusted pre-selection dispatch. Candidate pages are accumulated and ranked
 * globally before the final transaction, so the cap is per trip (not per page).
 * Only the nearest 20 currently eligible captains receive minimal inbox data.
 */
export const dispatchRequestedTrip = onDocumentCreated("trips/{tripId}", async event => {
  const created = event.data;
  const tripId = event.params.tripId;
  if (!created || !tripId) return;
  const initial = created.data();
  if (initial.state !== "requested" || initial.captainId != null) return;

  const requestedAtMs = typeof initial.requestedAt?.toMillis === "function"
    ? initial.requestedAt.toMillis()
    : initial.requestedAt instanceof Date ? initial.requestedAt.getTime() : NaN;
  if (!Number.isFinite(requestedAtMs) || !pointOk(initial.pickup)) return;

  const areaSnapshot = await db.collection("serviceAreas").where("active", "==", true).get();
  const serviceAreas: ServiceArea[] = areaSnapshot.docs.map(areaDoc => ({
    id: areaDoc.id,
    center: areaDoc.data().center,
    radiusKm: areaDoc.data().radiusKm,
    adjacentZoneIds: Array.isArray(areaDoc.data().adjacentZoneIds) ? areaDoc.data().adjacentZoneIds : [],
    active: areaDoc.data().active === true
  }));
  const tripEligibleZoneIds = getTripEligibleZoneIds(initial.pickup, serviceAreas);
  if (tripEligibleZoneIds.length === 0) return;

  const onlineQuery = db.collection("captains")
    .where("availability", "==", "online")
    .orderBy(FieldPath.documentId())
    .limit(150);
  const candidateIds: string[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  while (true) {
    const page = await (cursor ? onlineQuery.startAfter(cursor) : onlineQuery).get();
    if (page.empty) break;
    candidateIds.push(...page.docs.map(doc => doc.id));
    cursor = page.docs[page.docs.length - 1];
    if (page.size < 150) break;
  }

  // Build a global preliminary ranking from authoritative server-side reads.
  const preliminary = await Promise.all(candidateIds.map(async captainUid => {
    const [captainSnap, locationSnap] = await Promise.all([
      db.collection("captains").doc(captainUid).get(),
      db.collection("captainLocations").doc(captainUid).get()
    ]);
    const captain = captainSnap.data();
    const location = locationSnap.data();
    const updatedAtMs = typeof location?.updatedAt?.toMillis === "function"
      ? location.updatedAt.toMillis() : NaN;
    const serviceZoneIds = Array.isArray(captain?.serviceZoneIds)
      ? captain.serviceZoneIds.filter((zoneId: unknown): zoneId is string => typeof zoneId === "string")
      : [];
    const resolvedLocation = resolveCaptainDispatchLocation({
      liveLocation: location ? { lat: location.lat, lng: location.lng } : null,
      locationUpdatedAtMs: updatedAtMs,
      nowMs: Date.now(),
      selectedZoneIds: serviceZoneIds,
      eligibleZoneIds: tripEligibleZoneIds,
      areas: serviceAreas,
      pickup: initial.pickup
    });
    return {
      uid: captainUid,
      serviceZoneIds,
      status: {
        verified: captain?.verificationStatus === "verified",
        online: captain?.availability === "online",
        blocked: captain?.blocked === true,
        location: resolvedLocation?.source === "live" ? resolvedLocation.location : null,
        locationUpdatedAtMs: resolvedLocation?.source === "live" ? resolvedLocation.locationUpdatedAtMs : NaN
      }
    };
  }));

  const ranked = buildCaptainDispatchPlan({
    tripId,
    state: initial.state,
    captainId: initial.captainId,
    pickup: initial.pickup,
    requestedAtMs,
    vehicleType: initial.vehicleType,
    eligibleZoneIds: tripEligibleZoneIds
  }, preliminary, Date.now(), 60_000, 15, 20);
  if (ranked.length === 0) return;

  // Re-read the trip and only the globally selected 20 candidates atomically.
  // This bounds transaction reads/writes and revalidates live eligibility.
  const tripRef = db.collection("trips").doc(tripId);
  await db.runTransaction(async tx => {
    const liveTrip = await tx.get(tripRef);
    if (!liveTrip.exists) return;
    const live = liveTrip.data()!;
    if (live.state !== "requested" || live.captainId != null) return;

    const currentCandidates = await Promise.all(ranked.map(async entry => {
      const captainRef = db.collection("captains").doc(entry.captainUid);
      const locationRef = db.collection("captainLocations").doc(entry.captainUid);
      const [captainSnap, locationSnap] = await Promise.all([tx.get(captainRef), tx.get(locationRef)]);
      const captain = captainSnap.data();
      const location = locationSnap.data();
      const updatedAtMs = typeof location?.updatedAt?.toMillis === "function"
        ? location.updatedAt.toMillis() : NaN;
      const serviceZoneIds = Array.isArray(captain?.serviceZoneIds)
        ? captain.serviceZoneIds.filter((zoneId: unknown): zoneId is string => typeof zoneId === "string")
        : [];
      const resolvedLocation = resolveCaptainDispatchLocation({
        liveLocation: location ? { lat: location.lat, lng: location.lng } : null,
        locationUpdatedAtMs: updatedAtMs,
        nowMs: Date.now(),
        selectedZoneIds: serviceZoneIds,
        eligibleZoneIds: tripEligibleZoneIds,
        areas: serviceAreas,
        pickup: live.pickup
      });
      return {
        uid: entry.captainUid,
        serviceZoneIds,
        status: {
          verified: captain?.verificationStatus === "verified",
          online: captain?.availability === "online",
          blocked: captain?.blocked === true,
          location: resolvedLocation?.source === "live" ? resolvedLocation.location : null,
          locationUpdatedAtMs: resolvedLocation?.source === "live" ? resolvedLocation.locationUpdatedAtMs : NaN
        }
      };
    }));

    const entries = buildCaptainDispatchPlan({
      tripId,
      state: live.state,
      captainId: live.captainId,
      pickup: live.pickup,
      requestedAtMs,
      vehicleType: live.vehicleType,
      eligibleZoneIds: tripEligibleZoneIds
    }, currentCandidates, Date.now(), 60_000, 15, 20);

    for (const entry of entries) {
      const inboxRef = db.collection("captainDispatchInbox")
        .doc(entry.captainUid).collection("items").doc(tripId);
      const { captainLocationUpdatedAtMs, ...minimalPayload } = entry;
      tx.set(inboxRef, {
        ...minimalPayload,
        captainLocationUpdatedAt: Timestamp.fromMillis(captainLocationUpdatedAtMs)
      });
    }
  });
});

/** Remove all pre-selection inbox copies once the trip is assigned or closed. */
export const revokeTripDispatchInbox = onDocumentUpdated("trips/{tripId}", async event => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  const tripId = event.params.tripId;
  if (!before || !after || !tripId) return;
  const becameUnavailable = after.state !== "requested" || after.captainId != null;
  const wasAvailable = before.state === "requested" && before.captainId == null;
  if (!becameUnavailable || !wasAvailable) return;

  let query = db.collectionGroup("items").where("tripId", "==", tripId).limit(450);
  while (true) {
    const page = await query.get();
    if (page.empty) break;
    const batch = db.batch();
    page.docs.forEach(item => batch.delete(item.ref));
    await batch.commit();
    if (page.size < 450) break;
    query = query.startAfter(page.docs[page.docs.length - 1]);
  }
});
