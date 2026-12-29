// Template only. Populate from a newly provisioned, dedicated رحلات المجد
// Firebase staging project. Never copy credentials/configuration from Shipping
// (elmaged-staging-30153) or live rides production (elmagd-dddd4).
// This file intentionally cannot initialize Firebase until provisioned.
export const firebaseConfig = {
  apiKey: "REPLACE_WITH_RIDES_STAGING_WEB_API_KEY",
  authDomain: "REPLACE_WITH_RIDES_STAGING_PROJECT_ID.firebaseapp.com",
  projectId: "REPLACE_WITH_RIDES_STAGING_PROJECT_ID",
  storageBucket: "REPLACE_WITH_RIDES_STAGING_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "REPLACE_WITH_RIDES_STAGING_MESSAGING_SENDER_ID",
  appId: "REPLACE_WITH_RIDES_STAGING_WEB_APP_ID"
};
