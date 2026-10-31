import { useEffect, useRef, useState } from 'react';
import type { Query } from 'firebase/firestore';
import { PagedSubscription, type PageState } from './paged-subscription';
import { onDataChanged, records, watchQuery } from './query-client';

const empty = { items: [], ready: false, loading: true, hasMore: false, error: null };
export function usePagedQueries<T extends { id: string }>(
  queries: Query[],
  compare: (a: T, b: T) => number,
  pageSize?: number,
) {
  const [state, setState] = useState<{ queries: Query[]; value: PageState<T> }>({
    queries,
    value: empty,
  });
  const controller = useRef<PagedSubscription<T> | null>(null);
  useEffect(() => {
    const subscription = new PagedSubscription(
      queries,
      compare,
      (value) => setState({ queries, value }),
      pageSize,
    );
    controller.current = subscription;
    subscription.start();
    const stop = onDataChanged(subscription.refresh);
    return () => {
      stop();
      subscription.close();
    };
  }, [queries, compare, pageSize]);
  return {
    ...(state.queries === queries ? state.value : (empty as PageState<T>)),
    loadMore: () => controller.current?.loadMore(),
    refresh: () => controller.current?.refresh(),
  };
}

export function useQueryUnion<T extends { id: string }>(queries: Query[]) {
  const [state, setState] = useState<{
    queries: Query[];
    items: T[];
    ready: boolean;
    error: string | null;
  }>({ queries, items: [], ready: false, error: null });
  useEffect(() => {
    let active = true;
    let failure: string | null = null;
    const timer = setTimeout(() => {
      failure = 'Loading took too long. Check your connection and reload.';
      publish();
    }, 10000);
    const results = new Map<number, T[]>();
    const publish = () => {
      if (results.size === queries.length) {
        clearTimeout(timer);
        if (failure === 'Loading took too long. Check your connection and reload.') failure = null;
      }
      if (active)
        setState({
          queries,
          items: [...new Map([...results.values()].flat().map((item) => [item.id, item])).values()],
          ready: results.size === queries.length && !failure,
          error: failure,
        });
    };
    publish();
    const stops = queries.map((q, index) =>
      watchQuery(
        q,
        (snapshot) => {
          results.set(index, records<T>(snapshot));
          publish();
        },
        (error) => {
          clearTimeout(timer);
          failure = error.message;
          publish();
        },
      ),
    );
    return () => {
      active = false;
      clearTimeout(timer);
      stops.forEach((stop) => stop());
    };
  }, [queries]);
  return state.queries === queries ? state : { items: [] as T[], ready: false, error: null };
}
