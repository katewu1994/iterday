import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  dependencyId,
  daysBetween,
  normalizePlan,
  previewSchedule,
  shiftPlan,
  taskPlan,
  workdayFinish,
  workdayCount,
  workday,
  addCalendarDays,
  type Dependency,
  type EpicGraph,
  type TaskPlan,
} from '@/domain/scheduling';
import type { Task } from '@/domain/types';

const time = Timestamp.fromMillis(1);
const clocks = { createdAt: time, updatedAt: time };
const iso = (d: number) => `2027-03-${String(d).padStart(2, '0')}`;
function dates(start: number, end: number): TaskPlan {
  return normalizePlan({
    ...taskPlan({}),
    plannedStartDate: iso(start),
    plannedFinishDate: iso(end),
  });
}
function row(id: string, start: number, end: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    status: 'todo',
    storyId: 's',
    sortOrder: 0,
    priority: 'low',
    ...clocks,
    ...dates(start, end),
    ...extra,
  };
}
function edge(a: string, b: string): Dependency {
  return {
    id: dependencyId(a, b),
    predecessorId: a,
    successorId: b,
    epicId: 'e',
    type: 'FS',
    createdAt: time,
    createdBy: 'author',
  };
}
function graph(): EpicGraph {
  return {
    scope: 'test',
    epic: { ...clocks, id: 'e', title: 'Launch', status: 'active', sortOrder: 0 },
    stories: [{ ...clocks, id: 's', epicId: 'e', status: 'active', title: 'Release' }],
    tasks: [
      row('Design', 1, 3),
      row('Build', 4, 5, { assigneeUid: 'alex' }),
      row('QA', 8, 8, { dueDate: iso(9) }),
    ],
    dependencies: [edge('Design', 'Build'), edge('Build', 'QA')],
  };
}
describe('workday scheduling', () => {
  it('moves the complete chain across a weekend, retaining duration, status and deadline', () => {
    const project = graph();
    const result = previewSchedule(project, {
      taskId: 'Design',
      plan: shiftPlan(project.tasks[0], 'finish', 2, false),
    });
    expect(result.changes.map((c) => [c.task.id, c.after])).toEqual([
      ['Design', dates(1, 5)],
      ['Build', dates(8, 9)],
      ['QA', dates(10, 10)],
    ]);
    expect(result.warnings.get('QA')).toContain('1 calendar day past the deadline');
    expect(project).toEqual(graph());
  });
  it('takes the latest of all predecessors, with one adjustment per successor and no unrelated changes', () => {
    const g = graph();
    g.tasks.push(row('Copy', 1, 10), row('Other', 1, 1));
    g.dependencies.push(edge('Copy', 'QA'));
    const { changes } = previewSchedule(g, { taskId: 'Design', plan: dates(1, 5) });
    expect(changes.map((c) => c.task.id)).toEqual(['Design', 'Build', 'QA']);
    expect(changes.at(-1)?.after).toEqual(dates(11, 11));
  });
  it('can pull work forward, respecting explicit constraints until cleared', () => {
    const g = graph();
    const request = { taskId: 'Design', plan: dates(1, 1) };
    expect(previewSchedule(g, request).changes[1].after).toEqual(dates(2, 3));
    g.tasks[1].startNoEarlierThan = iso(4);
    expect(previewSchedule(g, request).changes).toHaveLength(1);
    const moved = shiftPlan(g.tasks[1], 'move', 4, true);
    expect(moved).toMatchObject({
      durationWorkdays: 2,
      plannedFinishDate: iso(9),
      startNoEarlierThan: iso(8),
    });
    expect(shiftPlan(g.tasks[1], 'start', 20, true)).toMatchObject({
      durationWorkdays: 1,
      plannedStartDate: iso(5),
    });
  });
  it.each(['manual', 'doing', 'done', 'reopened'])(
    'keeps a %s successor in place and reports conflict',
    (kind) => {
      const g = graph();
      const frozen = g.tasks[1];
      if (kind === 'manual') {
        frozen.scheduleMode = 'manual';
        frozen.durationWorkdays = null;
      } else if (kind === 'reopened') frozen.statusChangedAt = { done: time };
      else if (kind === 'doing' || kind === 'done') frozen.status = kind;
      const result = previewSchedule(g, { taskId: 'Design', plan: dates(1, 5) });
      expect(result.changes.some((c) => c.task.id === 'Build')).toBe(false);
      expect(result.warnings.get('Build')?.join(' ')).toMatch(/Predecessor/);
    },
  );
  it('uses actual completion in Tokyo, never a trailing status clock after reopening', () => {
    const g = graph();
    const actual = Timestamp.fromDate(new Date('2027-03-07T15:00:00Z'));
    Object.assign(g.tasks[0], {
      status: 'done',
      completedAt: actual,
      statusChangedAt: { done: actual },
    });
    expect(previewSchedule(g).changes[0].after).toEqual(dates(9, 10));
    Object.assign(g.tasks[0], { status: 'todo', completedAt: null });
    expect(previewSchedule(g).changes).toHaveLength(0);
  });
  it('stops a missing date from propagating and uses duration-only input when ready', () => {
    const g = graph();
    Object.assign(g.tasks[0], taskPlan({}));
    Object.assign(g.tasks[1], taskPlan({ durationWorkdays: 2 }));
    expect(previewSchedule(g).warnings.get('QA')).toContain('Waiting for a predecessor date');
    expect(previewSchedule(g, { taskId: 'Design', plan: dates(1, 3) }).changes[1].after).toEqual(
      dates(4, 5),
    );
  });
  it('rejects cycles including a suspended edge, dangling endpoints, duplicate and self links', () => {
    const g = graph();
    g.tasks[1].archivedAt = time;
    expect(previewSchedule(g, { taskId: 'Design', plan: dates(1, 5) }).changes).toHaveLength(1);
    expect(() => previewSchedule(g, { taskId: 'Design', predecessors: ['QA'] })).toThrow(
      /Circular dependency.*Build/,
    );
    expect(() => previewSchedule(g, { taskId: 'Design', predecessors: ['Design'] })).toThrow(
      /itself/,
    );
    expect(() => previewSchedule(g, { taskId: 'QA', predecessors: ['Design', 'Design'] })).toThrow(
      /once/,
    );
    g.dependencies.push(edge('Unknown', 'QA'));
    expect(() => previewSchedule(g)).toThrow(/missing/);
  });
  it('keeps a previously dated branch blocked by an undated ancestor during a downstream edit', () => {
    const g = graph();
    Object.assign(g.tasks[0], taskPlan({}));
    const result = previewSchedule(g, { taskId: 'QA', plan: taskPlan({ durationWorkdays: 2 }) });
    expect(result.checked).toEqual(new Set(['QA', 'Build', 'Design']));
    expect(result.changes[0].after.plannedStartDate).toBeNull();
    expect(result.warnings.get('QA')).toContain('Waiting for a predecessor date');
  });
  it('handles leap days and calendar boundaries and refuses nonsensical ranges', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(workdayFinish('2027-12-31', 2)).toBe('2028-01-03');
    expect(workdayFinish(iso(6), 1)).toBe(iso(8));
    expect(() => dates(5, 2)).toThrow();
    expect(() => normalizePlan(taskPlan({ plannedFinishDate: '2027-02-29' }))).toThrow();
    expect(() => normalizePlan(taskPlan({ durationWorkdays: 0.1 }))).toThrow();
  });
});

it('counts inclusive workdays independently of device time zones or skipped local dates', () => {
  // 30 Dec 2011 was a Friday in Tokyo even on devices whose local calendar skipped that date.
  expect(workday('2011-12-30')).toBe('2011-12-30');
  expect(addCalendarDays('2011-12-29', 1)).toBe('2011-12-30');
  expect(daysBetween('2011-12-29', '2011-12-31')).toBe(2);
  expect(workdayFinish('2011-12-29', 3)).toBe('2012-01-02');
  expect(workdayCount('2011-12-29', '2012-01-02')).toBe(3);
  for (const day of [
    '2028-02-28',
    '2028-02-29',
    '2028-03-01',
    '2028-03-02',
    '2028-03-03',
    '2028-03-04',
    '2028-03-05',
  ]) {
    for (const n of [1, 2, 3, 4, 5, 6, 10, 11, 21, 365, 100000]) {
      const finish = workdayFinish(day, n);
      expect(workdayCount(day, finish)).toBe(n);
      expect(workday(finish)).toBe(finish);
    }
  }
  expect(() => workdayFinish('9999-12-31', 2)).toThrow('supported date range');
});
