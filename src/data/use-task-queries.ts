import { useMemo } from 'react';
import { documentId, query, where } from 'firebase/firestore';
import type { Epic, Story, Task, TaskStatus, Workspace } from '@/domain/types';
import { compareOrder } from '@/domain/selectors';
import type { Repository } from './repository';
import { chunks, periodQueries, taskQueries, userCollection } from './queries';
import { usePagedQueries, useQueryUnion } from './use-query-data';

export function useTaskPages(repo: Repository, ids: string[], status?: TaskStatus) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const queries = useMemo(
    () => taskQueries(repo, JSON.parse(key) as string[], status),
    [repo, key, status],
  );
  return usePagedQueries<Task>(queries, compareOrder);
}
export function usePeriodTasks(repo: Repository, start: Date, end: Date, enabled = true) {
  const from = start.getTime(),
    to = end.getTime();
  const queries = useMemo(
    () => (enabled ? periodQueries(repo, new Date(from), new Date(to)) : []),
    [repo, from, to, enabled],
  );
  return useQueryUnion<Task>(queries);
}
export function useRelatedWorkspace(repo: Repository, catalog: Workspace, tasks: Task[]) {
  const storyKey = JSON.stringify(
    [...new Set(tasks.map((t) => t.storyId))]
      .filter((id) => !catalog.stories.some((s) => s.id === id))
      .sort(),
  );
  const storyQueries = useMemo(
    () =>
      chunks(JSON.parse(storyKey) as string[]).map((ids) =>
        query(userCollection(repo, 'stories'), where(documentId(), 'in', ids)),
      ),
    [repo, storyKey],
  );
  const extraStories = useQueryUnion<Story>(storyQueries);
  const stories = [...catalog.stories, ...extraStories.items];
  const epicKey = JSON.stringify(
    [...new Set(stories.map((s) => s.epicId))]
      .filter((id) => !catalog.epics.some((e) => e.id === id))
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
