import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.neonflip.game',
  appName: 'Neon Flip',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
