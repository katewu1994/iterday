import {
  documentId,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import type { Epic, Story, Task, TaskStatus } from '@/domain/types';
import { compareOrder, visibleStories } from '@/domain/selectors';
import type { Placement } from '@/domain/ordering';
import { planOrder } from '@/domain/ordering';
import { ConflictError, type Repository } from './repository';
import { taskFilters } from './queries';
import { readQuery, records, readDocument } from './query-client';

import { activeCatalog } from './active-catalog';

async function visibleStoryIds(repo: Repository) {
  const [epics, stories] = await Promise.all([
    readQuery(query(repo.collection('epics'), where('status', '==', 'active'))),
    readQuery(query(repo.collection('stories'), where('status', '!=', 'archived'))),
  ]);
  return visibleStories({
    epics: records<Epic>(epics),
    stories: records<Story>(stories),
    tasks: [],
  }).map((s) => s.id);
}

async function rankedWindow(repo: Repository, status: TaskStatus, size: number, anchor?: Task) {
  repo.assertCurrent();
  const directions = anchor ? (['asc', 'desc'] as const) : (['desc'] as const);
  async function read(filters: QueryConstraint[][]) {
    const snapshots = await Promise.all(
      filters.flatMap((filter) =>
        directions.map((direction) =>
          readQuery(
            query(
              repo.collection('tasks'),
              ...filter,
              orderBy('sortOrder', direction),
              orderBy(documentId(), direction),
              ...(anchor ? [startAfter(anchor.sortOrder, anchor.id)] : []),
              limit(size),
            ),
          ),
        ),
      ),
    );
    return [...snapshots.flatMap((s) => records<Task>(s)), ...(anchor ? [anchor] : [])];
  }

  // Seek directly into the entire status column, regardless of UI filters.
  // Every candidate must be under known live parents. Otherwise, including
  // when an archived ancestor obscures the true neighbor, resolve all active
  // parents from the server and query their disjoint indexed Story ranges.
  const known = activeCatalog(repo);
  if (known) {
    const rows = await read([[where('archivedAt', '==', null), where('status', '==', status)]]);
    if (rows.every((t) => known.has(t.storyId))) return rows;
  }
  const ids = await visibleStoryIds(repo);
  if (anchor && !ids.includes(anchor.storyId)) throw new ConflictError();
  return read(taskFilters(ids, status));
}

export async function globalOrderWindow(
  repo: Repository,
  moving: Task,
  status: TaskStatus,
  placement: Placement,
) {
  let anchor: Task | undefined;
  if (placement.anchorId) {
    const snapshot = await readDocument(repo.ref('tasks', placement.anchorId));
    anchor = snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as Task) : undefined;
    if (!anchor || anchor.archivedAt || anchor.status !== status)
      throw new Error('The drop target changed. Refresh and try again.');
    if (placement.anchorUpdatedAt && !anchor.updatedAt.isEqual(placement.anchorUpdatedAt))
      throw new ConflictError();
  }
  async function window(size: number) {
    const rows = await rankedWindow(repo, status, size, anchor);
    return rows.filter((t) => t.id !== moving.id).sort(compareOrder);
  }
  const neighbors = await window(2);
  // Rebalancing needs actual outer guards, not the artificial edges of a small window.
  try {
    if (planOrder(neighbors, moving, placement).updates.length === 1) return neighbors;
  } catch {
    /* A wider interval may provide valid guards at a numeric boundary. */
  }
  return window(202);
}
export async function nextTaskOrder(repo: Repository) {
  const tail = await rankedWindow(repo, 'todo', 1);
  const value = Math.max(0, ...tail.map((task) => task.sortOrder)) + 1024;
  if (value > 1_000_000_000_000_000)
    throw new Error('The To Do column needs reordering before adding a task.');
  return value;
}
