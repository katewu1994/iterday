import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { serverTimestamp, updateDoc, type Firestore } from 'firebase/firestore';
import { ConflictError, Repository, type TaskInput } from '@/data/repository';
import { moveTask, saveTask } from '@/data/task-mutations';
import type { Task } from '@/domain/types';
import { archiveEpicWithOpenWork, hierarchy, list, read } from './helpers';

let env: RulesTestEnvironment;
let repo: Repository;
beforeAll(async () => {
  const canonical = await readFile('firestore.rules', 'utf8');
  const marker = "function ownerUid() { return ''; } // ITERDAY_OWNER";
  if (!canonical.includes(marker)) throw new Error('Missing canonical owner marker');
  const emulator = new URL(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`);
  env = await initializeTestEnvironment({
    projectId: 'demo-iterday-task-edit',
    firestore: {
      host: emulator.hostname,
      port: Number(emulator.port),
      rules: canonical.replace(marker, "function ownerUid() { return 'demo-owner'; }"),
    },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  repo = new Repository(
    env
      .authenticatedContext('demo-owner', {
        firebase: { sign_in_provider: 'google.com', identities: {} },
      })
      .firestore() as unknown as Firestore,
    'demo-owner',
  );
});
afterAll(async () => env?.cleanup());
describe('editing task fields and status atomically', () => {
  it('saves all fields and a new parent with completion, preserving earlier status times', async () => {
    const { task } = await hierarchy(repo);
    const destination = await hierarchy(repo);
    await moveTask(repo, destination.task, 'done', []);
    const neighbor = await read<Task>(repo.db, 'tasks', destination.task.id);
    const input: TaskInput = {
      title: '  Updated task  ',
      description: '  Notes  ',
      storyId: destination.story.id,
      priority: 'high',
      dueDate: '2028-02-29',
    };
    await saveTask(repo, task, input, 'done', [neighbor]);
    const saved = await read<Task>(repo.db, 'tasks', task.id);
    expect(saved).toMatchObject({
      title: 'Updated task',
      description: 'Notes',
      storyId: destination.story.id,
      priority: 'high',
      dueDate: '2028-02-29',
      status: 'done',
    });
    expect(saved.sortOrder).toBeGreaterThan(neighbor.sortOrder);
    expect(saved.completedAt?.isEqual(saved.updatedAt)).toBe(true);
    expect(saved.statusChangedAt?.done?.isEqual(saved.completedAt!)).toBe(true);
    expect(saved.statusChangedAt?.todo?.isEqual(task.createdAt)).toBe(true);
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
  });

  it('preserves completion time and rank when status is unchanged, and clears time when reopened', async () => {
    const { task } = await hierarchy(repo);
    await saveTask(repo, task, task, 'done', []);
    const done = await read<Task>(repo.db, 'tasks', task.id);
    await saveTask(repo, done, { ...done, title: 'Still done' }, 'done', []);
    const edited = await read<Task>(repo.db, 'tasks', task.id);
    expect(edited.completedAt?.isEqual(done.completedAt!)).toBe(true);
    expect(edited.sortOrder).toBe(done.sortOrder);
    expect(edited.statusChangedAt).toEqual(done.statusChangedAt);
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
    await saveTask(repo, edited, { ...edited, title: 'Try again' }, 'doing', []);
    expect(await read<Task>(repo.db, 'tasks', task.id)).toMatchObject({
      title: 'Try again',
      status: 'doing',
      completedAt: null,
    });
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
  });

  it('deduplicates the same save and refuses a changed payload using the committed operation', async () => {
    const { task } = await hierarchy(repo);
    const op = repo.newId();
    const input = { ...task, title: 'Saved once' };
    await saveTask(repo, task, input, 'done', [], op);
    const done = await read<Task>(repo.db, 'tasks', task.id);
    await saveTask(repo, task, input, 'done', [], op);
    expect((await read<Task>(repo.db, 'tasks', task.id)).updatedAt.isEqual(done.updatedAt)).toBe(
      true,
    );
    await expect(
      saveTask(repo, task, { ...input, title: 'Changed retry' }, 'done', [], op),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
  });

  it('rejects stale fields and stale target neighbors without partially applying the form', async () => {
    const { task } = await hierarchy(repo);
    await repo.editTask(task, { ...task, title: 'Newer title' });
    await expect(
      saveTask(repo, task, { ...task, title: 'Old form' }, 'done', []),
    ).rejects.toBeInstanceOf(ConflictError);
    const current = await read<Task>(repo.db, 'tasks', task.id);
    const destination = await hierarchy(repo);
    await moveTask(repo, destination.task, 'done', []);
    const neighbor = await read<Task>(repo.db, 'tasks', destination.task.id);
    await updateDoc(repo.ref('tasks', neighbor.id), {
      sortOrder: 4096,
      updatedAt: serverTimestamp(),
    });
    await expect(
      saveTask(repo, current, { ...current, title: 'Stale neighbor' }, 'done', [neighbor]),
    ).rejects.toThrow('changed');
    expect(await read<Task>(repo.db, 'tasks', task.id)).toMatchObject({
      title: 'Newer title',
      status: 'todo',
    });
    expect((await read<Task>(repo.db, 'tasks', task.id)).statusChangedAt).toEqual(
      task.statusChangedAt,
    );
  });

  it.each(['original', 'destination'])(
    'rejects an archived %s ancestor before editing or moving',
    async (side) => {
      const original = await hierarchy(repo);
      const destination = await hierarchy(repo);
      await archiveEpicWithOpenWork(repo, (side === 'original' ? original : destination).epic.id);
      await expect(
        saveTask(
          repo,
          original.task,
          {
            ...original.task,
            title: 'Must not save',
            storyId: destination.story.id,
          },
          'done',
          [],
        ),
      ).rejects.toThrow('Restore the Epic');
      expect(await read<Task>(repo.db, 'tasks', original.task.id)).toMatchObject({
        title: original.task.title,
        storyId: original.story.id,
        status: 'todo',
        completedAt: null,
      });
      expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
    },
  );

  it('a Rules rejection commits neither the edited fields nor the status time', async () => {
    const { task } = await hierarchy(repo);
    await expect(
      saveTask(
        repo,
        task,
        {
          ...task,
          title: 'Rejected',
          priority: 'invalid' as Task['priority'],
        },
        'done',
        [],
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await read<Task>(repo.db, 'tasks', task.id)).toMatchObject({
      title: task.title,
      priority: task.priority,
      status: 'todo',
      completedAt: null,
    });
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
  });

  it('allows only one competing edit and keeps the winning fields and status time consistent', async () => {
    const { task } = await hierarchy(repo);
    const second = new Repository(
      env
        .authenticatedContext('demo-owner', {
          firebase: { sign_in_provider: 'google.com', identities: {} },
        })
        .firestore() as unknown as Firestore,
      'demo-owner',
    );
    const outcomes = await Promise.allSettled([
      saveTask(repo, task, { ...task, title: 'First' }, 'doing', []),
      saveTask(second, task, { ...task, title: 'Second' }, 'done', []),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const saved = await read<Task>(repo.db, 'tasks', task.id);
    expect(saved.statusChangedAt?.[saved.status]?.isEqual(saved.updatedAt)).toBe(true);
    expect(Object.values(saved.statusChangedAt!).filter(Boolean)).toHaveLength(2);
    expect(await list(repo.db, 'activity_logs')).toHaveLength(0);
  });
});
