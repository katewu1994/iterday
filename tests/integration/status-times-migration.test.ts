import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  deleteField,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { expect, it } from 'vitest';
import { Repository } from '@/data/repository';
import { migrateTaskStatusTimes } from '@/data/status-times-migration';
import { queryMetrics } from '@/data/query-client';
import type { Task } from '@/domain/types';
import { read } from './helpers';

it('resumes an interrupted upgrade, migrates archived ancestry and rejects fabricated timestamps or other edits', async () => {
  const configure = (rules: string) =>
    rules.replace(
      "function ownerUid() { return ''; } // ITERDAY_OWNER",
      "function ownerUid() { return 'demo-owner'; }",
    );
  const emulator = new URL(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`);
  const config = {
    projectId: 'demo-iterday-migration',
    firestore: { host: emulator.hostname, port: Number(emulator.port) },
  };
  const old = await initializeTestEnvironment({
    ...config,
    firestore: {
      ...config.firestore,
      rules: configure(await readFile('tests/fixtures/legacy-firestore.rules', 'utf8')),
    },
  });
  let modern: Awaited<ReturnType<typeof initializeTestEnvironment>> | undefined;
  try {
    await old.clearFirestore();
    const db = old
      .authenticatedContext('demo-owner', {
        firebase: { sign_in_provider: 'google.com', identities: {} },
      })
      .firestore() as unknown as Firestore;
    const repo = new Repository(db, 'demo-owner');
    const epic = await repo.createEpic({ title: 'Archived project' }, 1024);
    const story = await repo.createStory({
      title: 'Historical Story',
      epicId: epic,
      status: 'active',
    });
    for (const id of ['a', 'b']) {
      const batch = writeBatch(db);
      batch.update(repo.ref('epics', epic), { updatedAt: serverTimestamp() });
      batch.update(repo.ref('stories', story), { updatedAt: serverTimestamp() });
      batch.set(repo.ref('tasks', id), {
        id,
        title: `Old ${id}`,
        storyId: story,
        priority: 'medium',
        status: 'todo',
        sortOrder: 1024,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(repo.ref('activity_logs', `created-${id}`), {
        id: `created-${id}`,
        type: 'task_created',
        entityId: id,
        storyId: story,
        epicId: epic,
        titleSnapshot: `Old ${id}`,
        occurredAt: serverTimestamp(),
      });
      await batch.commit();
    }
    const archive = writeBatch(db);
    archive.update(repo.ref('epics', epic), { status: 'archived', updatedAt: serverTimestamp() });
    await archive.commit();
    const before = await read<Task>(db, 'tasks', 'a');
    modern = await initializeTestEnvironment({
      ...config,
      firestore: {
        ...config.firestore,
        rules: configure(await readFile('firestore.rules', 'utf8')),
      },
    });
    const values = {
      statusTimesVersion: 1,
      archivedAt: null,
      statusChangedAt: { todo: before.createdAt, doing: null, done: null },
      legacyStatusSources: {},
    };
    await expect(
      updateDoc(repo.ref('tasks', 'a'), { ...values, title: 'Tampered' }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      updateDoc(repo.ref('tasks', 'a'), {
        ...values,
        statusChangedAt: { ...values.statusChangedAt, doing: serverTimestamp() },
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      updateDoc(repo.ref('tasks', 'a'), { ...values, legacyStatusSources: { todo: 'created-b' } }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const controller = new AbortController();
    await expect(
      migrateTaskStatusTimes(
        repo,
        ({ completed }) => {
          if (completed === 1) controller.abort();
        },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect((await read<Task>(db, 'tasks', 'a')).statusTimesVersion).toBe(1);
    expect((await read<Task>(db, 'tasks', 'b')).statusTimesVersion).toBeUndefined();
    await Promise.all([migrateTaskStatusTimes(repo), migrateTaskStatusTimes(repo)]);
    const after = await read<Task>(db, 'tasks', 'a');
    expect(after).toEqual({ ...before, ...values });
    expect((await read<Task>(db, 'tasks', 'b')).statusTimesVersion).toBe(1);
    await expect(
      updateDoc(repo.ref('tasks', 'a'), {
        statusTimesVersion: deleteField(),
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    queryMetrics.reset();
    await migrateTaskStatusTimes(repo);
    expect(queryMetrics.queries).toBe(0);
  } finally {
    await modern?.cleanup();
    await old.cleanup();
  }
});
