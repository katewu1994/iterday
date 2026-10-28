import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { EMULATORS, runtimeConfig } from './config';

function initialize() {
  try {
    const config = runtimeConfig(import.meta.env, import.meta.env.MODE, window.location.hostname);
    const app = initializeApp(config.firebase, config.emulator ? 'iterday-local' : undefined);
    const auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      ...(config.redirect ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
    });
    if (config.emulator)
      connectAuthEmulator(auth, `http://127.0.0.1:${EMULATORS.auth}`, { disableWarnings: true });
    const db = getFirestore(app);
    if (config.emulator) connectFirestoreEmulator(db, '127.0.0.1', EMULATORS.firestore);
    return { client: { app, auth, db, config }, error: null };
  } catch (error) {
    return {
      client: null,
      error: error instanceof Error ? error.message : 'Firebase initialization failed.',
    };
  }
}
export const firebaseRuntime = initialize();

export async function checkEmulators() {
  await Promise.all(
    Object.values(EMULATORS).map(async (port) => {
      try {
        await fetch(`http://127.0.0.1:${port}/`, {
          mode: 'no-cors',
          signal: AbortSignal.timeout(4000),
        });
      } catch {
        throw new Error(
          'Local emulators are unavailable. Run npm run emulators, then try again. No connection to production was made.',
        );
      }
    }),
  );
}
