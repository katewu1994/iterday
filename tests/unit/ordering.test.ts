import { describe, expect, it } from 'vitest';
import { planOrder } from '@/domain/ordering';
import { compareOrder } from '@/domain/selectors';
import type { Task } from '@/domain/types';
const t = (id: string, sortOrder: number) => ({ id, sortOrder }) as Task;
describe('global column ordering', () => {
  it('preserves hidden tasks when reordering a filtered projection', () => {
    const column = [t('A1', 1024), t('B1', 2048), t('A2', 3072)];
    const plan = planOrder(column, column[2], { anchorId: 'A1', side: 'before' });
    const updated = column.map((task) => ({
      ...task,
      sortOrder: plan.updates.find((u) => u.task.id === task.id)?.sortOrder ?? task.sortOrder,
    }));
    expect(updated.sort(compareOrder).map((task) => task.id)).toEqual(['A2', 'A1', 'B1']);
  });
  it('inserts at the full-column tail without an anchor', () => {
    expect(planOrder([t('hidden', 2048)], t('move', 0)).updates[0].sortOrder).toBe(3072);
  });
  it('rebalance handles equal ranks and exhausted floating precision', () => {
    for (const rank of [1024, 1e14]) {
      const column = [t('a', rank), t('b', rank), t('c', rank + 1024)];
      const plan = planOrder(column, t('move', 0), { anchorId: 'b', side: 'before' });
      const updated = [...column, t('move', 0)].map((task) => ({
        ...task,
        sortOrder: plan.updates.find((u) => u.task.id === task.id)?.sortOrder ?? task.sortOrder,
      }));
      expect(updated.sort(compareOrder).map((v) => v.id)).toEqual(['a', 'move', 'b', 'c']);
    }
  });
  it('rejects missing anchors and oversized repairs', () => {
    expect(() => planOrder([], t('m', 0), { anchorId: 'missing' })).toThrow();
    const column = Array.from({ length: 500 }, (_, i) => t(String(i).padStart(3, '0'), 1));
    expect(() => planOrder(column, t('m', 0), { anchorId: '250' })).toThrow('too many');
  });
});
