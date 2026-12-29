// The Auth Emulator's exported fake password hash contains the submitted text.
// Give it a separate local credential, never the password used by Firebase Auth.
export async function emulatorPassword(password: string, projectId: string, uid: string) {
  if (!projectId.startsWith('demo-') || !crypto.subtle) {
    throw new Error('Local password sign-in requires a secure localhost connection.');
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const local = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`iterday-local/${projectId}/${uid}`),
      hash: 'SHA-256',
      iterations: 600000,
    },
    key,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(local)));
}
