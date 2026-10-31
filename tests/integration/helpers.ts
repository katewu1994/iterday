import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signOut } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  collection,
  doc,
  getDocFromServer,
  getDocs,
  serverTimestamp,
  terminate,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { signInToEmulator } from '@/features/auth/emulator';
import { Repository } from '@/data/repository';
import type { Epic, Story, Task } from '@/domain/types';
export async function client(uid = 'demo-owner') {
  const app = initializeApp(
    {
      projectId: 'demo-iterday',
      apiKey: 'demo-api-key',
      authDomain: 'demo-iterday.firebaseapp.com',
    },
    crypto.randomUUID(),
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  await signInToEmulator(auth, uid);
  return {
    app,
    auth,
    db,
    repo: new Repository(db, uid),
    close: async () => {
      await signOut(auth);
      await terminate(db);
      await deleteApp(app);
    },
  };
}
export async function resetData() {
  const env = await initializeTestEnvironment({
    projectId: 'demo-iterday',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: await readFile('.firebase/firestore.emulator.rules', 'utf8'),
    },
  });
  await env.clearFirestore();
  await env.cleanup();
}
export async function read<T>(db: Firestore, name: string, id: string): Promise<T> {
  const snap = await getDocFromServer(doc(db, 'users', 'demo-owner', name, id));
  if (!snap.exists()) throw new Error('Missing test document');
  return snap.data() as T;
}
export async function list<T>(db: Firestore, name: string): Promise<T[]> {
  return (await getDocs(collection(db, 'users', 'demo-owner', name))).docs.map(
    (d) => d.data() as T,
  );
}
// Simulates an Epic archived before archiving required finished work. Rules cannot
// enumerate descendants, so such Epics can still exist and need ancestor guards.
export async function archiveEpicWithOpenWork(repo: Repository, epicId: string) {
  await updateDoc(repo.ref('epics', epicId), { status: 'archived', updatedAt: serverTimestamp() });
}
export async function hierarchy(repo: Repository) {
  const eid = await repo.createEpic({ title: 'Learn 日本語' }, 1024);
  const sid = await repo.createStory({ title: 'Daily practice', epicId: eid, status: 'active' });
  const tid = await repo.createTask({ title: '读一页', storyId: sid, priority: 'medium' }, 1024);
  return {
    epic: await read<Epic>(repo.db, 'epics', eid),
    story: await read<Story>(repo.db, 'stories', sid),
    task: await read<Task>(repo.db, 'tasks', tid),
  };
}
