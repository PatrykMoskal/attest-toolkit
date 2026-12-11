import {ANDROID_CLOUD_PROJECT_NUMBER, ATTEST_MODE, BANK_API_URL} from '@env';
import {Platform} from 'react-native';

const mode = ATTEST_MODE || 'mock';
if (mode !== 'mock' && mode !== 'real') {
  throw new Error('ATTEST_MODE must be "mock" or "real"');
}

export const appConfig = {
  apiUrl:
    BANK_API_URL ||
    (Platform.OS === 'android'
      ? 'http://10.0.2.2:3001'
      : 'http://localhost:3001'),
  mode: mode as 'mock' | 'real',
  androidCloudProjectNumber: ANDROID_CLOUD_PROJECT_NUMBER || '0',
};
