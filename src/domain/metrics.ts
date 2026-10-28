import type { ActivityLog, Workspace } from './types';
import { visibleTasks } from './selectors';
export interface EventMetrics {
  tasksCreated: number;
  movesToDoing: number;
  completionEvents: number;
  reopenEvents: number;
}
export function eventMetrics(logs: ActivityLog[]): EventMetrics {
  return logs.reduce(
    (counts, log) => {
      if (log.type === 'task_created') counts.tasksCreated++;
      if (log.type === 'task_status_changed') {
        if (log.toStatus === 'doing') counts.movesToDoing++;
        if (log.toStatus === 'done') counts.completionEvents++;
        if (log.fromStatus === 'done' && log.toStatus !== 'done') counts.reopenEvents++;
      }
      return counts;
    },
    { tasksCreated: 0, movesToDoing: 0, completionEvents: 0, reopenEvents: 0 },
  );
}
export function logsInRange(logs: ActivityLog[], start: Date, end: Date) {
  return logs.filter(
    (log) =>
      log.occurredAt.toMillis() >= start.valueOf() && log.occurredAt.toMillis() < end.valueOf(),
  );
}
export function currentMetrics(data: Workspace) {
  const tasks = visibleTasks(data);
  const done = tasks.filter((t) => t.status === 'done').length;
  const epicIds = new Set(data.epics.map((epic) => epic.id));
  return {
    activeStories: data.stories.filter((s) => s.status === 'active' && epicIds.has(s.epicId))
      .length,
    todo: tasks.filter((t) => t.status === 'todo').length,
    doing: tasks.filter((t) => t.status === 'doing').length,
    done,
    total: tasks.length,
    ratio: tasks.length ? done / tasks.length : null,
  };
}
export function groupedEvents(logs: ActivityLog[], field: 'epicId' | 'storyId') {
  const map = new Map<string, ActivityLog[]>();
  for (const log of logs) {
    const id = log[field];
    if (id) map.set(id, [...(map.get(id) ?? []), log]);
  }
  return [...map]
    .map(([id, items]) => ({ id, events: items.length, ...eventMetrics(items) }))
    .sort((a, b) => b.events - a.events || (a.id < b.id ? -1 : 1));
}
