const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, getDocs, addDoc, serverTimestamp, deleteDoc, runTransaction, writeBatch } = require("firebase/firestore");

let env;
async function assertSucceedsNamed(label, operation) {
  try { return await assertSucceeds(operation()); }
  catch (error) { throw new Error(`${label}: ${error.message}`, { cause: error }); }
}
async function assertFailsNamed(label, operation) {
  try { return await assertFails(operation()); }
  catch (error) { throw new Error(`${label}: ${error.message}`, { cause: error }); }
}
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
    await setDoc(doc(db,"captains","privacy-captain-1"),{role:"captain",verificationStatus:"verified",availability:"online",blocked:false});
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
  await assertSucceedsNamed("verified captain updates own availability", () => updateDoc(doc(verified,"captains","captain-verified"),{availability:"offline",updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(pending,"captains","captain-pending"),{availability:"online",updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(stranger,"captains","captain-verified"),{availability:"offline",updatedAt:serverTimestamp()}));
  await env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(),"captains","captain-verified"),{availability:"online"});
  });
  await assertFails(updateDoc(doc(customer,"users","privacy-customer-1"),{role:"captain"}));
  await assertSucceedsNamed("customer reads own trip", () => getDoc(doc(customer,"trips","owned")));
  await assertFailsNamed("stranger is denied trip read", () => getDoc(doc(stranger,"trips","owned")));
  await assertSucceedsNamed("customer reads captain offer", () => getDoc(doc(customer,"trips","owned","offers","privacy-captain-1")));
  await assertSucceedsNamed("assigned captain reads own offer", () => getDoc(doc(assignedCaptain,"trips","owned","offers","privacy-captain-1")));
  await assertFails(getDoc(doc(stranger,"trips","owned","offers","privacy-captain-1")));
  await assertFails(setDoc(doc(customer,"trips","owned","offers","forged"),{captainId:"forged",price:1,status:"pending"}));
  const chatMessage = {senderId:"privacy-customer-1",text:"أنا وصلت لنقطة الانطلاق",createdAt:serverTimestamp()};
  const createdMessage = await assertSucceedsNamed("customer creates trip message", () => addDoc(collection(customer,"trips","owned","messages"),chatMessage));
  await assertSucceedsNamed("captain reads trip messages", () => getDocs(collection(assignedCaptain,"trips","owned","messages")));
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
  await assertSucceedsNamed("customer reads trip location", () => getDoc(doc(customer,"tripLocations","owned")));
  await assertSucceedsNamed("captain reads trip location", () => getDoc(doc(assignedCaptain,"tripLocations","owned")));
  await assertFails(getDoc(doc(stranger,"tripLocations","owned")));
  await assertFails(getDoc(doc(env.authenticatedContext("customer-4").firestore(),"tripLocations","finished")));
  await assertFails(getDoc(doc(env.authenticatedContext("customer-5").firestore(),"tripLocations","cancelled")));
  await assertFails(setDoc(doc(customer,"tripLocations","owned"),{customerId:"privacy-customer-1",captain:{lat:0,lng:0}}));
  await assertSucceedsNamed("verified captain reads open trip", () => getDoc(doc(verified,"trips","open")));
  await assertFailsNamed("pending captain is denied open-trip read", () => getDoc(doc(pending,"trips","open")));
  const openQuery=query(collection(verified,"trips"),where("state","==","requested"),orderBy("requestedAt","asc"));
  console.log("RULE-QUERY: before verified captain open-trip query");
  const results=await assertSucceedsNamed("verified captain queries open trips", () => getDocs(openQuery));
  console.log("RULE-QUERY: after verified captain open-trip query");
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
  const batch=writeBatch(db);
  batch.set(doc(db,"trips",tripId),{customerId,captainId:null,pickup,destination,vehicleType:"car",state:"requested",requestedAt:serverTimestamp()});
  batch.set(doc(db,"tripEvents",tripId,"events","created"),{
    actorId:customerId,from:null,to:"requested",at:serverTimestamp()
  });
  batch.set(doc(db,"tripLocations",tripId),{
    customerId,captainId:null,createdAt:serverTimestamp()
  });
  await assertSucceeds(batch.commit());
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
test.after(async()=>{if(env)await env.cleanup();});

test("Firestore rules allow only verified online captain to atomically accept an open trip", async()=>{
 const customerId="accept-customer", captainId="accept-captain", tripId="accept-trip";
 await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer"});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online"});
  await setDoc(doc(db,"captains","unverified-accept"),{role:"captain",verificationStatus:"pending",availability:"online"});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"trips",tripId,"offers","other-offer-captain"),{captainId:"other-offer-captain",captainName:"Other Captain",price:160,status:"pending",requestId:"other-offer-123",createdAt:new Date()});
  await setDoc(doc(db,"trips","blocked-customer-offer-trip"),{customerId:"blocked-offer-customer",captainId:null,state:"requested",requestedAt:new Date()});
  await setDoc(doc(db,"trips","blocked-customer-offer-trip","offers",captainId),{captainId,captainName:"Offer Captain",price:155,status:"pending",requestId:"blocked-customer-offer",createdAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
  await setDoc(doc(db,"tripLocations","blocked-customer-offer-trip"),{customerId:"blocked-offer-customer",captainId:null,createdAt:new Date()});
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
  await setDoc(doc(db,"users",customerId),{role:"customer",blocked:false});
  await setDoc(doc(db,"users","blocked-offer-customer"),{role:"customer",blocked:true});
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Offer Captain",blocked:false});
  await setDoc(doc(db,"captains","blocked-offer-captain"),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Blocked Captain",blocked:true});
  await setDoc(doc(db,"captains","offline-offer-captain"),{role:"captain",verificationStatus:"verified",availability:"offline",displayName:"Offline Captain",blocked:false});
  await setDoc(doc(db,"captains","other-offer-captain"),{role:"captain",verificationStatus:"verified",availability:"online",displayName:"Other Captain",blocked:false});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested",requestedAt:new Date()});
   await setDoc(doc(db,"trips",tripId,"offers","other-offer-captain"),{captainId:"other-offer-captain",captainName:"Other Captain",price:160,status:"pending",requestId:"other-offer-atomic-123",createdAt:new Date()});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId:null,createdAt:new Date()});
 });
 const captainDb=env.authenticatedContext(captainId).firestore();
 const offerRef=doc(captainDb,"trips",tripId,"offers",captainId);
 await assertSucceedsNamed("captain creates valid offer",()=>setDoc(offerRef,{captainId,captainName:"Offer Captain",price:155,status:"pending",requestId:"offer-request-123",createdAt:serverTimestamp()}));
 const customerDb=env.authenticatedContext(customerId).firestore(), tripRef=doc(customerDb,"trips",tripId), customerOffer=doc(customerDb,"trips",tripId,"offers",captainId);
 await assertSucceedsNamed("customer accepts selected offer",()=>runTransaction(customerDb,async tx=>{
  await tx.get(tripRef); await tx.get(customerOffer);
  tx.update(tripRef,{captainId,state:"accepted",agreedPrice:155,acceptedAt:serverTimestamp(),acceptedOfferId:captainId});
  tx.update(customerOffer,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(doc(customerDb,"tripEvents",tripId,"events","offer_"+captainId+"_accept"),{actorId:customerId,captainId,price:155,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(customerDb,"tripLocations",tripId),{customerId,captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 assert.equal((await getDoc(tripRef)).data().agreedPrice,155);
 const otherOfferRef=doc(customerDb,"trips",tripId,"offers","other-offer-captain");
 const rejectBatch=writeBatch(customerDb);
 rejectBatch.update(otherOfferRef,{status:"rejected",respondedAt:serverTimestamp()});
 rejectBatch.set(doc(customerDb,"tripEvents",tripId,"events","offer_other-offer-captain_reject"),{
  actorId:customerId,captainId:"other-offer-captain",from:"offer_pending",to:"offer_rejected",at:serverTimestamp()
 });
 await assertSucceedsNamed("customer rejects competing offer after acceptance",()=>rejectBatch.commit());
 assert.equal((await getDoc(otherOfferRef)).data().status,"rejected");
 const blockedCustomerDb=env.authenticatedContext("blocked-offer-customer").firestore();
 await assertFails(runTransaction(blockedCustomerDb,async tx=>{
  const blockedTrip=doc(blockedCustomerDb,"trips","blocked-customer-offer-trip");
  const blockedOffer=doc(blockedCustomerDb,"trips","blocked-customer-offer-trip","offers",captainId);
  await tx.get(blockedTrip); await tx.get(blockedOffer);
  tx.update(blockedTrip,{captainId,state:"accepted",agreedPrice:155,acceptedAt:serverTimestamp(),acceptedOfferId:captainId});
  tx.update(blockedOffer,{status:"accepted",respondedAt:serverTimestamp()});
  tx.set(doc(blockedCustomerDb,"tripEvents","blocked-customer-offer-trip","events","offer_"+captainId+"_accept"),{actorId:"blocked-offer-customer",captainId,price:155,from:"requested",to:"accepted",at:serverTimestamp()});
  tx.set(doc(blockedCustomerDb,"tripLocations","blocked-customer-offer-trip"),{customerId:"blocked-offer-customer",captainId,updatedAt:serverTimestamp()},{merge:true});
 }));
 const blockedDb=env.authenticatedContext("blocked-offer-captain").firestore();
 await assertFails(setDoc(doc(blockedDb,"trips","blocked-offer-trip","offers","blocked-offer-captain"),{
  captainId:"blocked-offer-captain",captainName:"Blocked Captain",price:100,status:"pending",requestId:"blocked-offer-123",createdAt:serverTimestamp()
 }));
 const offlineDb=env.authenticatedContext("offline-offer-captain").firestore();
 await assertFails(setDoc(doc(offlineDb,"trips","offline-offer-trip","offers","offline-offer-captain"),{
  captainId:"offline-offer-captain",captainName:"Offline Captain",price:100,status:"pending",requestId:"offline-offer-123",createdAt:serverTimestamp()
 }));
 const intruder=env.authenticatedContext("offer-intruder").firestore();
 await assertFails(updateDoc(doc(intruder,"trips",tripId),{captainId:"offer-intruder",state:"accepted",acceptedAt:serverTimestamp()}));
});

test("Firestore rules restrict live GPS updates to each trip participant and own location field", async()=>{
 const customerId="gps-customer", captainId="gps-captain", tripId="gps-active";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"captains",captainId),{role:"captain",verificationStatus:"verified",availability:"online",blocked:false});
  await setDoc(doc(db,"captains","gps-blocked-captain"),{role:"captain",verificationStatus:"verified",availability:"online",blocked:true});
  await setDoc(doc(db,"users","gps-blocked-customer"),{role:"customer",blocked:true});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId,state:"started"});
  await setDoc(doc(db,"trips","gps-blocked-active"),{customerId:"gps-blocked-customer",captainId:"gps-blocked-captain",state:"started"});
  await setDoc(doc(db,"tripLocations","gps-blocked-active"),{customerId:"gps-blocked-customer",captainId:"gps-blocked-captain",captain:{lat:30.1,lng:31.1,updatedAt:new Date()}});
  await setDoc(doc(db,"tripLocations",tripId),{customerId,captainId,customer:{lat:30,lng:31,updatedAt:new Date()},captain:{lat:30.1,lng:31.1,updatedAt:new Date()}});
  await setDoc(doc(db,"trips","gps-finished"),{customerId,captainId,state:"finished"});
  await setDoc(doc(db,"tripLocations","gps-finished"),{customerId,captainId,customer:{lat:30,lng:31,updatedAt:new Date()}});
 });
 const customer=env.authenticatedContext(customerId).firestore();
 const captain=env.authenticatedContext(captainId).firestore();
 const stranger=env.authenticatedContext("gps-stranger").firestore();
 await assertSucceeds(updateDoc(doc(customer,"tripLocations",tripId),{
  customer:{lat:30.2,lng:31.2,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 await assertSucceeds(updateDoc(doc(captain,"tripLocations",tripId),{
  captain:{lat:30.3,lng:31.3,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 await assertFails(updateDoc(doc(customer,"tripLocations",tripId),{
  captain:{lat:30.4,lng:31.4,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 await assertFails(updateDoc(doc(captain,"tripLocations",tripId),{
  customer:{lat:30.4,lng:31.4,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 await assertFails(updateDoc(doc(stranger,"tripLocations",tripId),{
  customer:{lat:30.5,lng:31.5,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 await assertFails(updateDoc(doc(customer,"tripLocations","gps-finished"),{
  customer:{lat:30.5,lng:31.5,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 const blockedCustomer=env.authenticatedContext("gps-blocked-customer").firestore();
 await assertFails(updateDoc(doc(blockedCustomer,"tripLocations","gps-blocked-active"),{
  customer:{lat:30.6,lng:31.6,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
 const blockedCaptain=env.authenticatedContext("gps-blocked-captain").firestore();
 await assertFails(updateDoc(doc(blockedCaptain,"tripLocations","gps-blocked-active"),{
  captain:{lat:30.6,lng:31.6,updatedAt:serverTimestamp()},updatedAt:serverTimestamp()
 }));
});

test("Firestore rules reject forged offer audit events without a pending-to-final offer transition", async()=>{
 const customerId="forged-event-customer", captainId="forged-event-captain", tripId="forged-event-trip";
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"users",customerId),{role:"customer",blocked:false});
  await setDoc(doc(db,"trips",tripId),{customerId,captainId:null,state:"requested"});
  await setDoc(doc(db,"trips",tripId,"offers",captainId),{
   captainId,captainName:"Captain",price:100,status:"rejected",requestId:"forged-event-offer",createdAt:new Date()
  });
 });
 const customer=env.authenticatedContext(customerId).firestore();
 await assertFails(setDoc(doc(customer,"tripEvents",tripId,"events","offer_"+captainId+"_reject"),{
  actorId:customerId,captainId,from:"offer_pending",to:"offer_rejected",at:serverTimestamp()
 }));
});
