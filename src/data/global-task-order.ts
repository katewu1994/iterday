import {
  documentId,
  getDocFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import type { Epic, Story, Task, TaskStatus } from '@/domain/types';
import { compareOrder, visibleStories } from '@/domain/selectors';
import type { Placement } from '@/domain/ordering';
import { planOrder } from '@/domain/ordering';
import { ConflictError, type Repository } from './repository';
import { taskFilters, userCollection } from './queries';
import { readQuery, records } from './query-client';

async function visibleStoryIds(repo: Repository) {
  const [epics, stories] = await Promise.all([
    readQuery(query(userCollection(repo, 'epics'), where('status', '==', 'active'))),
    readQuery(query(userCollection(repo, 'stories'), where('status', '!=', 'archived'))),
  ]);
  return visibleStories({
    epics: records<Epic>(epics),
    stories: records<Story>(stories),
    tasks: [],
  }).map((s) => s.id);
}
export async function globalOrderWindow(
  repo: Repository,
  moving: Task,
  status: TaskStatus,
  placement: Placement,
) {
  const ids = await visibleStoryIds(repo);
  let anchor: Task | undefined;
  if (placement.anchorId) {
    const snapshot = await getDocFromServer(repo.ref('tasks', placement.anchorId));
    anchor = snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as Task) : undefined;
    if (!anchor || anchor.archivedAt || anchor.status !== status || !ids.includes(anchor.storyId))
      throw new Error('The drop target changed. Refresh and try again.');
    if (placement.anchorUpdatedAt && !anchor.updatedAt.isEqual(placement.anchorUpdatedAt))
      throw new ConflictError();
  }
  async function window(size: number) {
    const filters = taskFilters(ids, status);
    const directions = anchor ? (['asc', 'desc'] as const) : (['desc'] as const);
    const snapshots = await Promise.all(
      filters.flatMap((filter) =>
        directions.map((direction) =>
          readQuery(
            query(
              userCollection(repo, 'tasks'),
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
    return [
      ...new Map(
        [...snapshots.flatMap((s) => records<Task>(s)), ...(anchor ? [anchor] : [])]
          .filter((t) => t.id !== moving.id)
          .map((t) => [t.id, t]),
      ).values(),
    ].sort(compareOrder);
  }
  let neighbors = await window(2);
  // Rebalancing needs actual outer guards, not the artificial edges of a small window.
  try {
    if (planOrder(neighbors, moving, placement).updates.length === 1) return neighbors;
  } catch {
    /* A wider interval may provide valid guards at a numeric boundary. */
  }
  neighbors = await window(202);
  return neighbors;
}
export async function nextTaskOrder(repo: Repository) {
  const ids = await visibleStoryIds(repo);
  const snapshots = await Promise.all(
    taskFilters(ids, 'todo').map((filters) =>
      readQuery(
        query(
          userCollection(repo, 'tasks'),
          ...filters,
          orderBy('sortOrder', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(1),
        ),
      ),
    ),
  );
  const value =
    Math.max(0, ...snapshots.flatMap((s) => records<Task>(s).map((task) => task.sortOrder))) + 1024;
  if (value > 1_000_000_000_000_000)
    throw new Error('The To Do column needs reordering before adding a task.');
  return value;
}
