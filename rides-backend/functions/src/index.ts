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
    if(!user.exists||user.data()?.role!=="customer")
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
    const [t,e,c,l]=await Promise.all([tx.get(trip),tx.get(event),tx.get(db.collection("captains").doc(captainId)),tx.get(locations)]);
    if(!t.exists) throw new HttpsError("not-found","الرحلة غير موجودة");
    if(e.exists) {
      const d=t.data()!;
      if(e.data()?.actorId===captainId && d.captainId===captainId && d.state!=="requested")
        return;
      throw new HttpsError("already-exists","معرّف طلب القبول مستخدم");
    }
    if(t.data()?.state!=="requested"||t.data()?.captainId)
      throw new HttpsError("failed-precondition","الرحلة لم تعد متاحة");
    if(!c.exists||c.data()?.role!=="captain"||c.data()?.verificationStatus!=="verified"||c.data()?.availability!=="online")
      throw new HttpsError("permission-denied","الكابتن غير معتمد أو غير متاح");
    tx.update(trip,{captainId,state:"accepted",acceptedAt:FieldValue.serverTimestamp()});
    tx.create(event,{actorId:captainId,from:"requested",to:"accepted",at:FieldValue.serverTimestamp()});
    // Bind the captain to the location document in the same transaction as acceptance.
    tx.set(locations,{
      customerId:t.data()!.customerId,captainId,
      createdAt:l.exists?l.data()?.createdAt??FieldValue.serverTimestamp():FieldValue.serverTimestamp(),
      updatedAt:FieldValue.serverTimestamp()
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
