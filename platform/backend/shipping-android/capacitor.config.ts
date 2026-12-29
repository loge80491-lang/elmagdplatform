import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.elmagdeg.shipping',
  appName: 'المجد للشحن',
  webDir: 'www',
  server: {
    // Load the shipping app from the site root, with no route suffix.
    url: 'https://elmagdeg.com/',
    cleartext: false,
    allowNavigation: ['elmagdeg.com']
  },
  android: {
    allowMixedContent: false,
    captureInput: true
  }
};

export default config;
