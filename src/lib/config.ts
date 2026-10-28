export const DEMO_PROJECT_ID = 'demo-iterday';
export const DEMO_OWNER_UID = 'demo-owner';
export const EMULATORS = { auth: 9099, firestore: 8080 };
export function isLoopbackHost(hostname: string | undefined) {
  const host = hostname?.toLowerCase().replace(/\.$/, '');
  const ipv4 = host?.split('.') ?? [];
  const ipv4Loopback =
    ipv4.length === 4 &&
    ipv4[0] === '127' &&
    ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  return (
    !!host &&
    (['localhost', '::1', '[::1]', '0.0.0.0'].includes(host) ||
      ipv4Loopback ||
      host.endsWith('.localhost'))
  );
}
export function runtimeConfig(
  env: Record<string, string | undefined>,
  mode: string,
  hostname?: string,
) {
  // Loopback previews also stay local even when their assets were built for production.
  if (
    mode === 'emulator' ||
    mode === 'development' ||
    (mode === 'production' && isLoopbackHost(hostname))
  ) {
    if (hostname && !isLoopbackHost(hostname))
      throw new Error(
        'Local emulator mode can only run on localhost. Use a production build for Hosting.',
      );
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
  }
  if (mode !== 'production')
    throw new Error(
      'Firebase is not configured for this mode. Use npm run dev for local development or npm run build for Hosting.',
    );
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
