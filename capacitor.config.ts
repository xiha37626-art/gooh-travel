import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.gooh.travel',
  appName: '旅行行程规划',
  webDir: 'www',
  backgroundColor: '#ffffff',
  server: {
    androidScheme: 'https'
  }
};

export default config;
