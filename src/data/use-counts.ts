import { useCallback, useEffect, useState } from 'react';
import type { Query } from 'firebase/firestore';
import { countQuery, onDataChanged } from './query-client';
import { errorMessage } from '@/domain/validation';

const refreshEvent = 'iterday:refresh-totals';
function refreshCounts() {
  window.dispatchEvent(new Event(refreshEvent));
}
// Aggregations are server snapshots, refreshed on local writes, focus and request.
export function useCounts(queries: Query[]) {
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
    const stop = onDataChanged(refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(refreshEvent, refresh);
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
      window.removeEventListener(refreshEvent, refresh);
    };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    void Promise.all(queries.map(countQuery)).then(
      (values) => {
        if (active) setState({ queries, attempt, values, updatedAt: new Date(), error: null });
      },
      (error) => {
        if (active)
          setState((old) => ({
            queries,
            attempt,
            values: old.queries === queries ? old.values : [],
            updatedAt: old.queries === queries ? old.updatedAt : null,
            error: errorMessage(error),
          }));
      },
    );
    return () => {
      active = false;
    };
  }, [queries, attempt]);
  return {
    ...state,
    values: state.queries === queries ? state.values : [],
    loading: state.queries !== queries || state.attempt !== attempt,
    ready: state.queries === queries && state.updatedAt !== null,
    refresh: refreshCounts,
  };
}
