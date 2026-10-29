import { taskStatuses, type ActivityLog, type Task, type TaskStatusTimes } from './types';

export function needsLegacyStatusTimes(task: Task) {
  return taskStatuses.some((status) => task.statusChangedAt?.[status] === undefined);
}

export function legacyTaskStatusTimes(logs: ActivityLog[]) {
  const result = new Map<string, TaskStatusTimes>();
  for (const log of logs) {
    const status =
      log.type === 'task_created'
        ? 'todo'
        : log.type === 'task_status_changed' &&
            taskStatuses.includes(log.toStatus as Task['status'])
          ? (log.toStatus as Task['status'])
          : null;
    if (!status) continue;
    const times = result.get(log.entityId) ?? {};
    const previous = times[status];
    if (!previous || log.occurredAt.valueOf() > previous.valueOf()) times[status] = log.occurredAt;
    result.set(log.entityId, times);
  }
  return result;
}

export function resolveTaskStatusTimes(task: Task, legacy: TaskStatusTimes = {}): TaskStatusTimes {
  return {
    // Creation was always in To Do. Never infer a status time from updatedAt:
    // editing, ordering and archiving also update that clock.
    todo: task.createdAt,
    ...(task.completedAt ? { done: task.completedAt } : {}),
    ...legacy,
    ...task.statusChangedAt,
  };
}
