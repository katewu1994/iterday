import { DEMO_PROJECT_ID, DEMO_TEST_UID, EMULATORS } from '../../src/lib/config';
import { TEST_ACCOUNT, TEST_EMAIL } from '../../src/features/auth/test-credentials';
import { emulatorPassword } from '../../src/features/auth/emulator-password';

// The two browsers share one disposable Auth Emulator. Do not overwrite users
// or create a password account from the web app itself.
export async function passwordFixture() {
  const password = process.env.ITERDAY_PASSWORD_FIXTURE;
  if (!password || !DEMO_PROJECT_ID.startsWith('demo-'))
    throw new Error('Run this test with the disposable Auth Emulator.');
  const request = async (operation: 'lookup' | 'batchCreate', data: object) => {
    const response = await fetch(
      `http://127.0.0.1:${EMULATORS.auth}/identitytoolkit.googleapis.com/v1/projects/${DEMO_PROJECT_ID}/accounts:${operation}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify(data),
      },
    );
    const result = await response.json();
    const errors = result.error ?? result.errors;
    if (!response.ok || (Array.isArray(errors) ? errors.length > 0 : !!errors))
      throw new Error('Could not prepare the Auth Emulator test account.');
    return result;
  };
  const { users } = await request('lookup', { localId: [DEMO_TEST_UID] });
  if (!users?.length) {
    const rawPassword = await emulatorPassword(password, DEMO_PROJECT_ID, DEMO_TEST_UID);
    await request('batchCreate', {
      allowOverwrite: false,
      sanityCheck: true,
      users: [{ localId: DEMO_TEST_UID, email: TEST_EMAIL, rawPassword }],
    });
  } else if (users[0].email !== TEST_EMAIL) throw new Error('Unexpected test account.');
  return { account: TEST_ACCOUNT, password };
}
