import { expect, it } from 'vitest';
import { moveTask } from '@/data/task-mutations';
import { currentMetrics, taskPeriodMetrics } from '@/domain/metrics';
import { period, todayKey } from '@/domain/dates';
import type { Task } from '@/domain/types';
import { client, hierarchy, list, read, resetData } from './helpers';
it('matches the board current state while keeping latest status timestamps after archival', async () => {
  await resetData();
  const c = await client();
  try {
    const { task, story, epic } = await hierarchy(c.repo);
    let current = task;
    for (const status of ['done', 'doing', 'done'] as const) {
      await moveTask(c.repo, current, status, []);
      current = await read<Task>(c.db, 'tasks', task.id);
    }
    const range = period('daily', todayKey());
    expect(taskPeriodMetrics(await list<Task>(c.db, 'tasks'), range.start, range.end)).toEqual({
      tasksCreated: 1,
      todo: 1,
      doing: 1,
      done: 1,
    });
    expect(
      currentMetrics({
        epics: await list(c.db, 'epics'),
        stories: await list(c.db, 'stories'),
        tasks: await list(c.db, 'tasks'),
      }),
    ).toMatchObject({ done: 1, ratio: 1 });
    await c.repo.setStoryStatus(story, 'completed');
    await c.repo.archiveEpic(epic, true);
    expect(
      currentMetrics({
        epics: await list(c.db, 'epics'),
        stories: await list(c.db, 'stories'),
        tasks: await list(c.db, 'tasks'),
      }),
    ).toMatchObject({ total: 0, ratio: null });
    expect(taskPeriodMetrics(await list<Task>(c.db, 'tasks'), range.start, range.end).done).toBe(1);
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
  } finally {
    await c.close();
  }
});
