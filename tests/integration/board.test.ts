import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serverTimestamp, updateDoc } from 'firebase/firestore';
import { moveTask } from '@/data/task-mutations';
import { compareOrder } from '@/domain/selectors';
import type { ActivityLog, Epic, Task } from '@/domain/types';
import { client, hierarchy, list, read, resetData } from './helpers';
let c: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  c = await client();
});
afterEach(async () => {
  await c?.close();
});
describe('atomic board mutations', () => {
  it('sets and clears completion time, retains event history and deduplicates retries', async () => {
    const { task } = await hierarchy(c.repo);
    let current = task;
    const op = c.repo.newId();
    await moveTask(c.repo, current, 'doing', [], {}, op);
    await moveTask(c.repo, current, 'doing', [], {}, op);
    current = await read<Task>(c.db, 'tasks', task.id);
    await moveTask(c.repo, current, 'done', []);
    const done = await read<Task>(c.db, 'tasks', task.id);
    expect(done.completedAt).not.toBeNull();
    await moveTask(c.repo, done, 'done', [done]);
    expect((await read<Task>(c.db, 'tasks', task.id)).completedAt?.isEqual(done.completedAt!)).toBe(
      true,
    );
    await moveTask(c.repo, done, 'doing', []);
    current = await read<Task>(c.db, 'tasks', task.id);
    expect(current.completedAt).toBeNull();
    await moveTask(c.repo, current, 'done', []);
    const logs = (await list<ActivityLog>(c.db, 'activity_logs')).filter(
      (l) => l.type === 'task_status_changed',
    );
    expect(logs).toHaveLength(4);
    expect(logs.filter((l) => l.toStatus === 'done')).toHaveLength(2);
    expect(logs.filter((l) => l.fromStatus === 'done')).toHaveLength(1);
    await c.repo.archiveTask(await read<Task>(c.db, 'tasks', task.id), true);
    const archived = await read<Task>(c.db, 'tasks', task.id);
    const count = (await list(c.db, 'activity_logs')).length;
    await c.repo.archiveTask(archived, false);
    expect(
      (await read<Task>(c.db, 'tasks', task.id)).completedAt?.isEqual(archived.completedAt!),
    ).toBe(true);
    expect(await list(c.db, 'activity_logs')).toHaveLength(count);
  });
  it('allows only one competing stale move and emits exactly one matching log', async () => {
    const { task } = await hierarchy(c.repo);
    const second = await client();
    try {
      const results = await Promise.allSettled([
        moveTask(c.repo, task, 'doing', []),
        moveTask(second.repo, task, 'done', []),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        (await list<ActivityLog>(c.db, 'activity_logs')).filter(
          (l) => l.type === 'task_status_changed',
        ),
      ).toHaveLength(1);
    } finally {
      await second.close();
    }
  });
  it('preserves global order under a filter, and pure reorder creates no log', async () => {
    const { task, story } = await hierarchy(c.repo);
    const bId = await c.repo.createTask({ title: 'B1', storyId: story.id, priority: 'low' }, 2048);
    const aId = await c.repo.createTask({ title: 'A2', storyId: story.id, priority: 'low' }, 3072);
    const column = await list<Task>(c.db, 'tasks');
    const a2 = column.find((t) => t.id === aId)!;
    const logs = await list(c.db, 'activity_logs');
    await moveTask(c.repo, a2, 'todo', column, { anchorId: task.id, side: 'before' });
    expect((await list<Task>(c.db, 'tasks')).sort(compareOrder).map((t) => t.id)).toEqual([
      aId,
      task.id,
      bId,
    ]);
    expect(await list(c.db, 'activity_logs')).toHaveLength(logs.length);
    const current = await read<Task>(c.db, 'tasks', aId);
    await moveTask(c.repo, current, 'done', []);
    const b = await read<Task>(c.db, 'tasks', bId);
    await moveTask(c.repo, b, 'done', [await read<Task>(c.db, 'tasks', aId)]);
    expect((await read<Task>(c.db, 'tasks', bId)).sortOrder).toBeGreaterThan(
      (await read<Task>(c.db, 'tasks', aId)).sortOrder,
    );
  });
  it('rejects changed neighbors and archived ancestors atomically', async () => {
    const { task, story, epic } = await hierarchy(c.repo);
    const id = await c.repo.createTask(
      { title: 'Neighbor', storyId: story.id, priority: 'low' },
      2048,
    );
    const column = await list<Task>(c.db, 'tasks');
    await updateDoc(c.repo.ref('tasks', id), { sortOrder: 4096, updatedAt: serverTimestamp() });
    await expect(
      moveTask(c.repo, task, 'todo', column, { anchorId: id, side: 'after' }),
    ).rejects.toThrow('changed');
    expect((await read<Task>(c.db, 'tasks', task.id)).sortOrder).toBe(1024);
    await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), true);
    await expect(moveTask(c.repo, task, 'done', [])).rejects.toThrow('Restore the Epic');
    expect((await read<Task>(c.db, 'tasks', task.id)).status).toBe('todo');
    expect(
      (await list<ActivityLog>(c.db, 'activity_logs')).filter(
        (l) => l.type === 'task_status_changed',
      ),
    ).toHaveLength(0);
  });
  it('repairs colliding ranks in one transaction with no fake status event', async () => {
    const { task, story } = await hierarchy(c.repo);
    const ids = await Promise.all([
      c.repo.createTask({ title: 'Equal', storyId: story.id, priority: 'low' }, 1024),
      c.repo.createTask({ title: 'Moving', storyId: story.id, priority: 'low' }, 3072),
    ]);
    const column = (await list<Task>(c.db, 'tasks')).sort(compareOrder);
    const moving = column.find((t) => t.id === ids[1])!;
    const anchor = column.filter((t) => t.id !== moving.id)[1];
    await moveTask(c.repo, moving, 'todo', column, { anchorId: anchor.id, side: 'before' });
    const result = (await list<Task>(c.db, 'tasks')).sort(compareOrder);
    expect(result[1].id).toBe(moving.id);
    expect(result[2].id).toBe(anchor.id);
    expect(new Set(result.map((t) => t.sortOrder)).size).toBe(3);
    expect((await read<Task>(c.db, 'tasks', task.id)).status).toBe('todo');
  });
  it('keeps simultaneous same-gap moves deterministic without losing either event', async () => {
    const { task, story } = await hierarchy(c.repo);
    const id = await c.repo.createTask(
      { title: 'Concurrent second', storyId: story.id, priority: 'low' },
      2048,
    );
    const other = await read<Task>(c.db, 'tasks', id);
    const second = await client();
    try {
      await Promise.all([
        moveTask(c.repo, task, 'doing', []),
        moveTask(second.repo, other, 'doing', []),
      ]);
      const tasks = (await list<Task>(c.db, 'tasks')).sort(compareOrder);
      expect(tasks.every((t) => t.status === 'doing' && t.sortOrder === 1024)).toBe(true);
      expect(tasks.map((t) => t.id)).toEqual([task.id, id].sort());
      expect(
        (await list<ActivityLog>(c.db, 'activity_logs')).filter(
          (l) => l.type === 'task_status_changed',
        ),
      ).toHaveLength(2);
    } finally {
      await second.close();
    }
  });
  it('rebalances across eight Stories and Epics within the Rules access-call budget', async () => {
    const hierarchies = [];
    for (let i = 0; i < 8; i++) hierarchies.push(await hierarchy(c.repo));
    const moving = hierarchies[7].task;
    for (const { task } of hierarchies.slice(0, 7)) await moveTask(c.repo, task, 'doing', []);
    const column = (await list<Task>(c.db, 'tasks'))
      .filter((t) => t.status === 'doing')
      .sort(compareOrder);
    await moveTask(c.repo, moving, 'doing', column, { anchorId: column[3].id, side: 'before' });
    const result = (await list<Task>(c.db, 'tasks')).sort(compareOrder);
    expect(result).toHaveLength(8);
    expect(result.every((t) => t.status === 'doing')).toBe(true);
    expect(new Set(result.map((t) => t.sortOrder)).size).toBe(8);
    expect(result[3].id).toBe(moving.id);
    expect(
      (await list<ActivityLog>(c.db, 'activity_logs')).filter(
        (l) => l.type === 'task_status_changed',
      ),
    ).toHaveLength(8);
  });
});
