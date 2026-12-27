const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, getDocs } = require("firebase/firestore");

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
    await setDoc(doc(db,"trips","owned"),{customerId:"customer-1",captainId:"captain-1",state:"started",requestedAt:new Date()});
    await setDoc(doc(db,"trips","open"),{customerId:"customer-2",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"trips","private"),{customerId:"customer-3",captainId:null,state:"requested",requestedAt:new Date()});
    await setDoc(doc(db,"tripLocations","owned"),{customerId:"customer-1",captainId:"captain-1",customer:{lat:30,lng:31}});
    await setDoc(doc(db,"tripLocations","private"),{customerId:"customer-3",captainId:null,customer:{lat:30,lng:31}});
    await setDoc(doc(db,"captains","captain-verified"),{verificationStatus:"verified",availability:"online"});
    await setDoc(doc(db,"captains","captain-pending"),{verificationStatus:"pending",availability:"offline"});
  });
  const customer=env.authenticatedContext("customer-1").firestore();
  const stranger=env.authenticatedContext("stranger").firestore();
  const assignedCaptain=env.authenticatedContext("captain-1").firestore();
  const verified=env.authenticatedContext("captain-verified").firestore();
  const pending=env.authenticatedContext("captain-pending").firestore();
  await assertSucceeds(setDoc(doc(customer,"users","customer-1"),{displayName:"Test Customer",role:"customer",createdAt:new Date()}));
  await assertFails(setDoc(doc(customer,"users","someone-else"),{displayName:"Imposter",role:"customer",createdAt:new Date()}));
  await assertFails(setDoc(doc(customer,"captains","customer-1"),{displayName:"Self approved",verificationStatus:"verified"}));
  await assertFails(updateDoc(doc(customer,"users","customer-1"),{role:"captain"}));
  await assertSucceeds(getDoc(doc(customer,"trips","owned")));
  await assertFails(getDoc(doc(stranger,"trips","owned")));
  await assertFails(updateDoc(doc(customer,"trips","owned"),{state:"finished"}));
  await assertFails(setDoc(doc(customer,"trips","forged"),{customerId:"customer-1",state:"requested"}));
  await assertSucceeds(getDoc(doc(customer,"tripLocations","owned")));
  await assertSucceeds(getDoc(doc(assignedCaptain,"tripLocations","owned")));
  await assertFails(getDoc(doc(stranger,"tripLocations","owned")));
  await assertFails(setDoc(doc(customer,"tripLocations","owned"),{customerId:"customer-1",captain:{lat:0,lng:0}}));
  await assertSucceeds(getDoc(doc(verified,"trips","open")));
  await assertFails(getDoc(doc(pending,"trips","open")));
  const openQuery=query(collection(verified,"trips"),where("state","==","requested"),orderBy("requestedAt","asc"));
  const results=await assertSucceeds(getDocs(openQuery));
  assert.equal(results.size,2);
});
test.after(async()=>{if(env)await env.cleanup();});

