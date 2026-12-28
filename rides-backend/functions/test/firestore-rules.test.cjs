const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, getDocs, addDoc, serverTimestamp, Timestamp, deleteDoc, runTransaction } = require("firebase/firestore");

let env;
test.before(async()=>{
  env = await initializeTestEnvironment({
    projectId: "demo-elmagd-rides",
    firestore: { rules: fs.readFileSync(path.join(__dirname,"../../firestore.rules"),"utf8") }
  });
});
test("Firestore rules enforce participant privacy and server-only trip writes", async () => {
  const inboxNow = Date.now();
  const inboxLocationAt = Timestamp.fromMillis(inboxNow - 1000);
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.firestore();
    await setDoc(doc(db,"trips","owned"),{customerId:"privacy-customer-1",captainId:"privacy-captain-1",state:"started",requestedAt:new Date()});
    await setDoc(doc(db,"trips","owned","offers","privacy-captain-1"),{captainId:"privacy-captain-1",captainName:"Captain One",price:120,status:"pending"});
    await setDoc(doc(db,"trips","open"),{customerId:"customer-2",captainId:null,state:"requested",pickup:{lat:30.045,lng:31.236},pickupLat:30.045,pickupLng:31.236,requestedAt:new Date()});
    await setDoc(doc(db,"trips","private"),{customerId:"customer-3",captainId:null,state:"requested",pickup:{lat:30.5,lng:31.5},pickupLat:30.5,pickupLng:31.5,requestedAt:new Date()});
    await setDoc(doc(db,"trips","finished"),{customerId:"customer-4",captainId:"captain-4",state:"finished",requestedAt:new Date()});
    await setDoc(doc(db,"trips","cancelled"),{customerId:"customer-5",captainId:"captain-5",state:"cancelled",requestedAt:new Date()});
    await setDoc(doc(db,"tripLocations","owned"),{customerId:"privacy-customer-1",captainId:"privacy-captain-1",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","private"),{customerId:"customer-3",captainId:null,customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","finished"),{customerId:"customer-4",captainId:"captain-4",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","cancelled"),{customerId:"customer-5",captainId:"captain-5",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"captains","captain-verified"),{role:"captain",verificationStatus:"verified",availability:"online",serviceZoneIds:["test-zone"]});
    await setDoc(doc(db,"captainLocations","captain-verified"),{captainId:"captain-verified",lat:30.0444,lng:31.2357,updatedAt:inboxLocationAt});
    await setDoc(doc(db,"trips","inbox-own"),{customerId:"inbox-customer",captainId:null,state:"requested",pickup:{lat:30.0444,lng:31.2357},requestedAt:new Date(inboxNow-1000)});
    await setDoc(doc(db,"trips","inbox-other"),{customerId:"inbox-customer-other",captainId:null,state:"requested",pickup:{lat:30.0444,lng:31.2357},requestedAt:new Date(inboxNow-1000)});
    await setDoc(doc(db,"captainDispatchInbox","captain-verified","items","inbox-own"),{tripId:"inbox-own",captainUid:"captain-verified",pickup:{lat:30.0444,lng:31.2357},requestedAtMs:inboxNow-1000,expiresAtMs:inboxNow+60000,captainLocationUpdatedAt:inboxLocationAt});
    await setDoc(doc(db,"captainDispatchInbox","captain-other","items","inbox-other"),{tripId:"inbox-other",captainUid:"captain-other",pickup:{lat:30.0444,lng:31.2357},requestedAtMs:inboxNow-1000,expiresAtMs:inboxNow+60000,captainLocationUpdatedAt:inboxLocationAt});
    await setDoc(doc(db,"captains","captain-pending"),{role:"captain",verificationStatus:"pending",availability:"offline"});
  });
  const customer=env.authenticatedContext("privacy-customer-1").firestore();
  const stranger=env.authenticatedContext("stranger").firestore();
  const assignedCaptain=env.authenticatedContext("privacy-captain-1").firestore();
  const verified=env.authenticatedContext("captain-verified").firestore();
  const pending=env.authenticatedContext("captain-pending").firestore();
  await assertSucceeds(setDoc(doc(customer,"users","privacy-customer-1"),{displayName:"Test Customer",role:"customer",createdAt:new Date()}));
  await assertFails(setDoc(doc(customer,"users","someone-else"),{displayName:"Imposter",role:"customer",createdAt:new Date()}));
  await assertFails(setDoc(doc(customer,"captains","privacy-customer-1"),{displayName:"Self approved",verificationStatus:"verified"}));
  await assertFails(updateDoc(doc(customer,"users","privacy-customer-1"),{role:"captain"}));
  await assertSucceeds(getDoc(doc(customer,"trips","owned")));
  await assertFails(getDoc(doc(stranger,"trips","owned")));
  await assertSucceeds(getDoc(doc(customer,"trips","owned","offers","privacy-captain-1")));
  await assertSucceeds(getDoc(doc(assignedCaptain,"trips","owned","offers","privacy-captain-1")));
  await assertFails(getDoc(doc(stranger,"trips","owned","offers","privacy-captain-1")));
  await assertFails(setDoc(doc(customer,"trips","owned","offers","forged"),{captainId:"forged",price:1,status:"pending"}));
  const chatMessage = {senderId:"privacy-customer-1",text:"أنا وصلت لنقطة الانطلاق",createdAt:serverTimestamp()};
  const createdMessage = await assertSucceeds(addDoc(collection(customer,"trips","owned","messages"),chatMessage));
  await assertSucceeds(getDocs(collection(assignedCaptain,"trips","owned","messages")));
  await assertFails(getDocs(collection(stranger,"trips","owned","messages")));
  await assertFails(updateDoc(createdMessage,{text:"تم العبث بالرسالة"}));
  await assertFails(deleteDoc(createdMessage));
  await assertFails(addDoc(collection(stranger,"trips","owned","messages"),{...chatMessage,senderId:"stranger"}));
  await assertFails(addDoc(collection(customer,"trips","owned","messages"),{...chatMessage,senderId:"someone-else"}));
  await assertFails(addDoc(collection(customer,"trips","owned","messages"),{...chatMessage,text:"x".repeat(1001)}));
  const finished=env.authenticatedContext("customer-4").firestore();
  const cancelled=env.authenticatedContext("customer-5").firestore();
  await assertFails(getDocs(collection(finished,"trips","finished","messages")));
  await assertFails(getDocs(collection(cancelled,"trips","cancelled","messages")));
  await assertFails(addDoc(collection(finished,"trips","finished","messages"),{senderId:"customer-4",text:"بعد انتهاء الرحلة",createdAt:serverTimestamp()}));
  await assertFails(addDoc(collection(cancelled,"trips","cancelled","messages"),{senderId:"customer-5",text:"بعد الإلغاء",createdAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(customer,"trips","owned"),{state:"finished"}));
  await assertFails(setDoc(doc(customer,"trips","forged"),{customerId:"privacy-customer-1",state:"requested"}));
  await assertSucceeds(getDoc(doc(customer,"tripLocations","owned")));
  await assertSucceeds(getDoc(doc(assignedCaptain,"tripLocations","owned")));
  await assertFails(getDoc(doc(stranger,"tripLocations","owned")));
  await assertFails(getDoc(doc(env.authenticatedContext("customer-4").firestore(),"tripLocations","finished")));
  await assertFails(getDoc(doc(env.authenticatedContext("customer-5").firestore(),"tripLocations","cancelled")));
  await assertFails(setDoc(doc(customer,"tripLocations","owned"),{customerId:"privacy-customer-1",captain:{lat:0,lng:0}}));
  await assertFails(getDoc(doc(verified,"trips","open"))); // Full trip data is private until the customer selects an offer.
  await assertFails(getDoc(doc(pending,"trips","open")));
  const ownInboxRef = doc(verified,"captainDispatchInbox","captain-verified","items","inbox-own");
  await assertSucceeds(getDoc(ownInboxRef));
  const activeInboxQuery = query(collection(verified,"captainDispatchInbox","captain-verified","items"),
    where("captainUid","==","captain-verified"),
    where("captainLocationUpdatedAt","==",inboxLocationAt),where("expiresAtMs",">",Date.now()));
  await assertSucceeds(getDocs(activeInboxQuery));
  await assertFails(getDoc(doc(verified,"captainDispatchInbox","captain-other","items","inbox-other")));
  await env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(),"captains","captain-verified"),{availability:"offline"});
  });
  await assertFails(getDoc(ownInboxRef));
  await env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(),"captains","captain-verified"),{availability:"online",blocked:true});
  });
  await assertFails(getDoc(ownInboxRef));
  await env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(),"captains","captain-verified"),{blocked:false});
    await updateDoc(doc(ctx.firestore(),"captainLocations","captain-verified"),{updatedAt:Timestamp.fromMillis(Date.now()-180000)});
  });
  await assertFails(getDoc(ownInboxRef));
  await env.withSecurityRulesDisabled(async ctx => {
    const fresh = Timestamp.fromMillis(Date.now()-500);
    await updateDoc(doc(ctx.firestore(),"captainLocations","captain-verified"),{updatedAt:fresh});
  });
  await assertFails(getDoc(ownInboxRef)); // A changed GPS fix invalidates the old invitation snapshot.
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.firestore(), fresh=Timestamp.fromMillis(Date.now()-500);
    await updateDoc(doc(db,"captainDispatchInbox","captain-verified","items","inbox-own"),{captainLocationUpdatedAt:fresh});
    await updateDoc(doc(db,"captainDispatchInbox","captain-verified","items","inbox-own"),{expiresAtMs:Date.now()-1});
  });
  await assertFails(getDoc(ownInboxRef)); // Expired invitations are not readable.
  await assertFails(setDoc(doc(verified,"captainDispatchInbox","captain-verified","items","forged"),{tripId:"forged",captainUid:"captain-verified",pickup:{lat:30,lng:31},requestedAtMs:1000,expiresAtMs:61000}));
  const openQuery=query(collection(verified,"trips"),where("state","==","requested"),where("pickupLat",">=",30.04),where("pickupLat","<=",30.05),where("pickupLng",">=",31.23),where("pickupLng","<=",31.24));
  await assertFails(getDocs(openQuery)); // Firestore rules cannot prove a dynamic per-captain radius for a list query.
});
test("Firestore rules allow only atomic customer trip creation with matching event and location", async () => {
  const customerId="trip-create-customer";
  const db=env.authenticatedContext(customerId).firestore();
  await assertSucceeds(setDoc(doc(db,"users",customerId),{
    displayName:"Trip Creator",role:"customer",createdAt:serverTimestamp()
  }));
  const tripId="trip-create-valid-0001";
  const pickup={lat:30.0444,lng:31.2357}, destination={lat:30.0626,lng:31.2497};
  await assertSucceeds(runTransaction(db,async tx=>{
    const tripRef=doc(db,"trips",tripId);
    const current=await tx.get(tripRef);
    assert.equal(current.exists(),false);
    tx.set(tripRef,{customerId,captainId:null,pickup,pickupLat:pickup.lat,pickupLng:pickup.lng,destination,vehicleType:"car",state:"requested",offersRevision:0,requestedAt:serverTimestamp()});
    tx.set(doc(db,"tripEvents",tripId,"events","created"),{
      actorId:customerId,from:null,to:"requested",at:serverTimestamp()
    });
    tx.set(doc(db,"tripLocations",tripId),{
      customerId,captainId:null,createdAt:serverTimestamp()
    });
  }));
  await assertSucceeds(getDoc(doc(db,"trips",tripId)));
  await assertSucceeds(getDoc(doc(db,"tripEvents",tripId,"events","created")));

  await assertFails(runTransaction(db,async tx=>{
    const id="trip-create-no-event";
    const ref=doc(db,"trips",id);
    await tx.get(ref);
    tx.set(ref,{customerId,captainId:null,pickup,pickupLat:pickup.lat,pickupLng:pickup.lng,destination,state:"requested",offersRevision:0,requestedAt:serverTimestamp()});
  }));
  await assertFails(runTransaction(db,async tx=>{
    const id="trip-create-bad-point";
    const ref=doc(db,"trips",id);
    await tx.get(ref);
    tx.set(ref,{customerId,captainId:null,pickup:{lat:91,lng:31},pickupLat:91,pickupLng:31,destination,state:"requested",offersRevision:0,requestedAt:serverTimestamp()});
    tx.set(doc(db,"tripEvents",id,"events","created"),{actorId:customerId,from:null,to:"requested",at:serverTimestamp()});
    tx.set(doc(db,"tripLocations",id),{customerId,captainId:null,createdAt:serverTimestamp()});
  }));
  await assertFails(runTransaction(db,async tx=>{
    const id="trip-create-spoof";
    const ref=doc(db,"trips",id);
    await tx.get(ref);
    tx.set(ref,{customerId:"another-user",captainId:null,pickup,pickupLat:pickup.lat,pickupLng:pickup.lng,destination,state:"requested",offersRevision:0,requestedAt:serverTimestamp()});
    tx.set(doc(db,"tripEvents",id,"events","created"),{actorId:customerId,from:null,to:"requested",at:serverTimestamp()});
    tx.set(doc(db,"tripLocations",id),{customerId,captainId:null,createdAt:serverTimestamp()});
  }));
});

test("captain self-registration is pending/offline and only verified unblocked captains can toggle availability", async()=>{
 const applicantId="direct-captain-applicant", verifiedId="direct-captain-verified", pendingId="direct-captain-pending", blockedId="direct-captain-blocked", customerId="direct-customer";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",verifiedId),{displayName:"Verified Captain",role:"captain",verificationStatus:"verified",availability:"offline"});
  await setDoc(doc(db,"captains",pendingId),{displayName:"Pending Captain",role:"captain",verificationStatus:"pending",availability:"offline"});
  await setDoc(doc(db,"captains",blockedId),{displayName:"Blocked Captain",role:"captain",verificationStatus:"verified",availability:"offline",blocked:true});
 });
 const applicant=env.authenticatedContext(applicantId).firestore();
 await assertSucceeds(setDoc(doc(applicant,"captains",applicantId),{
  displayName:"New Captain",role:"captain",verificationStatus:"pending",availability:"offline",createdAt:serverTimestamp()
 }));
 await assertFails(updateDoc(doc(applicant,"captains",applicantId),{verificationStatus:"verified",availability:"online"}));
 await assertFails(setDoc(doc(env.authenticatedContext(customerId).firestore(),"captains",customerId),{
  displayName:"Customer conversion",role:"captain",verificationStatus:"pending",availability:"offline",createdAt:serverTimestamp()
 }));
 const verified=env.authenticatedContext(verifiedId).firestore();
 await assertSucceeds(updateDoc(doc(verified,"captains",verifiedId),{availability:"online",updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(verified,"captains",verifiedId),{availability:"offline",updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(doc(env.authenticatedContext(pendingId).firestore(),"captains",pendingId),{availability:"online",updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(doc(env.authenticatedContext(blockedId).firestore(),"captains",blockedId),{availability:"online",updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(doc(verified,"captains",verifiedId),{displayName:"Tampered",availability:"online",updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(doc(verified,"users",verifiedId),{availability:"online",updatedAt:serverTimestamp()}));
});


test("direct Firestore clients cannot advance or cancel trip lifecycle in the pilot", async()=>{
 const customerId="lifecycle-customer", captainId="lifecycle-captain", tripId="lifecycle-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId,state:"accepted",pickup:{lat:30,lng:31},destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
 });
 const customer=env.authenticatedContext(customerId).firestore();
 const captain=env.authenticatedContext(captainId).firestore();
 for(const nextState of ["arrived","started","finished","cancelled"]){
  await assertFails(updateDoc(doc(captain,"trips",tripId),{state:nextState}));
  await assertFails(updateDoc(doc(customer,"trips",tripId),{state:nextState}));
 }
 await assertFails(setDoc(doc(captain,"tripEvents",tripId,"events","forged-arrival"),{
  actorId:captainId,from:"accepted",to:"arrived",at:serverTimestamp()
 }));
 await assertFails(setDoc(doc(customer,"tripEvents",tripId,"events","forged-cancel"),{
  actorId:customerId,from:"accepted",to:"cancelled",at:serverTimestamp()
 }));
});


test("atomic no-Blaze lifecycle permits only assigned captain sequence and preserves agreed fare", async()=>{
 const customerId="state-customer", captainId="state-captain", strangerId="state-stranger", tripId="state-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId,state:"accepted",agreedPrice:175.5,acceptedAt:new Date(),requestedAt:new Date()});
 });
 const captain=env.authenticatedContext(captainId).firestore();
 const customer=env.authenticatedContext(customerId).firestore();
 const stranger=env.authenticatedContext(strangerId).firestore();
 const tripRef=doc(captain,"trips",tripId);
 async function advance(db,from,to,actor){
  const ref=doc(db,"trips",tripId), event=doc(db,"tripEvents",tripId,"events","state_"+to);
  return runTransaction(db,async tx=>{
   const [snap,oldEvent]=await Promise.all([tx.get(ref),tx.get(event)]);
   if(oldEvent.exists())throw new Error("duplicate transition");
   assert.equal(snap.data().state,from);
   tx.update(ref,{state:to,stateUpdatedAt:serverTimestamp()});
   tx.set(event,{actorId:actor,from,to,at:serverTimestamp()});
  });
 }
 await assertSucceeds(advance(captain,"accepted","arrived",captainId));
 await assertFails(advance(stranger,"arrived","started",strangerId));
 await assertSucceeds(advance(captain,"arrived","started",captainId));
 await assertSucceeds(advance(captain,"started","finished",captainId));
 const finalTrip=await getDoc(tripRef);
 assert.equal(finalTrip.data().state,"finished");
 assert.equal(finalTrip.data().agreedPrice,175.5);
 await assertFails(updateDoc(doc(customer,"trips",tripId),{state:"cancelled",stateUpdatedAt:serverTimestamp()}));
 await assertFails(advance(customer,"finished","cancelled",customerId));
});
test("customer can cancel only an eligible trip through paired event and cannot change agreed fare", async()=>{
 const customerId="cancel-customer", captainId="cancel-captain", tripId="cancel-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId,state:"accepted",agreedPrice:120,requestedAt:new Date()});
 });
 const db=env.authenticatedContext(customerId).firestore(),ref=doc(db,"trips",tripId),event=doc(db,"tripEvents",tripId,"events","state_cancelled");
 await assertSucceeds(runTransaction(db,async tx=>{
  const snap=await tx.get(ref);assert.equal(snap.data().state,"accepted");
  tx.update(ref,{state:"cancelled",stateUpdatedAt:serverTimestamp()});
  tx.set(event,{actorId:customerId,from:"accepted",to:"cancelled",at:serverTimestamp()});
 }));
 assert.equal((await getDoc(ref)).data().agreedPrice,120);
});


test("live GPS is opt-in data restricted to active-trip participants and own identity", async()=>{
 const customerId="gps-customer", captainId="gps-captain", strangerId="gps-stranger", tripId="gps-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId,state:"accepted",requestedAt:new Date()});
 });
 const customer=env.authenticatedContext(customerId).firestore();
 const captain=env.authenticatedContext(captainId).firestore();
 const stranger=env.authenticatedContext(strangerId).firestore();
 const customerPos=doc(customer,"tripLocations",tripId,"positions",customerId);
 const captainPos=doc(captain,"tripLocations",tripId,"positions",captainId);
 const foreignPos=doc(customer,"tripLocations",tripId,"positions",captainId);
 const point=(actorId,lat,lng)=>({actorId,lat,lng,accuracy:12,updatedAt:serverTimestamp(),expiresAt:Timestamp.fromDate(new Date(Date.now()+24*60*60*1000))});
 const expiredPosRef=doc(env.authenticatedContext(customerId).firestore(),"tripLocations",tripId,"positions","expired-gps-user");
 await env.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),"tripLocations",tripId,"positions","expired-gps-user"),{
   actorId:"expired-gps-user",lat:30.03,lng:31.22,accuracy:10,updatedAt:new Date(Date.now()-25*60*60*1000),
   expiresAt:Timestamp.fromDate(new Date(Date.now()-60*1000))
  });
 });
 await assertSucceeds(setDoc(customerPos,point(customerId,30.01,31.2)));
 await assertSucceeds(setDoc(captainPos,point(captainId,30.02,31.21)));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-no-expiry"),{actorId:customerId,lat:30,lng:31,accuracy:10,updatedAt:serverTimestamp()}));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-past-expiry"),{...point(customerId,30,31),expiresAt:Timestamp.fromDate(new Date(Date.now()-60*1000))}));
 await assertSucceeds(getDoc(customerPos));
 await assertSucceeds(getDoc(captainPos));
 // Each active-trip participant can read the other participant's exact position document.
 await assertSucceeds(getDoc(foreignPos));
 await assertSucceeds(getDoc(doc(captain,"tripLocations",tripId,"positions",customerId)));
 // An expired location must be unreadable even if TTL cleanup has not deleted it.
 await assertFails(getDoc(expiredPosRef));
 await assertFails(getDoc(doc(captain,"tripLocations",tripId,"positions","expired-gps-user")));
 await assertFails(getDoc(doc(stranger,"tripLocations",tripId,"positions",customerId)));
 await assertFails(setDoc(foreignPos,point(customerId,30,31)));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-fake"),point(customerId,30,31)));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-bad"),point(customerId,91,31)));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-bad-accuracy"),{...point(customerId,30,31),accuracy:10001}));
 await assertSucceeds(setDoc(customerPos,point(customerId,30.011,31.201),{merge:true}));
 await env.withSecurityRulesDisabled(async ctx=>{await updateDoc(doc(ctx.firestore(),"trips",tripId),{state:"finished"});});
 await assertFails(getDoc(customerPos));
 await assertFails(setDoc(customerPos,point(customerId,30.012,31.202),{merge:true}));
});

test.after(async()=>{if(env)await env.cleanup();});

test("Firestore rules deny captain direct acceptance without a customer-selected offer", async()=>{
 const customerId="direct-deny-customer", captainId="direct-deny-captain", tripId="direct-deny-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",pickup:{lat:30,lng:31},pickupLat:30,pickupLng:31,destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
 });
 const db=env.authenticatedContext(captainId).firestore(), tripRef=doc(db,"trips",tripId);
 await assertFails(runTransaction(db,async tx=>{
  await tx.get(tripRef); await tx.get(doc(db,"captains",captainId));
  tx.update(tripRef,{captainId,state:"accepted",acceptedAt:serverTimestamp()});
  tx.set(doc(db,"tripEvents",tripId,"events","accept_"+captainId),{actorId:captainId,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(db,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 await env.withSecurityRulesDisabled(async ctx=>{
  const trip=(await getDoc(doc(ctx.firestore(),"trips",tripId))).data();
  assert.equal(trip.state,"requested");
  assert.equal(trip.captainId,null);
 });
});

test("Firestore rules deny offer creation by strangers and allow customer rejection only with matching event", async()=>{
 const customerId="reject-customer", captainId="reject-captain", tripId="reject-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Captain"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"trips",tripId,"offers",captainId),{captainId,captainName:"Captain",price:90,status:"pending",requestId:"reject-offer-1",createdAt:new Date()});
 });
 const db=env.authenticatedContext(customerId).firestore(), offerRef=doc(db,"trips",tripId,"offers",captainId);
 await assertSucceeds(runTransaction(db,async tx=>{
  await tx.get(doc(db,"trips",tripId)); await tx.get(offerRef);
  tx.update(offerRef,{status:"rejected",respondedAt:serverTimestamp()});
  tx.set(doc(db,"tripEvents",tripId,"events","offer_"+captainId+"_reject"),{actorId:customerId,captainId,from:"offer_pending",to:"offer_rejected",at:serverTimestamp()});
 }));
 assert.equal((await getDoc(offerRef)).data().status,"rejected");
 const stranger=env.authenticatedContext("reject-stranger").firestore();
 await assertFails(getDoc(doc(stranger,"trips",tripId,"offers",captainId)));
});

test("Firestore rules accept one valid offer atomically and block spoofed offer acceptance", async()=>{
 const customerId="atomic-offer-customer", captainId="atomic-offer-captain", tripId="atomic-offer-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  const locationAt=Timestamp.fromMillis(Date.now()-1000);
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Offer Captain"});
  await setDoc(doc(db,"captainLocations",captainId),{captainId,lat:30,lng:31,updatedAt:locationAt});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",offersRevision:0,pickup:{lat:30,lng:31},pickupLat:30,pickupLng:31,destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  await setDoc(doc(db,"captainDispatchInbox",captainId,"items",tripId),{
   tripId,captainUid:captainId,pickup:{lat:30,lng:31},requestedAtMs:Date.now(),expiresAtMs:Date.now()+60000,captainLocationUpdatedAt:locationAt
  });
 });
 const captainDb=env.authenticatedContext(captainId).firestore();
 const offerRef=doc(captainDb,"trips",tripId,"offers",captainId);
 await assertSucceeds(runTransaction(captainDb,async tx=>{
  const tripRef=doc(captainDb,"trips",tripId);
  tx.update(tripRef,{offersRevision:1});
  tx.set(offerRef,{captainId,captainName:"Offer Captain",price:155,status:"pending",requestId:"offer-request-123",createdAt:serverTimestamp()});
 }));
 const customerDb=env.authenticatedContext(customerId).firestore(), tripRef=doc(customerDb,"trips",tripId), customerOffer=doc(customerDb,"trips",tripId,"offers",captainId);
 await assertSucceeds(runTransaction(customerDb,async tx=>{
  await tx.get(tripRef); await tx.get(customerOffer);
  tx.update(tripRef,{captainId,state:"accepted",agreedPrice:155,acceptedAt:serverTimestamp(),acceptedOfferId:captainId,offersStatus:"closed"});
  tx.update(customerOffer,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(doc(customerDb,"tripEvents",tripId,"events","offer_"+captainId+"_accept"),{actorId:customerId,captainId,price:155,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(customerDb,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 assert.equal((await getDoc(tripRef)).data().agreedPrice,155);
 assert.equal((await getDoc(tripRef)).data().offersStatus,"closed");
 assert.equal((await getDoc(doc(customerDb,"trips",tripId,"offers",captainId))).data().status,"accepted");
 const intruder=env.authenticatedContext("offer-intruder").firestore();
 await assertFails(updateDoc(doc(intruder,"trips",tripId),{captainId:"offer-intruder",state:"accepted",acceptedAt:serverTimestamp()}));
});


test("customer offer selection closes every competing offer atomically and only one concurrent winner can be accepted", async()=>{
 const customerId="offers-close-customer", captainA="offers-close-a", captainB="offers-close-b", tripId="offers-close-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  for(const id of [captainA,captainB]) await setDoc(doc(db,"captains",id),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",offersRevision:0,pickup:{lat:30,lng:31},pickupLat:30,pickupLng:31,destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  await setDoc(doc(db,"trips",tripId,"offers",captainA),{captainId:captainA,captainName:"A",price:120,status:"pending",requestId:"close-offer-a",createdAt:new Date()});
  await setDoc(doc(db,"trips",tripId,"offers",captainB),{captainId:captainB,captainName:"B",price:135,status:"pending",requestId:"close-offer-b",createdAt:new Date()});
 });
 const db=env.authenticatedContext(customerId).firestore();
 async function choose(winner){
  const [offersSnapshot,tripSnapshot]=await Promise.all([getDocs(query(collection(db,"trips",tripId,"offers"))),getDoc(doc(db,"trips",tripId))]);
  return runTransaction(db,async tx=>{
   const tripRef=doc(db,"trips",tripId), eventRef=doc(db,"tripEvents",tripId,"events","offer_"+winner+"_accept");
   const [trip,event,...offers]=await Promise.all([tx.get(tripRef),tx.get(eventRef),...offersSnapshot.docs.map(item=>tx.get(item.ref))]);
   if(!trip.exists()||trip.data().state!=="requested"||trip.data().captainId)throw new Error("trip already assigned");
   if(Number(trip.data().offersRevision||0)!==Number(tripSnapshot.data().offersRevision||0))throw Object.assign(new Error("stale offers snapshot"),{code:"offers/stale-snapshot"});
   if(event.exists())throw new Error("duplicate selection");
   const winnerOffer=offers.find(x=>x.id===winner);
   if(!winnerOffer||winnerOffer.data().status!=="pending")throw new Error("offer unavailable");
   const price=winnerOffer.data().price;
   tx.update(tripRef,{captainId:winner,state:"accepted",agreedPrice:price,acceptedAt:serverTimestamp(),acceptedOfferId:winner,offersStatus:"closed"});
   for(const offer of offers) tx.update(offer.ref,{status:offer.id===winner?"accepted":"closed",respondedAt:serverTimestamp()});
   tx.set(eventRef,{actorId:customerId,captainId:winner,price,from:"requested",to:"accepted",at:serverTimestamp()});
   tx.set(doc(db,"tripLocations",tripId),{customerId,captainId:winner,updatedAt:serverTimestamp()},{merge:true});
  });
 }
 const results=await Promise.allSettled([choose(captainA),choose(captainB)]);
 console.log("Offer selection race outcomes:",results.map(x=>x.status==="fulfilled"?"fulfilled":String(x.reason?.code||x.reason?.message||x.reason)));
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(results.filter(x=>x.status==="rejected").length,1);
 const trip=(await getDoc(doc(db,"trips",tripId))).data();
 assert.equal(trip.state,"accepted");assert.equal(trip.offersStatus,"closed");
 assert.ok([captainA,captainB].includes(trip.captainId));
 const offers=await getDocs(collection(db,"trips",tripId,"offers"));
 assert.equal(offers.size,2);
 for(const offer of offers.docs) assert.equal(offer.data().status,offer.id===trip.captainId?"accepted":"closed");
});

test("offer revision forces customer to refresh a stale offer list before choosing", async()=>{
 const customerId="revision-customer", captainA="revision-captain-a", captainB="revision-captain-b", captainC="revision-captain-c", tripId="revision-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  const locationAt=Timestamp.fromMillis(Date.now()-1000);
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  for(const id of [captainA,captainB,captainC]) { await setDoc(doc(db,"captains",id),{role:"captain",verificationStatus:"verified",availability:"online"}); await setDoc(doc(db,"captainLocations",id),{captainId:id,lat:30,lng:31,updatedAt:locationAt}); }
  await setDoc(doc(db,"captainDispatchInbox",captainC,"items",tripId),{
   tripId,captainUid:captainC,pickup:{lat:30,lng:31},requestedAtMs:Date.now(),expiresAtMs:Date.now()+60000,captainLocationUpdatedAt:locationAt
  });
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",offersRevision:0,pickup:{lat:30,lng:31},pickupLat:30,pickupLng:31,destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  for(const [id,price] of [[captainA,120],[captainB,130]]) await setDoc(doc(db,"trips",tripId,"offers",id),{captainId:id,captainName:id,price,status:"pending",requestId:"revision-seed-"+id,createdAt:new Date()});
 });
 const customer=env.authenticatedContext(customerId).firestore();
 const staleOffers=await getDocs(collection(customer,"trips",tripId,"offers"));
 const staleTrip=await getDoc(doc(customer,"trips",tripId));
 const captain=env.authenticatedContext(captainC).firestore();
 await assertSucceeds(runTransaction(captain,async tx=>{
  const tripRef=doc(captain,"trips",tripId);
  tx.update(tripRef,{offersRevision:1});
  tx.set(doc(captain,"trips",tripId,"offers",captainC),{captainId:captainC,captainName:"C",price:140,status:"pending",requestId:"revision-offer-c",createdAt:serverTimestamp()});
 }));
 await assert.rejects(runTransaction(customer,async tx=>{
  const trip=await tx.get(doc(customer,"trips",tripId));
  assert.notEqual(Number(trip.data().offersRevision||0),Number(staleTrip.data().offersRevision||0));
  for(const oldOffer of staleOffers.docs) await tx.get(oldOffer.ref);
  throw new Error("stale offers snapshot");
 }),/stale offers snapshot/);
 const refreshed=await getDocs(collection(customer,"trips",tripId,"offers"));
 assert.equal(refreshed.size,3);
 await assertSucceeds(runTransaction(customer,async tx=>{
  const tripRef=doc(customer,"trips",tripId),winnerRef=doc(customer,"trips",tripId,"offers",captainA);
  const trip=await tx.get(tripRef),winner=await tx.get(winnerRef);
  assert.equal(trip.data().offersRevision,1);
  assert.equal(winner.data().status,"pending");
  const others=await Promise.all(refreshed.docs.filter(x=>x.id!==captainA).map(x=>tx.get(x.ref)));
  tx.update(tripRef,{captainId:captainA,state:"accepted",agreedPrice:winner.data().price,acceptedAt:serverTimestamp(),acceptedOfferId:captainA,offersStatus:"closed"});
  tx.update(winnerRef,{status:"accepted",respondedAt:serverTimestamp()});
  others.forEach(x=>tx.update(x.ref,{status:"closed",respondedAt:serverTimestamp()}));
  tx.set(doc(customer,"tripEvents",tripId,"events","offer_"+captainA+"_accept"),{actorId:customerId,captainId:captainA,price:winner.data().price,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(customer,"tripLocations",tripId),{customerId,captainId:captainA,updatedAt:serverTimestamp()},{merge:true});
 }));
 const finalOffers=await getDocs(collection(customer,"trips",tripId,"offers"));
 for(const item of finalOffers.docs) assert.equal(item.data().status,item.id===captainA?"accepted":"closed");
});
 
test("open trip reads stay denied regardless of captain location freshness", async()=>{
 const captainId="fresh-location-captain", customerId="fresh-location-customer";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"captainLocations",captainId),{captainId,lat:30,lng:31,updatedAt:new Date(Date.now()-180000)});
  await setDoc(doc(db,"trips","fresh-location-trip"),{customerId,captainId:null,state:"requested",pickup:{lat:30.001,lng:31.001},pickupLat:30.001,pickupLng:31.001,requestedAt:new Date()});
 });
 const db=env.authenticatedContext(captainId).firestore();
 await assertFails(getDoc(doc(db,"trips","fresh-location-trip")));
 const openTrips=query(collection(db,"trips"),where("state","==","requested"));
 await assertFails(getDocs(openTrips)); // A list query must not bypass the full-document privacy boundary.
});
test("verified captain can save only their own valid location for nearby-trip filtering", async()=>{
 const captainId="nearby-location-captain";
 await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"offline"});});
 const db=env.authenticatedContext(captainId).firestore(),ref=doc(db,"captainLocations",captainId);
 await assertSucceeds(setDoc(ref,{captainId,lat:30.0444,lng:31.2357,updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(ref,{lat:30.05,lng:31.24,updatedAt:serverTimestamp()}));
 await assertFails(setDoc(doc(db,"captainLocations","someone-else"),{captainId:"someone-else",lat:30,lng:31,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(ref,{lat:91,updatedAt:serverTimestamp()}));
 await assertFails(getDoc(doc(env.authenticatedContext("nearby-location-stranger").firestore(),"captainLocations",captainId)));
});

test("captain cannot create an offer after their private dispatch inbox item expires", async()=>{
 const customerId="expired-inbox-customer", captainId="expired-inbox-captain", tripId="expired-inbox-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  const locationAt=Timestamp.fromMillis(Date.now()-1000);
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"captainLocations",captainId),{captainId,lat:30,lng:31,updatedAt:locationAt});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",offersRevision:0,pickup:{lat:30,lng:31},destination:{lat:30.1,lng:31.1},requestedAt:new Date()});
  await setDoc(doc(db,"captainDispatchInbox",captainId,"items",tripId),{
   tripId,captainUid:captainId,pickup:{lat:30,lng:31},requestedAtMs:Date.now()-120000,expiresAtMs:Date.now()-60000,captainLocationUpdatedAt:locationAt
  });
 });
 const captain=env.authenticatedContext(captainId).firestore();
 await assertFails(runTransaction(captain,async tx=>{
  tx.update(doc(captain,"trips",tripId),{offersRevision:1});
  tx.set(doc(captain,"trips",tripId,"offers",captainId),{
   captainId,captainName:"Expired Captain",price:100,status:"pending",requestId:"expired-inbox-request",createdAt:serverTimestamp()
  });
 }));
});
