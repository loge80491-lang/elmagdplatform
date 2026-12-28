const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeApp } = require("firebase/app");
const { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } = require("firebase/auth");
const { getFunctions, connectFunctionsEmulator, httpsCallable } = require("firebase/functions");
const { initializeApp: initializeAdminApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getAuth: getAdminAuth } = require("firebase-admin/auth");

const projectId = "demo-elmagd-rides";
const adminApp = initializeAdminApp({ projectId }, "rides-integration-admin");
const adminDb = getFirestore(adminApp);
let serial = 0;

async function makeActor(role) {
  const app = initializeApp({ apiKey:"demo-key", authDomain:"localhost", projectId }, `actor-${role}-${++serial}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings:true });
  const credential = await createUserWithEmailAndPassword(auth, `${role}-${serial}@example.test`, "TestPassword123!");
  const functions = getFunctions(app, "us-central1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  return { uid:credential.user.uid, user:credential.user, call:(name,data)=>httpsCallable(functions,name)(data) };
}
const point = (lat,lng)=>({lat,lng});
const id = prefix=>`${prefix}-${Date.now()}-${++serial}-integration`;

async function waitForInboxItem(captainId,tripId,timeoutMs=10_000) {
  const inboxRef=adminDb.collection("captainDispatchInbox").doc(captainId)
    .collection("items").doc(tripId);
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline) {
    const snapshot=await inboxRef.get();
    if(snapshot.exists)return snapshot.data();
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error(`Timed out waiting for dispatch inbox item for ${captainId}`);
}

test("Firestore create trigger dispatches a minimal inbox item only to eligible captains within 15km", async () => {
  const customer=await makeActor("dispatch-customer");
  await adminDb.collection("users").doc(customer.uid).set({
    displayName:"Dispatch Test Customer",role:"customer"
  });

  const pickup=point(30.0444,31.2357);
  await adminDb.collection("serviceAreas").doc("dispatch-test-area").set({
    center:pickup,radiusKm:10,adjacentZoneIds:[],active:true
  });
  const seedCaptain=async(label,{
    verificationStatus="verified",
    availability="online",
    blocked=false,
    lat=pickup.lat,
    lng=pickup.lng,
    locationAgeMs=0,
  }={})=>{
    const actor=await makeActor(`dispatch-${label}`);
    await adminDb.collection("captains").doc(actor.uid).set({
      displayName:`Dispatch ${label}`,role:"captain",verificationStatus,availability,blocked,
      serviceZoneIds:["dispatch-test-area"]
    });
    await adminDb.collection("captainLocations").doc(actor.uid).set({
      captainId:actor.uid,lat,lng,updatedAt:new Date(Date.now()-locationAgeMs)
    });
    return actor.uid;
  };
  const eligibleCaptain=await seedCaptain("eligible",{
    lat:pickup.lat+(1/6371)*(180/Math.PI)
  });
  const outsideCaptain=await seedCaptain("outside",{
    lat:pickup.lat+(15.01/6371)*(180/Math.PI)
  });
  const staleCaptain=await seedCaptain("stale",{locationAgeMs:120_001});
  const pendingCaptain=await seedCaptain("pending",{verificationStatus:"pending"});
  const offlineCaptain=await seedCaptain("offline",{availability:"offline"});
  const blockedCaptain=await seedCaptain("blocked",{blocked:true});

  const tripId=id("dispatch-trigger-trip");
  const destination=point(30.2,31.4);
  await customer.call("createTrip",{pickup,destination,requestId:tripId});

  const item=await waitForInboxItem(eligibleCaptain,tripId);
  assert.deepEqual(Object.keys(item).sort(),[
    "captainLocationUpdatedAt","captainUid","distanceKm","expiresAtMs","pickup","requestedAtMs","tripId"
  ]);
  assert.equal(typeof item.captainLocationUpdatedAt?.toMillis, "function");
  assert.ok(item.captainLocationUpdatedAt.toMillis() <= Date.now());
  assert.ok(Date.now() - item.captainLocationUpdatedAt.toMillis() <= 120_000);
  assert.equal(item.tripId,tripId);
  assert.equal(item.captainUid,eligibleCaptain);
  assert.deepEqual(item.pickup,pickup);
  assert.ok(item.expiresAtMs>Date.now());
  assert.equal("destination" in item,false);
  assert.equal("customerId" in item,false);
  assert.equal("phone" in item,false);

  for(const captainId of [
    outsideCaptain,staleCaptain,pendingCaptain,offlineCaptain,blockedCaptain
  ]) {
    const inbox=await adminDb.collection("captainDispatchInbox").doc(captainId)
      .collection("items").doc(tripId).get();
    assert.equal(inbox.exists,false,`ineligible captain ${captainId} must receive no inbox item`);
  }
});

test("dispatcher caps globally at the nearest twenty across multiple captain pages", async () => {
  const customer=await makeActor("dispatch-scale-customer");
  await adminDb.collection("users").doc(customer.uid).set({
    displayName:"Dispatch Scale Customer",role:"customer"
  });
  const pickup=point(30.0444,31.2357);
  const zoneId="dispatch-scale-area";
  await adminDb.collection("serviceAreas").doc(zoneId).set({
    center:pickup,radiusKm:10,adjacentZoneIds:[],active:true
  });

  const expected=[];
  const batchSize=400;
  let batch=adminDb.batch(), writes=0;
  for(let i=0;i<175;i++){
    const captainId=`scale-captain-${String(i).padStart(3,"0")}`;
    const captainRef=adminDb.collection("captains").doc(captainId);
    const locationRef=adminDb.collection("captainLocations").doc(captainId);
    batch.set(captainRef,{
      displayName:`Scale Captain ${i}`,role:"captain",verificationStatus:"verified",
      availability:"online",blocked:false,serviceZoneIds:[zoneId]
    });
    const near=i<30;
    const lat=near?pickup.lat+(i*0.0001):pickup.lat+0.25+(i*0.00001);
    batch.set(locationRef,{
      captainId,lat,lng:pickup.lng,updatedAt:new Date()
    });
    if(near&&i<20) expected.push(captainId);
    writes+=2;
    if(writes>=batchSize){await batch.commit();batch=adminDb.batch();writes=0;}
  }
  if(writes) await batch.commit();

  const tripId=id("dispatch-scale-trip");
  await customer.call("createTrip",{
    pickup,destination:point(30.2,31.4),requestId:tripId
  });
  const deadline=Date.now()+15_000;
  let inbox=[];
  while(Date.now()<deadline){
    const snapshot=await adminDb.collectionGroup("items")
      .where("tripId","==",tripId).get();
    inbox=snapshot.docs.map(doc=>({captainId:doc.ref.parent.parent.id,...doc.data()}));
    if(inbox.length>=20)break;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  assert.equal(inbox.length,20,"one trip must create no more than twenty inbox entries globally");
  assert.deepEqual(inbox.map(item=>item.captainId).sort(),expected.sort(),
    "the global twenty must be the twenty nearest captains, not twenty per page");
  assert.ok(inbox.every(item=>item.distanceKm<=15));
});

test("callable integration: registration, atomic acceptance, GPS, lifecycle, fare and cancellation", async () => {
  const customer = await makeActor("customer");
  const captainA = await makeActor("captain");
  const captainB = await makeActor("captain");
  await adminDb.collection("users").doc(customer.uid).set({displayName:"Test Customer",role:"customer"});
  await adminDb.collection("captains").doc(captainA.uid).set({displayName:"Captain A",role:"captain",verificationStatus:"verified",availability:"online"});
  await adminDb.collection("captains").doc(captainB.uid).set({displayName:"Captain B",role:"captain",verificationStatus:"verified",availability:"online"});
  await customer.call("saveContactPhone",{phone:"201000000001"});
  await captainA.call("saveContactPhone",{phone:"201000000002"});
  await captainB.call("saveContactPhone",{phone:"201000000003"});

  const tripId=id("trip");
  const pickup=point(30.0444,31.2357), destination=point(30.0626,31.2497);
  await assert.rejects(customer.call("createTrip",{pickup:point(91,31),destination,requestId:id("bad-coordinate")}));
  await assert.rejects(captainA.call("createTrip",{pickup,destination,requestId:id("captain-trip")}));
  const created=await customer.call("createTrip",{pickup,destination,requestId:tripId});
  assert.equal(created.data.tripId,tripId);
  const initialLocations=(await adminDb.collection("tripLocations").doc(tripId).get()).data();
  assert.equal(initialLocations.customerId,customer.uid);
  assert.equal(initialLocations.captainId,null,"new trip location record must be initialized atomically with trip creation");
  const repeated=await customer.call("createTrip",{pickup,destination,requestId:tripId});
  assert.equal(repeated.data.tripId,tripId);
  await assert.rejects(customer.call("createTrip",{pickup,destination:point(30.1,31.3),requestId:tripId}));
  await assert.rejects(customer.call("requestCaptainAccess",{displayName:"Role escalation"}));

  const legacyAcceptId=id("legacy-accept");
  await assert.rejects(captainA.call("acceptTrip",{tripId,requestId:legacyAcceptId}),
    e=>e.code==="functions/failed-precondition");
  assert.equal((await adminDb.collection("trips").doc(tripId).get()).data().state,"requested",
    "legacy direct acceptance must not assign a trip");

  const seedInbox=async(captain,forTrip)=>{
    const now=Date.now();
    await adminDb.collection("captainLocations").doc(captain.uid).set({
      captainId:captain.uid,lat:pickup.lat,lng:pickup.lng,updatedAt:new Date(now)
    });
    await adminDb.collection("captainDispatchInbox").doc(captain.uid).collection("items").doc(forTrip).set({
      captainUid:captain.uid,tripId:forTrip,pickup,requestedAtMs:now,expiresAtMs:now+60_000
    });
  };
  await seedInbox(captainA,tripId);
  await seedInbox(captainB,tripId);
  await captainA.call("offerPrice",{tripId,price:140,requestId:id("offer-a")});
  await captainB.call("offerPrice",{tripId,price:165,requestId:id("offer-b")});
  assert.equal((await adminDb.collection("trips").doc(tripId).get()).data().offersRevision,2,
    "each accepted captain offer must increment the list revision atomically");
  await assert.rejects(captainA.call("acceptTrip",{tripId,requestId:id("legacy-accept-again")}),
    e=>e.code==="functions/failed-precondition");
  await customer.call("respondToOffer",{tripId,captainId:captainB.uid,decision:"accept",requestId:id("customer-select")});
  const assigned=captainB, other=captainA;
  const acceptedTrip=(await adminDb.collection("trips").doc(tripId).get()).data();
  assert.equal(acceptedTrip.state,"accepted");
  assert.equal(acceptedTrip.captainId,assigned.uid);
  assert.equal(acceptedTrip.agreedPrice,165);
  assert.equal(acceptedTrip.acceptedOfferId,assigned.uid);
  assert.equal((await adminDb.collection("trips").doc(tripId).collection("offers").doc(other.uid).get()).data().status,"closed",
    "all competing pending offers must close after customer selection");
  const acceptedLocations=(await adminDb.collection("tripLocations").doc(tripId).get()).data();
  assert.equal(acceptedLocations.customerId,customer.uid);
  assert.equal(acceptedLocations.captainId,assigned.uid,"captain assignment must be committed with customer offer selection");
  const customerContacts=await customer.call("getTripContacts",{tripId});
  assert.equal(customerContacts.data.captain.phone,"201000000003");
  const captainContacts=await assigned.call("getTripContacts",{tripId});
  assert.equal(captainContacts.data.customer.phone,"201000000001");
  await assert.rejects(other.call("getTripContacts",{tripId}));

  await customer.call("updateCustomerLocation",{tripId,location:point(30.045,31.236)});
  await assigned.call("updateCaptainLocation",{tripId,location:point(30.046,31.237)});
  await assert.rejects(other.call("updateCaptainLocation",{tripId,location:point(30.047,31.238)}));
  const gps=(await adminDb.collection("tripLocations").doc(tripId).get()).data();
  assert.equal(gps.customer.lat,30.045);
  assert.equal(gps.captain.lat,30.046);

  const arriveId=id("arrive");
  await assigned.call("advanceTrip",{tripId,nextState:"arrived",requestId:arriveId});
  const repeatedAdvance=await assigned.call("advanceTrip",{tripId,nextState:"arrived",requestId:arriveId});
  assert.equal(repeatedAdvance.data.repeated,true);
  await assigned.call("advanceTrip",{tripId,nextState:"started",requestId:id("start")});
  await customer.call("updateCustomerLocation",{tripId,location:point(30.05,31.24)});
  await assert.rejects(customer.call("advanceTrip",{tripId,nextState:"cancelled",requestId:id("late-cancel")}));
  await assigned.call("advanceTrip",{tripId,nextState:"finished",requestId:id("finish")});
  const finished=(await adminDb.collection("trips").doc(tripId).get()).data();
  assert.equal(finished.state,"finished");
  assert.equal(finished.fare.status,"agreed_offer");
  assert.equal(finished.fare.calculationMethod,"accepted_captain_offer");
  assert.equal(finished.fare.total,165,"trip completion must preserve the customer-selected captain offer");
  assert.equal((await adminDb.collection("tripLocations").doc(tripId).get()).exists,false);
  await assert.rejects(customer.call("updateCustomerLocation",{tripId,location:point(30.051,31.241)}));
  await assert.rejects(assigned.call("updateCaptainLocation",{tripId,location:point(30.052,31.242)}));
  assert.equal((await adminDb.collection("tripLocations").doc(tripId).get()).exists,false);

  const offerTrip=id("offer-trip");
  await customer.call("createTrip",{pickup,destination,requestId:offerTrip});
  await seedInbox(captainA,offerTrip);
  await seedInbox(captainB,offerTrip);
  await captainA.call("offerPrice",{tripId:offerTrip,price:150,requestId:id("offer-a")});
  await captainB.call("offerPrice",{tripId:offerTrip,price:175.5,requestId:id("offer-b")});
  const offerA=(await adminDb.collection("trips").doc(offerTrip).collection("offers").doc(captainA.uid).get()).data();
  assert.equal(offerA.price,150);assert.equal(offerA.status,"pending");
  await customer.call("respondToOffer",{tripId:offerTrip,captainId:captainA.uid,decision:"reject",requestId:id("reject-offer")});
  await customer.call("respondToOffer",{tripId:offerTrip,captainId:captainB.uid,decision:"accept",requestId:id("accept-offer")});
  const offerAssigned=(await adminDb.collection("trips").doc(offerTrip).get()).data();
  assert.equal(offerAssigned.state,"accepted");assert.equal(offerAssigned.captainId,captainB.uid);assert.equal(offerAssigned.agreedPrice,175.5);
  assert.equal((await adminDb.collection("trips").doc(offerTrip).collection("offers").doc(captainB.uid).get()).data().status,"accepted");
  assert.equal((await adminDb.collection("trips").doc(offerTrip).collection("offers").doc(captainA.uid).get()).data().status,"rejected");
  await captainB.call("advanceTrip",{tripId:offerTrip,nextState:"arrived",requestId:id("offer-arrived")});
  await captainB.call("advanceTrip",{tripId:offerTrip,nextState:"started",requestId:id("offer-started")});
  await captainB.call("advanceTrip",{tripId:offerTrip,nextState:"finished",requestId:id("offer-finished")});
  const offerFinished=(await adminDb.collection("trips").doc(offerTrip).get()).data();
  assert.equal(offerFinished.fare.status,"agreed_offer");
  assert.equal(offerFinished.fare.calculationMethod,"accepted_captain_offer");
  assert.equal(offerFinished.fare.total,175.5,"final fare must preserve the accepted captain offer");

  const cancelId=id("cancel-trip");
  await customer.call("createTrip",{pickup,destination,requestId:cancelId});
  await customer.call("advanceTrip",{tripId:cancelId,nextState:"cancelled",requestId:id("cancel")});
  assert.equal((await adminDb.collection("trips").doc(cancelId).get()).data().state,"cancelled");
  assert.equal((await adminDb.collection("tripLocations").doc(cancelId).get()).exists,false);
  await assert.rejects(customer.call("updateCustomerLocation",{tripId:cancelId,location:point(30.053,31.243)}));
  assert.equal((await adminDb.collection("tripLocations").doc(cancelId).get()).exists,false);

  const captainRequest=await makeActor("new-captain");
  const pending=await captainRequest.call("requestCaptainAccess",{displayName:"Pending Captain"});
  assert.equal(pending.data.verificationStatus,"pending");
  await assert.rejects(captainRequest.call("setCaptainAvailability",{availability:"online"}));
});


test("admin integration: approval, blocking, commission, wallet idempotency and trip overview", async () => {
  const admin = await makeActor("admin");
  await adminDb.collection("adminUsers").doc(admin.uid).set({
    email:admin.user.email, role:"admin", enabled:true
  });
  await admin.user.getIdToken(true);

  const ordinary = await makeActor("ordinary");
  await assert.rejects(ordinary.call("adminOverview"), e => e.code === "functions/permission-denied");

  const captain = await makeActor("pending-captain");
  const customer = await makeActor("customer-to-block");
  await adminDb.collection("captains").doc(captain.uid).set({
    displayName:"Pending Test Captain", role:"captain",
    verificationStatus:"pending", availability:"online"
  });
  await adminDb.collection("users").doc(customer.uid).set({
    displayName:"Test Customer", role:"customer"
  });

  const approval = await admin.call("adminSetCaptainStatus", {
    captainId:captain.uid, status:"verified"
  });
  assert.equal(approval.data.updated, true);
  let captainDoc = (await adminDb.collection("captains").doc(captain.uid).get()).data();
  assert.equal(captainDoc.verificationStatus, "verified");
  assert.equal(captainDoc.availability, "offline", "approval must not silently put a captain online");

  await admin.call("adminSetAccountBlocked", {
    accountId:captain.uid, accountType:"captain", blocked:true, reason:"integration test"
  });
  captainDoc = (await adminDb.collection("captains").doc(captain.uid).get()).data();
  assert.equal(captainDoc.blocked, true);
  assert.equal(captainDoc.availability, "offline");

  await admin.call("adminSetAccountBlocked", {
    accountId:customer.uid, accountType:"customer", blocked:true, reason:"integration test"
  });
  assert.equal((await adminDb.collection("users").doc(customer.uid).get()).data().blocked, true);

  const commission = await admin.call("adminSetCommission", {commissionPercent:12.5});
  assert.equal(commission.data.commissionPercent, 12.5);
  assert.equal((await adminDb.collection("adminSettings").doc("main").get()).data().commissionPercent, 12.5);

  const requestId = id("wallet-topup");
  const topupArgs = {
    captainId:captain.uid, amount:250.75,
    paymentReference:"TEST-PAYMENT-REF-001", requestId
  };
  await assert.rejects(admin.call("adminConfirmWalletTopUp", topupArgs),
    e => e.code === "functions/failed-precondition");
  assert.equal((await adminDb.collection("wallets").doc(captain.uid).get()).exists, false,
    "wallet funding must remain disabled without creating a balance");
  assert.equal((await adminDb.collection("walletLedger").doc(requestId).get()).exists, false,
    "wallet funding must not create a financial ledger entry");

  const tripId = id("admin-overview-trip");
  await adminDb.collection("trips").doc(tripId).set({
    customerId:customer.uid, captainId:captain.uid, state:"requested",
    requestedAt:new Date()
  });
  const overview = await admin.call("adminOverview");
  assert.equal(overview.data.commissionPercent, 12.5);
  assert.ok(overview.data.captains.some(x => x.id === captain.uid));
  assert.ok(overview.data.users.some(x => x.id === customer.uid));
  assert.ok(overview.data.trips.some(x => x.id === tripId));

  const audit = await adminDb.collection("adminAudit").get();
  assert.ok(audit.docs.some(x => x.data().action === "captain_status" && x.data().targetId === captain.uid));
  assert.ok(audit.docs.some(x => x.data().action === "account_block" && x.data().targetId === customer.uid));
  assert.ok(audit.docs.some(x => x.data().action === "commission_update"));
  assert.equal(audit.docs.some(x => x.data().action === "wallet_topup_confirmed"), false,
    "disabled wallet funding must not emit a successful top-up audit event");
});
