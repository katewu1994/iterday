import { queryMetrics } from './query-client';
import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { useWorkspace } from './workspace-context';
import type { Review } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
export function useReview(id: string) {
  const { repo } = useWorkspace();
  const [state, setState] = useState<{
    id: string;
    data: Review | null;
    ready: boolean;
    error: string | null;
  }>({ id: '', data: null, ready: false, error: null });
  useEffect(() => {
    let received = false;
    const timer = setTimeout(() => {
      if (!received)
        setState({
          id,
          data: null,
          ready: false,
          error: 'The saved review could not connect. Check your connection and reload.',
        });
    }, 10000);
    queryMetrics.listeners++;
    const unsubscribe = onSnapshot(
      repo.ref('reviews', id),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.fromCache && !received) return;
        queryMetrics.direct++;
        received = true;
        clearTimeout(timer);
        setState({
          id,
          data: snap.exists() ? (snap.data({ serverTimestamps: 'estimate' }) as Review) : null,
          ready: true,
          error: null,
        });
      },
      (error) => {
        clearTimeout(timer);
        setState({ id, data: null, ready: false, error: errorMessage(error) });
      },
    );
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [id, repo]);
  return state.id === id ? state : { id, data: null, ready: false, error: null };
}
