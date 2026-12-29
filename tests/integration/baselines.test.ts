import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { changeAccount, changeTeam, createTeam, accessRef, teamRef } from '@/data/access';
import { queryMetrics } from '@/data/query-client';
import {
  confirmedVersion,
  compareCurrent,
  baselineQuery,
  readBaseline,
  saveBaseline,
} from '@/data/baselines';
import { deleteEntities, prepareDeletion } from '@/data/entity-deletion';
import { Repository, ConflictError } from '@/data/repository';
import { applySchedule } from '@/data/scheduling';
import { compareBaseline, baselineProgress, type Baseline } from '@/domain/baselines';
import { previewSchedule } from '@/domain/scheduling';
import type { Task } from '@/domain/types';
import type { Team, AccountAccess } from '@/domain/workspaces';
import { client, resetData } from './helpers';
import { project, range, march } from './planning-fixture';

let user: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  user = await client();
});
afterEach(async () => user.close());
const v1 = { name: 'V1', reason: 'Agreed plan' };
it('saves immutable full-scope versions and reconciles archived, deleted and added items', async () => {
  const repo = user.repo;
  const { graph, read } = await project(repo);
  const initial = await graph();
  const id = await saveBaseline(repo, initial, v1);
  await saveBaseline(repo, initial, v1, id);
  await expect(
    saveBaseline(repo, initial, { ...v1, name: 'Overwrite' }, id),
  ).rejects.toBeInstanceOf(ConflictError);
  expect(await graph()).toEqual(initial);
  const version = await readBaseline(repo, id);
  await applySchedule(repo, previewSchedule(initial, { taskId: 'design', plan: range(1, 5) }));
  const next = await saveBaseline(repo, await graph(), { ...v1, name: 'V2' });
  const compare = compareBaseline(version, { version: await readBaseline(repo, next) });
  expect(compare.targetDelta).toBe(2);
  expect(compare.rows.find((r) => r.id === 'qa')).toMatchObject({
    plannedFinishDelta: 2,
    actualFinishDelta: null,
  });
  expect(await readBaseline(repo, id)).toEqual(version);
  const versions = await getDocsFromServer(baselineQuery(repo, 'launch'));
  expect(versions.docs.map((d) => d.id)).toEqual([next, id]);
  const task = await read<Task>('tasks', 'qa');
  await repo.archiveTask(task, true);
  await deleteEntities(
    repo,
    await prepareDeletion(repo, { kind: 'task', entity: await read<Task>('tasks', 'build') }),
  );
  await repo.createTask({ title: 'New task', storyId: 'plan', priority: 'low' }, 99);
  const result = await compareCurrent(repo, version, await graph());
  expect(result.scope).toMatchObject({ added: 1, archived: 1, deleted: 1, kept: 1 });
  expect(result.unscheduled).toBe(1);
  expect(result.targetDelta).toBeNull();
  expect(baselineProgress(result, march(10))).toMatchObject({
    planned: 3,
    actual: 0,
    difference: -3,
  });
  await deleteEntities(
    repo,
    await prepareDeletion(repo, { kind: 'epic', entity: (await graph()).epic }),
  );
  expect(await readBaseline(repo, id)).toEqual(version);
});

it('rejects stale, partial and duplicate baseline writes over multiple pages', async () => {
  const repo = user.repo;
  const { graph } = await project(repo, false);
  const stale = await graph();
  for (let chunk = 0; chunk < 6; chunk++)
    await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        repo.createTask(
          {
            title: `Extra ${i}`,
            storyId: 'delivery',
            priority: 'low',
          },
          chunk * 5 + i + 5,
        ),
      ),
    );
  await expect(saveBaseline(repo, stale, v1, 'old')).rejects.toBeInstanceOf(ConflictError);
  expect((await getDocFromServer(repo.ref('baselines', 'old'))).exists()).toBe(false);
  const all = await graph();
  const missing = { ...all, tasks: all.tasks.slice(1) };
  await expect(saveBaseline(repo, missing, v1, 'missing')).rejects.toBeInstanceOf(ConflictError);
  expect((await getDocFromServer(repo.ref('baselines', 'missing'))).exists()).toBe(false);
  const version = await readBaseline(repo, await saveBaseline(repo, all, v1));
  expect(version.header).toMatchObject({ taskCount: 33, unscheduledCount: 30 });
  const ref = repo.ref('baselines', version.header.id);
  await expect(updateDoc(ref, { name: 'Changed' })).rejects.toMatchObject({
    code: 'permission-denied',
  });
  await expect(deleteDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(
    setDoc(doc(ref, 'items', 'extra'), { ...version.items[0], id: 'extra' }),
  ).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(deleteDoc(doc(ref, 'items', version.items[0].id))).rejects.toMatchObject({
    code: 'permission-denied',
  });
  expect((await getDocsFromServer(collection(ref, 'items'))).size).toBe(33);
  const last = all.tasks.at(-1)!;
  await repo.editTask(last, { ...last, title: 'New title' });
  await expect(saveBaseline(repo, all, v1)).rejects.toBeInstanceOf(ConflictError);
});

it('restricts team snapshots to current members and new versions to owners and admins', async () => {
  const other = await client('demo-other');
  try {
    const uid = other.repo.uid,
      id = await createTeam(user.repo, 'Team');
    const repo = new Repository(user.db, user.repo.uid, id);
    const second = new Repository(other.db, uid, id);
    const team = async () => (await getDocFromServer(teamRef(user.db, id))).data() as Team;
    await changeAccount(user.repo, uid, null, 'invite');
    await changeAccount(
      other.repo,
      uid,
      (await getDocFromServer(accessRef(other.db, uid))).data() as AccountAccess,
      'accept',
    );
    const { graph } = await project(repo);
    const version = await saveBaseline(repo, await graph(), v1);
    await expect(readBaseline(second, version)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await changeTeam(repo, await team(), { type: 'add', uid });
    const memberGraph = { ...(await graph()), scope: second.key };
    expect((await readBaseline(second, version)).items).toHaveLength(3);
    await expect(saveBaseline(second, memberGraph, v1)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await changeTeam(repo, await team(), { type: 'role', uid, role: 'admin' });
    const newId = await saveBaseline(second, memberGraph, { ...v1, name: 'Second' });
    const header = (await readBaseline(second, newId)).header;
    expect(header.createdBy).toBe(uid);
    const forged = repo.ref('baselines', 'forged');
    await expect(
      setDoc(forged, { ...header, id: forged.id, createdAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await changeTeam(repo, await team(), { type: 'remove', uid });
    await expect(readBaseline(second, newId)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      getDocFromServer(doc(second.ref('baselines', newId), 'items', 'qa')),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  } finally {
    await other.close();
  }
});

it('reuses immutable version rows only for a current, mounted workspace and its confirmed header', async () => {
  const { repo } = user;
  const id = 'same-version';
  const first = await project(repo);
  await saveBaseline(repo, await first.graph(), v1, id);
  const header = await first.read<Baseline>('baselines', id);
  queryMetrics.reset();
  expect((await confirmedVersion(repo, header)).items).toHaveLength(3);
  expect(queryMetrics.queries).toBe(0);
  let mounted = true;
  const session = new Repository(user.db, repo.uid, null, () => mounted);
  const [a, b] = await Promise.all([
    confirmedVersion(session, header),
    confirmedVersion(session, header),
  ]);
  expect(a).toEqual(b);
  expect(queryMetrics.queries).toBe(1);
  expect(queryMetrics.documents).toBe(3);
  mounted = false;
  await expect(confirmedVersion(session, header)).rejects.toThrow('workspace changed');
  const teamId = await createTeam(repo, 'Different workspace');
  const team = new Repository(user.db, repo.uid, teamId);
  const second = await project(team);
  const task = await second.read<Task>('tasks', 'design');
  await team.editTask(task, { ...task, title: 'Only in team' });
  await saveBaseline(team, await second.graph(), v1, id);
  const other = await confirmedVersion(team, await second.read<Baseline>('baselines', id));
  expect(other.items.find((t) => t.id === 'design')?.title).toBe('Only in team');
  expect((await confirmedVersion(repo, header)).items.find((t) => t.id === 'design')?.title).toBe(
    'Design',
  );
  expect(await readBaseline(repo, id)).toEqual(a);
});
