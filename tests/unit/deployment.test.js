import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emulatorRules } from '../../scripts/emulator-rules.mjs';
import {
  productionPlan,
  prepareProduction,
  PRODUCTION_CONFIG_FILE,
} from '../../scripts/prepare-production.mjs';

const { Config } = createRequire(import.meta.url)('firebase-tools/lib/config');
// In-memory fixtures only; these are never written as application configuration.
const env = {
  VITE_FIREBASE_API_KEY: 'test-public-config',
  VITE_FIREBASE_AUTH_DOMAIN: 'test-target.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'test-target',
  VITE_FIREBASE_APP_ID: 'test-app',
  VITE_OWNER_UID: 'testOwnerUid',
};
const rules = `function ownerUid() { return ''; } // ITERDAY_OWNER
function testUid() { return ''; } // ITERDAY_TEST_ACCOUNT
function accessMode() { return 'owner'; } // ITERDAY_ACCESS
function assignmentMode() { return 'enabled'; } // ITERDAY_ASSIGNMENT
function planningMode() { return 'full'; } // ITERDAY_PLANNING`;
describe('deployment preparation fails closed', () => {
  it('requires a distinct explicit UID to enable a single production password account', async () => {
    const canonical = await readFile('firestore.rules', 'utf8');
    const production = productionPlan({ ...env, VITE_ACCESS_MODE: 'teams' }, canonical, {});
    expect(production.rules).toContain("sign_in_provider == 'google.com'");
    expect(production.rules).toContain('function testUid() { return ""; }');
    expect(production.rules).toContain("testUid() != '' && testUid() != ownerUid()");
    expect(production.rules).not.toContain('demo-iterday');
    const enabled = productionPlan({ ...env, VITE_TEST_ACCOUNT_UID: 'separateUid' }, canonical, {});
    expect(enabled.rules).toContain('function testUid() { return "separateUid"; }');
    expect(enabled.rules).toContain("sign_in_provider == 'password'");
    expect(enabled.rules).toContain('request.auth.uid == testUid()');
    expect(enabled.rules).toContain("accessMode() { return 'owner'");
    for (const uid of [
      env.VITE_OWNER_UID,
      'interday',
      'demo-alex',
      'a/b',
      'a'.repeat(129),
      "x'; return true;",
    ]) {
      expect(() => productionPlan({ ...env, VITE_TEST_ACCOUNT_UID: uid }, canonical, {})).toThrow(
        'VITE_TEST_ACCOUNT_UID',
      );
    }
    const local = emulatorRules(canonical);
    expect(local).toContain("sign_in_provider == 'password'");
    expect(local).toContain("function testUid() { return 'interday'; }");
    expect(local).toContain("== 'interday@login.iterday.test'");
    expect(local.split('function isOwner()')).toHaveLength(2);
    expect(() => emulatorRules(production.rules)).toThrow('marker');
    expect(() => emulatorRules(canonical + canonical)).toThrow('marker');
  });
  it.each(['VITE_OWNER_UID', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_API_KEY'])(
    'rejects missing %s',
    (key) => {
      expect(() => productionPlan({ ...env, [key]: '' }, rules, {})).toThrow('Missing');
    },
  );
  it('rejects demo targets and owner injection', () => {
    expect(() =>
      productionPlan({ ...env, VITE_FIREBASE_PROJECT_ID: 'demo-iterday' }, rules, {}),
    ).toThrow('real');
    expect(() => productionPlan({ ...env, VITE_OWNER_UID: 'demo-owner' }, rules, {})).toThrow(
      'actual',
    );
    expect(() => productionPlan({ ...env, VITE_OWNER_UID: "x'; return true;" }, rules, {})).toThrow(
      'actual',
    );
  });
  it('requires one marker and preserves the canonical source', () => {
    expect(() => productionPlan(env, rules + rules, {})).toThrow('marker');
    const result = productionPlan(env, rules, {
      hosting: { rewrites: [{ source: '**', destination: '/index.html' }] },
    });
    expect(result.rules).toContain('return "testOwnerUid"');
    expect(result.config.firestore.rules).toBe('.firebase/firestore.production.rules');
    expect(result.config.hosting.rewrites).toHaveLength(1);
    expect(rules).toContain("return ''");
  });
  it('defaults to owner access, prepares matching rollout modes and rejects unknown modes', () => {
    expect(productionPlan(env, rules, {}).rules).toContain("accessMode() { return 'owner'");
    const result = productionPlan(
      {
        ...env,
        VITE_ACCESS_MODE: 'teams',
        VITE_PLANNING_MODE: 'read-only',
        VITE_ASSIGNMENT_MODE: 'read-only',
      },
      rules,
      {},
    );
    expect(result.rules).toContain("accessMode() { return 'teams'");
    expect(result.rules).toContain("planningMode() { return 'read-only'");
    expect(result.rules).toContain("assignmentMode() { return 'read-only'");
    for (const name of ['VITE_ACCESS_MODE', 'VITE_PLANNING_MODE', 'VITE_ASSIGNMENT_MODE'])
      expect(() => productionPlan({ ...env, [name]: 'unrecognized' }, rules, {})).toThrow(
        'Invalid',
      );
  });
  it('loads generated paths through Firebase CLI without escaping the project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'iterday-config-test-'));
    try {
      const plan = productionPlan(env, rules, { hosting: { public: 'dist' } });
      await mkdir(join(root, '.firebase'));
      await mkdir(join(root, 'dist'));
      await writeFile(join(root, '.firebase/firestore.production.rules'), plan.rules);
      await writeFile(join(root, 'firestore.indexes.json'), '{"indexes":[]}');
      await writeFile(join(root, 'dist/index.html'), '<!doctype html>');
      await writeFile(join(root, PRODUCTION_CONFIG_FILE), JSON.stringify(plan.config));
      const config = Config.load({ cwd: root, configPath: PRODUCTION_CONFIG_FILE });
      expect(config.readProjectFile(config.get('firestore.rules'))).toBe(plan.rules);
      expect(config.readProjectFile(config.get('firestore.indexes'))).toBe('{"indexes":[]}');
      expect(config.readProjectFile(join(config.get('hosting.public'), 'index.html'))).toBe(
        '<!doctype html>',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('uses injected CI values without reading a local environment file or changing canonical rules', async () => {
    const root = await mkdtemp(join(tmpdir(), 'iterday-ci-config-test-'));
    try {
      await writeFile(join(root, 'firestore.rules'), rules);
      await writeFile(join(root, 'firebase.json'), '{"hosting":{"public":"dist"}}');
      await writeFile(join(root, '.env.local'), 'VITE_OWNER_UID=wrong-local-owner');
      const result = await prepareProduction({ cwd: root, env });
      expect(result.projectId).toBe('test-target');
      expect(await readFile(join(root, '.firebase/firestore.production.rules'), 'utf8')).toContain(
        'return "testOwnerUid"',
      );
      expect(await readFile(join(root, 'firestore.rules'), 'utf8')).toBe(rules);
      expect(await readFile(join(root, '.env.local'), 'utf8')).toBe(
        'VITE_OWNER_UID=wrong-local-owner',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('rejects incomplete CI configuration even when a complete local file exists', async () => {
    const root = await mkdtemp(join(tmpdir(), 'iterday-ci-missing-test-'));
    try {
      await writeFile(join(root, 'firestore.rules'), rules);
      await writeFile(join(root, 'firebase.json'), '{"hosting":{"public":"dist"}}');
      await writeFile(
        join(root, '.env.local'),
        Object.entries(env)
          .map(([key, value]) => `${key}=${value}`)
          .join('\n'),
      );
      await expect(prepareProduction({ cwd: root, env: {} })).rejects.toThrow('Missing');
      await expect(readFile(join(root, PRODUCTION_CONFIG_FILE))).rejects.toMatchObject({
        code: 'ENOENT',
      });
      // The normal local preparation path remains supported.
      expect((await prepareProduction({ cwd: root })).projectId).toBe('test-target');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
