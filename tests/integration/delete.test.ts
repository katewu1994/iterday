import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  deleteEntities,
  deletionCounts,
  MAX_DELETE_STORIES,
  prepareDeletion,
} from '@/data/entity-deletion';
import { ConflictError } from '@/data/repository';
import type { Epic, Story, Task } from '@/domain/types';
import { archiveEpicWithOpenWork, client, hierarchy, list, read, resetData } from './helpers';
import { moveTask, saveTask } from '@/data/task-mutations';

let c: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  c = await client();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await c?.close();
});
const exists = async (name: string, id: string) =>
  (await getDocFromServer(c.repo.ref(name, id))).exists();

describe('permanent deletion transactions', () => {
  it('rejects a stale Task parent during preflight after the Task moves to another Story', async () => {
    const { task } = await hierarchy(c.repo);
    const destination = await hierarchy(c.repo);
    await saveTask(c.repo, task, { ...task, storyId: destination.story.id }, 'todo', []);
    await expect(prepareDeletion(c.repo, { kind: 'task', entity: task })).rejects.toBeInstanceOf(
      ConflictError,
    );
    const moved = await read<Task>(c.db, 'tasks', task.id);
    const plan = await prepareDeletion(c.repo, { kind: 'task', entity: moved });
    expect(plan.ancestors.map(({ entity }) => entity.id)).toEqual([
      destination.story.id,
      destination.epic.id,
    ]);
  });
  it('deletes an active Done Task, preserves its parents, saved Reviews, and deduplicates retries', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await moveTask(c.repo, task, 'done', []);
    const review = c.repo.ref('reviews', 'daily_2026-10-29');
    await setDoc(review, {
      id: 'daily_2026-10-29',
      type: 'daily',
      periodKey: '2026-10-29',
      notes: 'Keep my reflection',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const before = await list(c.db, 'activity_logs');
    const plan = await prepareDeletion(c.repo, {
      kind: 'task',
      entity: await read<Task>(c.db, 'tasks', task.id),
    });
    expect(deletionCounts(plan)).toEqual({ epic: 0, story: 0, task: 1 });
    await deleteEntities(c.repo, plan);
    await deleteEntities(c.repo, plan);
    expect(await exists('tasks', task.id)).toBe(false);
    expect(await exists('stories', story.id)).toBe(true);
    expect(await exists('epics', epic.id)).toBe(true);
    expect((await getDocFromServer(review)).data()?.notes).toBe('Keep my reflection');
    expect(await list(c.db, 'activity_logs')).toEqual(before);
  });
  it.each([false, true])(
    'deletes every Task of a Story (archived: %s), including individually archived children, while preserving siblings',
    async (archived) => {
      const { epic, story, task } = await hierarchy(c.repo);
      const second = await c.repo.createTask(
        { title: 'Second', storyId: story.id, priority: 'high' },
        2048,
      );
      await c.repo.archiveTask(await read<Task>(c.db, 'tasks', second), true);
      const sibling = await c.repo.createStory({
        title: 'Sibling',
        epicId: epic.id,
        status: 'active',
      });
      const keep = await c.repo.createTask(
        { title: 'Keep', storyId: sibling, priority: 'low' },
        3072,
      );
      if (archived)
        await c.repo.setStoryStatus(await read<Story>(c.db, 'stories', story.id), 'archived');
      const plan = await prepareDeletion(c.repo, {
        kind: 'story',
        entity: await read<Story>(c.db, 'stories', story.id),
      });
      expect(deletionCounts(plan)).toEqual({ epic: 0, story: 1, task: 2 });
      await deleteEntities(c.repo, plan);
      for (const id of [task.id, second]) expect(await exists('tasks', id)).toBe(false);
      expect(await exists('stories', story.id)).toBe(false);
      expect(await exists('stories', sibling)).toBe(true);
      expect(await exists('tasks', keep)).toBe(true);
      expect(await exists('epics', epic.id)).toBe(true);
    },
  );
  it('atomically cascades across twelve Stories within the Rules access budget and does not touch another Epic', async () => {
    const id = await c.repo.createEpic({ title: 'Delete group' }, 1024);
    for (let i = 0; i < MAX_DELETE_STORIES; i++) {
      const storyId = await c.repo.createStory({
        title: `Story ${i}`,
        epicId: id,
        status: 'active',
      });
      await c.repo.createTask({ title: `Task ${i}`, storyId, priority: 'low' }, 1024 * (i + 1));
    }
    const keep = await c.repo.createEpic({ title: 'Keep' }, 2048);
    const plan = await prepareDeletion(c.repo, {
      kind: 'epic',
      entity: await read<Epic>(c.db, 'epics', id),
    });
    expect(deletionCounts(plan)).toEqual({ epic: 1, story: 12, task: 12 });
    await deleteEntities(c.repo, plan);
    expect(await list(c.db, 'stories')).toHaveLength(0);
    expect(await list(c.db, 'tasks')).toHaveLength(0);
    expect((await list<Epic>(c.db, 'epics')).map((item) => item.id)).toEqual([keep]);
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
  });
  it('allows deleting a child hidden by an archived ancestor without restoring that ancestor', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await archiveEpicWithOpenWork(c.repo, epic.id);
    await deleteEntities(c.repo, await prepareDeletion(c.repo, { kind: 'task', entity: task }));
    expect(await exists('tasks', task.id)).toBe(false);
    expect(await exists('stories', story.id)).toBe(true);
  });
  it('rejects stale active-parent confirmations after a new descendant is created', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    const epicPlan = await prepareDeletion(c.repo, {
      kind: 'epic',
      entity: epic,
    });
    const storyPlan = await prepareDeletion(c.repo, { kind: 'story', entity: story });
    const added = await c.repo.createTask(
      { title: 'Added while confirming', storyId: story.id, priority: 'low' },
      2048,
    );
    const op = c.repo.newId();
    await expect(deleteEntities(c.repo, epicPlan)).rejects.toBeInstanceOf(ConflictError);
    await expect(deleteEntities(c.repo, storyPlan)).rejects.toBeInstanceOf(ConflictError);
    expect(await exists('epics', epic.id)).toBe(true);
    expect(await exists('tasks', task.id)).toBe(true);
    expect(await exists('tasks', added)).toBe(true);
    expect(await exists('activity_logs', op)).toBe(false);
    expect(
      deletionCounts(
        await prepareDeletion(c.repo, {
          kind: 'epic',
          entity: await read<Epic>(c.db, 'epics', epic.id),
        }),
      ).task,
    ).toBe(2);
  });
  it('safely acknowledges competing deletions when the whole scope is absent and never partially deletes a changed descendant set', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    const target = { kind: 'epic' as const, entity: await read<Epic>(c.db, 'epics', epic.id) };
    const plan = await prepareDeletion(c.repo, target);
    const other = await client();
    try {
      const otherPlan = await prepareDeletion(other.repo, target);
      const results = await Promise.allSettled([
        deleteEntities(c.repo, plan),
        deleteEntities(other.repo, otherPlan),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
      expect(await exists('epics', epic.id)).toBe(false);
      expect(await exists('stories', story.id)).toBe(false);
      expect(await exists('tasks', task.id)).toBe(false);
      expect(await list(c.db, 'activity_logs')).toHaveLength(0);
    } finally {
      await other.close();
    }
  });
  it('invalidates an empty Epic confirmation when a Story is created or moved into it', async () => {
    const original = await hierarchy(c.repo);
    const id = await c.repo.createEpic({ title: 'Destination' }, 2048);
    const plan = await prepareDeletion(c.repo, {
      kind: 'epic',
      entity: await read<Epic>(c.db, 'epics', id),
    });
    await c.repo.editStory(original.story, { ...original.story, epicId: id, status: 'active' });
    await expect(deleteEntities(c.repo, plan)).rejects.toBeInstanceOf(ConflictError);
    const next = await prepareDeletion(c.repo, {
      kind: 'epic',
      entity: await read<Epic>(c.db, 'epics', id),
    });
    await c.repo.createStory({ title: 'New Story', epicId: id, status: 'active' });
    await expect(deleteEntities(c.repo, next)).rejects.toBeInstanceOf(ConflictError);
    expect(await exists('tasks', original.task.id)).toBe(true);
    expect(await exists('epics', id)).toBe(true);
  });
  it.each([false, true])(
    'invalidates destination confirmations when a Task moves in (status change: %s)',
    async (statusChange) => {
      const original = await hierarchy(c.repo);
      const destination = await hierarchy(c.repo);
      const epicPlan = await prepareDeletion(c.repo, { kind: 'epic', entity: destination.epic });
      const storyPlan = await prepareDeletion(c.repo, { kind: 'story', entity: destination.story });
      const input = { ...original.task, storyId: destination.story.id };
      await saveTask(c.repo, original.task, input, statusChange ? 'doing' : 'todo', []);
      await expect(deleteEntities(c.repo, epicPlan)).rejects.toBeInstanceOf(ConflictError);
      await expect(deleteEntities(c.repo, storyPlan)).rejects.toBeInstanceOf(ConflictError);
      expect((await read<Task>(c.db, 'tasks', original.task.id)).storyId).toBe(
        destination.story.id,
      );
      expect(await exists('tasks', destination.task.id)).toBe(true);
    },
  );
  it('races creation with an active cascade without leaving an orphan or silently widening the confirmed scope', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    const plan = await prepareDeletion(c.repo, { kind: 'epic', entity: epic });
    const other = await client();
    const id = other.repo.newId();
    try {
      const results = await Promise.allSettled([
        deleteEntities(c.repo, plan),
        other.repo.createTask(
          { title: 'Concurrent', storyId: story.id, priority: 'low' },
          2048,
          id,
        ),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const parentExists = await exists('epics', epic.id);
      expect(await exists('tasks', id)).toBe(parentExists);
      expect(await exists('stories', story.id)).toBe(parentExists);
      expect(await exists('tasks', task.id)).toBe(parentExists);
    } finally {
      await other.close();
    }
  });
  it('refuses offline deletion without queuing work', async () => {
    const { epic } = await hierarchy(c.repo);
    await archiveEpicWithOpenWork(c.repo, epic.id);
    const target = { kind: 'epic' as const, entity: await read<Epic>(c.db, 'epics', epic.id) };
    const plan = await prepareDeletion(c.repo, target);
    vi.stubGlobal('navigator', { onLine: false });
    await expect(prepareDeletion(c.repo, target)).rejects.toThrow('offline');
    await expect(deleteEntities(c.repo, plan)).rejects.toThrow('offline');
    vi.unstubAllGlobals();
    expect(await exists('epics', epic.id)).toBe(true);
    expect(await list(c.db, 'tasks')).toHaveLength(1);
  });
  it('rejects an old parent confirmation after a child was separately deleted, leaving the remaining group intact', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await archiveEpicWithOpenWork(c.repo, epic.id);
    const plan = await prepareDeletion(c.repo, {
      kind: 'epic',
      entity: await read<Epic>(c.db, 'epics', epic.id),
    });
    await deleteEntities(c.repo, await prepareDeletion(c.repo, { kind: 'task', entity: task }));
    const op = c.repo.newId();
    await expect(deleteEntities(c.repo, plan)).rejects.toThrow('no longer exists');
    expect(await exists('epics', epic.id)).toBe(true);
    expect(await exists('stories', story.id)).toBe(true);
    expect(await exists('activity_logs', op)).toBe(false);
  });
  it('rejects deletion if the archived ancestor that made a child eligible was restored', async () => {
    const { epic, task } = await hierarchy(c.repo);
    await archiveEpicWithOpenWork(c.repo, epic.id);
    const plan = await prepareDeletion(c.repo, { kind: 'task', entity: task });
    await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), false);
    await expect(deleteEntities(c.repo, plan)).rejects.toBeInstanceOf(ConflictError);
    expect(await exists('tasks', task.id)).toBe(true);
  });
  it('blocks oversized groups before any partial deletion', async () => {
    const id = await c.repo.createEpic({ title: 'Large group' }, 1024);
    for (let i = 0; i <= MAX_DELETE_STORIES; i++)
      await c.repo.createStory({ title: `Story ${i}`, epicId: id, status: 'active' });
    await archiveEpicWithOpenWork(c.repo, id);
    await expect(
      prepareDeletion(c.repo, { kind: 'epic', entity: await read<Epic>(c.db, 'epics', id) }),
    ).rejects.toThrow('too large');
    expect(await list(c.db, 'stories')).toHaveLength(MAX_DELETE_STORIES + 1);
    expect(await exists('epics', id)).toBe(true);
  });
});
