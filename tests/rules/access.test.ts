import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
  type DocumentData,
  type DocumentReference,
  setLogLevel,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { epicTagColors } from '../../src/domain/types';

let env: RulesTestEnvironment;
let rules: string;
const root = 'users/demo-owner';
const epic = (id = 'e1') => ({
  id,
  title: 'Learn 日本語',
  status: 'active',
  sortOrder: 1024,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});
const story = () => ({
  id: 's1',
  epicId: 'e1',
  title: '毎日練習',
  status: 'backlog',
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});
const task = () => ({
  id: 't1',
  storyId: 's1',
  title: '中文 task',
  status: 'todo',
  statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
  priority: 'medium',
  sortOrder: 1024,
  completedAt: null,
  archivedAt: null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});
function db(uid = 'demo-owner') {
  return env
    .authenticatedContext(uid, {
      email: 'owner@example.test',
      firebase: { sign_in_provider: 'google.com', identities: {} },
    })
    .firestore() as unknown as Firestore;
}
// Exercise real SDK writes, including the ancestor updates required for membership changes.
async function writeChild(ref: DocumentReference, data: DocumentData) {
  const batch = writeBatch(ref.firestore);
  if (ref.parent.id === 'stories') {
    batch.update(doc(ref.firestore, `${root}/epics/${data.epicId}`), {
      updatedAt: serverTimestamp(),
    });
  } else {
    const storyRef = doc(ref.firestore, `${root}/stories/${data.storyId}`);
    const parent = await getDoc(storyRef);
    if (parent.exists()) {
      batch.update(storyRef, { updatedAt: serverTimestamp() });
      batch.update(doc(ref.firestore, `${root}/epics/${parent.data().epicId}`), {
        updatedAt: serverTimestamp(),
      });
    }
  }
  batch.set(ref, data);
  return batch.commit();
}
async function parents() {
  const owner = db();
  await setDoc(doc(owner, `${root}/epics/e1`), epic());
  await writeChild(doc(owner, `${root}/stories/s1`), story());
  return owner;
}
beforeAll(async () => {
  setLogLevel('silent');
  rules = await readFile('.firebase/firestore.emulator.rules', 'utf8');
  env = await initializeTestEnvironment({
    projectId: 'demo-iterday',
    firestore: { host: '127.0.0.1', port: 8080, rules },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
});
afterAll(async () => {
  await env?.cleanup();
});

describe('owner boundary', () => {
  it('requires the exact password UID, address and provider, excluding the owner', async () => {
    for (const [uid, email, provider] of [
      ['demo-owner', 'interday@login.iterday.test', 'password'],
      ['other', 'interday@login.iterday.test', 'password'],
      ['interday', 'unrelated@login.iterday.test', 'password'],
      ['interday', 'interday@login.iterday.test', 'google.com'],
      ['interday', 'interday@login.iterday.test', 'anonymous'],
      ['interday', 'interday@login.iterday.test', 'custom'],
      ['demo-owner', 'owner@login.iterday.test', 'password'],
      ['demo-fixture', 'fixture@login.iterday.test', 'password'],
      ['tester', 'tester@example.test', 'password'],
      ['tester', 'tester@login.iterday.test', 'anonymous'],
      ['tester', 'tester@login.iterday.test', 'custom'],
    ] as const) {
      const other = env
        .authenticatedContext(uid, {
          email,
          firebase: { sign_in_provider: provider, identities: {} },
        })
        .firestore();
      await assertFails(getDoc(doc(other, 'accountAccess', uid)));
      await assertFails(getDoc(doc(other, 'teamNames', uid)));
      await assertFails(getDoc(doc(other, 'teams/test-team')));
      await assertFails(getDoc(doc(other, 'teams/test-team/teamMembers', uid)));
      await assertFails(getDoc(doc(other, 'users', uid, 'settings', 'profile')));
    }
  });
  it('refuses a matching UID with a password or anonymous sign-in instead of Google', async () => {
    for (const provider of ['password', 'anonymous'] as const) {
      const other = env
        .authenticatedContext('demo-owner', {
          firebase: { sign_in_provider: provider, identities: {} },
        })
        .firestore();
      await assertFails(getDocs(collection(other, root + '/tasks')));
      await assertFails(getDocs(collection(other, 'accountAccess')));
      await assertFails(getDoc(doc(other, root + '/settings/profile')));
      await assertFails(setDoc(doc(other, root + '/settings/profile'), profile()));
      await assertFails(setDoc(doc(other, root + '/epics/e1'), epic()));
    }
  });
  it('allows owner reads/creates/updates/deletes and preserves saved Reviews', async () => {
    const owner = await parents();
    const batch = writeBatch(owner);
    batch.update(doc(owner, `${root}/stories/s1`), { updatedAt: serverTimestamp() });
    batch.update(doc(owner, `${root}/epics/e1`), { updatedAt: serverTimestamp() });
    batch.set(doc(owner, `${root}/tasks/t1`), task());
    await assertSucceeds(batch.commit());
    await assertSucceeds(
      updateDoc(doc(owner, `${root}/tasks/t1`), { title: 'Updated', updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(
      setDoc(doc(owner, `${root}/reviews/daily_2026-10-21`), {
        id: 'daily_2026-10-21',
        type: 'daily',
        periodKey: '2026-10-21',
        notes: 'reflection',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    for (const col of ['epics', 'stories', 'tasks', 'activity_logs', 'reviews'])
      await assertSucceeds(getDocs(collection(owner, `${root}/${col}`)));
    await assertSucceeds(deleteDoc(doc(owner, `${root}/tasks/t1`)));
    await assertSucceeds(deleteDoc(doc(owner, `${root}/stories/s1`)));
    await assertSucceeds(deleteDoc(doc(owner, `${root}/epics/e1`)));
    await assertFails(deleteDoc(doc(owner, `${root}/activity_logs/l1`)));
    await assertFails(deleteDoc(doc(owner, `${root}/reviews/daily_2026-10-21`)));
    await assertFails(
      updateDoc(doc(owner, `${root}/activity_logs/l1`), { titleSnapshot: 'tampered' }),
    );
    await assertFails(
      setDoc(doc(owner, `${root}/activity_logs/l2`), {
        id: 'l2',
        entityId: 't1',
        type: 'task_created',
        storyId: 's1',
        epicId: 'e1',
        titleSnapshot: 'Fake title',
        occurredAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(owner, `${root}/reviews/daily_2026-10-21`), {
        summarySnapshot: { arbitrary: 'payload' },
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it.each(['other-user', ''])(
    'rejects reads and writes for %s, even with the owner email',
    async (uid) => {
      const client = uid
        ? db(uid)
        : (env.unauthenticatedContext().firestore() as unknown as Firestore);
      for (const col of ['epics', 'stories', 'tasks', 'activity_logs', 'reviews']) {
        await assertFails(getDocs(collection(client, `${root}/${col}`)));
        await assertFails(setDoc(doc(client, `${root}/${col}/e1`), epic()));
      }
    },
  );
  it('rejects cross-UID, unknown collections, user roots and deeper nesting', async () => {
    const owner = db();
    for (const path of [
      'users/other-user/epics/e1',
      'users/demo-owner/private/x',
      'users/demo-owner/epics/e1/stories/s1',
      'users/demo-owner',
    ]) {
      await assertFails(getDoc(doc(owner, path)));
      await assertFails(setDoc(doc(owner, path), epic()));
    }
  });
  it('has no access when the canonical production Owner UID is empty', async () => {
    const closed = await initializeTestEnvironment({
      projectId: 'demo-iterday',
      firestore: {
        host: '127.0.0.1',
        port: 8080,
        rules: await readFile('firestore.rules', 'utf8'),
      },
    });
    try {
      await assertFails(getDoc(doc(db(), `${root}/epics/e1`)));
      await assertFails(setDoc(doc(db(), `${root}/epics/e1`), epic()));
      await assertFails(getDoc(doc(db(), root + '/settings/profile')));
      await assertFails(setDoc(doc(db(), root + '/settings/profile'), profile()));
    } finally {
      await closed.cleanup();
      const restored = await initializeTestEnvironment({
        projectId: 'demo-iterday',
        firestore: { host: '127.0.0.1', port: 8080, rules },
      });
      await restored.cleanup();
    }
  });
});

function profile() {
  return {
    username: '小林 Kai',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastOperationId: 'create',
  };
}

describe('private username', () => {
  const path = root + '/settings/profile';
  it('publishes only the exact local part or the committed username, with no profile metadata', async () => {
    const owner = db();
    const settings = doc(owner, path);
    const name = doc(owner, 'teamNames/demo-owner');
    for (const fields of [
      {},
      { username: null },
      { username: 4 },
      { username: 'demo-owner' },
      { username: 'owner@example.test' },
      { username: 'owner', email: 'owner@example.test' },
    ])
      await assertFails(setDoc(name, fields));
    await assertSucceeds(setDoc(name, { username: 'owner' }));
    await assertFails(setDoc(settings, profile()));
    const custom = '🪴'.repeat(80);
    const batch = writeBatch(owner);
    batch.set(settings, { ...profile(), username: custom });
    batch.set(name, { username: custom });
    await assertSucceeds(batch.commit());
    expect((await getDoc(name)).data()).toEqual({ username: custom });
    await assertFails(updateDoc(name, { username: 'owner' }));
    const reset = writeBatch(owner);
    reset.update(settings, {
      username: null,
      updatedAt: serverTimestamp(),
      lastOperationId: 'reset',
    });
    reset.set(name, { username: 'owner' });
    await assertSucceeds(reset.commit());
    await assertFails(getDocs(collection(owner, 'teamNames')));
    await assertFails(deleteDoc(name));
    const guest = env.unauthenticatedContext().firestore() as unknown as Firestore;
    for (const other of [guest, db('demo-other')]) {
      await assertFails(getDoc(doc(other, 'teamNames/demo-owner')));
      await assertFails(setDoc(doc(other, 'teamNames/demo-owner'), { username: 'owner' }));
    }
    for (const nested of [
      'teamNames/demo-owner/private/profile',
      'teamNameAccess/demo-owner/teams/other',
    ]) {
      await assertFails(getDoc(doc(owner, nested)));
      await assertFails(setDoc(doc(owner, nested), { username: 'owner' }));
    }
  });
  it('only allows an eligible Google user to get their own singleton', async () => {
    const owner = db();
    const ref = doc(owner, path);
    await assertSucceeds(setDoc(ref, profile()));
    expect((await assertSucceeds(getDoc(ref))).data()?.username).toBe('小林 Kai');
    const guest = env.unauthenticatedContext().firestore() as unknown as Firestore;
    for (const other of [guest, db('demo-other')]) {
      await assertFails(getDoc(doc(other, path)));
      await assertFails(setDoc(doc(other, path), profile()));
    }
    await assertFails(getDocs(collection(owner, root + '/settings')));
    for (const other of [
      'users/demo-other/settings/profile',
      root + '/settings/other',
      path + '/more/one',
      'teams/demo-owner/settings/profile',
    ]) {
      await assertFails(getDoc(doc(owner, other)));
      await assertFails(setDoc(doc(owner, other), profile()));
    }
    await assertFails(deleteDoc(ref));
  });

  it('validates names, timestamps, receipts and the reset to default', async () => {
    const ref = doc(db(), path);
    const invalid = [
      { username: 34 },
      { username: '' },
      { username: ' 　' },
      { username: '\u200b' },
      { username: ' a' },
      { username: 'a　' },
      { username: 'a\nb' },
      { username: 'x'.repeat(81) },
      { username: '🪴'.repeat(81) },
      { email: 'example@example.test' },
      { uid: 'demo-owner' },
      { lastOperationId: '' },
      { lastOperationId: 'a'.repeat(129) },
      { updatedAt: Timestamp.fromMillis(1) },
      { createdAt: Timestamp.fromMillis(1) },
    ];
    for (const fields of [...invalid, { username: null }])
      await assertFails(setDoc(ref, { ...profile(), ...fields }));
    await assertSucceeds(setDoc(ref, profile()));
    const reset = { username: null, updatedAt: serverTimestamp(), lastOperationId: 'reset' };
    for (const fields of [...invalid, { username: deleteField() }, { lastOperationId: 'create' }])
      await assertFails(updateDoc(ref, { ...reset, ...fields }));
    await assertSucceeds(updateDoc(ref, reset));
    await assertSucceeds(
      updateDoc(ref, { ...reset, username: 'あ'.repeat(80), lastOperationId: 'new' }),
    );
    await assertSucceeds(
      updateDoc(ref, { ...reset, username: '🪴'.repeat(80), lastOperationId: 'emoji' }),
    );
  });
});
describe('permanent deletion permissions', () => {
  it('requires ancestor timestamps for child additions and moves so active deletion scopes cannot miss them', async () => {
    const owner = await parents();
    const taskRef = doc(owner, `${root}/tasks/t1`);
    await assertFails(setDoc(taskRef, task()));
    await assertSucceeds(writeChild(taskRef, task()));
    const storyRef = doc(owner, `${root}/stories/s2`);
    await assertFails(setDoc(storyRef, { ...story(), id: 's2' }));
    await assertSucceeds(writeChild(storyRef, { ...story(), id: 's2' }));
    await assertFails(updateDoc(taskRef, { storyId: 's2', updatedAt: serverTimestamp() }));
    const move = writeBatch(owner);
    for (const path of ['stories/s1', 'stories/s2', 'epics/e1'])
      move.update(doc(owner, `${root}/${path}`), { updatedAt: serverTimestamp() });
    move.update(taskRef, { storyId: 's2', updatedAt: serverTimestamp() });
    await assertSucceeds(move.commit());
    await setDoc(doc(owner, `${root}/epics/e2`), epic('e2'));
    await assertFails(updateDoc(storyRef, { epicId: 'e2', updatedAt: serverTimestamp() }));
    const moveStory = writeBatch(owner);
    for (const id of ['e1', 'e2'])
      moveStory.update(doc(owner, `${root}/epics/${id}`), { updatedAt: serverTimestamp() });
    moveStory.update(storyRef, { epicId: 'e2', updatedAt: serverTimestamp() });
    await assertSucceeds(moveStory.commit());
  });
  it.each([false, true])(
    'keeps deletion owner-only across UID paths, anonymous clients and nested paths (archived: %s)',
    async (archived) => {
      const owner = await parents();
      await writeChild(doc(owner, `${root}/tasks/t1`), task());
      if (archived)
        await updateDoc(doc(owner, `${root}/epics/e1`), {
          status: 'archived',
          updatedAt: serverTimestamp(),
        });
      for (const other of [
        db('other-user'),
        env.unauthenticatedContext().firestore() as unknown as Firestore,
      ]) {
        for (const path of ['epics/e1', 'stories/s1', 'tasks/t1'])
          await assertFails(deleteDoc(doc(other, `${root}/${path}`)));
      }
      for (const path of [
        'users/other-user/epics/e1',
        `${root}/private/x`,
        `${root}/epics/e1/stories/s1`,
      ])
        await assertFails(deleteDoc(doc(owner, path)));
    },
  );
  it('allows active ancestry to be removed atomically without a history write', async () => {
    const owner = await parents();
    await writeChild(doc(owner, `${root}/tasks/t1`), task());
    const batch = writeBatch(owner);
    for (const path of ['epics/e1', 'stories/s1', 'tasks/t1'])
      batch.delete(doc(owner, `${root}/${path}`));
    await assertSucceeds(batch.commit());
    expect((await getDoc(doc(owner, `${root}/epics/e1`))).exists()).toBe(false);
    await assertSucceeds(getDoc(doc(owner, `${root}/activity_logs/deletion`)));
    await assertFails(deleteDoc(doc(owner, `${root}/activity_logs/deletion`)));
  });
  it('rejects all new history writes and rolls back any accompanying deletion', async () => {
    const owner = await parents();
    const ref = doc(owner, `${root}/tasks/t1`);
    await writeChild(ref, task());
    await updateDoc(ref, { archivedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    const log = {
      id: 'deletion',
      type: 'task_deleted',
      entityId: 't1',
      epicId: 'e1',
      storyId: 's1',
      titleSnapshot: task().title,
      occurredAt: serverTimestamp(),
    };
    const logRef = doc(owner, `${root}/activity_logs/deletion`);
    await assertFails(setDoc(logRef, log));
    const bad = writeBatch(owner);
    bad.delete(ref);
    bad.set(logRef, { ...log, titleSnapshot: 'False snapshot' });
    await assertFails(bad.commit());
    expect((await getDoc(ref)).exists()).toBe(true);
    expect((await getDoc(logRef)).exists()).toBe(false);
    const valid = writeBatch(owner);
    valid.delete(ref);
    valid.set(logRef, log);
    await assertFails(valid.commit());
    expect((await getDoc(ref)).exists()).toBe(true);
  });
});
describe('schema and timestamp integrity', () => {
  it('accepts every palette color on create and update, including legacy documents without a color', async () => {
    const owner = await parents();
    for (const tagColor of epicTagColors) {
      const id = `palette-${tagColor}`;
      await assertSucceeds(setDoc(doc(owner, `${root}/epics/${id}`), { ...epic(id), tagColor }));
      await assertSucceeds(
        updateDoc(doc(owner, `${root}/epics/e1`), { tagColor, updatedAt: serverTimestamp() }),
      );
    }
  });
  it.each(['#ff0000', 'bright-red', '', 1, null, {}, ['blue']])(
    'rejects an invalid tag color on create and update: %j',
    async (tagColor) => {
      const owner = await parents();
      await assertFails(
        setDoc(doc(owner, `${root}/epics/invalid`), { ...epic('invalid'), tagColor }),
      );
      await assertFails(
        updateDoc(doc(owner, `${root}/epics/e1`), { tagColor, updatedAt: serverTimestamp() }),
      );
    },
  );
  it.each([
    { title: '' },
    { title: '   ' },
    { title: 'a'.repeat(241) },
    { sortOrder: '1' },
    { sortOrder: Number.POSITIVE_INFINITY },
    { status: 'admin' },
    { ownerUid: 'attacker' },
    { id: 'wrong-id' },
  ])('rejects malformed epic %j', async (patch) => {
    await assertFails(setDoc(doc(db(), `${root}/epics/e1`), { ...epic(), ...patch }));
  });
  it('runs full validation on update and preserves createdAt', async () => {
    const owner = await parents();
    const ref = doc(owner, `${root}/epics/e1`);
    await assertFails(updateDoc(ref, { title: '', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(ref, { createdAt: Timestamp.fromMillis(1), updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref, { updatedAt: Timestamp.fromMillis(1) }));
    await assertSucceeds(updateDoc(ref, { status: 'archived', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { status: 'active', updatedAt: serverTimestamp() }));
  });
  it('requires existing same-owner references and consistent completion timestamps', async () => {
    const owner = await parents();
    await assertFails(
      writeChild(doc(owner, `${root}/tasks/t1`), { ...task(), storyId: 'missing' }),
    );
    await writeChild(doc(owner, `${root}/tasks/t1`), task());
    const ref = doc(owner, `${root}/tasks/t1`);
    await assertFails(updateDoc(ref, { status: 'done', updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(ref, {
        status: 'done',
        'statusChangedAt.done': serverTimestamp(),
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(ref, { status: 'doing', updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(ref, {
        status: 'doing',
        'statusChangedAt.doing': serverTimestamp(),
        completedAt: null,
        updatedAt: serverTimestamp(),
      }),
    );
    expect((await getDoc(ref)).data()?.completedAt).toBeNull();
  });
  it('rejects invented logs, invalid periods and oversized review text', async () => {
    const owner = await parents();
    await assertFails(
      setDoc(doc(owner, `${root}/activity_logs/l1`), {
        id: 'l1',
        entityId: 't1',
        type: 'task_restored',
        titleSnapshot: 'x',
        occurredAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(owner, `${root}/reviews/daily_x`), {
        id: 'daily_x',
        type: 'daily',
        periodKey: 'x',
        notes: 'x'.repeat(20001),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

describe('calendar date integrity', () => {
  it.each([
    '2026-02-29',
    '1900-02-29',
    '2100-02-29',
    '2026-04-31',
    '2026-10-32',
    '2026-00-10',
    '2026-13-01',
    '2026-01-00',
  ])('rejects %s in Task creates/updates and daily Review keys', async (date) => {
    const owner = await parents();
    const ref = doc(owner, `${root}/tasks/t1`);
    await assertFails(writeChild(ref, { ...task(), dueDate: date }));
    await writeChild(ref, task());
    await assertFails(updateDoc(ref, { dueDate: date, updatedAt: serverTimestamp() }));
    await assertFails(
      setDoc(doc(owner, `${root}/reviews/daily_${date}`), {
        id: `daily_${date}`,
        type: 'daily',
        periodKey: date,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    expect((await getDoc(ref)).data()?.dueDate).toBeUndefined();
  });
  it.each(['2000-02-29', '2028-02-29', '2026-02-28'])(
    'accepts valid calendar day %s',
    async (date) => {
      const owner = await parents();
      const ref = doc(owner, `${root}/tasks/t1`);
      await assertSucceeds(writeChild(ref, { ...task(), dueDate: date }));
      await assertSucceeds(updateDoc(ref, { dueDate: null, updatedAt: serverTimestamp() }));
      await assertSucceeds(
        setDoc(doc(owner, `${root}/reviews/daily_${date}`), {
          id: `daily_${date}`,
          type: 'daily',
          periodKey: date,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    },
  );
});

describe('archive enforcement through the owner SDK', () => {
  it('blocks creates, edits and moving descendants out of archived ancestors', async () => {
    const owner = await parents();
    await writeChild(doc(owner, `${root}/tasks/t1`), task());
    await setDoc(doc(owner, `${root}/epics/e2`), epic('e2'));
    await writeChild(doc(owner, `${root}/stories/s2`), { ...story(), id: 's2', epicId: 'e2' });
    await updateDoc(doc(owner, `${root}/epics/e1`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    await assertFails(writeChild(doc(owner, `${root}/stories/s3`), { ...story(), id: 's3' }));
    await assertFails(writeChild(doc(owner, `${root}/tasks/t2`), { ...task(), id: 't2' }));
    for (const [path, patch] of [
      ['stories/s1', { title: 'Edited' }],
      ['stories/s1', { epicId: 'e2' }],
      ['tasks/t1', { title: 'Edited' }],
      ['tasks/t1', { storyId: 's2' }],
    ] as const) {
      await assertFails(
        updateDoc(doc(owner, `${root}/${path}`), { ...patch, updatedAt: serverTimestamp() }),
      );
    }
    await updateDoc(doc(owner, `${root}/epics/e1`), {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(owner, `${root}/stories/s1`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    await assertFails(writeChild(doc(owner, `${root}/tasks/t2`), { ...task(), id: 't2' }));
    await assertFails(
      updateDoc(doc(owner, `${root}/tasks/t1`), { storyId: 's2', updatedAt: serverTimestamp() }),
    );
  });

  it('rejects destinations that are archived or have an archived Epic', async () => {
    const owner = await parents();
    await writeChild(doc(owner, `${root}/tasks/t1`), task());
    await setDoc(doc(owner, `${root}/epics/e2`), epic('e2'));
    await writeChild(doc(owner, `${root}/stories/s2`), { ...story(), id: 's2', epicId: 'e2' });
    await updateDoc(doc(owner, `${root}/stories/s2`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    await assertFails(
      updateDoc(doc(owner, `${root}/tasks/t1`), { storyId: 's2', updatedAt: serverTimestamp() }),
    );
    await updateDoc(doc(owner, `${root}/stories/s2`), {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(owner, `${root}/epics/e2`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    await assertFails(
      updateDoc(doc(owner, `${root}/tasks/t1`), { storyId: 's2', updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(owner, `${root}/stories/s1`), { epicId: 'e2', updatedAt: serverTimestamp() }),
    );
  });

  it('validates ancestors after an atomic batch, including edits and creates', async () => {
    const owner = await parents();
    await writeChild(doc(owner, `${root}/tasks/t1`), task());
    for (const ancestor of ['epics/e1', 'stories/s1']) {
      const batch = writeBatch(owner);
      batch.update(doc(owner, `${root}/${ancestor}`), {
        status: 'archived',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(owner, `${root}/tasks/t1`), {
        title: 'Bypass',
        updatedAt: serverTimestamp(),
      });
      await assertFails(batch.commit());
      expect((await getDoc(doc(owner, `${root}/${ancestor}`))).data()?.status).not.toBe('archived');
    }
    const batch = writeBatch(owner);
    batch.update(doc(owner, `${root}/epics/e1`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(owner, `${root}/stories/s2`), { ...story(), id: 's2' });
    await assertFails(batch.commit());
  });

  it('requires restoration of ancestors and preserves the archived Task state and completion time', async () => {
    const owner = await parents();
    const taskRef = doc(owner, `${root}/tasks/t1`);
    const storyRef = doc(owner, `${root}/stories/s1`);
    const epicRef = doc(owner, `${root}/epics/e1`);
    await writeChild(taskRef, task());
    await updateDoc(taskRef, {
      status: 'done',
      'statusChangedAt.done': serverTimestamp(),
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const before = (await getDoc(taskRef)).data()!;
    await updateDoc(taskRef, { archivedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    await assertFails(updateDoc(taskRef, { title: 'Archived edit', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(taskRef, {
        archivedAt: null,
        status: 'todo',
        completedAt: null,
        updatedAt: serverTimestamp(),
      }),
    );
    await updateDoc(storyRef, { status: 'archived', updatedAt: serverTimestamp() });
    await updateDoc(epicRef, { status: 'archived', updatedAt: serverTimestamp() });
    await assertFails(updateDoc(taskRef, { archivedAt: null, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(storyRef, { status: 'active', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(epicRef, {
        status: 'active',
        title: 'Restore and edit',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(updateDoc(epicRef, { status: 'active', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(storyRef, {
        status: 'active',
        title: 'Restore and edit',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(taskRef, { archivedAt: null, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(storyRef, { status: 'paused', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(taskRef, { archivedAt: null, updatedAt: serverTimestamp() }));
    expect((await getDoc(taskRef)).data()).toMatchObject({
      status: 'done',
      statusChangedAt: before.statusChangedAt,
      completedAt: before.completedAt,
      sortOrder: before.sortOrder,
    });
  });
});

describe('latest Task status timestamps', () => {
  it('requires the initial three-slot map and rejects invented history on creation', async () => {
    const owner = await parents();
    const ref = doc(owner, `${root}/tasks/t1`);
    const { statusChangedAt: _times, ...legacy } = task();
    expect(_times.doing).toBeNull();
    await assertFails(writeChild(ref, legacy));
    for (const statusChangedAt of [
      {},
      null,
      [],
      'invalid',
      { todo: serverTimestamp(), doing: serverTimestamp(), done: null },
      { todo: Timestamp.fromMillis(1), doing: null, done: null },
      { todo: serverTimestamp(), doing: null, done: null, extra: 'x'.repeat(10000) },
    ])
      await assertFails(writeChild(ref, { ...task(), statusChangedAt }));
    await assertSucceeds(writeChild(ref, task()));
  });

  it('only updates the entered status at the server commit time and preserves other slots', async () => {
    const owner = await parents();
    const ref = doc(owner, `${root}/tasks/t1`);
    await writeChild(ref, task());
    const before = (await getDoc(ref)).data()!;
    for (const patch of [
      { status: 'doing' },
      { status: 'doing', 'statusChangedAt.doing': Timestamp.fromMillis(1) },
      { status: 'doing', 'statusChangedAt.doing': new Timestamp(9999999999, 0) },
      { status: 'doing', 'statusChangedAt.doing': 'now' },
      {
        status: 'doing',
        'statusChangedAt.doing': serverTimestamp(),
        'statusChangedAt.todo': serverTimestamp(),
      },
      {
        status: 'doing',
        'statusChangedAt.doing': serverTimestamp(),
        'statusChangedAt.todo': deleteField(),
      },
      { 'statusChangedAt.todo': serverTimestamp() },
      { statusChangedAt: deleteField() },
      { 'statusChangedAt.extra': serverTimestamp() },
      { lastOperationId: 'x'.repeat(129) },
    ]) {
      try {
        await assertFails(updateDoc(ref, { ...patch, updatedAt: serverTimestamp() }));
      } catch (error) {
        throw new Error(`Status patch unexpectedly accepted: ${JSON.stringify(patch)}`, {
          cause: error,
        });
      }
    }
    await assertSucceeds(
      updateDoc(ref, {
        status: 'done',
        completedAt: serverTimestamp(),
        'statusChangedAt.done': serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    const done = (await getDoc(ref)).data()!;
    expect(done.statusChangedAt.todo).toEqual(before.createdAt);
    expect(done.statusChangedAt.done).toEqual(done.completedAt);
    await assertSucceeds(
      updateDoc(ref, {
        status: 'doing',
        completedAt: null,
        'statusChangedAt.doing': serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    const reopened = (await getDoc(ref)).data()!;
    expect(reopened.statusChangedAt.done).toEqual(done.completedAt);
    expect(reopened.statusChangedAt.doing).toEqual(reopened.updatedAt);
    await assertFails(
      updateDoc(ref, { 'statusChangedAt.done': null, updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(ref, { 'statusChangedAt.doing': serverTimestamp(), updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(
      updateDoc(ref, { title: 'Edited', sortOrder: 2048, updatedAt: serverTimestamp() }),
    );
    expect((await getDoc(ref)).data()?.statusChangedAt).toEqual(reopened.statusChangedAt);
  });
});
