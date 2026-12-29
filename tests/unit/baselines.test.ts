import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  baselineItems,
  baselineProgress,
  compareBaseline,
  type SavedBaseline,
} from '@/domain/baselines';
import type { EpicGraph } from '@/domain/scheduling';
import type { Task } from '@/domain/types';

const stamp = Timestamp.fromDate(new Date('2027-01-01T15:00:00Z'));
const clocks = { createdAt: stamp, updatedAt: stamp };
const task: Task = {
  ...clocks,
  id: 'ui',
  title: 'Interface',
  storyId: 's',
  sortOrder: 2,
  priority: 'medium',
  status: 'todo',
  scheduleMode: 'manual',
  plannedStartDate: '2027-01-08',
  plannedFinishDate: '2027-01-10',
  durationWorkdays: null,
  startNoEarlierThan: null,
  dueDate: '2027-01-31',
};
function scope(tasks: Task[]): EpicGraph {
  return {
    scope: 'private',
    epic: { ...clocks, id: 'release', status: 'active', title: 'Release', sortOrder: 1 },
    stories: ['s', 't'].map((id) => ({
      ...clocks,
      id,
      status: 'active',
      title: id,
      epicId: 'release',
    })),
    dependencies: [],
    tasks,
  };
}
function version(graph: EpicGraph, id: string): SavedBaseline {
  const items = baselineItems(graph);
  return {
    scope: graph.scope,
    items,
    header: {
      id,
      epicId: graph.epic.id,
      epicTitle: graph.epic.title,
      createdBy: 'tester',
      createdAt: stamp,
      version: 1,
      taskCount: items.length,
      unscheduledCount: items.filter((row) => !row.plannedFinishDate).length,
      name: id,
      reason: '',
    },
  };
}
const original = version(scope([task]), 'First');
const revised = {
  ...task,
  storyId: 't',
  title: 'Updated interface',
  plannedFinishDate: '2027-01-12',
};
const second = version(scope([revised]), 'Second');
const finished: Task = {
  ...revised,
  status: 'done',
  completedAt: Timestamp.fromDate(new Date('2027-01-12T15:00:00Z')),
  firstStartedAt: Timestamp.fromDate(new Date('2027-01-07T14:59:59Z')),
};

describe('saved plan comparisons', () => {
  it('isolates the plan-only +2 days from actual +3 or +1 day, using the Tokyo date and a stable task ID', () => {
    const a = compareBaseline(original, { version: second });
    expect(a.rows[0]).toMatchObject({
      change: 'kept',
      plannedFinishDelta: 2,
      actualFinish: null,
      actualFinishDelta: null,
    });
    expect(a.targetDelta).toBe(2);
    const current = { graph: scope([finished]), outside: new Map() };
    const first = compareBaseline(original, current);
    expect(first.rows[0]).toMatchObject({
      actualStartDelta: -1,
      actualFinish: '2027-01-13',
      actualFinishDelta: 3,
    });
    expect(compareBaseline(second, current).rows[0].actualFinishDelta).toBe(1);
    expect(baselineProgress(first, '2027-01-10', '2027-01-04')).toMatchObject({
      planned: 1,
      actual: 0,
      difference: -1,
    });
    expect(baselineProgress(first, '2027-01-17', '2027-01-11')).toMatchObject({
      planned: 0,
      actual: 1,
      difference: 1,
    });
    expect(original.items[0].storyId).toEqual('s');
    expect(original.items[0]).not.toHaveProperty('dueDate');
  });
  it('keeps archived actuals and excludes added, undated or moved work from baseline progress', () => {
    const base = version(
      scope([
        task,
        { ...task, id: 'removed' },
        { ...task, id: 'unscheduled', plannedFinishDate: null, plannedStartDate: null },
      ]),
      'mixed',
    );
    const live = scope([
      { ...finished, archivedAt: stamp },
      { ...finished, id: 'extra' },
      { ...finished, id: 'unscheduled' },
    ]);
    const r = compareBaseline(base, { graph: live, outside: new Map([['removed', 'moved']]) });
    expect(r.scope).toEqual({ added: 1, archived: 1, moved: 1, kept: 1, removed: 0, deleted: 0 });
    expect(r.original + r.scope.added - r.scope.archived - r.scope.moved - r.scope.deleted).toBe(
      r.current,
    );
    expect(r.targetDelta).toBeNull();
    expect(baselineProgress(r, '2027-01-17')).toMatchObject({
      planned: 2,
      actual: 1,
      difference: -1,
      total: 2,
    });
    const reopened = compareBaseline(original, {
      graph: scope([
        {
          ...finished,
          status: 'doing',
          completedAt: null,
          statusChangedAt: { done: finished.completedAt },
        },
      ]),
      outside: new Map(),
    });
    expect(reopened.rows[0].actualFinishDelta).toBeNull();
    expect(baselineProgress(reopened, '2027-01-14').outstanding).toHaveLength(1);
  });
  it('does not infer deletion from incomplete data or compare across teams or Epics', () => {
    expect(() => compareBaseline(original, { graph: scope([]), outside: new Map() })).toThrow(
      'incomplete',
    );
    expect(() => compareBaseline(original, { version: { ...second, scope: 'another' } })).toThrow(
      'same workspace',
    );
    expect(() =>
      compareBaseline(original, {
        version: { ...second, header: { ...second.header, epicId: 'another' } },
      }),
    ).toThrow('same workspace');
    const archived = scope([task]);
    archived.epic.status = 'archived';
    expect(() => compareBaseline(original, { graph: archived, outside: new Map() })).toThrow(
      'archived',
    );
  });
});
