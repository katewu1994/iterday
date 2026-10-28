export const DEMO_PROJECT_ID = 'demo-iterday';
export const DEMO_OWNER_UID = 'demo-owner';
export const EMULATORS = { auth: 9099, firestore: 8080 };
export function runtimeConfig(env: Record<string, string | undefined>, mode: string) {
  if (mode === 'emulator')
    return {
      emulator: true,
      ownerUid: DEMO_OWNER_UID,
      redirect: false,
      firebase: {
        apiKey: 'demo-api-key',
        projectId: DEMO_PROJECT_ID,
        authDomain: `${DEMO_PROJECT_ID}.firebaseapp.com`,
        appId: 'demo-app-id',
      },
    };
  const firebase = {
    apiKey: env.VITE_FIREBASE_API_KEY ?? '',
    projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
    appId: env.VITE_FIREBASE_APP_ID ?? '',
  };
  if (Object.values(firebase).some((v) => !v.trim()) || firebase.projectId.startsWith('demo-'))
    throw new Error(
      'Firebase is not configured. Follow the setup steps in README.md, or start the local emulator workspace.',
    );
  return {
    emulator: false,
    ownerUid: env.VITE_OWNER_UID?.trim() ?? '',
    redirect: env.VITE_AUTH_REDIRECT === 'true',
    firebase,
  };
}
