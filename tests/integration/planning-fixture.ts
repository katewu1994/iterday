import { getDocFromServer } from 'firebase/firestore';
import { normalizePlan, previewSchedule, taskPlan } from '@/domain/scheduling';
import { readEpicGraph } from '@/data/epic-graph';
import { applySchedule } from '@/data/scheduling';
import type { Repository } from '@/data/repository';

export const march = (day: number) => `2027-03-${String(day).padStart(2, '0')}`;
export const range = (from: number, to: number) =>
  normalizePlan(taskPlan({ plannedStartDate: march(from), plannedFinishDate: march(to) }));
export async function project(repo: Repository, links = true) {
  const epicId = await repo.createEpic({ title: 'Launch' }, 4, 'launch');
  await repo.createStory({ epicId, title: 'Design', status: 'active' }, 'plan');
  await repo.createStory({ epicId, title: 'Delivery', status: 'active' }, 'delivery');
  await repo.createTask(
    { storyId: 'plan', title: 'Design', priority: 'medium', plan: range(1, 3) },
    1,
    'design',
  );
  await repo.createTask(
    { storyId: 'delivery', title: 'Build', priority: 'high', plan: range(4, 5) },
    2,
    'build',
  );
  await repo.createTask(
    {
      storyId: 'delivery',
      title: 'Accept',
      priority: 'high',
      plan: range(8, 8),
      dueDate: march(9),
    },
    3,
    'qa',
  );
  const graph = () => readEpicGraph(repo, epicId);
  if (links) {
    for (const [from, to] of [
      ['design', 'build'],
      ['build', 'qa'],
    ])
      await applySchedule(
        repo,
        previewSchedule(await graph(), { taskId: to, predecessors: [from] }),
      );
  }
  const read = async <T>(name: string, id: string) =>
    (await getDocFromServer(repo.ref(name, id))).data() as T;
  return { graph, read, epicId };
}
