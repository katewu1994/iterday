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
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
  setLogLevel,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
  priority: 'medium',
  sortOrder: 1024,
  completedAt: null,
  archivedAt: null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});
function db(uid = 'demo-owner') {
  return env
    .authenticatedContext(uid, { email: 'owner@example.test' })
    .firestore() as unknown as Firestore;
}
async function parents() {
  const owner = db();
  await setDoc(doc(owner, `${root}/epics/e1`), epic());
  await setDoc(doc(owner, `${root}/stories/s1`), story());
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
  it('allows owner reads/creates/updates in the five collections and denies hard delete', async () => {
    const owner = await parents();
    const batch = writeBatch(owner);
    batch.set(doc(owner, `${root}/tasks/t1`), task());
    batch.set(doc(owner, `${root}/activity_logs/l1`), {
      id: 'l1',
      entityId: 't1',
      type: 'task_created',
      storyId: 's1',
      epicId: 'e1',
      titleSnapshot: '中文 task',
      occurredAt: serverTimestamp(),
    });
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
    await assertFails(deleteDoc(doc(owner, `${root}/tasks/t1`)));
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
describe('schema and timestamp integrity', () => {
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
    await assertFails(setDoc(doc(owner, `${root}/tasks/t1`), { ...task(), storyId: 'missing' }));
    await setDoc(doc(owner, `${root}/tasks/t1`), task());
    const ref = doc(owner, `${root}/tasks/t1`);
    await assertFails(updateDoc(ref, { status: 'done', updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(ref, {
        status: 'done',
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(ref, { status: 'doing', updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(ref, { status: 'doing', completedAt: null, updatedAt: serverTimestamp() }),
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
    await assertFails(setDoc(ref, { ...task(), dueDate: date }));
    await setDoc(ref, task());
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
      await assertSucceeds(setDoc(ref, { ...task(), dueDate: date }));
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
    await setDoc(doc(owner, `${root}/tasks/t1`), task());
    await setDoc(doc(owner, `${root}/epics/e2`), epic('e2'));
    await setDoc(doc(owner, `${root}/stories/s2`), { ...story(), id: 's2', epicId: 'e2' });
    await updateDoc(doc(owner, `${root}/epics/e1`), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    await assertFails(setDoc(doc(owner, `${root}/stories/s3`), { ...story(), id: 's3' }));
    await assertFails(setDoc(doc(owner, `${root}/tasks/t2`), { ...task(), id: 't2' }));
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
    await assertFails(setDoc(doc(owner, `${root}/tasks/t2`), { ...task(), id: 't2' }));
    await assertFails(
      updateDoc(doc(owner, `${root}/tasks/t1`), { storyId: 's2', updatedAt: serverTimestamp() }),
    );
  });

  it('rejects destinations that are archived or have an archived Epic', async () => {
    const owner = await parents();
    await setDoc(doc(owner, `${root}/tasks/t1`), task());
    await setDoc(doc(owner, `${root}/epics/e2`), epic('e2'));
    await setDoc(doc(owner, `${root}/stories/s2`), { ...story(), id: 's2', epicId: 'e2' });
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
    await setDoc(doc(owner, `${root}/tasks/t1`), task());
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
    await setDoc(taskRef, task());
    await updateDoc(taskRef, {
      status: 'done',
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
      completedAt: before.completedAt,
      sortOrder: before.sortOrder,
    });
  });
});
