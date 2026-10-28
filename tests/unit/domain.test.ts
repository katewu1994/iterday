import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { compareOrder, visibleTasks } from '@/domain/selectors';
import { dateSchema, titleSchema } from '@/domain/validation';
import { assertBaseline } from '@/data/repository';
import type { Epic, Story, Task } from '@/domain/types';
const clocks = { createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1) };
const epic: Epic = { ...clocks, id: 'e', title: 'E', status: 'active', sortOrder: 0 };
const story: Story = { ...clocks, id: 's', epicId: 'e', title: 'S', status: 'paused' };
const task: Task = {
  ...clocks,
  id: 't',
  storyId: 's',
  title: 'T',
  status: 'todo',
  priority: 'low',
  sortOrder: 0,
};
describe('domain contracts', () => {
  it('accepts real dates and rejects overflowing calendar dates', () => {
    expect(dateSchema.safeParse('2028-02-29').success).toBe(true);
    expect(dateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(titleSchema.safeParse('  ').success).toBe(false);
    expect(titleSchema.parse(' 学ぶ ')).toBe('学ぶ');
  });
  it('uses archive ancestry while paused/completed stories remain visible', () => {
    expect(visibleTasks({ epics: [epic], stories: [story], tasks: [task] })).toHaveLength(1);
    expect(
      visibleTasks({ epics: [{ ...epic, status: 'archived' }], stories: [story], tasks: [task] }),
    ).toHaveLength(0);
    expect(
      visibleTasks({
        epics: [epic],
        stories: [story],
        tasks: [{ ...task, archivedAt: Timestamp.now() }],
      }),
    ).toHaveLength(0);
  });
  it('has a locale-independent id tie-break', () => {
    expect(
      [
        { sortOrder: 1, id: 'b' },
        { sortOrder: 1, id: 'A' },
      ]
        .sort(compareOrder)
        .map((t) => t.id),
    ).toEqual(['A', 'b']);
  });
  it('detects different nanoseconds in the same millisecond', () => {
    expect(() =>
      assertBaseline(
        { ...task, updatedAt: new Timestamp(1, 2) },
        { ...task, updatedAt: new Timestamp(1, 1) },
      ),
    ).toThrow('changed');
  });
});
