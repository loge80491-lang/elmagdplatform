const test = require("node:test");
const assert = require("node:assert/strict");
const { rankNearbyCaptains } = require("../lib/dispatch.js");
const now=Date.now();
const captain=(id,lat,lng,age=0)=>({id,availability:"online",verificationStatus:"verified",lastLocation:{lat,lng},lastLocationAt:{toMillis:()=>now-age}});
test("keeps only verified online captains with fresh GPS inside 15 km",()=>{
 const ranked=rankNearbyCaptains({lat:30,lng:31},[
  captain("near",30.01,31),captain("far",30.3,31),{...captain("offline",30,31),availability:"offline"},
  {...captain("stale",30,31),lastLocationAt:{toMillis:()=>now-180000}}
 ],now);
 assert.deepEqual(ranked.map(x=>x.id),["near"]);
});
test("sorts nearest first and hard caps invitations at 20",()=>{
 const candidates=Array.from({length:35},(_,i)=>captain("c"+i,30+(i+1)*0.001,31));
 const ranked=rankNearbyCaptains({lat:30,lng:31},candidates,now,15,20);
 assert.equal(ranked.length,20);
 assert.equal(ranked[0].id,"c0");
});
test("excludes candidates outside radius",()=>{
 assert.equal(rankNearbyCaptains({lat:30,lng:31},[captain("far",30.3,31)],now).length,0);
});
