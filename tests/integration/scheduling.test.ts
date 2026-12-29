import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { getDocFromServer, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { deleteEntities, prepareDeletion } from '@/data/entity-deletion';
import { moveTask } from '@/data/task-mutations';
import { ConfirmLinkMove } from '@/data/dependency-moves';
import { createTeam } from '@/data/access';
import { queryMetrics } from '@/data/query-client';
import { readLinkedGraph } from '@/data/epic-graph';
import { Repository, ConflictError } from '@/data/repository';
import { previewSchedule, actualFinish, workday, addCalendarDays } from '@/domain/scheduling';
import * as scheduling from '@/data/scheduling';
import { applySchedule, undoSchedule } from '@/data/scheduling';
import type { Task } from '@/domain/types';
import { client, resetData } from './helpers';
import { march, range, project } from './planning-fixture';

let user: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  user = await client();
});
afterEach(async () => {
  await user.close();
});

it.each(['personal', 'team'])('atomically schedules and undoes a chain in %s', async (mode) => {
  const id = mode === 'team' ? await createTeam(user.repo, 'Team') : null;
  const repo = new Repository(user.db, user.repo.uid, id);
  const { graph, read } = await project(repo);
  const before = await graph();
  const preview = previewSchedule(before, { taskId: 'design', plan: range(1, 5) });
  expect(preview.changes).toHaveLength(3);
  const partial = previewSchedule(
    { ...before, dependencies: before.dependencies.slice(1) },
    { taskId: 'design', plan: range(1, 5) },
  );
  await expect(applySchedule(repo, partial)).rejects.toBeInstanceOf(ConflictError);
  expect(await graph()).toEqual(before);
  const change = await applySchedule(repo, preview, 'edit-once');
  const result = await graph();
  await applySchedule(repo, preview, 'edit-once');
  expect(await graph()).toEqual(result);
  expect(result.tasks.find((t) => t.id === 'build')).toMatchObject(range(8, 9));
  expect(await read('tasks', 'qa')).toMatchObject({ ...range(10, 10), dueDate: march(9) });
  for (const task of result.tasks) {
    expect(task.updatedAt).toEqual(result.epic.updatedAt);
    const old = before.tasks.find((t) => t.id === task.id)!;
    expect(task).toMatchObject({
      statusChangedAt: old.statusChangedAt,
      sortOrder: old.sortOrder,
      completedAt: null,
    });
  }
  await undoSchedule(repo, change, 'undo-once');
  await undoSchedule(repo, change, 'undo-once');
  expect(await read('tasks', 'qa')).toMatchObject(range(8, 8));
  const previous = await graph();
  const remove = previewSchedule(previous, { taskId: 'qa', predecessors: [] });
  const unlink = await applySchedule(repo, remove);
  expect((await graph()).dependencies).toHaveLength(1);
  await undoSchedule(repo, unlink);
  expect((await graph()).dependencies).toHaveLength(2);
  const latest = await applySchedule(
    repo,
    previewSchedule(await graph(), { taskId: 'design', plan: range(1, 2) }),
  );
  await repo.editTask(await read<Task>('tasks', 'build'), {
    title: 'Coworker edit',
    priority: 'high',
    storyId: 'delivery',
  });
  await expect(undoSchedule(repo, latest)).rejects.toBeInstanceOf(ConflictError);
  expect(await read('tasks', 'build')).toMatchObject({ title: 'Coworker edit' });
});

it('rejects stale graph writes and avoids a concurrent opposing link or a cross-workspace preview', async () => {
  const { graph } = await project(user.repo, false);
  const original = await graph();
  const left = previewSchedule(original, { taskId: 'build', predecessors: ['design'] });
  const right = previewSchedule(original, { taskId: 'design', predecessors: ['build'] });
  const other = await client();
  try {
    await expect(
      applySchedule(new Repository(user.db, user.repo.uid, 'other-team'), left),
    ).rejects.toBeInstanceOf(ConflictError);
    const race = await Promise.allSettled([
      applySchedule(user.repo, left),
      applySchedule(other.repo, right),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await graph()).dependencies).toHaveLength(1);
    const preview = previewSchedule(await graph(), { taskId: 'build', plan: range(5, 12) });
    await updateDoc(other.repo.ref('tasks', 'build'), {
      title: 'Changed',
      updatedAt: serverTimestamp(),
    });
    await expect(applySchedule(user.repo, preview)).rejects.toBeInstanceOf(ConflictError);
  } finally {
    await other.close();
  }
});

it('rejects malformed plans, forged first-start timestamps and invalid dependency writes via the SDK', async () => {
  const repo = user.repo;
  const { graph } = await project(repo, false);
  const task = repo.ref('tasks', 'build');
  for (const invalid of [
    { durationWorkdays: 0 },
    { plannedStartDate: '2027-02-29' },
    { plannedStartDate: '2027-03-07' },
    { scheduleMode: 'manual' },
    { firstStartedAt: serverTimestamp() },
    { assigneeUid: repo.uid },
  ])
    await expect(
      updateDoc(task, { ...invalid, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  const [valid] = previewSchedule(await graph(), {
    taskId: 'build',
    predecessors: ['design'],
  }).added;
  const unstamped = writeBatch(user.db);
  unstamped.update(repo.ref('epics', 'launch'), { updatedAt: serverTimestamp() });
  unstamped.set(repo.ref('taskDependencies', valid.id), {
    ...valid,
    createdAt: serverTimestamp(),
    createdBy: repo.uid,
  });
  await expect(unstamped.commit()).rejects.toMatchObject({ code: 'permission-denied' });
  for (const invalid of [
    { createdBy: 'another' },
    { type: 'SS' },
    { predecessorId: 'missing', id: 'missing~build' },
    { predecessorId: 'build', id: 'build~build' },
    { epicId: 'other' },
  ]) {
    const batch = writeBatch(user.db);
    batch.update(repo.ref('epics', 'launch'), {
      updatedAt: serverTimestamp(),
      scheduleOperationId: 'schedule:validate',
    });
    batch.set(repo.ref('taskDependencies', 'id' in invalid ? invalid.id! : valid.id), {
      ...valid,
      createdAt: serverTimestamp(),
      createdBy: repo.uid,
      ...invalid,
    });
    await expect(batch.commit()).rejects.toMatchObject({ code: 'permission-denied' });
  }
  for (const data of [
    { durationWorkdays: 0 },
    { plannedStartDate: '0000-01-01' },
    { plannedFinishDate: '2027-02-29' },
    { plannedStartDate: '2027-03-06' },
    { scheduleMode: 'manual' },
    { durationWorkdays: 1, sortOrder: 99 },
    { plannedFinishDate: march(8), dueDate: march(8) },
  ]) {
    const batch = writeBatch(user.db);
    batch.update(repo.ref('epics', 'launch'), {
      updatedAt: serverTimestamp(),
      scheduleOperationId: 'schedule:validate',
    });
    batch.update(task, {
      ...data,
      updatedAt: serverTimestamp(),
      lastOperationId: 'schedule:validate',
    });
    await expect(batch.commit()).rejects.toMatchObject({ code: 'permission-denied' });
  }
  expect((await getDocFromServer(task)).data()).toMatchObject(range(4, 5));
});

it('recalculates after actual completion and reopening and restores an archived chain', async () => {
  const repo = user.repo;
  const { graph, read } = await project(repo);
  const design = () => read<Task>('tasks', 'design');
  await moveTask(repo, await design(), 'done', []);
  const after = await graph();
  const completed = actualFinish(await design())!;
  expect(after.tasks.find((t) => t.id === 'build')?.plannedStartDate).toBe(
    workday(addCalendarDays(completed, 1)),
  );
  expect(previewSchedule(after).changes).toHaveLength(0);
  await moveTask(repo, await design(), 'todo', []);
  expect(await read('tasks', 'build')).toMatchObject(range(4, 5));
  await repo.archiveTask(await design(), true);
  expect((await graph()).dependencies).toHaveLength(2);
  await repo.archiveTask(await design(), false);
  expect((await graph()).dependencies).toHaveLength(2);
});

it('requires confirmation to move a Story, keeps internal links, detaches crossings and cleans up on delete', async () => {
  const repo = user.repo;
  const { graph, read } = await project(repo);
  const dest = await repo.createEpic({ title: 'Another' }, 10);
  const delivery = (await graph()).stories.find((s) => s.id === 'delivery')!;
  const input = { epicId: dest, title: delivery.title, status: 'active' as const };
  const prompt = await repo.editStory(delivery, input).catch((e) => e as ConfirmLinkMove);
  expect(prompt).toBeInstanceOf(ConfirmLinkMove);
  if (!prompt) throw new Error('Missing preview');
  expect(prompt.preview.keep.map((d) => d.id)).toEqual(['build~qa']);
  expect(prompt.preview.disconnect.map((d) => d.id)).toEqual(['design~build']);
  await repo.editStory(delivery, input, prompt.preview);
  expect((await graph()).dependencies).toHaveLength(0);
  expect(await read('taskDependencies', 'build~qa')).toMatchObject({ epicId: dest });
  const deletion = await prepareDeletion(repo, {
    kind: 'task',
    entity: await read<Task>('tasks', 'build'),
  });
  expect(deletion.dependencies.map((d) => d.id)).toEqual(['build~qa']);
  await deleteEntities(repo, deletion);
  await deleteEntities(repo, deletion);
  expect(await read('taskDependencies', 'build~qa')).toBeUndefined();
  expect(await read('tasks', 'qa')).toBeDefined();
});

it('rejects a delete if a link was added after preview and atomically deletes an entire Epic with links', async () => {
  const repo = user.repo;
  const { graph } = await project(repo);
  const initial = await graph();
  const old = await prepareDeletion(repo, { kind: 'epic', entity: initial.epic });
  const preview = previewSchedule(initial, { taskId: 'qa', predecessors: ['design', 'build'] });
  await applySchedule(repo, preview);
  await expect(deleteEntities(repo, old)).rejects.toThrow();
  const scope = await prepareDeletion(repo, { kind: 'epic', entity: (await graph()).epic });
  expect(scope.dependencies).toHaveLength(3);
  await deleteEntities(repo, scope);
  for (const edge of scope.dependencies)
    expect((await getDocFromServer(repo.ref('taskDependencies', edge.id))).exists()).toBe(false);
});

it('keeps a started plan fixed across reopens and rejects stale receipts from a direct SDK write', async () => {
  const repo = user.repo;
  const { graph, read } = await project(repo, false);
  const before = await graph();
  await applySchedule(
    repo,
    previewSchedule(before, { taskId: 'build', plan: range(4, 8) }),
    'first-edit',
  );
  const directWrite = (receipt: string) => {
    const batch = writeBatch(user.db);
    batch.update(repo.ref('epics', 'launch'), {
      scheduleOperationId: receipt,
      updatedAt: serverTimestamp(),
    });
    batch.update(repo.ref('tasks', 'build'), {
      ...range(5, 9),
      lastOperationId: receipt,
      updatedAt: serverTimestamp(),
    });
    return batch.commit();
  };
  await expect(directWrite('schedule:first-edit')).rejects.toMatchObject({
    code: 'permission-denied',
  });
  const task = () => read<Task>('tasks', 'build');
  await moveTask(repo, await task(), 'doing', []);
  await expect(directWrite('schedule:after-start')).rejects.toMatchObject({
    code: 'permission-denied',
  });
  const start = (await task()).firstStartedAt;
  await applySchedule(repo, previewSchedule(await graph(), { taskId: 'build', plan: range(4, 9) }));
  await moveTask(repo, await task(), 'todo', []);
  await expect(directWrite('schedule:after-reopen')).rejects.toMatchObject({
    code: 'permission-denied',
  });
  expect(await task()).toMatchObject({ ...range(4, 9), firstStartedAt: start });
});

it('preserves the committed completion if the independent follow-up fails and can retry from a fresh graph', async () => {
  const onNotice = vi.fn();
  const repo = new Repository(user.db, user.repo.uid, null, () => true, onNotice);
  const { graph, read } = await project(repo);
  const design = await read<Task>('tasks', 'design');
  const failed = vi
    .spyOn(scheduling, 'rescheduleProgress')
    .mockRejectedValueOnce(new Error('Offline during recalculation'));
  try {
    await moveTask(repo, design, 'done', []);
    expect(failed).toHaveBeenCalledOnce();
    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ epicId: 'launch', failed: true }),
    );
  } finally {
    failed.mockRestore();
  }
  const finished = await read<Task>('tasks', 'design');
  expect(finished.status).toBe('done');
  expect(finished.completedAt).not.toBeNull();
  expect(await read('tasks', 'build')).toMatchObject(range(4, 5));
  const pending = previewSchedule(await graph());
  if (actualFinish(finished) !== march(3)) expect(pending.changes.length).toBeGreaterThan(0);
  await scheduling.rescheduleProgress(repo, 'launch');
  expect(previewSchedule(await graph()).changes).toHaveLength(0);
  expect(await read('tasks', 'design')).toEqual(finished);
});

it('releases an archived predecessor and restores the constraint without rescheduling disconnected chains', async () => {
  const { graph, read } = await project(user.repo);
  await user.repo.createTask(
    { storyId: 'plan', title: 'Later design', priority: 'medium', plan: range(1, 5) },
    4,
    'later',
  );
  await applySchedule(
    user.repo,
    previewSchedule(await graph(), { taskId: 'build', predecessors: ['design', 'later'] }),
  );
  expect(await read('tasks', 'build')).toMatchObject(range(8, 9));
  expect(await read('tasks', 'qa')).toMatchObject(range(10, 10));
  await user.repo.archiveTask(await read<Task>('tasks', 'later'), true);
  expect(await read('tasks', 'build')).toMatchObject(range(4, 5));
  expect(await read('tasks', 'qa')).toMatchObject(range(8, 8));
  await user.repo.archiveTask(await read<Task>('tasks', 'later'), false);
  expect(await read('tasks', 'build')).toMatchObject(range(8, 9));
  expect(await read('tasks', 'qa')).toMatchObject(range(10, 10));
});

it('recalculates only a short connected branch and still loads both sides of a longer chain', async () => {
  const repo = user.repo;
  const { graph, read, epicId } = await project(repo);
  for (const [id, n] of [
    ['start', 1],
    ['next', 2],
  ] as const) {
    await repo.createTask(
      { storyId: 'plan', title: id, priority: 'medium', plan: range(n, n) },
      10 + n,
      id,
    );
  }
  await applySchedule(
    repo,
    previewSchedule(await graph(), { taskId: 'next', predecessors: ['start'] }),
  );
  const original = await read<Task>('tasks', 'build');
  const start = await read<Task>('tasks', 'start');
  queryMetrics.reset();
  const small = await readLinkedGraph(repo, epicId, ['start']);
  expect(small?.tasks.map((t) => t.id).sort()).toEqual(['next', 'start']);
  expect(small?.dependencies).toHaveLength(1);
  expect(queryMetrics.documents).toBe(5);
  const large = await readLinkedGraph(repo, epicId, ['design']);
  expect(large?.tasks.map((t) => t.id).sort()).toEqual(['build', 'design', 'qa']);
  expect(large?.dependencies).toHaveLength(2);
  queryMetrics.reset();
  await moveTask(repo, start, 'done', []);
  const actual = actualFinish(await read<Task>('tasks', 'start'))!;
  const next = await read<Task>('tasks', 'next');
  expect(next.plannedStartDate).toBe(workday(addCalendarDays(actual, 1)));
  expect(queryMetrics.documents).toBeLessThanOrEqual(6);
  expect(await read<Task>('tasks', 'build')).toEqual(original);
});
