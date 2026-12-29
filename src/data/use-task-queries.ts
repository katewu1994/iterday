import { useEffect, useMemo, useState } from 'react';
import { documentId, query, where, type Query } from 'firebase/firestore';
import type { Epic, Story, Task, TaskStatus, Workspace } from '@/domain/types';
import { compareOrder } from '@/domain/selectors';
import type { AssigneeFilter } from '@/domain/workspaces';
import type { Repository } from './repository';
import {
  chunks,
  columnQuery,
  dueTaskQueries,
  periodQueries,
  previousWeekQueries,
  taskQueries,
  userCollection,
} from './queries';
import { usePagedQueries, useQueryUnion } from './use-query-data';

const rankKey = (task: Task) => task.sortOrder;
const dueKey = (task: Task) => task.dueDate ?? null;
type QueryPlan = { parents: Set<string>; scoped: Query[]; columns: Query[] | null };

function useVisiblePages(repo: Repository, plan: QueryPlan, compare: (a: Task, b: Task) => number) {
  const [fallback, setFallback] = useState<{ plan: QueryPlan; requested: number } | null>(null);
  const direct = plan.columns && fallback?.plan !== plan ? plan.columns : null;
  const page = usePagedQueries<Task>(
    repo,
    direct ?? plan.scoped,
    compare,
    undefined,
    undefined,
    compare === compareOrder ? rankKey : dueKey,
  );
  // Preserve a pending "Load more" request if the first hidden row was
  // on a later page. Never restore more than the user already requested.
  const requested = fallback?.plan === plan ? fallback.requested : 0;
  const restoring = requested > page.items.length && page.hasMore && !page.error;
  useEffect(() => {
    if (restoring && page.ready && !page.loading) page.loadMore();
  }, [restoring, page]);
  if (requested && page.ready && !page.loading && !page.error && !restoring)
    setFallback({ plan, requested: 0 });
  // Archived Stories/Epics can have unarchived Tasks. A single such hit
  // invalidates the broad page, even if it only occurs after "Load more".
  // Switch to the parent-constrained queries before rendering any of it.
  if (direct && page.items.some((item) => !plan.parents.has(item.storyId))) {
    setFallback({ plan, requested: page.items.length });
    return { ...page, items: [], ready: false, loading: true };
  }
  return page;
}

export function useTaskPages(
  repo: Repository,
  ids: string[],
  status?: TaskStatus,
  assignee: AssigneeFilter = 'all',
  workspaceWide = false,
) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const plan = useMemo(() => {
    const parents = JSON.parse(key) as string[];
    const scoped = taskQueries(repo, parents, status, assignee);
    const columns =
      status && workspaceWide && scoped.length > 1 ? [columnQuery(repo, status, assignee)] : null;
    return { parents: new Set(parents), scoped, columns };
  }, [repo, key, status, assignee, workspaceWide]);
  return useVisiblePages(repo, plan, compareOrder);
}
const compareDue = (a: Task, b: Task) =>
  (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export function useDuePages(repo: Repository, ids: string[], through: string) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const plan = useMemo(() => {
    const parents = JSON.parse(key) as string[];
    const scoped = dueTaskQueries(repo, parents, through);
    const columns = scoped.length > 2 ? dueTaskQueries(repo, null, through) : null;
    return { parents: new Set(parents), scoped, columns };
  }, [repo, key, through]);
  return useVisiblePages(repo, plan, compareDue);
}
export function usePeriodTasks(
  repo: Repository,
  start: Date,
  end: Date,
  mode: 'current' | 'previous' | 'skip' = 'current',
) {
  const from = start.getTime(),
    to = end.getTime();
  const queries = useMemo(() => {
    if (mode === 'skip') return [];
    const builder = mode === 'previous' ? previousWeekQueries : periodQueries;
    return builder(repo, new Date(from), new Date(to));
  }, [repo, from, to, mode]);
  return useQueryUnion<Task>(queries);
}
export function useRelatedWorkspace(repo: Repository, catalog: Workspace, tasks: Task[]) {
  const referenced = new Set(tasks.map((t) => t.storyId));
  const knownStories = new Set(catalog.stories.map((s) => s.id));
  const storyKey = JSON.stringify([...referenced].filter((id) => !knownStories.has(id)).sort());
  const storyQueries = useMemo(
    () =>
      chunks(JSON.parse(storyKey) as string[]).map((ids) =>
        query(userCollection(repo, 'stories'), where(documentId(), 'in', ids)),
      ),
    [repo, storyKey],
  );
  const extraStories = useQueryUnion<Story>(storyQueries);
  const stories = [...catalog.stories, ...extraStories.items];
  const knownEpics = new Set(catalog.epics.map((e) => e.id));
  const epicKey = JSON.stringify(
    [...new Set(stories.filter((s) => referenced.has(s.id)).map((s) => s.epicId))]
      .filter((id) => !knownEpics.has(id))
      .sort(),
  );
  const epicQueries = useMemo(
    () =>
      chunks(JSON.parse(epicKey) as string[]).map((ids) =>
        query(userCollection(repo, 'epics'), where(documentId(), 'in', ids)),
      ),
    [repo, epicKey],
  );
  const extraEpics = useQueryUnion<Epic>(epicQueries);
  return {
    data: { epics: [...catalog.epics, ...extraEpics.items], stories, tasks },
    ready: extraStories.ready && extraEpics.ready,
    error: extraStories.error ?? extraEpics.error,
  };
}
