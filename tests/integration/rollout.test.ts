import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  getDocFromServer,
  getCountFromServer,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { it, expect } from 'vitest';
import { accessRef, changeAccount, createTeam } from '@/data/access';
import { Repository } from '@/data/repository';
import { saveBaseline, readBaseline } from '@/data/baselines';
import { applySchedule } from '@/data/scheduling';
import { saveReview } from '@/data/reviews';
import { profileRef, saveUsername } from '@/data/profile';
import { previewSchedule } from '@/domain/scheduling';
import type { AccountAccess } from '@/domain/workspaces';
import type { Task } from '@/domain/types';
import { client, resetData } from './helpers';
import { project, range } from './planning-fixture';

const denied = (p: Promise<unknown>) =>
  expect(p).rejects.toMatchObject({ code: 'permission-denied' });

// Change only the emulator's Rules. All access goes through normally authenticated
// clients and the same data survives every transition.
async function rules(access = 'teams', planning = 'full', assignment = 'enabled') {
  const contents = await readFile('.firebase/firestore.emulator.rules', 'utf8');
  const rules = contents
    .replace("accessMode() { return 'teams'", `accessMode() { return '${access}'`)
    .replace("planningMode() { return 'full'", `planningMode() { return '${planning}'`)
    .replace("assignmentMode() { return 'enabled'", `assignmentMode() { return '${assignment}'`);
  const env = await initializeTestEnvironment({
    projectId: 'demo-iterday',
    firestore: { host: '127.0.0.1', port: 8080, rules },
  });
  await env.cleanup();
}

it('freezes features independently and restores access without rewriting any workspace', async () => {
  await resetData();
  const [owner, guest] = await Promise.all([client(), client('demo-guest')]);
  try {
    const uid = guest.repo.uid;
    await changeAccount(owner.repo, uid, null, 'invite');
    const invite = (await getDocFromServer(accessRef(guest.db, uid))).data() as AccountAccess;
    await changeAccount(guest.repo, uid, invite, 'accept');
    const original = await project(owner.repo);
    const personal = await project(guest.repo, false);
    const originalGraph = await original.graph();
    const personalGraph = await personal.graph();
    await saveReview(
      owner.repo,
      'daily',
      '2027-03-08',
      { achievements: '', blockers: '', notes: 'Original private text', nextFocus: '' },
      { tasksCreated: 3, todo: 3, doing: 0, done: 0 },
      null,
    );
    const journal = () => original.read('reviews', 'daily_2027-03-08');
    const saved = await journal();
    const teamId = await createTeam(guest.repo, 'Roadmap');
    const team = new Repository(guest.db, uid, teamId);
    const shared = await project(team);
    const task = () => shared.read<Task>('tasks', 'build');
    const input = {
      title: 'Build',
      storyId: 'delivery',
      priority: 'high' as const,
      assigneeUid: uid,
    };
    await team.editTask(await task(), input);
    const assigned = await task();
    const id = await saveBaseline(team, await shared.graph(), { name: 'Original', reason: '' });
    const baseline = await readBaseline(team, id);
    const title = 'Still editable';

    await rules('teams', 'schedule', 'read-only');
    await denied(team.editTask(assigned, { ...input, assigneeUid: null }));
    await denied(saveBaseline(team, await shared.graph(), { name: 'Frozen', reason: '' }));
    await team.editTask(assigned, { ...input, title });
    expect(await task()).toMatchObject({ ...input, title });
    expect(await readBaseline(team, id)).toEqual(baseline);

    await rules('teams', 'read-only');
    const graph = await shared.graph();
    await denied(
      applySchedule(team, previewSchedule(graph, { taskId: 'design', plan: range(1, 5) })),
    );
    await denied(applySchedule(team, previewSchedule(graph, { taskId: 'qa', predecessors: [] })));
    await denied(
      updateDoc(team.ref('tasks', 'build'), { storyId: 'plan', updatedAt: serverTimestamp() }),
    );
    await denied(deleteDoc(team.ref('tasks', 'build')));
    expect(await shared.graph()).toEqual(graph);

    await rules('personal');
    const guestName = await saveUsername(guest.repo, null, 'Personal name');
    await denied(shared.graph());
    await denied(getCountFromServer(team.collection('tasks')));
    await denied(readBaseline(team, id));
    expect(await personal.graph()).toEqual(personalGraph);
    await rules('owner');
    await denied(getDocFromServer(profileRef(guest.db, uid)));
    await denied(saveUsername(guest.repo, guestName, 'Unavailable'));
    const ownerName = await saveUsername(owner.repo, null, 'Owner name');
    await denied(personal.graph());
    await denied(getDocFromServer(accessRef(guest.db, uid)));
    expect(await original.graph()).toEqual(originalGraph);
    expect(await journal()).toEqual(saved);
    await rules('invalid');
    await denied(getDocFromServer(profileRef(owner.db, owner.repo.uid)));
    await denied(original.graph());

    await rules();
    expect((await getDocFromServer(profileRef(owner.db, owner.repo.uid))).data()).toEqual(
      ownerName,
    );
    expect((await getDocFromServer(profileRef(guest.db, uid))).data()).toEqual(guestName);
    expect(await personal.graph()).toEqual(personalGraph);
    expect(await shared.graph()).toEqual(graph);
    expect(await readBaseline(team, id)).toEqual(baseline);
    expect(await original.graph()).toEqual(originalGraph);
    expect(await journal()).toEqual(saved);
  } finally {
    await Promise.all([owner.close(), guest.close()]);
    await rules();
  }
}, 60000);
