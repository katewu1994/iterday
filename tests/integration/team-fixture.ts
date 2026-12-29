import type { TaskPlan } from '@/domain/scheduling';
import { serverTimestamp } from 'firebase/firestore';
import { runTransaction, type Repository } from '@/data/repository';

// Populate an empty demo Story through authenticated SDK transactions using
// real Rules, including the required ancestor touches. No privileged seeding.
export async function seedTeamTasks(
  repo: Repository,
  storyId: string,
  count: number,
  offset = 0,
  plan?: TaskPlan,
) {
  const size = plan ? 5 : 40;
  for (let i = 0; i < count; i += size) {
    const tasks = Array.from({ length: Math.min(count - i, size) }, (_, j) => offset + i + j);
    await runTransaction(repo, async (tx) => {
      const parents = await repo.taskParents(tx, storyId);
      const targets = await Promise.all(
        tasks.map((k) => tx.get(repo.ref('tasks', storyId + '-' + k))),
      );
      if (targets.some((t) => t.exists())) throw new Error('Fixture IDs are already in use.');
      repo.touchParents(tx, [parents]);
      for (const [j, k] of tasks.entries()) {
        const ref = targets[j].ref;
        tx.set(ref, {
          ...plan,
          id: ref.id,
          storyId,
          title: 'Task ' + k,
          description: '',
          status: 'todo',
          priority: 'medium',
          dueDate: null,
          assigneeUid: k % 2 ? repo.uid : null,
          firstStartedAt: null,
          archivedAt: null,
          completedAt: null,
          sortOrder: k * 1024,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
          statusTimesVersion: 1,
        });
      }
    });
  }
}
