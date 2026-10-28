import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  initializeAuth: vi.fn(),
  getFirestore: vi.fn(),
  connectAuthEmulator: vi.fn(),
  connectFirestoreEmulator: vi.fn(),
}));
vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp }));
vi.mock('firebase/auth', () => ({
  initializeAuth: sdk.initializeAuth,
  connectAuthEmulator: sdk.connectAuthEmulator,
  indexedDBLocalPersistence: 'indexed',
  browserLocalPersistence: 'local',
  browserSessionPersistence: 'session',
  browserPopupRedirectResolver: 'popup',
}));
vi.mock('firebase/firestore', () => ({
  getFirestore: sdk.getFirestore,
  connectFirestoreEmulator: sdk.connectFirestoreEmulator,
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('MODE', 'production');
  for (const [key, value] of Object.entries({
    VITE_FIREBASE_API_KEY: 'test-public-config',
    VITE_FIREBASE_PROJECT_ID: 'configured-project',
    VITE_FIREBASE_AUTH_DOMAIN: 'configured-project.firebaseapp.com',
    VITE_FIREBASE_APP_ID: 'test-app',
    VITE_OWNER_UID: 'test-owner',
  }))
    vi.stubEnv(key, value);
  vi.stubGlobal('window', { location: { hostname: 'localhost' } });
  sdk.initializeApp.mockReturnValue({ name: 'test-app' });
  sdk.initializeAuth.mockReturnValue({ name: 'test-auth' });
  sdk.getFirestore.mockReturnValue({ name: 'test-db' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Firebase connection isolation', () => {
  it('uses a separate local app and connects both emulators before any subscriptions can start', async () => {
    const { firebaseRuntime } = await import('@/lib/firebase');
    expect(firebaseRuntime.client?.config.emulator).toBe(true);
    expect(sdk.initializeApp).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'demo-iterday' }),
      'iterday-local',
    );
    expect(sdk.connectAuthEmulator).toHaveBeenCalledWith(
      { name: 'test-auth' },
      'http://127.0.0.1:9099',
      { disableWarnings: true },
    );
    expect(sdk.connectFirestoreEmulator).toHaveBeenCalledWith(
      { name: 'test-db' },
      '127.0.0.1',
      8080,
    );
    expect(sdk.connectAuthEmulator.mock.invocationCallOrder[0]).toBeLessThan(
      sdk.getFirestore.mock.invocationCallOrder[0],
    );
  });
  it('preserves the production app session and never connects it to emulators on a public host', async () => {
    vi.stubGlobal('window', { location: { hostname: 'app.example.test' } });
    const { firebaseRuntime } = await import('@/lib/firebase');
    expect(firebaseRuntime.client?.config.emulator).toBe(false);
    expect(sdk.initializeApp).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'configured-project' }),
      undefined,
    );
    expect(sdk.connectAuthEmulator).not.toHaveBeenCalled();
    expect(sdk.connectFirestoreEmulator).not.toHaveBeenCalled();
  });
  it('fails closed without constructing a cloud client if emulator initialization fails', async () => {
    sdk.connectFirestoreEmulator.mockImplementation(() => {
      throw new Error('Emulator unavailable');
    });
    const { firebaseRuntime } = await import('@/lib/firebase');
    expect(firebaseRuntime).toEqual({ client: null, error: 'Emulator unavailable' });
    expect(sdk.initializeApp).toHaveBeenCalledOnce();
    expect(sdk.initializeApp.mock.calls[0][0].projectId).toBe('demo-iterday');
  });
  it('reports unavailable emulators without falling back to a cloud connection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Connection refused')));
    const { firebaseRuntime, checkEmulators } = await import('@/lib/firebase');
    await expect(checkEmulators()).rejects.toThrow('No connection to production was made');
    expect(firebaseRuntime.client?.config.emulator).toBe(true);
    expect(sdk.initializeApp).toHaveBeenCalledOnce();
  });
});
