import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const rules = "function ownerUid() { return ''; } // ITERDAY_OWNER";
describe('deployment preparation fails closed', () => {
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
