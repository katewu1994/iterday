import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signOut } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  terminate,
} from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { signInToEmulator } from '@/features/auth/emulator';
describe('Auth Emulator → Firestore Rules', () => {
  it('authenticates a simulated Google provider as the explicit UID, gates access and signs out', async () => {
    const app = initializeApp(
      {
        projectId: 'demo-iterday',
        apiKey: 'demo-api-key',
        authDomain: 'demo-iterday.firebaseapp.com',
      },
      'auth-integration',
    );
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    try {
      const result = await signInToEmulator(auth);
      expect(result.user.uid).toBe('demo-owner');
      expect(result.user.providerData[0].providerId).toBe('google.com');
      const ref = doc(db, 'users/demo-owner/epics/auth-check');
      await setDoc(ref, {
        id: 'auth-check',
        title: 'Auth verification',
        status: 'active',
        sortOrder: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      expect((await getDocFromServer(ref)).exists()).toBe(true);
      await signOut(auth);
      expect(auth.currentUser).toBeNull();
      await expect(getDocFromServer(ref)).rejects.toMatchObject({ code: 'permission-denied' });
      await signInToEmulator(auth, 'wrong-user');
      await expect(getDocFromServer(ref)).rejects.toMatchObject({ code: 'permission-denied' });
    } finally {
      await signOut(auth);
      await terminate(db);
      await deleteApp(app);
    }
  });
});
