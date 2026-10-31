import type { Task, Workspace } from './types';
import { visibleStories, visibleTasks } from './selectors';
import { resolveTaskStatusTimes } from './task-status-times';
export interface TaskPeriodMetrics {
  tasksCreated: number;
  todo: number;
  doing: number;
  done: number;
}
export function taskPeriodMetrics(tasks: Task[], start: Date, end: Date): TaskPeriodMetrics {
  const counts = { tasksCreated: 0, todo: 0, doing: 0, done: 0 };
  const inRange = (time: Task['createdAt'] | null | undefined) =>
    !!time && time.toMillis() >= start.valueOf() && time.toMillis() < end.valueOf();
  for (const task of tasks) {
    if (inRange(task.createdAt)) counts.tasksCreated++;
    const times = resolveTaskStatusTimes(task);
    for (const status of ['todo', 'doing', 'done'] as const)
      if (inRange(times[status])) counts[status]++;
  }
  return counts;
}
export function tasksInPeriod(tasks: Task[], start: Date, end: Date) {
  return tasks.filter((task) => Object.values(taskPeriodMetrics([task], start, end)).some(Boolean));
}
// Archived Epics are finished work, so only active Stories under active Epics count.
export function activeStoryCount(data: Workspace) {
  return visibleStories(data).filter((s) => s.status === 'active').length;
}
export function currentMetrics(data: Workspace) {
  const tasks = visibleTasks(data);
  const done = tasks.filter((t) => t.status === 'done').length;
  return {
    activeStories: activeStoryCount(data),
    todo: tasks.filter((t) => t.status === 'todo').length,
    doing: tasks.filter((t) => t.status === 'doing').length,
    done,
    total: tasks.length,
    ratio: tasks.length ? done / tasks.length : null,
  };
}
