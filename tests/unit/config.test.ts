import { describe, expect, it } from 'vitest';
import {
  DEMO_OWNER_UID,
  DEMO_PROJECT_ID,
  isLoopbackHost,
  runtimeConfig,
} from '../../src/lib/config';
import { allowedSession, TEST_EMAIL } from '../../src/features/auth/test-credentials';
// Synthetic values are used only in memory; no cloud SDK client is created.
const cloud = {
  VITE_FIREBASE_API_KEY: 'test-public-config',
  VITE_FIREBASE_PROJECT_ID: 'configured-project',
  VITE_FIREBASE_AUTH_DOMAIN: 'configured-project.firebaseapp.com',
  VITE_FIREBASE_APP_ID: 'test-app',
  VITE_OWNER_UID: 'test-owner',
  VITE_AUTH_REDIRECT: 'true',
};
describe('environment isolation', () => {
  it('does not accept restored sessions from a linked or misconfigured provider', () => {
    const normal = runtimeConfig(cloud, 'production');
    const setup = { ...cloud, VITE_TEST_ACCOUNT_UID: 'dedicated' };
    const test = runtimeConfig(setup, 'production');
    expect(normal.testUid).toBe('');
    expect(allowedSession(normal, 'dedicated', 'password', TEST_EMAIL)).toBe(false);
    expect(allowedSession(test, 'dedicated', 'password', TEST_EMAIL)).toBe(true);
    expect(allowedSession(test, test.ownerUid, 'google.com', 'owner@example.test')).toBe(true);
    expect(allowedSession(test, test.ownerUid, 'password', TEST_EMAIL)).toBe(false);
    expect(allowedSession(test, 'other', 'password', TEST_EMAIL)).toBe(false);
    expect(allowedSession(test, 'dedicated', 'password', 'other@example.test')).toBe(false);
    for (const provider of ['google.com', 'anonymous', 'custom', null]) {
      expect(allowedSession(test, 'dedicated', provider, TEST_EMAIL)).toBe(false);
    }
    for (const uid of [test.ownerUid, 'demo-owner', 'interday', 'a/b', 'a'.repeat(129)]) {
      expect(() => runtimeConfig({ ...setup, VITE_TEST_ACCOUNT_UID: uid }, 'production')).toThrow(
        'VITE_TEST_ACCOUNT_UID',
      );
    }
    expect(() => runtimeConfig({ ...setup, VITE_OWNER_UID: '' }, 'production')).toThrow(
      'VITE_TEST_ACCOUNT_UID',
    );
    expect(runtimeConfig(setup, 'production', 'localhost').testUid).toBe('interday');
  });
  it('uses only the demo project in explicit emulator mode', () => {
    const c = runtimeConfig({ VITE_FIREBASE_PROJECT_ID: 'real-project' }, 'emulator');
    expect(c.firebase.projectId).toBe(DEMO_PROJECT_ID);
    expect(c.ownerUid).toBe(DEMO_OWNER_UID);
  });
  it('only enables approved accounts and team features after an explicit production opt-in', () => {
    const app = 'app.example.test';
    expect(runtimeConfig(cloud, 'production', app)).toMatchObject({
      emulator: false,
      accessMode: 'owner',
      planningMode: 'full',
      assignmentMode: 'enabled',
    });
    const settings = {
      ...cloud,
      VITE_ACCESS_MODE: 'teams',
      VITE_PLANNING_MODE: 'schedule',
      VITE_ASSIGNMENT_MODE: 'read-only',
    };
    expect(runtimeConfig(settings, 'production', app)).toMatchObject({
      accessMode: 'teams',
      planningMode: 'schedule',
      assignmentMode: 'read-only',
    });
    expect(runtimeConfig(settings, 'production', 'localhost')).toMatchObject({
      emulator: true,
      accessMode: 'teams',
      planningMode: 'full',
      assignmentMode: 'enabled',
    });
    for (const key of ['VITE_ACCESS_MODE', 'VITE_PLANNING_MODE', 'VITE_ASSIGNMENT_MODE'])
      expect(() => runtimeConfig({ ...cloud, [key]: 'unknown' }, 'production', app)).toThrow(key);
  });
  it('fails closed for missing production config', () => {
    expect(() => runtimeConfig({}, 'production')).toThrow('not configured');
  });
  it('uses only local configuration in default development, even with complete cloud settings', () => {
    const c = runtimeConfig(cloud, 'development', 'localhost');
    expect(c).toMatchObject({
      emulator: true,
      redirect: false,
      ownerUid: DEMO_OWNER_UID,
      firebase: { projectId: DEMO_PROJECT_ID, apiKey: 'demo-api-key' },
    });
  });
  it.each([
    'localhost',
    '127.0.0.1',
    '127.0.0.2',
    '127.42.0.7',
    '127.255.255.254',
    '[::1]',
    '::1',
    'localhost.',
    '0.0.0.0',
    'preview.localhost',
  ])('keeps production-build previews on %s isolated from the cloud', (hostname) => {
    expect(isLoopbackHost(hostname)).toBe(true);
    expect(runtimeConfig(cloud, 'production', hostname).firebase.projectId).toBe(DEMO_PROJECT_ID);
    expect(runtimeConfig({}, 'production', hostname).emulator).toBe(true);
  });
  it('uses cloud settings only for a production build on a non-loopback host', () => {
    expect(runtimeConfig(cloud, 'production', 'app.example.test')).toMatchObject({
      emulator: false,
      ownerUid: 'test-owner',
      firebase: { projectId: cloud.VITE_FIREBASE_PROJECT_ID },
    });
    expect(isLoopbackHost('localhost.example.test')).toBe(false);
    expect(isLoopbackHost(undefined)).toBe(false);
  });
  it.each(['127.0.0.1.example.test', '127.0.0.256', '128.0.0.1', '192.168.1.10'])(
    'does not treat %s as a loopback host',
    (hostname) => expect(isLoopbackHost(hostname)).toBe(false),
  );
  it.each(['development', 'emulator'])('rejects a %s build served from a public host', (mode) => {
    expect(() => runtimeConfig(cloud, mode, 'app.example.test')).toThrow('only run on localhost');
  });
  it.each(['test', 'staging', 'unknown'])('fails closed for unconfigured %s mode', (mode) => {
    expect(() => runtimeConfig(cloud, mode, 'localhost')).toThrow('not configured');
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
