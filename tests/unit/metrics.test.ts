import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { currentMetrics, eventMetrics, groupedEvents, logsInRange } from '@/domain/metrics';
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
describe('truthful event metrics', () => {
  it('counts repeated completions as events and a reopen to Doing in both categories', () => {
    const logs = [log('todo', 'done'), log('done', 'doing'), log('doing', 'done')];
    expect(eventMetrics(logs)).toEqual({
      tasksCreated: 0,
      completionEvents: 2,
      movesToDoing: 1,
      reopenEvents: 1,
    });
    expect(groupedEvents(logs, 'epicId')[0]).toMatchObject({
      id: 'e',
      completionEvents: 2,
      events: 3,
    });
  });
  it('counts active Stories across Epic statuses while archives still hide current tasks', () => {
    const data = {
      epics: [{ id: 'e', status: 'active' } as Epic],
      stories: [{ id: 's', epicId: 'e', status: 'active' } as Story],
      tasks: [{ id: 't', storyId: 's', status: 'done', sortOrder: 0 } as Task],
    };
    expect(currentMetrics(data)).toMatchObject({ done: 1, ratio: 1, activeStories: 1 });
    data.epics[0].status = 'archived';
    expect(currentMetrics(data)).toMatchObject({ done: 0, ratio: null, activeStories: 1 });
    for (const status of ['backlog', 'paused', 'completed', 'archived'] as const) {
      data.stories[0].status = status;
      expect(currentMetrics(data).activeStories).toBe(0);
    }
    data.stories[0].status = 'active';
    expect(currentMetrics(data).activeStories).toBe(1);
    data.epics = [];
    expect(currentMetrics(data).activeStories).toBe(0);
    expect(
      eventMetrics([log('todo', 'done'), log('done', 'doing'), log('doing', 'done')])
        .completionEvents,
    ).toBe(2);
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
    expect(logsInRange(logs, range.start, range.end)).toHaveLength(2);
    expect(todayKey(new Date('2026-10-20T15:00:00Z'))).toBe('2026-10-21');
  });
});
