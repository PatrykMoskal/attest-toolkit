import {ANDROID_CLOUD_PROJECT_NUMBER, ATTEST_MODE, BANK_API_URL} from '@env';
import {Platform} from 'react-native';
import {resolveApiUrl} from './apiUrl';

const mode = ATTEST_MODE || 'mock';
if (mode !== 'mock' && mode !== 'real') {
  throw new Error('ATTEST_MODE must be "mock" or "real"');
}

const apiUrl = resolveApiUrl(mode, BANK_API_URL, Platform.OS);

export const appConfig = {
  apiUrl,
  mode: mode as 'mock' | 'real',
  androidCloudProjectNumber: ANDROID_CLOUD_PROJECT_NUMBER || '0',
};
