import { GoogleAuthProvider, signInWithCredential, type Auth } from 'firebase/auth';
import { DEMO_OWNER_UID, DEMO_PROJECT_ID, EMULATORS } from '@/lib/config';

function requireEmulator(auth: Auth) {
  const local = auth.emulatorConfig;
  if (
    auth.app.options.projectId !== DEMO_PROJECT_ID ||
    local?.host !== '127.0.0.1' ||
    local.port !== EMULATORS.auth ||
    local.protocol !== 'http'
  )
    throw new Error('Demo sign-in requires the loopback Auth Emulator.');
}

// The emulator's Google sub is a provider ID, not a Firebase UID. Import the
// explicit local identity first, then authenticate through the real Web SDK.
export async function signInToEmulator(auth: Auth, uid = DEMO_OWNER_UID) {
  requireEmulator(auth);
  const base = `http://127.0.0.1:${EMULATORS.auth}/identitytoolkit.googleapis.com/v1/projects/${DEMO_PROJECT_ID}`;
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
  const lookup = await fetch(`${base}/accounts:lookup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ localId: [uid] }),
    signal: AbortSignal.timeout(5000),
  });
  if (!lookup.ok) throw new Error('Cannot reach the local Auth Emulator.');
  const existing = (await lookup.json()) as { users?: unknown[] };
  const email = `${uid}@iterday.test`;
  const displayName = uid === DEMO_OWNER_UID ? 'Local owner' : uid;
  const sub = `${uid}-google`;
  if (!existing.users?.length) {
    const response = await fetch(`${base}/accounts:batchCreate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        users: [
          {
            localId: uid,
            email,
            emailVerified: true,
            displayName,
            providerUserInfo: [{ providerId: 'google.com', rawId: sub, email }],
          },
        ],
      }),
      signal: AbortSignal.timeout(5000),
    });
    const result = (await response.json()) as { error?: unknown; errors?: unknown[] };
    const errors = result.error ?? result.errors;
    if (!response.ok || (Array.isArray(errors) ? errors.length > 0 : !!errors))
      throw new Error(
        `Local test identity preparation failed (${response.status}): ${JSON.stringify(errors)}. Restart the Auth Emulator and retry.`,
      );
  }
  const credential = GoogleAuthProvider.credential(
    JSON.stringify({ sub, email, email_verified: true, name: displayName }),
  );
  return signInWithCredential(auth, credential);
}
