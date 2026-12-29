import type { AccessMode, AssignmentMode } from '@/domain/workspaces';

export type PlanningMode = 'full' | 'schedule' | 'read-only';
function rollout(env: Record<string, string | undefined>): {
  accessMode: AccessMode;
  planningMode: PlanningMode;
  assignmentMode: AssignmentMode;
} {
  // Existing deployments stay owner-only until access is explicitly enabled.
  const accessMode = env.VITE_ACCESS_MODE?.trim() || 'owner';
  const planningMode = env.VITE_PLANNING_MODE?.trim() || 'full';
  if (accessMode !== 'owner' && accessMode !== 'personal' && accessMode !== 'teams')
    throw new Error('Unknown VITE_ACCESS_MODE. Check deployment settings.');
  if (planningMode !== 'full' && planningMode !== 'schedule' && planningMode !== 'read-only')
    throw new Error('Unknown VITE_PLANNING_MODE. Check deployment settings.');
  const assignmentMode = env.VITE_ASSIGNMENT_MODE?.trim() || 'enabled';
  if (assignmentMode !== 'enabled' && assignmentMode !== 'read-only')
    throw new Error('Unknown VITE_ASSIGNMENT_MODE. Check deployment settings.');
  return { accessMode, planningMode, assignmentMode };
}
export const DEMO_PROJECT_ID = 'demo-iterday';
export const DEMO_OWNER_UID = 'demo-owner';
export const DEMO_TEST_UID = 'interday';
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
      accessMode: 'teams' as const,
      planningMode: 'full' as const,
      assignmentMode: 'enabled' as const,
      ownerUid: DEMO_OWNER_UID,
      testUid: DEMO_TEST_UID,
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
  const ownerUid = env.VITE_OWNER_UID?.trim() ?? '';
  const testUid = env.VITE_TEST_ACCOUNT_UID?.trim() ?? '';
  if (
    testUid &&
    (!ownerUid ||
      testUid === ownerUid ||
      testUid === DEMO_TEST_UID ||
      testUid.startsWith('demo-') ||
      !/^[A-Za-z0-9:_-]{1,128}$/.test(testUid))
  )
    throw new Error('Invalid VITE_TEST_ACCOUNT_UID. Check deployment settings.');
  return {
    emulator: false,
    ...rollout(env),
    ownerUid,
    testUid,
    redirect: env.VITE_AUTH_REDIRECT === 'true',
    firebase,
  };
}
