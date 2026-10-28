import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { firebaseRuntime, checkEmulators } from '@/lib/firebase';
import { useAuth } from '@/features/auth/auth-context';
import { Repository } from './repository';
import type { Workspace } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { Loading, ErrorMessage } from '@/components/feedback';
import { Button } from '@/components/ui/button';

const Context = createContext<{ data: Workspace; repo: Repository } | null>(null);
function Subscription({ children, retry }: { children: ReactNode; retry: () => void }) {
  const { user } = useAuth();
  const client = firebaseRuntime.client!;
  const repo = useMemo(() => new Repository(client.db, user!.uid), [client.db, user]);
  const [data, setData] = useState<Workspace>({ epics: [], stories: [], tasks: [] });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let failed = false;
    const unsubscribers: Unsubscribe[] = [];
    const received = new Set<string>();
    const timer = setTimeout(() => {
      if (active && received.size < 3)
        setError('The workspace is taking too long to connect. Check your connection and retry.');
    }, 10000);
    async function subscribe() {
      try {
        if (client.config.emulator) await checkEmulators();
        if (!active) return;
        for (const name of ['epics', 'stories', 'tasks'] as const)
          unsubscribers.push(
            onSnapshot(
              collection(client.db, 'users', repo.uid, name),
              { includeMetadataChanges: true },
              (snapshot) => {
                if (!active || failed) return;
                if (!snapshot.metadata.fromCache) received.add(name);
                const items = snapshot.docs.map((d) => ({
                  ...d.data({ serverTimestamps: 'estimate' }),
                  id: d.id,
                }));
                setData((previous) => ({ ...previous, [name]: items }));
                if (received.size === 3) {
                  clearTimeout(timer);
                  setReady(true);
                  setError(null);
                }
              },
              (e) => {
                if (active) {
                  failed = true;
                  clearTimeout(timer);
                  setError(errorMessage(e));
                }
              },
            ),
          );
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    }
    void subscribe();
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [client, repo.uid]);
  if (error && !ready)
    return (
      <>
        <ErrorMessage>{error}</ErrorMessage>
        <Button variant="outline" onClick={retry}>
          Retry connection
        </Button>
      </>
    );
  if (!ready) return <Loading />;
  return (
    <Context.Provider value={{ data, repo }}>
      {error && (
        <ErrorMessage>
          {error} Reload to reconnect; unsaved inputs are still available below.
        </ErrorMessage>
      )}
      {children}
    </Context.Provider>
  );
}
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Subscription key={attempt} retry={() => setAttempt((v) => v + 1)}>
      {children}
    </Subscription>
  );
}
export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error('WorkspaceProvider is missing');
  return value;
}
