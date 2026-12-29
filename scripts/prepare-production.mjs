import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Firebase CLI resolves project paths from the directory containing its config.
export const PRODUCTION_CONFIG_FILE = 'firebase.production.local.json';

export function productionPlan(env, rules, base) {
  const required = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
    'VITE_OWNER_UID',
  ];
  for (const key of required)
    if (!env[key]?.trim())
      throw new Error(
        `Missing ${key}. Set it in .env.local using your actual Firebase Console values.`,
      );
  const projectId = env.VITE_FIREBASE_PROJECT_ID.trim();
  const owner = env.VITE_OWNER_UID.trim();
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || projectId.startsWith('demo-'))
    throw new Error('A real, explicitly selected Firebase project ID is required.');
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(owner) || owner.startsWith('demo-'))
    throw new Error('Use the actual Google account Firebase UID, not a demo identity or email.');
  const testUid = env.VITE_TEST_ACCOUNT_UID?.trim() || '';
  if (
    testUid &&
    (testUid === owner ||
      testUid === 'interday' ||
      testUid.startsWith('demo-') ||
      !/^[A-Za-z0-9:_-]{1,128}$/.test(testUid))
  )
    throw new Error('VITE_TEST_ACCOUNT_UID must be a separate, pre-provisioned Firebase UID.');
  if (
    !/^[a-zA-Z0-9.-]+$/.test(env.VITE_FIREBASE_AUTH_DOMAIN) ||
    env.VITE_FIREBASE_AUTH_DOMAIN.includes('localhost')
  )
    throw new Error(
      'authDomain must be the actual Firebase Hosting/auth domain without a protocol or path.',
    );
  const mode = env.VITE_ACCESS_MODE?.trim() || 'owner';
  const planning = env.VITE_PLANNING_MODE?.trim() || 'full';
  if (!['owner', 'personal', 'teams'].includes(mode)) throw new Error('Invalid VITE_ACCESS_MODE');
  if (!['full', 'schedule', 'read-only'].includes(planning))
    throw new Error('Invalid VITE_PLANNING_MODE');
  const assignment = env.VITE_ASSIGNMENT_MODE?.trim() || 'enabled';
  if (!['enabled', 'read-only'].includes(assignment))
    throw new Error('Invalid VITE_ASSIGNMENT_MODE');
  const assignMarker = "function assignmentMode() { return 'enabled'; } // ITERDAY_ASSIGNMENT";
  const accessMarker = "function accessMode() { return 'owner'; } // ITERDAY_ACCESS";
  const planMarker = "function planningMode() { return 'full'; } // ITERDAY_PLANNING";
  if (
    rules.split(accessMarker).length !== 2 ||
    rules.split(planMarker).length !== 2 ||
    rules.split(assignMarker).length !== 2
  )
    throw new Error('Canonical rollout marker is missing or duplicated.');
  const marker = "function ownerUid() { return ''; } // ITERDAY_OWNER";
  const testMarker = "function testUid() { return ''; } // ITERDAY_TEST_ACCOUNT";
  if (rules.split(marker).length !== 2 || rules.split(testMarker).length !== 2)
    throw new Error('Canonical deny-by-default account marker is missing or duplicated.');
  return {
    projectId,
    rules: rules
      .replace(testMarker, `function testUid() { return ${JSON.stringify(testUid)}; }`)
      .replace(assignMarker, `function assignmentMode() { return '${assignment}'; }`)
      .replace(accessMarker, `function accessMode() { return '${mode}'; }`)
      .replace(planMarker, `function planningMode() { return '${planning}'; }`)
      .replace(
        marker,
        `function ownerUid() { return ${JSON.stringify(owner)}; } // Explicit production owner`,
      ),
    config: {
      firestore: {
        rules: '.firebase/firestore.production.rules',
        indexes: 'firestore.indexes.json',
      },
      hosting: { ...base.hosting, public: 'dist' },
    },
  };
}
export async function prepareProduction({ cwd = process.cwd(), env } = {}) {
  if (env === undefined) {
    const source = await readFile(resolve(cwd, '.env.local'), 'utf8').catch((error) => {
      if (error.code === 'ENOENT')
        throw new Error(
          'Create .env.local from .env.example and fill in your actual Firebase Console values first. See README.md.',
        );
      throw error;
    });
    env = parseEnv(source);
  }
  const plan = productionPlan(
    env,
    await readFile(resolve(cwd, 'firestore.rules'), 'utf8'),
    JSON.parse(await readFile(resolve(cwd, 'firebase.json'), 'utf8')),
  );
  await mkdir(resolve(cwd, '.firebase'), { recursive: true });
  await writeFile(resolve(cwd, '.firebase/firestore.production.rules'), plan.rules, {
    mode: 0o600,
  });
  await writeFile(
    resolve(cwd, PRODUCTION_CONFIG_FILE),
    JSON.stringify(plan.config, null, 2) + '\n',
    { mode: 0o600 },
  );
  return plan;
}
async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--ci')) throw new Error('Usage: firebase:prepare [--ci]');
  // CI must use only its injected configuration, never a local environment file.
  const plan = await prepareProduction({ env: args.includes('--ci') ? process.env : undefined });
  console.log(`Prepared local files for ${plan.projectId}. No cloud changes were made.`);
  console.log(
    'Review .firebase/firestore.production.rules, run npm run build, then follow the authorized deployment steps in README.md.',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
