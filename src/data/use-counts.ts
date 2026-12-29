import { useCallback, useEffect, useState } from 'react';
import type { Query } from 'firebase/firestore';
import { onDataChanged, notifyDataChanged } from './query-client';
import type { Repository } from './repository';
import { dashboardCount } from './dashboard-counts';
import { errorMessage } from '@/domain/validation';

// Aggregations are server snapshots, refreshed on local writes, focus and request.
export function useCounts(scope: Repository, queries: Query[], enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const [state, setState] = useState<{
    queries: Query[];
    attempt: number;
    values: number[];
    updatedAt: Date | null;
    error: string | null;
  }>({ queries, attempt: -1, values: [], updatedAt: null, error: null });
  useEffect(() => {
    const stop = onDataChanged(scope, refresh);
    window.addEventListener('focus', refresh);

    return () => {
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, [scope, refresh]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all(queries.map((q) => dashboardCount(scope, q, signal))).then(
      (values) => {
        if (!signal.aborted)
          setState({ queries, attempt, values, updatedAt: new Date(), error: null });
      },
      (error) => {
        if (signal.aborted) return;
        controller.abort();
        setState((old) => ({
          queries,
          attempt,
          values: old.queries === queries ? old.values : [],
          updatedAt: old.queries === queries ? old.updatedAt : null,
          error: errorMessage(error),
        }));
      },
    );
    return () => controller.abort();
  }, [scope, queries, attempt, enabled]);
  return {
    ...state,
    values: state.queries === queries ? state.values : [],
    loading: enabled && (state.queries !== queries || state.attempt !== attempt),
    ready: enabled && state.queries === queries && state.updatedAt !== null,
    error: enabled && state.queries === queries ? state.error : null,
    refresh: () => notifyDataChanged(scope),
  };
}
