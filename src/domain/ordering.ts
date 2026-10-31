import type { Task } from './types';
import { compareOrder } from './selectors';
export interface Placement {
  end?: boolean;
  anchorId?: string;
  anchorUpdatedAt?: Task['updatedAt'];
  side?: 'before' | 'after';
}
const LIMIT = 1_000_000_000_000_000;
export function planOrder(column: Task[], moving: Task, placement: Placement = {}) {
  const others = column.filter((t) => t.id !== moving.id).sort(compareOrder);
  let index = others.length;
  if (placement.anchorId) {
    const at = others.findIndex((t) => t.id === placement.anchorId);
    if (at < 0) throw new Error('The drop target changed. Refresh and try again.');
    index = at + (placement.side === 'after' ? 1 : 0);
  }
  const desired = [...others.slice(0, index), moving, ...others.slice(index)];
  const previous = others[index - 1];
  const next = others[index];
  const value =
    previous && next
      ? previous.sortOrder + (next.sortOrder - previous.sortOrder) / 2
      : previous
        ? previous.sortOrder + 1024
        : next
          ? next.sortOrder - 1024
          : 1024;
  if (
    Number.isFinite(value) &&
    Math.abs(value) <= LIMIT &&
    (!previous || value > previous.sortOrder) &&
    (!next || value < next.sortOrder)
  )
    return {
      updates: [{ task: moving, sortOrder: value }],
      guards: [previous, next].filter((t): t is Task => !!t),
    };
  // Expand only the local collision/precision interval, leaving outside ranks intact.
  for (let radius = 1; radius <= 200; radius++) {
    const start = Math.max(0, index - radius);
    const end = Math.min(desired.length - 1, index + radius);
    const left = desired[start - 1];
    const right = desired[end + 1];
    const count = end - start + 1;
    if (count > 200) break;
    const low = left?.sortOrder ?? (right ? right.sortOrder - (count + 1) * 1024 : 0);
    const high = right?.sortOrder ?? low + (count + 1) * 1024;
    const step = (high - low) / (count + 1);
    const updates = desired
      .slice(start, end + 1)
      .map((task, i) => ({ task, sortOrder: low + step * (i + 1) }));
    if (
      step > 0 &&
      updates.every(
        (u, i) =>
          Number.isFinite(u.sortOrder) &&
          Math.abs(u.sortOrder) <= LIMIT &&
          u.sortOrder > (i ? updates[i - 1].sortOrder : low) &&
          u.sortOrder < high,
      )
    )
      return { updates, guards: [left, right].filter((t): t is Task => !!t) };
  }
  throw new Error(
    'This reorder needs too many changes in one transaction. Choose a different insertion point and retry.',
  );
}
