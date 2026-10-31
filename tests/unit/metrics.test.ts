import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { currentMetrics, taskPeriodMetrics, tasksInPeriod } from '@/domain/metrics';
import {
  legacyTaskStatusTimes,
  needsLegacyStatusTimes,
  resolveTaskStatusTimes,
} from '@/domain/task-status-times';
import { period, todayKey } from '@/domain/dates';
import type { ActivityLog, Epic, Story, Task } from '@/domain/types';
function log(
  fromStatus: 'todo' | 'doing' | 'done',
  toStatus: 'todo' | 'doing' | 'done',
  time = 1,
): ActivityLog {
  return {
    id: String(time),
    type: 'task_status_changed',
    entityId: 't',
    storyId: 's',
    epicId: 'e',
    titleSnapshot: 'Snapshot',
    fromStatus,
    toStatus,
    occurredAt: Timestamp.fromMillis(time),
  };
}
describe('latest status metrics', () => {
  it('keeps only the latest occurrence per status, preserves nanosecond order and honors stored timestamps', () => {
    const logs = [
      log('doing', 'done', 50),
      log('todo', 'done', 20),
      log('done', 'doing', 30),
      log('done', 'todo', 40),
    ];
    const legacy = legacyTaskStatusTimes(logs).get('t');
    const task = {
      id: 't',
      createdAt: Timestamp.fromMillis(1),
      status: 'doing',
      statusChangedAt: { doing: Timestamp.fromMillis(60) },
    } as Task;
    expect(needsLegacyStatusTimes(task)).toBe(true);
    const times = resolveTaskStatusTimes(task, legacy);
    expect(times.todo?.toMillis()).toBe(40);
    expect(times.doing?.toMillis()).toBe(60);
    expect(times.done?.toMillis()).toBe(50);
    const tasks = [{ ...task, statusChangedAt: times }];
    expect(taskPeriodMetrics(tasks, new Date(0), new Date(100))).toEqual({
      tasksCreated: 1,
      todo: 1,
      doing: 1,
      done: 1,
    });
    expect(taskPeriodMetrics(tasks, new Date(10), new Date(30)).done).toBe(0);
    const precise = log('todo', 'done', 50);
    precise.occurredAt = new Timestamp(0, 50000001);
    expect(
      legacyTaskStatusTimes([precise, ...logs])
        .get('t')
        ?.done?.isEqual(precise.occurredAt),
    ).toBe(true);
    expect(
      resolveTaskStatusTimes(
        { ...task, statusChangedAt: { todo: task.createdAt, doing: null, done: null } },
        legacy,
      ).done,
    ).toBeNull();
    expect(
      resolveTaskStatusTimes({
        ...task,
        statusChangedAt: undefined,
        updatedAt: Timestamp.fromMillis(99),
      }).doing,
    ).toBeUndefined();
  });
  it('counts active Stories only under active Epics while archives hide current tasks', () => {
    const data = {
      epics: [{ id: 'e', status: 'active' } as Epic],
      stories: [{ id: 's', epicId: 'e', status: 'active' } as Story],
      tasks: [{ id: 't', storyId: 's', status: 'done', sortOrder: 0 } as Task],
    };
    expect(currentMetrics(data)).toMatchObject({ done: 1, ratio: 1, activeStories: 1 });
    data.epics[0].status = 'archived';
    expect(currentMetrics(data)).toMatchObject({ done: 0, ratio: null, activeStories: 0 });
    data.epics[0].status = 'active';
    for (const status of ['backlog', 'paused', 'completed', 'archived'] as const) {
      data.stories[0].status = status;
      expect(currentMetrics(data).activeStories).toBe(0);
    }
    data.stories[0].status = 'active';
    expect(currentMetrics(data).activeStories).toBe(1);
    data.epics = [];
    expect(currentMetrics(data).activeStories).toBe(0);
  });
  it('uses JST midnight with a half-open interval', () => {
    const range = period('daily', '2026-10-21');
    expect(range.start.toISOString()).toBe('2026-10-20T15:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-10-21T15:00:00.000Z');
    const logs = [
      log('todo', 'done', range.start.valueOf() - 1),
      log('todo', 'done', range.start.valueOf()),
      log('todo', 'done', range.end.valueOf() - 1),
      log('todo', 'done', range.end.valueOf()),
    ];
    const tasks = logs.map(
      (record, i) =>
        ({
          id: String(i),
          createdAt: Timestamp.fromMillis(0),
          statusChangedAt: { done: record.occurredAt },
        }) as Task,
    );
    expect(taskPeriodMetrics(tasks, range.start, range.end).done).toBe(2);
    expect(tasksInPeriod(tasks, range.start, range.end)).toHaveLength(2);
    expect(todayKey(new Date('2026-10-20T15:00:00Z'))).toBe('2026-10-21');
  });
});
