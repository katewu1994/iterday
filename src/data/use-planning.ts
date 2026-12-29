import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Query } from 'firebase/firestore';
import type { Task, Story, Epic } from '@/domain/types';
import { compareOrder } from '@/domain/selectors';
import type { Dependency, EpicGraph } from '@/domain/scheduling';
import {
  compareBaseline,
  type Baseline,
  type Comparison,
  type SavedBaseline,
} from '@/domain/baselines';
import { errorMessage } from '@/domain/validation';
import { PagedSubscription } from './paged-subscription';
import { graphStories, graphTasks, graphDependencies } from './epic-graph';
import { baselineQuery, compareCurrent, confirmedVersion } from './baselines';
import type { Repository } from './repository';

export function useRequest<T>(request: (() => Promise<T>) | null) {
  const [attempt, retry] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    request: () => Promise<T>;
    attempt: number;
    value: T | null;
    error: string | null;
  }>();
  useEffect(() => {
    if (!request) return;
    let active = true;
    void Promise.resolve()
      .then(request)
      .then((value) => {
        if (active) setSnapshot({ request, attempt, value, error: null });
      })
      .catch((e) => {
        if (active) setSnapshot({ request, attempt, error: errorMessage(e), value: null });
      });
    return () => {
      active = false;
    };
  }, [request, attempt]);
  const current = snapshot?.request === request && snapshot.attempt === attempt ? snapshot : null;
  return {
    value: current?.value ?? null,
    loading: !!request && !current,
    error: current?.error ?? null,
    retry: () => retry((n) => n + 1),
  };
}

const fixedOrderKey = (item: { id: string }) => item.id;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byCreation = (a: Story, b: Story) =>
  a.createdAt.valueOf().localeCompare(b.createdAt.valueOf()) || byId(a, b);
export const newestBaseline = (a: Baseline, b: Baseline) =>
  b.createdAt.valueOf().localeCompare(a.createdAt.valueOf()) || byId(b, a);

// A chart must never use a partial page as the full dependency graph. Keep
// the last committed set during a cursor refresh and block writes until all
// sources (including archived parents and links) have finished loading.
function useCompletePages<T extends { id: string }>(
  queries: Query[],
  compare: (a: T, b: T) => number,
) {
  const [state, setState] = useState<{
    queries: Query[];
    items: T[] | null;
    loading: boolean;
    error: string | null;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const subscription = new PagedSubscription<T>(
      queries,
      compare,
      (page) => {
        if (!page.error && page.ready && !page.loading && page.hasMore) {
          queueMicrotask(() => subscription.loadMore());
        }
        if (!page.error && page.ready && !page.loading && !page.hasMore) {
          setState({ queries, items: page.items, loading: false, error: null });
        } else {
          setState((prior) => ({
            queries,
            items: prior?.queries === queries ? prior.items : null,
            loading: !page.error,
            error: page.error,
          }));
        }
      },
      100,
      undefined,
      // Only ID and immutable creation times order complete graph/version pages.
      fixedOrderKey,
    );
    subscription.start();
    return () => subscription.close();
  }, [queries, compare, attempt]);
  const current = state?.queries === queries ? state : null;
  return {
    items: current?.items ?? null,
    loading: current?.loading ?? true,
    error: current?.error ?? null,
    retry: () => setAttempt((n) => n + 1),
  };
}
export function useEpicGraph(repo: Repository, epic: Epic | undefined, includeLinks = true) {
  const id = epic?.id;
  const storyQueries = useMemo(() => (id ? [graphStories(repo, id)] : []), [repo, id]);
  const dependencyQueries = useMemo(
    () => (id && includeLinks ? [graphDependencies(repo, id)] : []),
    [repo, id, includeLinks],
  );
  const stories = useCompletePages<Story>(storyQueries, byCreation);
  const dependencies = useCompletePages<Dependency>(dependencyQueries, byId);
  const ids = JSON.stringify(stories.items?.map((s) => s.id) ?? []);
  const taskQueries = useMemo(() => graphTasks(repo, JSON.parse(ids) as string[]), [repo, ids]);
  const tasks = useCompletePages<Task>(taskQueries, compareOrder);
  const storyRows = stories.items,
    taskRows = tasks.items,
    links = dependencies.items;
  const loading = stories.loading || tasks.loading || dependencies.loading;
  const error = stories.error || tasks.error || dependencies.error;
  const graph = useMemo<EpicGraph | null>(
    () =>
      epic && storyRows && taskRows && links && !loading && !error
        ? { scope: repo.key, epic, stories: storyRows, tasks: taskRows, dependencies: links }
        : null,
    [repo, epic, storyRows, taskRows, links, loading, error],
  );
  return {
    graph,
    error,
    loading,
    retry: () => {
      stories.retry();
      tasks.retry();
      dependencies.retry();
    },
  };
}

export function useVersions(repo: Repository, epicId?: string) {
  const queries = useMemo(() => (epicId ? [baselineQuery(repo, epicId)] : []), [repo, epicId]);
  return useCompletePages<Baseline>(queries, newestBaseline);
}

export function useVersion(repo: Repository, header?: Baseline) {
  const read = useCallback(() => confirmedVersion(repo, header!), [repo, header]);
  return useRequest<SavedBaseline>(header ? read : null);
}

export function useComparison(
  repo: Repository,
  base: SavedBaseline | null,
  graph: EpicGraph | null,
  version?: SavedBaseline | null,
) {
  const compare = useCallback(
    async () =>
      version ? compareBaseline(base!, { version }) : compareCurrent(repo, base!, graph!),
    [repo, base, graph, version],
  );
  return useRequest<Comparison>(base && (version || graph) ? compare : null);
}
