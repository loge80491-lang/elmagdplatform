// Run locally with GOOGLE_APPLICATION_CREDENTIALS pointing to a privately stored service-account JSON.
// Never commit the credential file. This grants the custom admin claim to exactly one existing Firebase Auth email.
const admin = require("firebase-admin");
const email = String(process.env.ELMAGD_ADMIN_EMAIL || "").trim().toLowerCase();
if (!email) throw new Error("Set EL​​MAGD_ADMIN_EMAIL to the administrator's exact Firebase Auth email.");
admin.initializeApp({credential:admin.credential.applicationDefault(),projectId:"elmagd-dddd4"});
(async()=>{
 const user=await admin.auth().getUserByEmail(email);
 await admin.auth().setCustomUserClaims(user.uid,{...(user.customClaims||{}),admin:true});
 console.log("Admin claim enabled for UID:",user.uid,". Sign out and sign in again to refresh the token.");
})().catch(e=>{console.error(e);process.exitCode=1;});