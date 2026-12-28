import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.elmagdeg.shipping',
  appName: 'المجد للشحن',
  webDir: 'www',
  server: {
    // Same-origin remote shipping portal avoids weakening API CORS policy.
    // The route must be deployed before this APK is used operationally.
    url: 'https://elmagdeg.com/shipping-app/',
    cleartext: false,
    allowNavigation: ['elmagdeg.com']
  },
  android: {
    allowMixedContent: false,
    captureInput: true
  }
};

export default config;
