import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { it, expect } from 'vitest';
import { signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { DEMO_PROJECT_ID, DEMO_TEST_UID, EMULATORS, runtimeConfig } from '@/lib/config';
import {
  allowedSession,
  signInWithTestPassword,
  TEST_EMAIL,
} from '@/features/auth/test-credentials';
import {
  accessRef,
  changeAccount,
  changeTeam,
  createTeam,
  memberRef,
  membershipsQuery,
  teamRef,
} from '@/data/access';
import { profileRef, saveUsername, teamNameRef } from '@/data/profile';
import { Repository } from '@/data/repository';
import { saveReview } from '@/data/reviews';
import { ConfirmLinkMove } from '@/data/dependency-moves';
import { moveTask, saveTask } from '@/data/task-mutations';
import type { Task } from '@/domain/types';
import type { Team } from '@/domain/workspaces';
import { client, resetData } from './helpers';
import { passwordFixture } from './password-fixture';
import { project } from './planning-fixture';

it('scopes the pre-provisioned login to its Personal data and member teams until revoked', async () => {
  await resetData();
  const credentials = await passwordFixture();
  const config = runtimeConfig({}, 'emulator', 'localhost');
  const [owner, test] = await Promise.all([client(), client('demo-login')]);
  const { auth, db } = test;
  const denied = (p: Promise<unknown>) =>
    expect(p).rejects.toMatchObject({ code: 'permission-denied' });
  const original = await readFile('.firebase/firestore.emulator.rules', 'utf8');
  const rules = async (source: string) => {
    const env = await initializeTestEnvironment({
      projectId: DEMO_PROJECT_ID,
      firestore: { host: '127.0.0.1', port: EMULATORS.firestore, rules: source },
    });
    await env.cleanup();
  };
  try {
    await signOut(auth);
    for (const input of [
      { ...credentials, account: 'demo-owner' },
      { ...credentials, password: crypto.randomUUID() },
    ]) {
      await expect(signInWithTestPassword(auth, input, config)).rejects.toThrow('Incorrect');
      expect(auth.currentUser).toBeNull();
    }
    const { user } = await signInWithTestPassword(auth, credentials, config);
    const { uid } = user;
    const token = await user.getIdTokenResult();
    expect(token.signInProvider).toBe('password');
    expect(user.email).toBe(TEST_EMAIL);
    expect(uid).toBe(DEMO_TEST_UID);
    expect(allowedSession(config, uid, token.signInProvider, token.claims.email)).toBe(true);
    expect(uid).not.toBe(owner.repo.uid);
    const repo = new Repository(
      db,
      uid,
      null,
      () => auth.currentUser?.uid === uid,
      undefined,
      'full',
      credentials.account,
    );
    const teamId = await createTeam(owner.repo, 'Separate team');
    await denied(getDocFromServer(accessRef(db, uid)));
    await denied(getDocsFromServer(collection(db, 'accountAccess')));
    await denied(changeAccount(owner.repo, uid, null, 'invite'));
    await denied(getDocFromServer(profileRef(db, owner.repo.uid)));
    await denied(getDocFromServer(teamNameRef(db, owner.repo.uid)));
    await denied(getDocsFromServer(collection(db, 'users', owner.repo.uid, 'tasks')));
    const memberships = () => getDocsFromServer(membershipsQuery(db, uid));
    expect((await memberships()).empty).toBe(true);
    await denied(getDocFromServer(teamRef(db, teamId)));
    await denied(
      setDoc(memberRef(db, teamId, uid), {
        uid,
        teamId,
        role: 'member',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await denied(getDocsFromServer(membershipsQuery(db, owner.repo.uid)));
    await denied(changeAccount(repo, 'demo-other', null, 'invite'));
    const saved = await saveUsername(repo, null, 'Test name');
    await denied(getDocFromServer(profileRef(owner.db, uid)));
    const personal = await repo.createEpic({ title: 'Test workspace' }, 1024);
    await denied(getDocFromServer(doc(owner.db, 'users', uid, 'epics', personal)));
    const ownTeam = await createTeam(repo, 'Password team');
    const current = async (r: Repository) =>
      (await getDocFromServer(teamRef(r.db, r.teamId!))).data() as Team;
    const lead = new Repository(db, uid, ownTeam);
    const other = new Repository(owner.db, owner.repo.uid, teamId);
    const shared = new Repository(db, uid, teamId);
    expect((await current(lead)).ownerUid).toBe(uid);
    await denied(getDocFromServer(teamRef(owner.db, ownTeam)));
    expect((await getDocFromServer(lead.ref('epics', personal))).exists()).toBe(false);
    await changeTeam(lead, await current(lead), { type: 'add', uid: owner.repo.uid });
    await denied(changeTeam(lead, await current(lead), { type: 'add', uid: 'demo-unapproved' }));
    expect((await getDocFromServer(teamNameRef(owner.db, uid))).data()?.username).toBe('Test name');
    await denied(getDocFromServer(profileRef(owner.db, uid)));
    await denied(getDocFromServer(teamRef(db, teamId)));
    await changeTeam(other, await current(other), { type: 'add', uid });
    expect((await memberships()).size).toBe(2);
    await expect(
      changeTeam(shared, await current(shared), { type: 'role', uid, role: 'admin' }),
    ).rejects.toThrow('Your current team role');
    await denied(
      updateDoc(memberRef(db, teamId, uid), { role: 'admin', updatedAt: serverTimestamp() }),
    );
    await denied(
      updateDoc(teamRef(db, teamId), {
        ownerUid: uid,
        updatedAt: serverTimestamp(),
        lastOperationId: shared.newId(),
      }),
    );
    const epicId = await other.createEpic({ title: 'Release' }, 1024);
    const storyId = await shared.createStory({ title: 'Check', epicId, status: 'active' });
    const taskId = await other.createTask(
      { title: 'Review', storyId, priority: 'medium', assigneeUid: uid },
      1024,
    );
    const assigned = shared.ref('tasks', taskId);
    await moveTask(shared, (await getDocFromServer(assigned)).data() as Task, 'doing');
    expect((await getDocFromServer(other.ref('tasks', taskId))).data()).toMatchObject({
      assigneeUid: uid,
      status: 'doing',
    });
    await saveReview(
      shared,
      'daily',
      '2027-03-08',
      { achievements: '', blockers: '', notes: 'Private', nextFocus: '' },
      { tasksCreated: 1, todo: 1, doing: 1, done: 0 },
      null,
    );
    await denied(
      getDocFromServer(
        doc(owner.db, 'users', uid, 'teamJournals', teamId, 'reviews', 'daily_2027-03-08'),
      ),
    );
    await changeTeam(other, await current(other), { type: 'remove', uid });
    await denied(getDocFromServer(assigned));
    expect((await memberships()).size).toBe(1);
    expect((await getDocFromServer(shared.ref('reviews', 'daily_2027-03-08'))).data()?.notes).toBe(
      'Private',
    );
    await signOut(auth);
    expect((await signInWithTestPassword(auth, credentials, config)).user.uid).toBe(uid);
    expect((await getDocFromServer(teamNameRef(db, uid))).data()).toEqual({
      username: 'Test name',
    });
    const withoutTest = original.replace("testUid() { return 'interday'", "testUid() { return ''");
    await rules(withoutTest);
    await denied(changeTeam(other, await current(other), { type: 'add', uid }));
    await denied(memberships());
    await denied(getDocFromServer(teamRef(db, ownTeam)));
    await denied(getDocFromServer(repo.ref('epics', personal)));
    await rules(
      original.replace("accessMode() { return 'teams'", "accessMode() { return 'personal'"),
    );
    await denied(memberships());
    await denied(createTeam(repo, 'Unavailable'));
    expect((await getDocFromServer(repo.ref('epics', personal))).exists()).toBe(true);
    const ownerMode = original.replace(
      "accessMode() { return 'teams'",
      "accessMode() { return 'owner'",
    );
    await rules(ownerMode);
    await denied(getDocFromServer(teamRef(db, ownTeam)));
    await saveUsername(repo, saved, null);
    expect((await getDocFromServer(teamNameRef(db, uid))).data()).toEqual({
      username: credentials.account,
    });
    expect((await getDocFromServer(repo.ref('epics', personal))).exists()).toBe(true);
    await rules(ownerMode.replace("testUid() { return 'interday'", "testUid() { return ''"));
    await denied(getDocFromServer(repo.ref('epics', personal)));
    await denied(getDocFromServer(profileRef(db, uid)));
    expect((await getDocFromServer(profileRef(owner.db, owner.repo.uid))).exists()).toBe(false);
  } finally {
    await Promise.all([owner.close(), test.close()]);
    await rules(original);
  }
});

it('can move and reassign linked work with a password session in a Google-owned team', async () => {
  await resetData();
  const credentials = await passwordFixture();
  const config = runtimeConfig({}, 'emulator', 'localhost');
  const [owner, test] = await Promise.all([client(), client('demo-collaboration')]);
  try {
    await signOut(test.auth);
    const { user } = await signInWithTestPassword(test.auth, credentials, config);
    const id = await createTeam(owner.repo, 'Shared project');
    const lead = new Repository(owner.db, owner.repo.uid, id);
    const member = new Repository(test.db, user.uid, id);
    const team = (await getDocFromServer(teamRef(owner.db, id))).data() as Team;
    await changeTeam(lead, team, { type: 'add', uid: user.uid });
    const { graph } = await project(lead);
    const task = (await graph()).tasks.find((t) => t.id === 'build')!;
    const epicId = await member.createEpic({ title: 'Next release' }, 1024);
    const storyId = await member.createStory({ title: 'Delivery', epicId, status: 'active' });
    const input = {
      title: 'Build',
      priority: 'high' as const,
      dueDate: '2027-03-29',
      storyId,
      assigneeUid: user.uid,
    };
    const prompt = await saveTask(member, task, input, 'doing').catch((e) => e as ConfirmLinkMove);
    if (!(prompt instanceof ConfirmLinkMove)) throw new Error('Missing move preview');
    expect(prompt.preview.disconnect).toHaveLength(2);
    await saveTask(member, task, input, 'doing', undefined, 'confirmed', prompt.preview);
    expect((await getDocFromServer(lead.ref('tasks', task.id))).data()).toMatchObject({
      ...input,
      status: 'doing',
    });
    expect((await graph()).dependencies).toEqual([]);
  } finally {
    await Promise.all([owner.close(), test.close()]);
  }
});
