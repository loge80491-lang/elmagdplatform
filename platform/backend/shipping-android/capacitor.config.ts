import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.elmagdeg.shipping',
  appName: 'المجد للشحن',
  webDir: 'www',
  server: {
    // Load the dedicated shipping PWA route, not the WordPress site root.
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
