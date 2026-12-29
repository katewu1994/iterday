import { beforeEach, afterEach, expect, it } from 'vitest';
import { previewSchedule, workdayFinish, dependencyId } from '@/domain/scheduling';
import { applySchedule, undoSchedule } from '@/data/scheduling';
import { range } from './planning-fixture';
import {
  serverTimestamp,
  writeBatch,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
} from 'firebase/firestore';
import { client, resetData } from './helpers';
import { changeAccount, accessRef, createTeam } from '@/data/access';
import { seedTeamTasks } from './team-fixture';
import { Repository } from '@/data/repository';
import { completeLinkSet, readEpicGraph } from '@/data/epic-graph';
import { readBaseline, saveBaseline } from '@/data/baselines';
import { prepareDeletion, deleteEntities } from '@/data/entity-deletion';
import { moveTask } from '@/data/task-mutations';
import { compareOrder } from '@/domain/selectors';
import { records } from '@/data/query-client';
import { taskQueries } from '@/data/queries';
import type { AccountAccess } from '@/domain/workspaces';
import type { Epic, Task } from '@/domain/types';

let actor: Awaited<ReturnType<typeof client>>;
let repo: Repository;
beforeEach(async () => {
  await resetData();
  const owner = await client();
  actor = await client('demo-team-owner');
  const uid = actor.repo.uid;
  try {
    await changeAccount(owner.repo, uid, null, 'invite');
    const record = await getDocFromServer(accessRef(actor.db, uid));
    await changeAccount(actor.repo, uid, record.data() as AccountAccess, 'accept');
  } finally {
    await owner.close();
  }
  repo = new Repository(actor.db, uid, await createTeam(actor.repo, 'Limits'));
});
afterEach(async () => actor.close());
async function readEpic(id: string) {
  return (await getDocFromServer(repo.ref('epics', id))).data() as Epic;
}

it('preserves global team ranks across eight Epics with colliding orders', async () => {
  const stories: string[] = [];
  for (let i = 0; i < 8; i++) {
    const epicId = await repo.createEpic({ title: 'Epic ' + i }, i);
    const id = await repo.createStory({ epicId, title: 'Story ' + i, status: 'active' });
    stories.push(id);
    await seedTeamTasks(repo, id, 1);
  }
  const all = () =>
    getDocsFromServer(repo.collection('tasks')).then((rows) =>
      records<Task>(rows).sort(compareOrder),
    );
  const tasks = await all();
  for (const t of tasks.slice(0, 7)) await moveTask(repo, t, 'doing', []);
  const column = (await all()).filter((t) => t.status === 'doing');
  await moveTask(repo, tasks.at(-1)!, 'doing', column, { anchorId: column[3].id, side: 'before' });
  const after = await all();
  expect(after.every((t) => t.status === 'doing' && t.firstStartedAt)).toBe(true);
  expect(new Set(after.map((t) => t.sortOrder))).toHaveLength(stories.length);
  expect(after[3].id).toBe(tasks.at(-1)!.id);
});
it('deletes exactly 200 items including twelve team Stories, retries once without widening the scope', async () => {
  const epicId = await repo.createEpic({ title: 'Full deletion' }, 1);
  for (let i = 0; i < 12; i++) {
    const storyId = await repo.createStory({ epicId, title: 'Story ' + i, status: 'active' });
    await seedTeamTasks(repo, storyId, i === 0 ? 176 : 1);
  }
  const plan = await prepareDeletion(repo, { kind: 'epic', entity: await readEpic(epicId) });
  expect(plan.entries).toHaveLength(200);
  await deleteEntities(repo, plan);
  await deleteEntities(repo, plan);
  for (const name of ['epics', 'stories', 'tasks'])
    expect((await getDocsFromServer(repo.collection(name))).empty).toBe(true);
});
it('captures all 400 team tasks and refuses an oversized snapshot or archive without a partial write', async () => {
  const epicId = await repo.createEpic({ title: 'Full snapshot' }, 1);
  const storyId = await repo.createStory({ epicId, title: 'Delivery', status: 'completed' });
  await seedTeamTasks(repo, storyId, 400);
  const graph = await readEpicGraph(repo, epicId);
  expect(graph.tasks).toHaveLength(400);
  for (const filter of ['mine', 'unassigned'] as const) {
    const assigned = await getDocsFromServer(taskQueries(repo, [storyId], 'todo', filter)[0]);
    expect(assigned.size).toBe(200);
  }
  const id = await saveBaseline(repo, graph, { name: 'All', reason: '' });
  expect((await readBaseline(repo, id)).items).toHaveLength(400);
  await seedTeamTasks(repo, storyId, 99, 400);
  const larger = await readEpicGraph(repo, epicId);
  await expect(saveBaseline(repo, larger, { name: 'Overflow', reason: '' })).rejects.toThrow(/400/);
  expect((await getDocsFromServer(repo.collection('baselines'))).size).toBe(1);
  await expect(repo.archiveEpic(larger.epic, true)).rejects.toThrow('499 tasks are not Done');
  await seedTeamTasks(repo, storyId, 1, 499);
  await expect(repo.archiveEpic(await readEpic(epicId), true)).rejects.toThrow('too many');
  expect((await readEpic(epicId)).status).toBe('active');
  expect(
    (await getDocsFromServer(query(repo.collection('tasks'), where('storyId', '==', storyId))))
      .size,
  ).toBe(500);
});

it('moves and undoes a multi-page dependency chain across thirty-two team Stories atomically', async () => {
  const epicId = await repo.createEpic({ title: 'Multi-page plan' }, 1);
  const ids: string[] = [];
  for (let i = 0; i < 32; i++) {
    const storyId = await repo.createStory({ epicId, title: 'Story ' + i, status: 'active' });
    const count = i ? 1 : 105;
    await seedTeamTasks(repo, storyId, count, 0, range(1, 1));
    for (let j = 0; j < count; j++) ids.push(storyId + '-' + j);
  }
  // Seed a valid but overdue chain through the Rules so the actual service
  // must discover a second page of both tasks and links and recalculate it.
  for (let i = 1; i < ids.length; i += 4) {
    const batch = writeBatch(repo.db);
    batch.update(repo.ref('epics', epicId), {
      updatedAt: serverTimestamp(),
      scheduleOperationId: 'schedule:chain-' + i,
    });
    for (let j = i; j < Math.min(i + 4, ids.length); j++) {
      const id = dependencyId(ids[j - 1], ids[j]);
      batch.set(repo.ref('taskDependencies', id), {
        id,
        epicId,
        predecessorId: ids[j - 1],
        successorId: ids[j],
        type: 'FS',
        createdBy: repo.uid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
  const graph = () => readEpicGraph(repo, epicId);
  const original = await graph();
  expect(original.dependencies).toHaveLength(ids.length - 1);
  const checked = new Set([ids[0]]);
  expect(await completeLinkSet(repo, original, checked)).toBe(true);
  const stale = {
    ...original,
    dependencies: original.dependencies.map((edge) =>
      edge.predecessorId === ids[0] ? { ...edge, id: 'stale-edge' } : edge,
    ),
  };
  expect(await completeLinkSet(repo, stale, checked)).toBe(false);
  const preview = previewSchedule(original, { taskId: ids[0], plan: range(1, 5) });
  expect(preview.changes).toHaveLength(ids.length);
  const saved = await applySchedule(repo, preview);
  const current = await graph();
  expect(current.tasks.every((t) => t.updatedAt.isEqual(current.epic.updatedAt))).toBe(true);
  expect(current.tasks.find((t) => t.id === ids.at(-1))?.plannedFinishDate).toBe(
    workdayFinish('2027-03-05', ids.length),
  );
  await undoSchedule(repo, saved);
  const restored = await graph();
  for (const t of restored.tasks) expect(t).toMatchObject(range(1, 1));
});

it('creates a fully planned, assigned and constrained team task for an approved user', async () => {
  const epicId = await repo.createEpic({ title: 'Launch' }, 1);
  const storyId = await repo.createStory({ epicId, title: 'Delivery', status: 'active' });
  const plan = { ...range(1, 5), startNoEarlierThan: '2027-03-01' };
  const id = await repo.createTask(
    {
      storyId,
      title: 'Constrained task',
      priority: 'high',
      plan,
      assigneeUid: repo.uid,
      dueDate: '2027-03-09',
    },
    1,
  );
  expect((await getDocFromServer(repo.ref('tasks', id))).data()).toMatchObject({
    ...plan,
    assigneeUid: repo.uid,
  });
});
