import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { serverTimestamp, setDoc, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';
import { expect, it } from 'vitest';
import { Repository } from '@/data/repository';
import { readLegacyTaskTimes } from '@/data/legacy-task-times';
import { migrateTaskStatusTimes } from '@/data/status-times-migration';
import { queryMetrics } from '@/data/query-client';
import { moveTask } from '@/data/task-mutations';
import { needsLegacyStatusTimes, resolveTaskStatusTimes } from '@/domain/task-status-times';
import type { Task, TaskStatusTimes } from '@/domain/types';
import { list, read } from './helpers';

it('reads real legacy logs without rewriting them, then preserves old Done time when reopening', async () => {
  const marker = "function ownerUid() { return ''; } // ITERDAY_OWNER";
  const configure = (rules: string) =>
    rules.replace(marker, "function ownerUid() { return 'demo-owner'; }");
  const emulator = new URL(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`);
  const config = {
    projectId: 'demo-iterday-legacy-status',
    firestore: { host: emulator.hostname, port: Number(emulator.port) },
  };
  const legacy = await initializeTestEnvironment({
    ...config,
    firestore: {
      ...config.firestore,
      rules: configure(await readFile('tests/fixtures/legacy-firestore.rules', 'utf8')),
    },
  });
  let modern: Awaited<ReturnType<typeof initializeTestEnvironment>> | undefined;
  try {
    await legacy.clearFirestore();
    const db = legacy
      .authenticatedContext('demo-owner', {
        firebase: { sign_in_provider: 'google.com', identities: {} },
      })
      .firestore() as unknown as Firestore;
    const repo = new Repository(db, 'demo-owner');
    const epicId = await repo.createEpic({ title: 'Old Epic' }, 1024);
    const storyId = await repo.createStory({ title: 'Old Story', epicId, status: 'active' });
    const ref = repo.ref('tasks', 'legacy-task');
    const create = writeBatch(db);
    create.update(repo.ref('epics', epicId), { updatedAt: serverTimestamp() });
    create.update(repo.ref('stories', storyId), { updatedAt: serverTimestamp() });
    create.set(ref, {
      id: ref.id,
      title: 'Old task',
      storyId,
      priority: 'medium',
      status: 'todo',
      sortOrder: 1024,
      completedAt: null,
      archivedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    create.set(repo.ref('activity_logs', 'create'), {
      id: 'create',
      type: 'task_created',
      entityId: ref.id,
      storyId,
      epicId,
      titleSnapshot: 'Old task',
      occurredAt: serverTimestamp(),
    });
    await create.commit();
    let task = await read<Task>(db, 'tasks', ref.id);
    const expected: TaskStatusTimes = { todo: task.createdAt };
    for (const [index, status] of (['doing', 'done', 'doing', 'todo', 'done'] as const).entries()) {
      const batch = writeBatch(db);
      batch.update(ref, {
        status,
        completedAt: status === 'done' ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
      batch.set(repo.ref('activity_logs', `move-${index}`), {
        id: `move-${index}`,
        type: 'task_status_changed',
        entityId: ref.id,
        storyId,
        epicId,
        titleSnapshot: task.title,
        fromStatus: task.status,
        toStatus: status,
        occurredAt: serverTimestamp(),
      });
      await batch.commit();
      task = await read<Task>(db, 'tasks', ref.id);
      expected[status] = task.updatedAt;
    }
    // A normal title edit must not become the latest status time.
    await updateDoc(ref, { title: 'Edited legacy task', updatedAt: serverTimestamp() });
    task = await read<Task>(db, 'tasks', ref.id);
    modern = await initializeTestEnvironment({
      ...config,
      firestore: {
        ...config.firestore,
        rules: configure(await readFile('firestore.rules', 'utf8')),
      },
    });
    expect(needsLegacyStatusTimes(task)).toBe(true);
    const legacyTimes = await readLegacyTaskTimes(repo);
    expect(resolveTaskStatusTimes(task, legacyTimes.get(task.id))).toEqual(expected);
    expect((await read<Task>(db, 'tasks', task.id)).statusChangedAt).toBeUndefined();
    const oldLogs = await list(db, 'activity_logs');
    const beforeMigration = task;
    await migrateTaskStatusTimes(repo);
    task = await read<Task>(db, 'tasks', task.id);
    expect(task.statusChangedAt).toEqual(expected);
    expect(task.statusTimesVersion).toBe(1);
    expect(task.updatedAt).toEqual(beforeMigration.updatedAt);
    expect(task.completedAt).toEqual(beforeMigration.completedAt);
    expect(task.sortOrder).toBe(beforeMigration.sortOrder);
    queryMetrics.reset();
    await migrateTaskStatusTimes(repo);
    expect(queryMetrics.queries).toBe(0);
    expect(queryMetrics.documents).toBe(0);
    expect(queryMetrics.aggregates).toBe(2);
    await repo.editTask(task, { ...task, title: 'Edited on new version' });
    task = await read<Task>(db, 'tasks', task.id);
    await moveTask(repo, task, 'doing', []);
    const reopened = await read<Task>(db, 'tasks', task.id);
    expect(reopened.completedAt).toBeNull();
    expect(reopened.statusChangedAt?.done).toEqual(expected.done);
    expect(reopened.statusChangedAt?.doing).toEqual(reopened.updatedAt);
    expect(resolveTaskStatusTimes(reopened, legacyTimes.get(task.id)).todo).toEqual(expected.todo);
    expect(await list(db, 'activity_logs')).toEqual(oldLogs);
    await expect(setDoc(repo.ref('activity_logs', 'new'), { id: 'new' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      updateDoc(ref, { 'statusChangedAt.todo': serverTimestamp(), updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  } finally {
    await modern?.cleanup();
    await legacy.cleanup();
  }
});
