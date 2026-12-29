import { signInWithEmailAndPassword, type Auth, type User } from 'firebase/auth';
import { DEMO_PROJECT_ID, EMULATORS, type runtimeConfig } from '@/lib/config';
import { emulatorPassword } from './emulator-password';

type Config = ReturnType<typeof runtimeConfig>;
export type TestLogin = { account: string; password: string };
export const TEST_ACCOUNT = 'interday';
export const TEST_EMAIL = TEST_ACCOUNT + '@login.iterday.test';
export const invalidLogin = 'Incorrect test account or password.';

// Linked providers describe the account, not the current authentication method.
// Check the same claims as Rules on sign-in, restoration and token refresh.
export function allowedSession(
  config: Config,
  uid: User['uid'],
  provider: string | null,
  email: unknown,
) {
  if (provider === 'google.com') return uid !== config.testUid;
  return (
    !!config.ownerUid &&
    !!config.testUid &&
    uid !== config.ownerUid &&
    uid === config.testUid &&
    provider === 'password' &&
    email === TEST_EMAIL
  );
}

export async function signInWithTestPassword(auth: Auth, input: TestLogin, config: Config) {
  const local = auth.emulatorConfig;
  const correctTarget = config.emulator
    ? config.firebase.projectId === DEMO_PROJECT_ID &&
      local?.host === '127.0.0.1' &&
      local.port === EMULATORS.auth &&
      local.protocol === 'http'
    : !local && !config.firebase.projectId.startsWith('demo-');
  if (
    !correctTarget ||
    auth.app.options.projectId !== config.firebase.projectId ||
    !config.testUid ||
    !config.ownerUid ||
    config.testUid === config.ownerUid ||
    input.account.trim() !== TEST_ACCOUNT ||
    !input.password
  )
    throw new Error(invalidLogin);
  const password = config.emulator
    ? await emulatorPassword(input.password, config.firebase.projectId, config.testUid)
    : input.password;
  try {
    return await signInWithEmailAndPassword(auth, TEST_EMAIL, password);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
    if (code === 'auth/network-request-failed') throw new Error('Sign-in failed. Please retry.');
    if (code === 'auth/too-many-requests') throw new Error('Too many attempts. Try again later.');
    throw new Error(invalidLogin);
  }
}
