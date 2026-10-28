import { useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { useWorkspace } from './workspace-context';
import type { ActivityLog } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
export function useActivity(start: Date, end: Date) {
  const { repo } = useWorkspace();
  const from = start.valueOf();
  const until = end.valueOf();
  const key = `${from}:${until}`;
  const [state, setState] = useState<{
    key: string;
    logs: ActivityLog[];
    ready: boolean;
    error: string | null;
  }>({ key: '', logs: [], ready: false, error: null });
  useEffect(() => {
    let received = false;
    const timer = setTimeout(() => {
      if (!received)
        setState({
          key,
          logs: [],
          ready: false,
          error: 'Activity history could not connect. Check your connection and reload.',
        });
    }, 10000);
    const q = query(
      collection(repo.db, 'users', repo.uid, 'activity_logs'),
      where('occurredAt', '>=', Timestamp.fromMillis(from)),
      where('occurredAt', '<', Timestamp.fromMillis(until)),
      orderBy('occurredAt', 'desc'),
    );
    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache && !received) return;
        received = true;
        clearTimeout(timer);
        setState({
          key,
          logs: snapshot.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as ActivityLog),
          ready: true,
          error: null,
        });
      },
      (error) => {
        clearTimeout(timer);
        setState({ key, logs: [], ready: false, error: errorMessage(error) });
      },
    );
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [repo, key, from, until]);
  return state.key === key ? state : { key, logs: [], ready: false, error: null };
}
