const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, getDocs } = require("firebase/firestore");
const { ref, get, set } = require("firebase/database");

let env;
test("Firestore rules enforce participant privacy and server-only trip writes", async t => {
  env = await initializeTestEnvironment({
    projectId: "demo-elmagd-rides",
    firestore: { rules: fs.readFileSync(path.join(__dirname,"../../firestore.rules"),"utf8") },
    database: { rules: fs.readFileSync(path.join(__dirname,"../../database.rules.json"),"utf8") }
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.firestore();
    await setDoc(doc(db,"trips","owned"),{customerId:"customer-1",captainId:"captain-1",state:"started",requestedAt:new Date()});
    await setDoc(doc(db,"trips","open"),{customerId:"customer-2",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"trips","private"),{customerId:"customer-3",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"captains","captain-verified"),{verificationStatus:"verified",availability:"online"});
    await setDoc(doc(db,"captains","captain-pending"),{verificationStatus:"pending",availability:"offline"});
  });
  const customer=env.authenticatedContext("customer-1").firestore();
  const stranger=env.authenticatedContext("stranger").firestore();
  const verified=env.authenticatedContext("captain-verified").firestore();
  const pending=env.authenticatedContext("captain-pending").firestore();
  await assertSucceeds(getDoc(doc(customer,"trips","owned")));
  await assertFails(getDoc(doc(stranger,"trips","owned")));
  await assertFails(updateDoc(doc(customer,"trips","owned"),{state:"finished"}));
  await assertFails(setDoc(doc(customer,"trips","forged"),{customerId:"customer-1",state:"requested"}));
  await assertSucceeds(getDoc(doc(verified,"trips","open")));
  await assertFails(getDoc(doc(pending,"trips","open")));
  const openQuery=query(collection(verified,"trips"),where("state","==","requested"),orderBy("requestedAt","asc"));
  const results=await assertSucceeds(getDocs(openQuery));
  assert.equal(results.size,2);
  await env.cleanup();
  env=null;
});
test.after(async()=>{if(env)await env.cleanup();});

test("Realtime Database shares trip GPS only with the two trip participants and blocks client writes", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.database();
    await set(ref(db,"tripLocations/gps-trip"),{
      customerId:"customer-gps",captainId:"captain-gps",
      captain:{lat:30.1,lng:31.2},customer:{lat:30.2,lng:31.3}
    });
  });
  const customerDb=env.authenticatedContext("customer-gps").database();
  const captainDb=env.authenticatedContext("captain-gps").database();
  const outsiderDb=env.authenticatedContext("not-a-member").database();
  await assertSucceeds(get(ref(customerDb,"tripLocations/gps-trip")));
  await assertSucceeds(get(ref(captainDb,"tripLocations/gps-trip")));
  await assertFails(get(ref(outsiderDb,"tripLocations/gps-trip")));
  await assertFails(set(ref(customerDb,"tripLocations/gps-trip/customer"),{lat:0,lng:0}));
});
