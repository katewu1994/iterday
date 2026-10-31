import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const mode = process.argv[2] ?? 'start';
if (!['start', 'test', 'e2e', 'e2e-built', 'smoke', 'performance'].includes(mode))
  throw new Error('Unknown emulator mode');
await mkdir('.firebase', { recursive: true });
const rules = await readFile('firestore.rules', 'utf8');
const marker = "function ownerUid() { return ''; } // ITERDAY_OWNER";
if (!rules.includes(marker))
  throw new Error('Canonical rules owner marker is missing. Refusing to start.');
await writeFile(
  '.firebase/firestore.emulator.rules',
  rules.replace(
    marker,
    "function ownerUid() { return 'demo-owner'; } // Local emulator identity only",
  ),
);
const base = JSON.parse(await readFile('firebase.json', 'utf8'));
await writeFile(
  '.firebase/firebase.emulator.json',
  JSON.stringify(
    {
      firestore: { rules: 'firestore.emulator.rules', indexes: '../firestore.indexes.json' },
      hosting: { ...base.hosting, public: '../dist' },
      emulators: {
        auth: { host: '127.0.0.1', port: 9099 },
        firestore: {
          host: '127.0.0.1',
          port: 8080,
          ...(mode === 'performance' ? { websocketPort: 9184 } : {}),
        },
        ...(mode === 'performance'
          ? { hub: { host: '127.0.0.1', port: 4484 }, logging: { host: '127.0.0.1', port: 4584 } }
          : {}),
        hosting: { host: '127.0.0.1', port: 5005 },
        ui: { enabled: mode === 'start', host: '127.0.0.1', port: 4000 },
        singleProjectMode: true,
      },
    },
    null,
    2,
  ),
);
const args = [
  mode === 'start' ? 'emulators:start' : 'emulators:exec',
  '--project',
  'demo-iterday',
  '--config',
  '.firebase/firebase.emulator.json',
  '--only',
  mode === 'smoke' ? 'auth,firestore,hosting' : 'auth,firestore',
];
if (mode === 'start') {
  try {
    await access('.firebase/data');
    args.push('--import', '.firebase/data');
  } catch {
    /* first start */
  }
  args.push('--export-on-exit', '.firebase/data');
} else
  args.push(
    mode === 'performance'
      ? 'npx --no-install playwright test --config=playwright.performance.config.ts'
      : mode === 'test'
        ? 'npm run test:integration'
        : mode.startsWith('e2e')
          ? 'npx --no-install playwright test'
          : 'node scripts/smoke.mjs',
  );
const child = spawn(resolve('node_modules/.bin/firebase'), args, {
  // Keep the CLI out of the wrapper's terminal signal group so Ctrl+C is forwarded once.
  detached: process.platform !== 'win32',
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: mode === 'start' ? 'false' : 'true',
    ITERDAY_E2E_BUILD: String(mode === 'e2e-built'),
    XDG_CONFIG_HOME: resolve('.firebase/cli-config'),
  },
});
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('exit', (code) => process.exit(code ?? 1));
child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});
