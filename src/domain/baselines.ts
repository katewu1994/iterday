import type { Timestamp } from 'firebase/firestore';
import { todayKey } from './dates';
import { actualFinish, daysBetween, visibleGraphTasks, type EpicGraph } from './scheduling';
import type { Story, Task } from './types';

export interface Baseline {
  id: string;
  epicId: string;
  epicTitle: string;
  name: string;
  reason: string;
  createdBy: string;
  createdAt: Timestamp;
  version: 1;
  taskCount: number;
  unscheduledCount: number;
}
export interface BaselineItem {
  id: string;
  title: string;
  storyId: string;
  storyTitle: string;
  plannedStartDate: string | null;
  plannedFinishDate: string | null;
  durationWorkdays: number | null;
}
export interface SavedBaseline {
  scope: string;
  header: Baseline;
  items: BaselineItem[];
}
export type ScopeChange = 'kept' | 'added' | 'archived' | 'deleted' | 'moved' | 'removed';
export interface ComparisonRow {
  id: string;
  before?: BaselineItem;
  after?: BaselineItem;
  change: ScopeChange;
  actualStart: string | null;
  actualFinish: string | null;
  plannedStartDelta: number | null;
  plannedFinishDelta: number | null;
  actualStartDelta: number | null;
  actualFinishDelta: number | null;
}
function item(task: Task, story: Story): BaselineItem {
  return {
    id: task.id,
    title: task.title,
    storyId: story.id,
    storyTitle: story.title,
    plannedStartDate: task.plannedStartDate ?? null,
    plannedFinishDate: task.plannedFinishDate ?? null,
    durationWorkdays: task.durationWorkdays ?? null,
  };
}
export function baselineItems(graph: EpicGraph) {
  const stories = new Map(graph.stories.map((s) => [s.id, s]));
  return visibleGraphTasks(graph).map((t) => item(t, stories.get(t.storyId)!));
}
function delta(from?: string | null, to?: string | null) {
  return from && to ? daysBetween(from, to) : null;
}
function target(items: BaselineItem[]) {
  return !items.length || items.some((t) => !t.plannedFinishDate)
    ? null
    : items.reduce(
        (latest, t) => (t.plannedFinishDate! > latest ? t.plannedFinishDate! : latest),
        '',
      );
}

export type CompareTo =
  { version: SavedBaseline } | { graph: EpicGraph; outside: Map<string, 'moved' | 'deleted'> };
export function compareBaseline(base: SavedBaseline, against: CompareTo) {
  const version = 'version' in against ? against.version : undefined;
  const graph = 'graph' in against ? against.graph : undefined;
  if (
    (version?.scope ?? graph?.scope) !== base.scope ||
    (version?.header.epicId ?? graph?.epic.id) !== base.header.epicId
  )
    throw new Error('Choose two plans from the same workspace and Epic.');
  if (graph?.epic.status === 'archived')
    throw new Error('This Epic is archived. Compare saved versions instead.');
  const tasks = new Map(graph?.tasks.map((t) => [t.id, t]));
  const current = version?.items ?? baselineItems(graph!);
  const left = new Map(base.items.map((t) => [t.id, t]));
  const right = new Map(current.map((t) => [t.id, t]));
  const scope = { kept: 0, added: 0, moved: 0, archived: 0, deleted: 0, removed: 0 };
  const rows: ComparisonRow[] = [];
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const before = left.get(id),
      after = right.get(id),
      task = tasks.get(id);
    const change = !before
      ? 'added'
      : after
        ? 'kept'
        : 'version' in against
          ? 'removed'
          : task
            ? 'archived'
            : against.outside.get(id);
    if (!change) throw new Error('This comparison is incomplete. Refresh to check moved tasks.');
    scope[change]++;
    const start = task?.firstStartedAt ? todayKey(task.firstStartedAt.toDate()) : null;
    const finish = task ? actualFinish(task) : null;
    rows.push({
      id,
      before,
      after,
      change,
      actualStart: start,
      actualFinish: finish,
      plannedStartDelta: delta(before?.plannedStartDate, after?.plannedStartDate),
      plannedFinishDelta: delta(before?.plannedFinishDate, after?.plannedFinishDate),
      actualStartDelta: delta(before?.plannedStartDate, start),
      actualFinishDelta: delta(before?.plannedFinishDate, finish),
    });
  }
  const originalFinish = target(base.items),
    currentFinish = target(current);
  return {
    rows,
    scope,
    original: base.items.length,
    current: current.length,
    originalFinish,
    currentFinish,
    targetDelta: delta(originalFinish, currentFinish),
    unscheduled: current.filter((t) => !t.plannedFinishDate).length,
    live: !!graph,
  };
}
export type Comparison = ReturnType<typeof compareBaseline>;

export function baselineProgress(result: Comparison, through: string, from?: string) {
  if (!result.live) throw new Error('Actual progress requires a current plan.');
  const included = (key: string | null | undefined) =>
    !!key && key <= through && (!from || key >= from);
  // A fixed cohort prevents added work from inflating completion of the original plan.
  const cohort = result.rows.filter((r) => r.before?.plannedFinishDate);
  const due = cohort.filter((r) => included(r.before!.plannedFinishDate));
  const actual = cohort.filter((r) => included(r.actualFinish));
  const outstanding = due.filter(
    (r) => !r.actualFinish && r.change !== 'moved' && r.change !== 'deleted',
  );
  return {
    planned: due.length,
    actual: actual.length,
    difference: actual.length - due.length,
    outstanding,
    total: cohort.length,
  };
}
