import {ANDROID_CLOUD_PROJECT_NUMBER, ATTEST_MODE, BANK_API_URL} from '@env';
import {Platform} from 'react-native';

const mode = ATTEST_MODE || 'mock';
if (mode !== 'mock' && mode !== 'real') {
  throw new Error('ATTEST_MODE must be "mock" or "real"');
}

const bankApiFromEnv =
  typeof BANK_API_URL === 'string' && BANK_API_URL.trim().length > 0
    ? BANK_API_URL.trim()
    : undefined;

const mockDefaultApiUrl =
  Platform.OS === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001';

let apiUrl: string;
if (bankApiFromEnv) {
  apiUrl = bankApiFromEnv;
} else if (mode === 'mock') {
  apiUrl = mockDefaultApiUrl;
} else {
  throw new Error(
    'BANK_API_URL is missing. Set http://<your-LAN-IP>:3001 in examples/bank-host/.env and restart Metro with --reset-cache.',
  );
}

export const appConfig = {
  apiUrl,
  mode: mode as 'mock' | 'real',
  androidCloudProjectNumber: ANDROID_CLOUD_PROJECT_NUMBER || '0',
};
