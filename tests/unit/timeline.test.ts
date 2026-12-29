import { expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { Task, Story } from '@/domain/types';
import { taskPlan } from '@/domain/scheduling';
import {
  timeAxis,
  markerPosition,
  barRange,
  summaryRange,
  taskHeight,
  storyHeight,
  chartRows,
  shiftWindow,
} from '@/features/planning/timeline-model';

const stamp = Timestamp.fromMillis(0);
const story: Story = {
  id: 's',
  title: 'Story',
  status: 'active',
  epicId: 'e',
  createdAt: stamp,
  updatedAt: stamp,
};
const task: Task = {
  id: 't',
  title: 'One',
  status: 'todo',
  priority: 'low',
  storyId: 's',
  sortOrder: 1,
  createdAt: stamp,
  updatedAt: stamp,
};

it.each(['days', 'weeks'] as const)(
  'clamps %s to the supported range while keeping every tick and label aligned',
  (scale) => {
    for (const key of ['0001-01-01', '2028-02-29', '9999-12-31']) {
      const axis = timeAxis(key, scale);
      expect(markerPosition(axis, key)).toBeGreaterThan(0);
      expect(axis.width).toBe(axis.months.reduce((sum, m) => sum + m.width, 0));
      expect(axis.width).toBe(axis.ticks.reduce((sum, t) => sum + t.width, 0));
      const range = barRange(axis, { plannedStartDate: key, plannedFinishDate: key });
      expect(range?.width).toBe(axis.unit - 4);
      expect(barRange(axis, { plannedFinishDate: key })).toBeNull();
    }
    expect(shiftWindow('0001-01-01', -1)).toBe('0001-01-01');
    expect(shiftWindow('9999-12-31', 1)).toBe('9999-12-31');
  },
);
it('uses the complete group for dates and counts, and keeps long folded row offsets aligned', () => {
  const tasks: Task[] = Array.from({ length: 350 }, (_, i) => ({
    ...task,
    id: String(i),
    storyId: i < 310 ? 's' : 's2',
    status: i === 1 ? 'done' : 'todo',
  }));
  const stories = [story, { ...story, id: 's2' }];
  const { rows, height } = chartRows(stories, tasks, new Set(['s']));
  expect(rows).toHaveLength(42);
  expect(rows[2].y).toBe(2 * storyHeight);
  expect(height).toBe(40 * taskHeight + 2 * storyHeight);
  const ghost = taskPlan({ plannedStartDate: '2027-12-31', plannedFinishDate: '2028-01-04' });
  const summary = summaryRange(timeAxis('2028-01-02', 'days'), tasks, new Map([['1', ghost]]));
  expect(summary.label).toBe('1/350 done · 349 unscheduled');
  expect(summary.dates).toBe('2027-12-31 – 2028-01-04');
  expect(summary.span?.width).toBe(5 * 38 - 4);
});
