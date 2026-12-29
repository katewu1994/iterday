import { getDocsFromServer, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { saveReview } from '@/data/reviews';
import type { Repository } from '@/data/repository';

// Simulate a personal account that predates teams, first-start clocks and
// scheduling. Its original status-time migration has already completed.
export async function originalPersonal(repo: Repository) {
  if (repo.teamId) throw new Error('Personal fixture requires a private workspace.');
  const { db } = repo;
  const epicId = await repo.createEpic({ title: '旧个人项目', tagColor: 'rose' }, 512, 'same-epic');
  const storyId = await repo.createStory(
    { title: '私の予定', epicId, status: 'active' },
    'same-story',
  );
  const batch = writeBatch(db);
  batch.update(repo.ref('epics', epicId), { updatedAt: serverTimestamp() });
  batch.update(repo.ref('stories', storyId), { updatedAt: serverTimestamp() });
  for (const id of ['original', 'in-progress', 'finished', 'archived']) {
    batch.set(repo.ref('tasks', id), {
      id,
      title: id,
      description: 'Keep this',
      storyId,
      priority: 'medium',
      dueDate: '2027-03-09',
      sortOrder: ['original', 'in-progress', 'finished', 'archived'].indexOf(id) * 1024,
      status: 'todo',
      statusTimesVersion: 1,
      statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
      archivedAt: null,
      completedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await updateDoc(repo.ref('tasks', 'archived'), {
    archivedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const [id, status] of [
    ['in-progress', 'doing'],
    ['finished', 'done'],
  ] as const) {
    await updateDoc(repo.ref('tasks', id), {
      status,
      [`statusChangedAt.${status}`]: serverTimestamp(),
      ...(status === 'done' ? { completedAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
      lastOperationId: 'move:old-' + id,
    });
  }
  for (const type of ['daily', 'weekly'] as const)
    await saveReview(
      repo,
      type,
      '2027-03-08',
      { achievements: 'Personal', notes: 'Private', blockers: '', nextFocus: '' },
      { tasksCreated: 4, todo: 4, doing: 1, done: 1 },
      null,
    );
}

export async function personalSnapshot(repo: Repository) {
  if (repo.teamId) throw new Error('Personal snapshot requires a private workspace.');
  // Read entire collections only in this small, isolated emulator fixture.
  const names = [
    'epics',
    'stories',
    'tasks',
    'reviews',
    'activity_logs',
    'taskDependencies',
    'baselines',
  ];
  return Promise.all(
    names.map(async (name) =>
      (await getDocsFromServer(repo.collection(name))).docs.map(
        (d) => [d.ref.path, d.data()] as const,
      ),
    ),
  );
}
