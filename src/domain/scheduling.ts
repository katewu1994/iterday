import { dateKey, plainDate } from './calendar';
import type { Timestamp } from 'firebase/firestore';
import type { Epic, Story, Task } from './types';
import { todayKey } from './dates';
import { isCalendarDate } from './validation';

export interface Dependency {
  id: string;
  epicId: string;
  predecessorId: string;
  successorId: string;
  type: 'FS';
  createdBy: string;
  createdAt: Timestamp;
}
export type Link = Omit<Dependency, 'createdAt' | 'createdBy'>;
export interface EpicGraph {
  scope: string;
  epic: Epic;
  stories: Story[];
  tasks: Task[];
  dependencies: Dependency[];
}
export interface TaskPlan {
  plannedStartDate: string | null;
  plannedFinishDate: string | null;
  scheduleMode: 'auto' | 'manual';
  durationWorkdays: number | null;
  startNoEarlierThan: string | null;
}
export interface ScheduleEdit {
  taskId: string;
  plan?: TaskPlan;
  predecessors?: string[];
}
export interface PlanChange {
  task: Task;
  before: TaskPlan;
  after: TaskPlan;
  reason: string;
}
export interface SchedulePreview {
  graph: EpicGraph;
  changes: PlanChange[];
  added: Link[];
  removed: Dependency[];
  warnings: Map<string, string[]>;
  checked: Set<string>;
}

export function daysBetween(start: string, end: string) {
  return plainDate(start).until(plainDate(end)).days;
}
export function addCalendarDays(start: string, days: number) {
  return dateKey(plainDate(start).add({ days }));
}
function firstWorkday(key: string) {
  const day = plainDate(key);
  return day.dayOfWeek > 5 ? day.add({ days: 8 - day.dayOfWeek }) : day;
}
export function workday(start: string) {
  return dateKey(firstWorkday(start));
}
export function workdayFinish(start: string, duration: number) {
  if (!Number.isSafeInteger(duration) || duration < 1 || duration > 100000)
    throw new Error('Duration must be between 1 and 100,000 whole workdays.');
  // Monday is day one. Each complete block of five consumed weekdays
  // crosses one weekend. A one-day task finishes on its start date.
  const from = firstWorkday(start);
  const offset = duration - 1;
  const weekends = Math.floor((from.dayOfWeek - 1 + offset) / 5);
  return dateKey(from.add({ days: offset + 2 * weekends }));
}
export function workdayCount(start: string, end: string) {
  if (start > end) throw new Error('Finish must be on or after start.');
  const from = firstWorkday(start);
  const elapsed = from.until(firstWorkday(end)).days;
  const weekends = Math.floor((from.dayOfWeek - 1 + elapsed) / 7);
  return elapsed - 2 * weekends + 1;
}
export function taskPlan(task: Partial<TaskPlan> | Task): TaskPlan {
  return {
    plannedStartDate: task.plannedStartDate ?? null,
    plannedFinishDate: task.plannedFinishDate ?? null,
    scheduleMode: task.scheduleMode ?? 'auto',
    durationWorkdays: task.durationWorkdays ?? null,
    startNoEarlierThan: task.startNoEarlierThan ?? null,
  };
}
export const planKeys = Object.keys(taskPlan({})) as (keyof TaskPlan)[];
export function samePlan(a: TaskPlan, b: TaskPlan) {
  return planKeys.every((k) => a[k] === b[k]);
}
export function normalizePlan(input: TaskPlan): TaskPlan {
  const {
    scheduleMode: mode,
    plannedStartDate: start,
    plannedFinishDate: finish,
    durationWorkdays: days,
    startNoEarlierThan: floor,
  } = input;
  if (mode !== 'auto' && mode !== 'manual') throw new Error('Select a schedule mode.');
  for (const value of [start, finish, floor])
    if (value !== null && !isCalendarDate(value)) throw new Error('Choose a valid calendar date.');
  if (finish && !start) throw new Error('Add a start date before setting the finish.');
  if (start && finish && start > finish) throw new Error('Finish must be on or after start.');
  if (mode === 'manual') {
    if (start && !finish) throw new Error('Manual schedules need both dates.');
    return { ...input, durationWorkdays: null, startNoEarlierThan: null };
  }
  const duration = start && finish ? workdayCount(start, finish) : days;
  if (duration !== null && (!Number.isSafeInteger(duration) || duration < 1 || duration > 100000))
    throw new Error('Duration must be between 1 and 100,000 whole workdays.');
  if (start && !duration) throw new Error('Choose a finish date or duration.');
  const from = start && workday(floor && floor > start ? floor : start);
  return {
    plannedStartDate: from,
    plannedFinishDate: from && duration ? workdayFinish(from, duration) : null,
    scheduleMode: 'auto',
    durationWorkdays: duration,
    startNoEarlierThan: floor,
  };
}
export function taskStarted(task: Task) {
  return (
    task.status !== 'todo' ||
    !!task.firstStartedAt ||
    !!task.statusChangedAt?.doing ||
    !!task.statusChangedAt?.done
  );
}
export function actualFinish(task: Task) {
  return task.status === 'done' && task.completedAt ? todayKey(task.completedAt.toDate()) : null;
}
export function visibleGraphTasks(graph: EpicGraph) {
  if (graph.epic.status === 'archived') return [];
  const stories = new Set(
    graph.stories
      .filter((s) => s.status !== 'archived' && s.epicId === graph.epic.id)
      .map((s) => s.id),
  );
  return graph.tasks.filter((t) => !t.archivedAt && stories.has(t.storyId));
}
export const dependencyId = (before: string, after: string) => `${before}~${after}`;
function linkChanges(graph: EpicGraph, edit: ScheduleEdit | undefined, active: Set<string>) {
  const added: Link[] = [];
  const removed: Dependency[] = [];
  if (edit?.predecessors) {
    const incoming = graph.dependencies.filter((d) => d.successorId === edit.taskId);
    const unique = new Set(edit.predecessors);
    if (unique.size !== edit.predecessors.length)
      throw new Error('A predecessor can only be linked once.');
    for (const d of incoming) if (!unique.has(d.predecessorId)) removed.push(d);
    for (const predecessorId of unique) {
      if (incoming.some((d) => d.predecessorId === predecessorId)) continue;
      if (!active.has(predecessorId)) throw new Error('Choose a task in this active Epic.');
      added.push({
        id: dependencyId(predecessorId, edit.taskId),
        type: 'FS',
        epicId: graph.epic.id,
        predecessorId,
        successorId: edit.taskId,
      });
    }
  }
  return { added, removed };
}

function sortedGraph(graph: EpicGraph, links: Link[]) {
  const tasks = new Map(graph.tasks.map((t) => [t.id, t]));
  const parents = new Map(graph.stories.map((s) => [s.id, s.epicId]));
  const incoming = new Map<string, string[]>(),
    outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  const unique = new Set<string>();
  for (const id of tasks.keys()) {
    incoming.set(id, []);
    outgoing.set(id, []);
  }
  for (const d of links) {
    const { predecessorId: from, successorId: to } = d;
    if (from === to) throw new Error('A task cannot depend on itself.');
    if (
      d.type !== 'FS' ||
      d.id !== dependencyId(from, to) ||
      d.epicId !== graph.epic.id ||
      [from, to].some((id) => {
        const task = tasks.get(id);
        return !task || parents.get(task.storyId) !== graph.epic.id;
      })
    )
      throw new Error(
        'A dependency refers to a missing task or a different Epic. Review its endpoints.',
      );
    if (unique.has(d.id)) throw new Error('Duplicate dependency.');
    unique.add(d.id);
    incoming.get(to)!.push(from);
    outgoing.get(from)!.push(to);
  }
  // Use a queue instead of recursion so long chains cannot exhaust the stack.
  // Archived edges take part in cycle detection, but do not shift dates.
  const order: string[] = [];
  for (const [id, ids] of incoming) {
    indegree.set(id, ids.length);
    if (!ids.length) order.push(id);
  }
  for (let i = 0; i < order.length; i++)
    for (const child of outgoing.get(order[i])!) {
      const degree = indegree.get(child)! - 1;
      indegree.set(child, degree);
      if (!degree) order.push(child);
    }
  if (order.length !== tasks.size) {
    let id = Array.from(tasks.keys()).find((k) => indegree.get(k)! > 0)!;
    const visited = new Map<string, number>();
    while (!visited.has(id)) {
      visited.set(id, visited.size);
      id = incoming.get(id)!.find((parent) => indegree.get(parent)! > 0)!;
    }
    const cycle = [...Array.from(visited.keys()).slice(visited.get(id)), id]
      .reverse()
      .map((k) => tasks.get(k)!.title);
    throw new Error(`Circular dependency: ${cycle.join(' → ')}.`);
  }
  return { tasks, incoming, order };
}

// Recalculate the edited task and its reachable successors. A request without
// an edit recalculates all active rows, regardless of UI filters and paging.
export function previewSchedule(
  graph: EpicGraph,
  edit?: ScheduleEdit,
  roots?: string[],
): SchedulePreview {
  const active = new Set(visibleGraphTasks(graph).map((t) => t.id));
  if (edit && !active.has(edit.taskId)) throw new Error('This task is not in the active Epic.');
  const { added, removed } = linkChanges(graph, edit, active);
  const links = [...graph.dependencies.filter((d) => !removed.includes(d)), ...added];
  const { tasks, incoming, order } = sortedGraph(graph, links);
  const affected = new Set(edit ? [edit.taskId] : (roots ?? active));
  const checked = new Set<string>();
  const finishes = new Map<string, string | null>();
  const warnings = new Map<string, string[]>();
  const changes: PlanChange[] = [];
  for (const d of removed) {
    checked.add(d.predecessorId);
    checked.add(d.successorId);
  }
  for (const id of order) {
    if (!active.has(id)) continue;
    const task = tasks.get(id)!;
    const all = incoming.get(id)!;
    const parents = all.filter((p) => active.has(p));
    // An explicitly archived root also releases its successors. Inactive
    // rows do not constrain dates and do not propagate through a paused chain.
    if (all.some((p) => affected.has(p))) affected.add(id);
    const before = taskPlan(task);
    let plan = before;
    const unknown = parents.filter((p) => !finishes.get(p));
    const reasons: string[] = [];
    if (affected.has(id)) {
      checked.add(id);
      all.forEach((p) => checked.add(p));
      if (edit?.taskId === id && edit.plan) {
        plan = normalizePlan(edit.plan);
        if (!samePlan(plan, before) && task.status === 'done')
          throw new Error('Reopen this task to edit its plan.');
        if (
          taskStarted(task) &&
          before.plannedStartDate &&
          plan.plannedStartDate !== before.plannedStartDate
        )
          throw new Error(
            'Started tasks keep their original planned start. Adjust the finish instead.',
          );
      }
      const manualOrStarted = plan.scheduleMode === 'manual' || taskStarted(task);
      const last = parents.reduce((v, p) => {
        const end = finishes.get(p);
        return end && end > v ? end : v;
      }, '');
      const earliest = last ? workday(addCalendarDays(last, 1)) : null;
      if (unknown.length) reasons.push('Waiting for a predecessor date');
      if (!unknown.length && earliest && !manualOrStarted && plan.durationWorkdays) {
        const start = workday(
          plan.startNoEarlierThan && plan.startNoEarlierThan > earliest
            ? plan.startNoEarlierThan
            : earliest,
        );
        plan = {
          ...plan,
          plannedStartDate: start,
          plannedFinishDate: workdayFinish(start, plan.durationWorkdays),
        };
      }
      if (earliest && manualOrStarted && plan.plannedStartDate && plan.plannedStartDate < earliest)
        reasons.push(`Predecessor requires a start on or after ${earliest}`);
      if (
        parents.some((p) => warnings.get(p)?.some((message) => message.startsWith('Predecessor')))
      )
        reasons.push('Predecessor has a scheduling conflict');
      if (!plan.plannedStartDate && task.status !== 'done') reasons.push('Unscheduled');
      if (
        task.status !== 'done' &&
        plan.plannedFinishDate &&
        task.dueDate &&
        isCalendarDate(task.dueDate) &&
        plan.plannedFinishDate > task.dueDate
      ) {
        const days = daysBetween(task.dueDate, plan.plannedFinishDate);
        reasons.push(`${days} calendar day${days === 1 ? '' : 's'} past the deadline`);
      }
      if (reasons.length) warnings.set(id, reasons);
      if (!samePlan(before, plan))
        changes.push({
          task,
          before,
          after: plan,
          reason:
            edit?.taskId === id
              ? 'Edited plan'
              : `After ${parents.map((p) => tasks.get(p)!.title).join(', ')}`,
        });
    }
    // Even when only a downstream task is edited, a missing upstream date
    // must not silently turn an old forecast into a usable predecessor.
    if (unknown.length && plan.scheduleMode === 'auto' && !taskStarted(task)) {
      finishes.set(id, null);
      continue;
    }
    finishes.set(id, task.status === 'done' ? actualFinish(task) : plan.plannedFinishDate);
  }
  // Unedited ancestors also determine whether each branch has reliable dates.
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    if (checked.has(id) && active.has(id))
      for (const parent of incoming.get(id)!) checked.add(parent);
  }
  return { graph, changes, added, removed, warnings, checked };
}
export function hasScheduleChanges(preview: SchedulePreview) {
  return !!(preview.changes.length || preview.added.length || preview.removed.length);
}

// Date handles are independent of Kanban position. Dragging the body of an
// auto-scheduled successor also records an explicit, removable earliest start.
export type DragPart = 'move' | 'start' | 'finish';
export function shiftPlan(task: Task, part: DragPart, days: number, linked: boolean) {
  const plan = taskPlan(task);
  const start = plan.plannedStartDate,
    end = plan.plannedFinishDate;
  if (!start || !end || !days) return plan;
  const automatic = plan.scheduleMode === 'auto';
  if (part !== 'finish') {
    let next = addCalendarDays(start, days);
    if (automatic) next = workday(next);
    if (part === 'start' && next > end) next = end;
    plan.plannedStartDate = next;
    if (automatic && (linked || plan.startNoEarlierThan)) plan.startNoEarlierThan = next;
    if (part === 'move')
      plan.plannedFinishDate = automatic
        ? workdayFinish(next, plan.durationWorkdays ?? workdayCount(start, end))
        : addCalendarDays(end, days);
  } else {
    const next = addCalendarDays(end, days);
    plan.plannedFinishDate = next < start ? start : next;
  }
  return normalizePlan(plan);
}
