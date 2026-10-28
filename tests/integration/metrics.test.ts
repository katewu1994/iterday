import { expect, it } from 'vitest';
import { moveTask } from '@/data/task-mutations';
import { currentMetrics, eventMetrics, logsInRange } from '@/domain/metrics';
import { period, todayKey } from '@/domain/dates';
import type { ActivityLog, Task } from '@/domain/types';
import { client, hierarchy, list, read, resetData } from './helpers';
it('matches the board current state while keeping completion history after archival', async () => {
  await resetData();
  const c = await client();
  try {
    const { task, epic } = await hierarchy(c.repo);
    let current = task;
    for (const status of ['done', 'doing', 'done'] as const) {
      await moveTask(c.repo, current, status, []);
      current = await read<Task>(c.db, 'tasks', task.id);
    }
    const range = period('daily', todayKey());
    const logs = logsInRange(
      await list<ActivityLog>(c.db, 'activity_logs'),
      range.start,
      range.end,
    );
    expect(eventMetrics(logs)).toEqual({
      tasksCreated: 1,
      completionEvents: 2,
      movesToDoing: 1,
      reopenEvents: 1,
    });
    expect(
      currentMetrics({
        epics: await list(c.db, 'epics'),
        stories: await list(c.db, 'stories'),
        tasks: await list(c.db, 'tasks'),
      }),
    ).toMatchObject({ done: 1, ratio: 1 });
    await c.repo.archiveEpic(epic, true);
    expect(
      currentMetrics({
        epics: await list(c.db, 'epics'),
        stories: await list(c.db, 'stories'),
        tasks: await list(c.db, 'tasks'),
      }),
    ).toMatchObject({ total: 0, ratio: null });
    expect(eventMetrics(await list<ActivityLog>(c.db, 'activity_logs')).completionEvents).toBe(2);
  } finally {
    await c.close();
  }
});
