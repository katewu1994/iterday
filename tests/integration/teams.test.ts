import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocFromServer,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import {
  accessRef,
  changeAccount,
  changeTeam,
  createTeam,
  memberRef,
  membershipsQuery,
  teamRef,
} from '@/data/access';
import { prepareDeletion, deleteEntities } from '@/data/entity-deletion';
import { taskQueries, childQueries } from '@/data/queries';
import { Repository } from '@/data/repository';
import { ConfirmLinkMove } from '@/data/dependency-moves';
import { range, project } from './planning-fixture';
import { moveTask, saveTask } from '@/data/task-mutations';
import { saveReview } from '@/data/reviews';
import { profileRef, saveUsername, teamNameRef } from '@/data/profile';
import { migrateTaskStatusTimes } from '@/data/status-times-migration';
import type { AccountAccess, Team, TeamMember } from '@/domain/workspaces';
import type { Task } from '@/domain/types';
import { client, resetData } from './helpers';

type Session = Awaited<ReturnType<typeof client>>;
let owner: Session;
let a: Session;
let b: Session;
const id = 'delivery';
const read = async <T>(ref: DocumentReference) => (await getDocFromServer(ref)).data() as T;
const team = (c: Session, tid = id) => new Repository(c.db, c.repo.uid, tid);
const current = (c: Session = owner, tid = id) => read<Team>(teamRef(c.db, tid));
const access = (c: Session) => read<AccountAccess>(accessRef(c.db, c.repo.uid));
const denied = (promise: Promise<unknown>) =>
  expect(promise).rejects.toMatchObject({ code: 'permission-denied' });
async function activate(c: Session) {
  await changeAccount(owner.repo, c.repo.uid, null, 'invite');
  await changeAccount(c.repo, c.repo.uid, await access(c), 'accept');
}
async function add(c: Session, actor = owner, tid = id) {
  return changeTeam(team(actor, tid), await current(actor, tid), {
    type: 'add',
    uid: c.repo.uid,
  });
}
async function setup() {
  await activate(a);
  await createTeam(owner.repo, 'Delivery', id);
  await add(a);
}
beforeEach(async () => {
  await resetData();
  [owner, a, b] = await Promise.all([client(), client('demo-alex'), client('demo-bea')]);
});
afterEach(async () => {
  await Promise.all([owner, a, b].map((c) => c.close()));
});

describe('approved accounts and team membership through the Google emulators', () => {
  it('shares one name across teams only while a common membership exists', async () => {
    await setup();
    await activate(b);
    const uid = a.repo.uid;
    const firstTeam = teamNameRef(owner.db, uid);
    const secondTeam = teamNameRef(b.db, uid);
    await denied(getDocFromServer(secondTeam));
    await denied(getDocFromServer(teamNameRef(owner.db, b.repo.uid)));
    await createTeam(b.repo, 'Second', 'second');
    await add(a, b, 'second');
    await denied(getDocFromServer(profileRef(b.db, uid)));
    await denied(getDocFromServer(teamNameRef(owner.db, b.repo.uid)));
    const first = await saveUsername(a.repo, null, '山田 🌸');
    for (const ref of [firstTeam, secondTeam])
      expect(await read(ref)).toEqual({ username: '山田 🌸' });
    await add(owner, b, 'second');
    await changeTeam(team(owner), await current(), { type: 'remove', uid });
    expect(await read(firstTeam)).toEqual({ username: '山田 🌸' });
    await changeAccount(owner.repo, b.repo.uid, await access(b), 'suspend');
    await denied(getDocFromServer(secondTeam));
    await changeAccount(owner.repo, b.repo.uid, await access(b), 'resume');
    await changeTeam(team(a, 'second'), await current(a, 'second'), { type: 'remove', uid });
    await denied(getDocFromServer(firstTeam));
    await denied(getDocFromServer(secondTeam));
    await denied(
      setDoc(
        doc(a.db, 'teamNameAccess', uid),
        { teamId: 'second', teams: arrayUnion('second') },
        { merge: true },
      ),
    );
    await saveUsername(a.repo, first, null);
    await add(a);
    expect(await read(firstTeam)).toEqual({ username: uid });
    await denied(getDocFromServer(secondTeam));
  });

  it('rejects leaked directories, team aliases, forged names and stale membership links', async () => {
    await setup();
    await activate(b);
    const uid = a.repo.uid;
    const shared = teamNameRef(a.db, uid);
    const link = doc(a.db, 'teamNameAccess', uid);
    const guest = b.repo.uid;
    const teamDoc = teamRef(owner.db, id);
    const actor = memberRef(owner.db, id, uid);
    expect(await read(actor)).not.toHaveProperty('nickname');
    await denied(getDocsFromServer(collection(owner.db, 'teamNames')));
    await denied(getDocsFromServer(collection(a.db, 'teamNameAccess')));
    await denied(getDocFromServer(link));
    await denied(getDocFromServer(doc(owner.db, 'teamNameAccess', uid)));
    await denied(deleteDoc(link));
    await denied(deleteDoc(shared));
    await denied(setDoc(teamNameRef(owner.db, uid), { username: 'Changed by manager' }));
    await denied(setDoc(shared, { username: 'Other' }));
    await denied(setDoc(shared, { username: uid, email: 'user@example.test' }));
    await denied(setDoc(link, { teamId: id, teams: [id, 'other'] }));
    await denied(setDoc(link, { teamId: id, teams: [id] }));
    await denied(setDoc(doc(b.db, 'teamNameAccess', guest), { teamId: id, teams: [id] }));
    await denied(setDoc(doc(owner.db, 'teamNameAccess', guest), { teamId: id, teams: [id] }));
    await denied(getDocFromServer(teamNameRef(b.db, uid)));
    const touch = { updatedAt: serverTimestamp(), lastOperationId: 'forged' };
    const rename = writeBatch(owner.db);
    rename.update(teamDoc, touch);
    rename.update(actor, { nickname: 'Team name', updatedAt: serverTimestamp() });
    await denied(rename.commit());
    const remove = writeBatch(owner.db);
    remove.update(teamDoc, touch);
    remove.delete(actor);
    await denied(remove.commit());
    const addAlias = writeBatch(owner.db);
    addAlias.update(teamDoc, touch);
    addAlias.set(memberRef(owner.db, id, guest), {
      uid: guest,
      teamId: id,
      role: 'member',
      nickname: 'Alias',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAlias.set(
      doc(owner.db, 'teamNameAccess', guest),
      { teamId: id, teams: arrayUnion(id) },
      { merge: true },
    );
    await denied(addAlias.commit());
    expect(await read(teamNameRef(owner.db, uid))).toEqual({ username: uid });
  });

  it('keeps the profile private and shares only the unified username with teammates', async () => {
    const uid = a.repo.uid;
    const mine = profileRef(a.db, uid);
    await denied(getDocFromServer(mine));
    await denied(saveUsername(a.repo, null, 'Unapproved'));
    await setup();
    expect(await read(teamNameRef(owner.db, uid))).toEqual({ username: uid });
    expect(await read(teamNameRef(a.db, owner.repo.uid))).toEqual({ username: owner.repo.uid });
    const originalMember = await read<TeamMember>(memberRef(a.db, id, uid));
    expect((await getDocFromServer(mine)).exists()).toBe(false);
    const saved = await saveUsername(a.repo, null, '  遥 Kai  ', 'first');
    expect(saved?.username).toBe('遥 Kai');
    expect(await read(teamNameRef(owner.db, uid))).toEqual({ username: '遥 Kai' });
    expect((await getDocFromServer(mine)).data()).toEqual(saved);
    expect(await read<TeamMember>(memberRef(a.db, id, uid))).toEqual(originalMember);
    await denied(getDocFromServer(profileRef(owner.db, uid)));
    await denied(
      updateDoc(profileRef(owner.db, uid), {
        username: 'Other',
        lastOperationId: 'other',
        updatedAt: serverTimestamp(),
      }),
    );
    await denied(getDocFromServer(doc(a.db, 'teams', id, 'settings', 'profile')));
    await changeAccount(owner.repo, uid, await access(a), 'suspend');
    await denied(getDocFromServer(mine));
    await denied(saveUsername(a.repo, saved, 'Suspended'));
    await changeAccount(owner.repo, uid, await access(a), 'resume');
    expect((await getDocFromServer(mine)).data()).toEqual(saved);
  });

  it('deduplicates name changes, rejects stale saves and can reset to a computed default', async () => {
    const repo = owner.repo;
    const ref = profileRef(owner.db, repo.uid);
    expect(await saveUsername(repo, null, null)).toBeNull();
    expect((await getDocFromServer(ref)).exists()).toBe(false);
    const first = await saveUsername(repo, null, 'Alice', 'initial');
    expect(await saveUsername(repo, null, 'Alice', 'initial')).toEqual(first);
    await expect(saveUsername(repo, null, 'Bob', 'initial')).rejects.toThrow(/changed/);
    await expect(saveUsername(repo, null, 'Bob')).rejects.toThrow(/changed/);
    const other = await client();
    try {
      const result = await Promise.allSettled([
        saveUsername(repo, first, 'Alice 1'),
        saveUsername(other.repo, first, 'Alice 2'),
      ]);
      expect(result.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
      const latest = (await getDocFromServer(ref)).data() as NonNullable<typeof first>;
      expect(['Alice 1', 'Alice 2']).toContain(latest.username);
      await expect(saveUsername(repo, first, null)).rejects.toThrow(/changed/);
      const reset = await saveUsername(repo, latest, null, 'reset');
      expect(reset?.username).toBeNull();
      expect(reset?.createdAt).toEqual(first?.createdAt);
      expect(await saveUsername(repo, latest, null, 'reset')).toEqual(reset);
      expect((await getDocFromServer(ref)).data()).toEqual(reset);
    } finally {
      await other.close();
    }
  });

  it('keeps enrollment separate from a team, with expiring, non-replayable invitations and suspension', async () => {
    const uid = a.repo.uid;
    expect(await access(a)).toBeUndefined();
    await denied(a.repo.createEpic({ title: 'Not approved' }, 1));
    await denied(changeAccount(a.repo, uid, null, 'invite'));
    await denied(getDocsFromServer(collection(a.db, 'accountAccess')));
    await changeAccount(owner.repo, uid, null, 'invite', 'initial');
    const invitation = await access(a);
    await denied(a.repo.createEpic({ title: 'Not yet' }, 1));
    await denied(getDocFromServer(accessRef(b.db, uid)));
    await denied(
      updateDoc(accessRef(a.db, uid), {
        status: 'active',
        expiresAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await changeAccount(owner.repo, uid, invitation, 'revoke');
    await expect(changeAccount(a.repo, uid, invitation, 'accept')).rejects.toThrow();
    await changeAccount(owner.repo, uid, await access(a), 'invite');
    await expect(changeAccount(a.repo, uid, invitation, 'accept')).rejects.toThrow();
    await changeAccount(a.repo, uid, await access(a), 'accept');
    const personal = await a.repo.createEpic({ title: 'My personal project' }, 1);
    await denied(getDocFromServer(doc(owner.db, 'users', uid, 'epics', personal)));
    await denied(changeAccount(a.repo, b.repo.uid, null, 'invite'));
    await createTeam(a.repo, 'Independent', id);
    await denied(getDocFromServer(teamRef(owner.db, id)));
    await denied(getDocsFromServer(team(owner).collection('tasks')));
    await denied(getCountFromServer(team(owner).collection('tasks')));
    await denied(getCountFromServer(collection(owner.db, 'users', uid, 'epics')));
    await changeAccount(owner.repo, uid, await access(a), 'suspend');
    await denied(getDocFromServer(a.repo.ref('epics', personal)));
    await denied(getDocFromServer(teamRef(a.db, id)));
    await denied(changeAccount(a.repo, uid, await access(a), 'resume'));
    await changeAccount(owner.repo, uid, await access(a), 'resume');
    expect(await read(a.repo.ref('epics', personal))).toMatchObject({
      title: 'My personal project',
    });
    expect((await current(a)).ownerUid).toBe(uid);
  });

  it('rejects expired enrollment at the server, including a direct attempt to accept without the UI', async () => {
    const uid = a.repo.uid;
    const expiresAt = Timestamp.fromMillis(Date.now() + 1200);
    const record = {
      uid,
      status: 'invited',
      invitationId: 'initial',
      lastOperationId: 'initial',
      expiresAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(accessRef(owner.db, uid), record);
    const invitation = await access(a);
    await expect
      .poll(() => Date.now(), { interval: 100, timeout: 4000 })
      .toBeGreaterThan(expiresAt.toMillis() + 50);
    await expect(changeAccount(a.repo, uid, invitation, 'accept')).rejects.toThrow('unavailable');
    await denied(
      updateDoc(accessRef(a.db, uid), {
        status: 'active',
        updatedAt: serverTimestamp(),
        lastOperationId: 'accept-expired',
      }),
    );
    await denied(a.repo.createEpic({ title: 'Expired' }, 1));
    await changeAccount(owner.repo, uid, invitation, 'invite');
    await changeAccount(a.repo, uid, await access(a), 'accept');
    expect((await access(a)).status).toBe('active');
  });

  it('adds approved members directly, prevents role escalation and invalidates stale grants', async () => {
    await setup();
    const alice = team(a);
    const lead = team(owner);
    await denied(add(b));
    await activate(b);
    const baseline = await current();
    await expect(add(b, a)).rejects.toThrow('role');
    await denied(
      setDoc(memberRef(b.db, id, b.repo.uid), { teamId: id, uid: b.repo.uid, role: 'admin' }),
    );
    const bad = writeBatch(a.db);
    bad.update(teamRef(a.db, id), { updatedAt: serverTimestamp(), lastOperationId: 'bad' });
    bad.update(memberRef(a.db, id, a.repo.uid), { role: 'admin', updatedAt: serverTimestamp() });
    await denied(bad.commit());
    await changeTeam(lead, baseline, { type: 'role', uid: a.repo.uid, role: 'admin' });
    const before = await read<TeamMember>(memberRef(owner.db, id, a.repo.uid));
    expect(await add(a)).toBe('already-member');
    expect(await read(memberRef(owner.db, id, a.repo.uid))).toEqual(before);
    const prior = await current(a);
    await changeTeam(alice, prior, { type: 'add', uid: b.repo.uid }, 'add-bea');
    expect((await current(b)).name).toBe('Delivery');
    const memberships = (await getDocsFromServer(membershipsQuery(b.db, b.repo.uid))).docs;
    expect(memberships.map((d) => d.data().teamId)).toEqual([id]);
    await denied(getDocsFromServer(collectionGroup(b.db, 'teamMembers')));
    await denied(getDocFromServer(accessRef(a.db, b.repo.uid)));
    await changeTeam(alice, await current(a), { type: 'remove', uid: b.repo.uid });
    await denied(getDocFromServer(teamRef(b.db, id)));
    await expect(
      changeTeam(alice, prior, { type: 'add', uid: b.repo.uid }, 'add-bea'),
    ).rejects.toThrow();
    expect((await getDocsFromServer(membershipsQuery(b.db, b.repo.uid))).empty).toBe(true);
    await expect(
      changeTeam(lead, await current(), { type: 'remove', uid: owner.repo.uid }),
    ).rejects.toThrow('Transfer');
    await changeTeam(lead, await current(), { type: 'transfer', uid: a.repo.uid });
    expect((await current()).ownerUid).toBe(a.repo.uid);
    expect((await read<TeamMember>(memberRef(owner.db, id, a.repo.uid))).role).toBe('member');
    await denied(
      updateDoc(teamRef(owner.db, id), {
        ownerUid: owner.repo.uid,
        updatedAt: serverTimestamp(),
        lastOperationId: 'self',
      }),
    );
    await changeTeam(alice, await current(a), { type: 'archive', archived: true });
    await denied(alice.createEpic({ title: 'Closed' }, 1));
    await changeTeam(lead, await current(), { type: 'remove', uid: owner.repo.uid });
    await denied(getDocFromServer(teamRef(owner.db, id)));
    await changeTeam(alice, await current(a), { type: 'archive', archived: false });
    expect((await current(a)).archived).toBe(false);
  });

  it('isolates identical IDs and private reviews, including when a member leaves', async () => {
    await setup();
    const other = team(owner, 'second');
    await createTeam(owner.repo, 'Private team', 'second');
    const shared = team(owner);
    const alice = team(a);
    for (const [n, repo] of [owner.repo, a.repo, other, shared].entries()) {
      await repo.createEpic({ title: `Project ${n}` }, 1, 'epic');
      await repo.createStory({ title: 'Work', epicId: 'epic', status: 'active' }, 'story');
      await repo.createTask({ title: `Task ${n}`, priority: 'low', storyId: 'story' }, 1, 'task');
      await saveReview(
        repo,
        'daily',
        '2027-03-08',
        { achievements: '', blockers: '', notes: `Private ${n}`, nextFocus: '' },
        { tasksCreated: 1, todo: 1, doing: 0, done: 0 },
        null,
      );
    }
    const original = await read<Task>(owner.repo.ref('tasks', 'task'));
    expect(original.assigneeUid).toBeUndefined();
    const sharedTask = await read<Task>(alice.ref('tasks', 'task'));
    expect(sharedTask.title).toBe('Task 3');
    expect(sharedTask.assigneeUid).toBeNull();
    const reviewId = 'daily_2027-03-08';
    expect((await getDocFromServer(alice.ref('reviews', reviewId))).exists()).toBe(false);
    await saveReview(
      alice,
      'daily',
      '2027-03-08',
      { achievements: '', blockers: '', notes: 'Only Alex', nextFocus: '' },
      { tasksCreated: 1, todo: 1, doing: 0, done: 0 },
      null,
    );
    await denied(
      getDocFromServer(doc(owner.db, 'users', a.repo.uid, 'teamJournals', id, 'reviews', reviewId)),
    );
    await denied(getDocsFromServer(collection(a.db, 'teams', id, 'reviews')));
    await denied(getDocFromServer(team(a, 'second').ref('tasks', 'task')));
    await denied(deleteDoc(alice.ref('tasks', 'task')));
    const deletion = await prepareDeletion(shared, { kind: 'task', entity: sharedTask });
    await expect(deleteEntities(other, deletion)).rejects.toThrow();
    await changeTeam(shared, await current(), { type: 'remove', uid: a.repo.uid });
    await denied(getDocFromServer(alice.ref('tasks', 'task')));
    expect(await read(alice.ref('reviews', reviewId))).toMatchObject({ notes: 'Only Alex' });
    await denied(
      updateDoc(alice.ref('reviews', reviewId), {
        notes: 'Not allowed',
        updatedAt: serverTimestamp(),
      }),
    );
    await deleteEntities(shared, deletion);
    await migrateTaskStatusTimes(owner.repo);
    expect(await read(owner.repo.ref('tasks', 'task'))).toEqual(original);
    expect(await read(owner.repo.ref('reviews', reviewId))).toMatchObject({ notes: 'Private 0' });
    expect(await read(other.ref('tasks', 'task'))).toMatchObject({ title: 'Task 2' });
    expect(await read(shared.ref('reviews', reviewId))).toMatchObject({ notes: 'Private 3' });
  });

  it('serializes competing administrators, rejects demoted or replayed grants and prevents a dual owner', async () => {
    await setup();
    await activate(b);
    const lead = team(owner),
      admin = team(a);
    await changeTeam(lead, await current(), { type: 'role', uid: a.repo.uid, role: 'admin' });
    const prior = await current();
    const action = { type: 'add' as const, uid: b.repo.uid };
    const outcomes = await Promise.all([
      changeTeam(lead, prior, action, 'lead-add'),
      changeTeam(admin, prior, action, 'admin-add'),
    ]);
    expect(outcomes.sort()).toEqual(['already-member', 'saved']);
    const record = await read<TeamMember>(memberRef(owner.db, id, b.repo.uid));
    expect(record.role).toEqual('member');
    await changeTeam(lead, await current(), { type: 'remove', uid: b.repo.uid });
    const pending = await current(a);
    await changeTeam(lead, pending, { type: 'role', uid: a.repo.uid, role: 'member' });
    await expect(changeTeam(admin, pending, action, 'queued')).rejects.toThrow();
    await expect(changeTeam(admin, prior, action, 'admin-add')).rejects.toThrow();
    expect((await getDocFromServer(memberRef(owner.db, id, b.repo.uid))).exists()).toBe(false);

    const transfer = await current();
    const race = await Promise.allSettled([
      changeTeam(lead, transfer, { type: 'transfer', uid: a.repo.uid }),
      changeTeam(admin, transfer, { type: 'remove', uid: a.repo.uid }),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const winner = await current();
    expect([a.repo.uid, owner.repo.uid]).toContain(winner.ownerUid);
    expect(await read(memberRef(owner.db, id, winner.ownerUid))).toMatchObject({ role: 'member' });
    expect((await getDocFromServer(memberRef(owner.db, id, a.repo.uid))).exists()).toBe(
      winner.ownerUid === a.repo.uid,
    );
  });

  it('chooses one concurrent assignee, preserves the result when the losing client retries, and restores labels on re-entry', async () => {
    await setup();
    const lead = team(owner),
      alice = team(a);
    const epicId = await lead.createEpic({ title: 'Team assignment' }, 1);
    const storyId = await lead.createStory({ epicId, title: 'Sprint', status: 'active' });
    const input = { title: 'Review', priority: 'medium' as const, storyId };
    const tid = await lead.createTask(input, 1);
    const before = await read<Task>(lead.ref('tasks', tid));
    const contestants = [lead, alice];
    const claim = (repo: Repository) =>
      repo.editTask(before, { ...input, assigneeUid: repo.uid }, 'claim-' + repo.uid);
    const results = await Promise.allSettled(contestants.map(claim));
    const winner = results.findIndex((r) => r.status === 'fulfilled');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(claim(contestants[1 - winner])).rejects.toThrow();
    await claim(contestants[winner]);
    const after = await read<Task>(alice.ref('tasks', tid));
    expect(after.assigneeUid).toBe(contestants[winner].uid);
    expect(after.statusChangedAt).toEqual(before.statusChangedAt);
    await lead.editTask(after, { ...input, assigneeUid: alice.uid });
    const held = await read<Task>(lead.ref('tasks', tid));
    await changeTeam(lead, await current(), { type: 'remove', uid: alice.uid });
    await denied(alice.editTask(held, { ...input, assigneeUid: null }));
    expect(
      (await getDocsFromServer(taskQueries(lead, [storyId], 'todo', 'unassigned')[0])).empty,
    ).toBe(true);
    await add(a);
    expect(
      (await getDocsFromServer(taskQueries(alice, [storyId], 'todo', 'mine')[0])).docs[0].data(),
    ).toEqual(held);
  });

  it('allows a member to move linked work, change its status and reassign it together after a scoped preview', async () => {
    await setup();
    await activate(b);
    await add(b);
    const alice = team(a);
    const { graph } = await project(alice);
    const before = await graph();
    const old = before.tasks.find((t) => t.id === 'build')!;
    const second = await alice.createEpic({ title: 'Second release' }, 2);
    const storyId = await alice.createStory({
      title: 'Deferred',
      status: 'active',
      epicId: second,
    });
    const input = {
      storyId,
      title: 'Reassigned',
      priority: 'high' as const,
      description: 'Keep the plan',
      dueDate: '2027-03-29',
      assigneeUid: b.repo.uid,
    };
    const prompt = await saveTask(alice, old, input, 'doing', []).catch(
      (e) => e as ConfirmLinkMove,
    );
    if (!(prompt instanceof ConfirmLinkMove)) throw new Error('Missing move preview');
    expect(prompt.preview.disconnect).toHaveLength(2);
    expect((await graph()).dependencies).toEqual(before.dependencies);
    await saveTask(alice, old, input, 'doing', [], 'move-confirmed', prompt.preview);
    const moved = await read<Task>(alice.ref('tasks', old.id));
    expect(moved).toMatchObject({ ...input, ...range(4, 5), status: 'doing' });
    expect(moved.firstStartedAt).toEqual(moved.statusChangedAt?.doing);
    expect((await graph()).dependencies).toEqual([]);
    const unchanged = await alice.createTask(
      { ...input, title: 'Other task', plan: { ...range(4, 5), startNoEarlierThan: '2027-03-01' } },
      2,
    );
    expect(await read<Task>(team(b).ref('tasks', unchanged))).toMatchObject({
      ...range(4, 5),
      startNoEarlierThan: '2027-03-01',
      assigneeUid: b.repo.uid,
    });
  });

  it('filters, assigns and reassigns without changing the shared order, clocks or deadline', async () => {
    await setup();
    await activate(b);
    const lead = team(owner),
      alice = team(a);
    const epicId = await lead.createEpic({ title: 'Delivery' }, 1);
    const storyId = await lead.createStory({ title: 'Sprint', epicId, status: 'active' });
    const input = { storyId, title: 'Ship', dueDate: '2027-03-09', priority: 'high' as const };
    const taskId = await lead.createTask(input, 17);
    const task = () => read<Task>(alice.ref('tasks', taskId));
    const t = await task();
    await expect(lead.editTask(t, { ...input, assigneeUid: b.repo.uid })).rejects.toThrow();
    await denied(
      updateDoc(lead.ref('tasks', taskId), {
        assigneeUid: b.repo.uid,
        updatedAt: serverTimestamp(),
      }),
    );
    await lead.editTask(t, { ...input, assigneeUid: a.repo.uid });
    const assigned = await task();
    expect(assigned).toMatchObject({
      ...t,
      updatedAt: assigned.updatedAt,
      assigneeUid: a.repo.uid,
    });
    expect((await getDocsFromServer(taskQueries(alice, [storyId], 'todo', 'mine')[0])).size).toBe(
      1,
    );
    expect(
      (await getDocsFromServer(childQueries(lead, 'tasks', storyId, false, 'unassigned')[0])).empty,
    ).toBe(true);
    await saveTask(alice, assigned, { ...input, assigneeUid: null }, 'doing', []);
    const started = await task();
    expect(started.firstStartedAt).toEqual(started.statusChangedAt?.doing);
    await moveTask(alice, started, 'done', []);
    await moveTask(alice, await task(), 'doing', []);
    expect((await task()).firstStartedAt).toEqual(started.firstStartedAt);
    expect(
      (await getDocsFromServer(taskQueries(alice, [storyId], 'doing', 'unassigned')[0])).size,
    ).toBe(1);
    await lead.editTask(await task(), { ...input, assigneeUid: a.repo.uid });
    await changeAccount(owner.repo, a.repo.uid, await access(a), 'suspend');
    await denied(lead.createTask({ ...input, assigneeUid: a.repo.uid }, 19));
    await denied(getDocFromServer(alice.ref('tasks', taskId)));
    await changeTeam(lead, await current(), { type: 'remove', uid: a.repo.uid });
    await lead.editTask(await read<Task>(lead.ref('tasks', taskId)), {
      ...input,
      title: 'Retained',
    });
    expect(await read(lead.ref('tasks', taskId))).toMatchObject({
      title: 'Retained',
      assigneeUid: a.repo.uid,
    });
  });
});
