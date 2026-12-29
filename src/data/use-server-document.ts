import { queryMetrics } from './query-client';
import { useEffect, useState } from 'react';
import { doc, onSnapshot, type DocumentReference, type Firestore } from 'firebase/firestore';
import { errorMessage } from '@/domain/validation';

interface DocumentState<T> {
  db: Firestore;
  path: string;
  attempt: number;
  value: T | null;
  error: string | null;
}

// Do not accept cached or speculative account/membership decisions. Never
// render the previous listener's data while a different path is connecting.
export function useServerDocument<T>(ref: DocumentReference | null, attempt = 0) {
  const db = ref?.firestore,
    path = ref?.path;
  const [state, setState] = useState<DocumentState<T> | null>(null);
  useEffect(() => {
    if (!db || !path) return;
    let active = true;
    function update(value: T | null, error: string | null) {
      if (active && db && path) setState({ db, path, attempt, value, error });
    }
    const timer = setTimeout(
      () => update(null, 'Connection timed out. Check your network and retry.'),
      12000,
    );
    queryMetrics.listeners++;
    const stop = onSnapshot(
      doc(db, path),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        queryMetrics.direct++;
        clearTimeout(timer);
        update(snapshot.exists() ? (snapshot.data() as T) : null, null);
      },
      (error) => {
        clearTimeout(timer);
        update(null, errorMessage(error));
      },
    );
    return () => {
      active = false;
      clearTimeout(timer);
      stop();
    };
  }, [db, path, attempt]);
  if (!path || !db) return { ready: true, value: null, error: null };
  return state?.db === db && state.path === path && state.attempt === attempt
    ? { ...state, ready: true }
    : { ready: false, value: null, error: null };
}
