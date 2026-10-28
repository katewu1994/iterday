import { describe, expect, it } from 'vitest';
import { DEMO_OWNER_UID, DEMO_PROJECT_ID, runtimeConfig } from '../../src/lib/config';
describe('environment isolation', () => {
  it('uses only the demo project in explicit emulator mode', () => {
    const c = runtimeConfig({ VITE_FIREBASE_PROJECT_ID: 'real-project' }, 'emulator');
    expect(c.firebase.projectId).toBe(DEMO_PROJECT_ID);
    expect(c.ownerUid).toBe(DEMO_OWNER_UID);
  });
  it('fails closed for missing production config', () => {
    expect(() => runtimeConfig({}, 'production')).toThrow('not configured');
  });
  it('keeps missing owner denied while allowing initial Google authentication', () => {
    const c = runtimeConfig(
      {
        VITE_FIREBASE_API_KEY: 'public',
        VITE_FIREBASE_PROJECT_ID: 'configured-project',
        VITE_FIREBASE_AUTH_DOMAIN: 'configured-project.firebaseapp.com',
        VITE_FIREBASE_APP_ID: 'public',
      },
      'production',
    );
    expect(c.ownerUid).toBe('');
    expect(c.emulator).toBe(false);
  });
});
