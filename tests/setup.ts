import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Unit tests must not initialize cloud clients from a developer's .env.local.
for (const key of [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_OWNER_UID',
  'VITE_TEST_ACCOUNT_UID',
  'VITE_AUTH_REDIRECT',
]) {
  vi.stubEnv(key, '');
}

afterEach(cleanup);
