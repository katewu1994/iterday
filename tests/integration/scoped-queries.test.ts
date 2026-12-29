import { afterEach, beforeEach, expect, it } from 'vitest';
import { query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { PagedSubscription, type PageState } from '@/data/paged-subscription';
import { periodQueries, previousWeekQueries, taskQueries, userCollection } from '@/data/queries';
import { countQuery, queryMetrics, readQuery, records } from '@/data/query-client';
import { compareOrder } from '@/domain/selectors';
import { period, todayKey } from '@/domain/dates';
import { moveTask } from '@/data/task-mutations';
import { nextTaskOrder } from '@/data/global-task-order';
import { registerCatalog } from '@/data/active-catalog';
import { taskPeriodMetrics } from '@/domain/metrics';
import type { Task, Story } from '@/domain/types';
import { archiveEpicWithOpenWork, client, hierarchy, read, resetData } from './helpers';

let c: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  c = await client();
});
afterEach(async () => {
  await c.close();
});
async function seed(count = 60) {
  const h = await hierarchy(c.repo);
  const batch = writeBatch(c.db);
  batch.update(c.repo.ref('epics', h.epic.id), { updatedAt: serverTimestamp() });
  batch.update(c.repo.ref('stories', h.story.id), { updatedAt: serverTimestamp() });
  for (let i = 1; i < count; i++) {
    const id = `page-${String(i).padStart(3, '0')}`;
    batch.set(c.repo.ref('tasks', id), {
      ...h.task,
      id,
      title: id,
      sortOrder: (i + 1) * 1024,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
    });
  }
  await batch.commit();
  return h;
}
it('loads bounded cursor pages without duplicates and invalidates them when a loaded boundary changes', async () => {
  const h = await seed();
  let state!: PageState<Task>;
  queryMetrics.reset();
  const pages = new PagedSubscription<Task>(
    taskQueries(c.repo, [h.story.id], 'todo'),
    compareOrder,
    (value) => {
      state = value;
    },
    25,
    undefined,
    (task) => task.sortOrder,
  );
  pages.start();
  try {
    await expect.poll(() => state.ready).toBe(true);
    expect(state.items).toHaveLength(25);
    expect(state.hasMore).toBe(true);
    expect(queryMetrics.documents).toBe(26);
    pages.loadMore();
    await expect.poll(() => state.items.length).toBe(50);
    pages.loadMore();
    await expect.poll(() => state.items.length).toBe(60);
    expect(new Set(state.items.map((t) => t.id)).size).toBe(60);
    expect(state.hasMore).toBe(false);
    // A non-boundary edit must keep the remaining two pages and their
    // cursors. Archiving the same row moves a boundary and must drop them.
    queryMetrics.reset();
    await c.repo.editTask(h.task, { ...h.task, title: 'Changed while paged' });
    await expect.poll(() => state.items[0].title).toBe('Changed while paged');
    expect(state.items).toHaveLength(60);
    expect(queryMetrics.listeners).toBe(0);
    expect(queryMetrics.documents).toBe(1);
    expect(queryMetrics.transactionReads).toBe(3);
    const last = state.items[24];
    await c.repo.editTask(last, { ...last, title: 'Renamed boundary' });
    await expect.poll(() => state.items[24].title).toBe('Renamed boundary');
    expect(state.items).toHaveLength(60);
    expect(queryMetrics.listeners).toBe(0);
    await c.repo.archiveTask(state.items[0], true);
    await expect.poll(() => state.ready && state.items.length).toBe(25);
    expect(state.items.some((t) => t.id === h.task.id)).toBe(false);
    pages.loadMore();
    await expect.poll(() => state.items.length).toBe(50);
    expect(new Set(state.items.map((t) => t.id)).size).toBe(50);
  } finally {
    pages.close();
  }
});
it('resolves unloaded global neighbors, global append and creation ranks outside a filtered page', async () => {
  const h = await seed();
  const other = await c.repo.createStory({
    epicId: h.epic.id,
    title: 'Other filter',
    status: 'active',
  });
  const extra = await c.repo.createTask(
    { storyId: other, title: 'Unloaded neighbor', priority: 'low' },
    25 * 1024 + 100,
  );
  const moving = await read<Task>(c.db, 'tasks', 'page-059');
  await moveTask(c.repo, moving, 'todo', undefined, { anchorId: 'page-024', side: 'after' });
  const moved = await read<Task>(c.db, 'tasks', moving.id);
  expect(moved.sortOrder).toBeGreaterThan(25 * 1024);
  expect(moved.sortOrder).toBeLessThan((await read<Task>(c.db, 'tasks', extra)).sortOrder);
  await moveTask(c.repo, moved, 'todo', undefined, { end: true });
  expect((await read<Task>(c.db, 'tasks', moving.id)).sortOrder).toBeGreaterThan(59 * 1024);
  expect(await nextTaskOrder(c.repo)).toBe(
    (await read<Task>(c.db, 'tasks', moving.id)).sortOrder + 1024,
  );
  await c.repo.editTask(h.task, { ...h.task, title: 'Changed anchor' });
  await expect(
    moveTask(c.repo, await read<Task>(c.db, 'tasks', moving.id), 'todo', undefined, {
      anchorId: h.task.id,
      anchorUpdatedAt: h.task.updatedAt,
      side: 'before',
    }),
  ).rejects.toThrow('changed');
});
it('keeps exact counts independent of loaded pages and includes archived tasks in period queries only', async () => {
  const h = await seed();
  await moveTask(c.repo, h.task, 'done');
  const done = await read<Task>(c.db, 'tasks', h.task.id);
  await c.repo.archiveTask(done, true);
  expect(
    await countQuery(
      query(
        userCollection(c.repo, 'tasks'),
        where('storyId', '==', h.story.id),
        where('archivedAt', '==', null),
      ),
    ),
  ).toBe(59);
  const range = period('daily', todayKey());
  const found = await Promise.all(periodQueries(c.repo, range.start, range.end).map(readQuery));
  const tasks = [
    ...new Map(
      found.flatMap((snapshot) => records<Task>(snapshot)).map((task) => [task.id, task]),
    ).values(),
  ];
  expect(taskPeriodMetrics(tasks, range.start, range.end)).toEqual({
    tasksCreated: 60,
    todo: 60,
    doing: 0,
    done: 1,
  });
  await archiveEpicWithOpenWork(c.repo, h.epic.id);
  expect(await nextTaskOrder(c.repo)).toBe(1024);
  const historical = await Promise.all(
    periodQueries(c.repo, range.start, range.end).map(readQuery),
  );
  expect(historical[0].size).toBe(60);
  const empty = await Promise.all(periodQueries(c.repo, new Date(0), new Date(1)).map(readQuery));
  expect(empty.every((snapshot) => snapshot.empty)).toBe(true);
});

it('seeks the rank tail with a mounted catalog, falling back when an archived parent hides a higher rank', async () => {
  const h = await seed();
  const release = registerCatalog(c.repo, { epics: [h.epic], stories: [h.story], tasks: [] });
  try {
    queryMetrics.reset();
    expect(await nextTaskOrder(c.repo)).toBe(61 * 1024);
    expect(queryMetrics.queries).toBe(1);
    expect(queryMetrics.documents).toBe(1);
    const hidden = await c.repo.createStory({
      epicId: h.epic.id,
      title: 'Hidden',
      status: 'active',
    });
    await c.repo.createTask(
      { storyId: hidden, title: 'Hidden highest rank', priority: 'low' },
      100 * 1024,
    );
    const current = await read<Story>(c.db, 'stories', hidden);
    await c.repo.setStoryStatus(current, 'archived');
    queryMetrics.reset();
    expect(await nextTaskOrder(c.repo)).toBe(61 * 1024);
    expect(queryMetrics.queries).toBe(4);
  } finally {
    release();
  }
});

it('bounds previous-week activity probes but retains every Done row, including archived ones', async () => {
  const h = await seed();
  await moveTask(c.repo, h.task, 'done');
  await c.repo.archiveTask(await read<Task>(c.db, 'tasks', h.task.id), true);
  for (const id of ['page-001', 'page-059'])
    await moveTask(c.repo, await read<Task>(c.db, 'tasks', id), 'done');
  const { start, end } = period('weekly', todayKey());
  const prior = await Promise.all(previousWeekQueries(c.repo, start, end).map(readQuery));
  expect(prior.map((page) => page.size)).toEqual([1, 1, 0, 3]);
});

it('validates the real Epic if the parent catalog is stale and never reuses a prior transaction attempt', async () => {
  const h = await hierarchy(c.repo);
  const release = registerCatalog(c.repo, { epics: [h.epic], stories: [h.story], tasks: [] });
  try {
    const other = await c.repo.createEpic({ title: 'Destination' }, 2048);
    await c.repo.editStory(h.story, { ...h.story, epicId: other, status: 'active' });
    queryMetrics.reset();
    await c.repo.editTask(h.task, { ...h.task, title: 'Valid move' });
    expect(queryMetrics.transactionReads).toBe(4);
    const moved = await read<Task>(c.db, 'tasks', h.task.id);
    await archiveEpicWithOpenWork(c.repo, other);
    await expect(c.repo.editTask(moved, { ...moved, title: 'Denied' })).rejects.toThrow(
      'Restore the Epic',
    );
    expect((await read<Task>(c.db, 'tasks', moved.id)).title).toBe('Valid move');
  } finally {
    release();
  }
});
