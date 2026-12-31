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

test("callable integration: registration, atomic acceptance, GPS, lifecycle, fare and cancellation", async () => {
  const customer = await makeActor("customer");
  const captainA = await makeActor("captain");
  const captainB = await makeActor("captain");
  await adminDb.collection("users").doc(customer.uid).set({displayName:"Test Customer",role:"customer"});
  await adminDb.collection("captains").doc(captainA.uid).set({displayName:"Captain A",role:"captain",verificationStatus:"verified",availability:"online"});
  await adminDb.collection("captains").doc(captainB.uid).set({displayName:"Captain B",role:"captain",verificationStatus:"verified",availability:"online"});
  await captainA.call("updateCaptainPresence",{location:point(30.045,31.236)});
  await captainB.call("updateCaptainPresence",{location:point(30.046,31.237)});
  await customer.call("saveContactPhone",{phone:"201000000001"});
  await captainA.call("saveContactPhone",{phone:"201000000002"});
  await captainB.call("saveContactPhone",{phone:"201000000003"});

  const tripId=id("trip");
  const pickup=point(30.0444,31.2357), destination=point(30.0626,31.2497);
  await assert.rejects(customer.call("createTrip",{pickup:point(91,31),destination,requestId:id("bad-coordinate")}));
  await assert.rejects(captainA.call("createTrip",{pickup,destination,requestId:id("captain-trip")}));
  const created=await customer.call("createTrip",{pickup,destination,requestId:tripId});
  assert.equal(created.data.tripId,tripId);
  assert.equal(created.data.dispatchCount,2,"only the two fresh nearby test captains should be invited");
  assert.equal((await adminDb.collection("trips").doc(tripId).collection("invitedCaptains").get()).size,2);
  const initialLocations=(await adminDb.collection("tripLocations").doc(tripId).get()).data();
  assert.equal(initialLocations.customerId,customer.uid);
  assert.equal(initialLocations.captainId,null,"new trip location record must be initialized atomically with trip creation");
  const repeated=await customer.call("createTrip",{pickup,destination,requestId:tripId});
  assert.equal(repeated.data.tripId,tripId);
  await assert.rejects(customer.call("createTrip",{pickup,destination:point(30.1,31.3),requestId:tripId}));
  await assert.rejects(customer.call("requestCaptainAccess",{displayName:"Role escalation"}));

  const acceptAId=id("accept-a"), acceptBId=id("accept-b");
  const acceptResults=await Promise.allSettled([
    captainA.call("acceptTrip",{tripId,requestId:acceptAId}),
    captainB.call("acceptTrip",{tripId,requestId:acceptBId})
  ]);
  assert.equal(acceptResults.filter(x=>x.status==="fulfilled").length,1,"exactly one captain must win atomic acceptance");
  const assigned=acceptResults[0].status==="fulfilled"?captainA:captainB;
  const other=assigned===captainA?captainB:captainA;
  assert.equal((await adminDb.collection("trips").doc(tripId).get()).data().state,"accepted");
  const acceptedLocations=(await adminDb.collection("tripLocations").doc(tripId).get()).data();
  assert.equal(acceptedLocations.customerId,customer.uid);
  assert.equal(acceptedLocations.captainId,assigned.uid,"captain assignment must be committed with trip acceptance");
  await assigned.call("acceptTrip",{tripId,requestId:assigned===captainA?acceptAId:acceptBId});
  const customerContacts=await customer.call("getTripContacts",{tripId});
  assert.equal(customerContacts.data.captain.phone,assigned===captainA?"201000000002":"201000000003");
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
  await adminDb.collection("adminSettings").doc("main").set({
    tariffEnabled:true,tariffVersion:"TEST-1",baseFare:10,perKm:4,perMinute:0.5,minimumFare:15
  },{merge:true});
  await customer.call("updateCustomerLocation",{tripId,location:point(30.05,31.24)});
  await assert.rejects(customer.call("advanceTrip",{tripId,nextState:"cancelled",requestId:id("late-cancel")}));
  await assigned.call("advanceTrip",{tripId,nextState:"finished",requestId:id("finish")});
  const finished=(await adminDb.collection("trips").doc(tripId).get()).data();
  assert.equal(finished.state,"finished");
  assert.equal(finished.fare.tariffVersion,"TEST-1");
  assert.equal(finished.fare.status,"estimated");
  assert.equal(finished.fare.calculationMethod,"straight_line_distance");
  assert.ok(finished.fare.total>=15);
  assert.equal((await adminDb.collection("tripLocations").doc(tripId).get()).exists,false);
  await assert.rejects(customer.call("updateCustomerLocation",{tripId,location:point(30.051,31.241)}));
  await assert.rejects(assigned.call("updateCaptainLocation",{tripId,location:point(30.052,31.242)}));
  assert.equal((await adminDb.collection("tripLocations").doc(tripId).get()).exists,false);

  const offerTrip=id("offer-trip");
  await customer.call("createTrip",{pickup,destination,requestId:offerTrip});
  await captainA.call("offerPrice",{tripId:offerTrip,price:150,requestId:id("offer-a")});
  await captainB.call("offerPrice",{tripId:offerTrip,price:175.5,requestId:id("offer-b")});
  const offerA=(await adminDb.collection("trips").doc(offerTrip).collection("offers").doc(captainA.uid).get()).data();
  assert.equal(offerA.price,150);assert.equal(offerA.status,"pending");
  await adminDb.collection("captains").doc(captainA.uid).update({blocked:true});
  await assert.rejects(customer.call("respondToOffer",{tripId:offerTrip,captainId:captainA.uid,decision:"accept",requestId:id("blocked-offer-accept")}),
    e => e.code === "functions/failed-precondition");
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


test("callable dispatch invites only the nearest 20 of 25+ eligible captains within 15km", async () => {
  const customer=await makeActor("dispatch-customer");
  await adminDb.collection("users").doc(customer.uid).set({displayName:"Dispatch Customer",role:"customer"});
  const pickup=point(30.0444,31.2357), destination=point(30.06,31.25);
  // Keep this fixture independent from captains registered in earlier integration tests.
  const priorPresence=await adminDb.collection("captainPresence").get();
  await Promise.all(priorPresence.docs.map(snapshot=>snapshot.ref.delete()));
  const captainIds=[];
  for(let i=0;i<25;i++){
    const captainId="dispatch-near-"+i+"-"+serial;
    captainIds.push(captainId);
    const location=point(30.0444+i*0.001,31.2357);
    await adminDb.collection("captains").doc(captainId).set({
      role:"captain",verificationStatus:"verified",availability:"online",blocked:false
    });
    await adminDb.collection("captainPresence").doc(captainId).set({
      captainId,role:"captain",verificationStatus:"verified",availability:"online",blocked:false,
      lastLocation:location,lastLocationAt:new Date()
    });
  }
  const farId="dispatch-far-"+serial;
  await adminDb.collection("captains").doc(farId).set({role:"captain",verificationStatus:"verified",availability:"online",blocked:false});
  await adminDb.collection("captainPresence").doc(farId).set({
    captainId:farId,role:"captain",verificationStatus:"verified",availability:"online",blocked:false,
    lastLocation:point(30.35,31.2357),lastLocationAt:new Date()
  });
  const tripId=id("dispatch-limit");
  const created=await customer.call("createTrip",{pickup,destination,requestId:tripId});
  assert.equal(created.data.dispatchCount,20);
  const invites=await adminDb.collection("trips").doc(tripId).collection("invitedCaptains").get();
  assert.equal(invites.size,20);
  const invitedIds=invites.docs.map(d=>d.id);
  assert.deepEqual([...invitedIds].sort(),captainIds.slice(0,20).sort());
  assert.ok(!invitedIds.includes(farId));
  const distances=invites.docs.map(d=>d.data().distanceKm);
  assert.ok(distances.every(d=>d<=15));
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
  await assert.rejects(captain.call("setCaptainAvailability", {availability:"online"}),
    e => e.code === "functions/permission-denied");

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
