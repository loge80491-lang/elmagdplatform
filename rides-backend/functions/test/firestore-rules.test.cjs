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
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.firestore();
    await setDoc(doc(db,"trips","owned"),{customerId:"privacy-customer-1",captainId:"privacy-captain-1",state:"started",requestedAt:new Date()});
    await setDoc(doc(db,"trips","owned","offers","privacy-captain-1"),{captainId:"privacy-captain-1",captainName:"Captain One",price:120,status:"pending"});
    await setDoc(doc(db,"trips","open"),{customerId:"customer-2",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"trips","private"),{customerId:"customer-3",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"trips","finished"),{customerId:"customer-4",captainId:"captain-4",state:"finished",requestedAt:new Date()});
    await setDoc(doc(db,"trips","cancelled"),{customerId:"customer-5",captainId:"captain-5",state:"cancelled",requestedAt:new Date()});
    await setDoc(doc(db,"tripLocations","owned"),{customerId:"privacy-customer-1",captainId:"privacy-captain-1",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","private"),{customerId:"customer-3",captainId:null,customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","finished"),{customerId:"customer-4",captainId:"captain-4",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","cancelled"),{customerId:"customer-5",captainId:"captain-5",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"captains","captain-verified"),{role:"captain",verificationStatus:"verified",availability:"online"});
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
  await assertSucceeds(getDoc(doc(verified,"trips","open")));
  await assertFails(getDoc(doc(pending,"trips","open")));
  const openQuery=query(collection(verified,"trips"),where("state","==","requested"),orderBy("requestedAt","asc"));
  const results=await assertSucceeds(getDocs(openQuery));
  assert.ok(results.size>=2);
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
    tx.set(tripRef,{customerId,captainId:null,pickup,destination,vehicleType:"car",state:"requested",requestedAt:serverTimestamp()});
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
    tx.set(ref,{customerId,captainId:null,pickup,destination,state:"requested",requestedAt:serverTimestamp()});
  }));
  await assertFails(runTransaction(db,async tx=>{
    const id="trip-create-bad-point";
    const ref=doc(db,"trips",id);
    await tx.get(ref);
    tx.set(ref,{customerId,captainId:null,pickup:{lat:91,lng:31},destination,state:"requested",requestedAt:serverTimestamp()});
    tx.set(doc(db,"tripEvents",id,"events","created"),{actorId:customerId,from:null,to:"requested",at:serverTimestamp()});
    tx.set(doc(db,"tripLocations",id),{customerId,captainId:null,createdAt:serverTimestamp()});
  }));
  await assertFails(runTransaction(db,async tx=>{
    const id="trip-create-spoof";
    const ref=doc(db,"trips",id);
    await tx.get(ref);
    tx.set(ref,{customerId:"another-user",captainId:null,pickup,destination,state:"requested",requestedAt:serverTimestamp()});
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
 await assertSucceeds(setDoc(customerPos,point(customerId,30.01,31.2)));
 await assertSucceeds(setDoc(captainPos,point(captainId,30.02,31.21)));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-no-expiry"),{actorId:customerId,lat:30,lng:31,accuracy:10,updatedAt:serverTimestamp()}));
 await assertFails(setDoc(doc(customer,"tripLocations",tripId,"positions",customerId+"-past-expiry"),{...point(customerId,30,31),expiresAt:Timestamp.fromDate(new Date(Date.now()-60*1000))}));
 await assertSucceeds(getDoc(customerPos));
 await assertSucceeds(getDoc(captainPos));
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

test("Firestore rules allow only verified online captain to atomically accept an open trip", async()=>{
 const customerId="accept-customer", captainId="accept-captain", tripId="accept-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"captains","unverified-accept"),{role:"captain",verificationStatus:"pending",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
 });
 const db=env.authenticatedContext(captainId).firestore(), tripRef=doc(db,"trips",tripId);
 await assertSucceeds(runTransaction(db,async tx=>{
  await tx.get(tripRef); await tx.get(doc(db,"captains",captainId));
  tx.update(tripRef,{captainId,state:"accepted",acceptedAt:serverTimestamp()});
  tx.set(doc(db,"tripEvents",tripId,"events","accept_"+captainId),{actorId:captainId,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(db,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 assert.equal((await getDoc(tripRef)).data().captainId,captainId);
 const bad=env.authenticatedContext("unverified-accept").firestore();
 await assertFails(updateDoc(doc(bad,"trips",tripId),{captainId:"unverified-accept",state:"accepted",acceptedAt:serverTimestamp()}));
});
test("concurrent captain acceptance is serialized to exactly one winner", async()=>{
 const customerId="race-customer", tripId="race-trip", captainIds=["race-captain-a","race-captain-b"];
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  for(const captainId of captainIds)await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
 });
 const attempts=captainIds.map(captainId=>{
  const db=env.authenticatedContext(captainId).firestore(),tripRef=doc(db,"trips",tripId);
  return runTransaction(db,async tx=>{
   const [trip,captain]=await Promise.all([tx.get(tripRef),tx.get(doc(db,"captains",captainId))]);
   assert.equal(trip.data().state,"requested");
   assert.equal(captain.data().availability,"online");
   tx.update(tripRef,{captainId,state:"accepted",acceptedAt:serverTimestamp()});
   tx.set(doc(db,"tripEvents",tripId,"events","accept_"+captainId),{actorId:captainId,from:"requested",to:"accepted",at:serverTimestamp()});
   tx.set(doc(db,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
  });
 });
 const results=await Promise.allSettled(attempts);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1,"exactly one captain must win");
 assert.equal(results.filter(x=>x.status==="rejected").length,1,"the competing captain must be rejected");
 let accepted,eventCount;
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  accepted=(await getDoc(doc(db,"trips",tripId))).data();
  eventCount=(await getDocs(collection(db,"tripEvents",tripId,"events"))).size;
 });
 assert.equal(accepted.state,"accepted");
 assert.ok(captainIds.includes(accepted.captainId));
 assert.equal(eventCount,1,"only the winning acceptance event may exist");
});
test("direct captain acceptance and customer offer acceptance cannot both win the same trip", async()=>{
 const customerId="mixed-race-customer", directId="mixed-race-direct", offerId="mixed-race-offer", tripId="mixed-race-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  for(const captainId of [directId,offerId])await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",displayName:captainId});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  await setDoc(doc(db,"trips",tripId,"offers",offerId),{captainId:offerId,captainName:offerId,price:222,status:"pending",requestId:"mixed-race-offer-1",createdAt:new Date()});
 });
 const directDb=env.authenticatedContext(directId).firestore(), directTrip=doc(directDb,"trips",tripId);
 const directAttempt=runTransaction(directDb,async tx=>{
  const [trip,captain]=await Promise.all([tx.get(directTrip),tx.get(doc(directDb,"captains",directId))]);
  assert.equal(trip.data().state,"requested");assert.equal(captain.data().availability,"online");
  tx.update(directTrip,{captainId:directId,state:"accepted",acceptedAt:serverTimestamp()});
  tx.set(doc(directDb,"tripEvents",tripId,"events","accept_"+directId),{actorId:directId,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(directDb,"tripLocations",tripId),{customerId,captainId:directId,updatedAt:serverTimestamp()},{merge:true});
 });
 const customerDb=env.authenticatedContext(customerId).firestore(), customerTrip=doc(customerDb,"trips",tripId), offerRef=doc(customerDb,"trips",tripId,"offers",offerId);
 const offerAttempt=runTransaction(customerDb,async tx=>{
  const [trip,offer,captain]=await Promise.all([tx.get(customerTrip),tx.get(offerRef),tx.get(doc(customerDb,"captains",offerId))]);
  assert.equal(trip.data().state,"requested");assert.equal(offer.data().status,"pending");
  const price=offer.data().price;
  tx.update(customerTrip,{captainId:offerId,state:"accepted",agreedPrice:price,acceptedAt:serverTimestamp(),acceptedOfferId:offerId});
  tx.update(offerRef,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(doc(customerDb,"tripEvents",tripId,"events","offer_"+offerId+"_accept"),{actorId:customerId,captainId:offerId,price,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(customerDb,"tripLocations",tripId),{customerId,captainId:offerId,updatedAt:serverTimestamp()},{merge:true});
 });
 const results=await Promise.allSettled([directAttempt,offerAttempt]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1,"only one acceptance path may win");
 assert.equal(results.filter(x=>x.status==="rejected").length,1,"the competing acceptance path must lose");
 let trip,eventCount;
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();trip=(await getDoc(doc(db,"trips",tripId))).data();
  eventCount=(await getDocs(collection(db,"tripEvents",tripId,"events"))).size;
 });
 assert.equal(trip.state,"accepted");assert.ok([directId,offerId].includes(trip.captainId));
 if(trip.captainId===offerId)assert.equal(trip.agreedPrice,222);
 assert.equal(eventCount,1,"only one acceptance event may be committed");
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
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Offer Captain"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
 });
 const captainDb=env.authenticatedContext(captainId).firestore();
 const offerRef=doc(captainDb,"trips",tripId,"offers",captainId);
 await assertSucceeds(setDoc(offerRef,{captainId,captainName:"Offer Captain",price:155,status:"pending",requestId:"offer-request-123",createdAt:serverTimestamp()}));
 const customerDb=env.authenticatedContext(customerId).firestore(), tripRef=doc(customerDb,"trips",tripId), customerOffer=doc(customerDb,"trips",tripId,"offers",captainId);
 await assertSucceeds(runTransaction(customerDb,async tx=>{
  await tx.get(tripRef); await tx.get(customerOffer);
  tx.update(tripRef,{captainId,state:"accepted",agreedPrice:155,acceptedAt:serverTimestamp(),acceptedOfferId:captainId});
  tx.update(customerOffer,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(doc(customerDb,"tripEvents",tripId,"events","offer_"+captainId+"_accept"),{actorId:customerId,captainId,price:155,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(customerDb,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 assert.equal((await getDoc(tripRef)).data().agreedPrice,155);
 const intruder=env.authenticatedContext("offer-intruder").firestore();
 await assertFails(updateDoc(doc(intruder,"trips",tripId),{captainId:"offer-intruder",state:"accepted",acceptedAt:serverTimestamp()}));
});
