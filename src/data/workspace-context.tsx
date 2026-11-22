import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { query, where, type Unsubscribe } from 'firebase/firestore';
import { firebaseRuntime, checkEmulators } from '@/lib/firebase';
import { useAuth } from '@/features/auth/auth-context';
import { Repository } from './repository';
import { migrateTaskStatusTimes, type MigrationProgress } from './status-times-migration';
import { userCollection } from './queries';
import { records, watchQuery } from './query-client';
import type { Epic, Story, Workspace } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { Loading, ErrorMessage } from '@/components/feedback';
import Button from '@mui/material/Button';
import { faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Icon } from '@/components/icon';

const Context = createContext<{ data: Workspace; repo: Repository } | null>(null);
function Subscription({ children, retry }: { children: ReactNode; retry: () => void }) {
  const { user } = useAuth();
  const client = firebaseRuntime.client!;
  const repo = useMemo(() => new Repository(client.db, user!.uid), [client.db, user]);
  const [data, setData] = useState<Workspace>({ epics: [], stories: [], tasks: [] });
  const [ready, setReady] = useState(false);
  const [migration, setMigration] = useState<MigrationProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    let failed = false;
    const stops: Unsubscribe[] = [];
    const received = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function subscribe() {
      try {
        if (client.config.emulator) await checkEmulators();
        await migrateTaskStatusTimes(
          repo,
          (progress) => {
            if (!abort.signal.aborted) setMigration(progress);
          },
          abort.signal,
        );
        if (abort.signal.aborted) return;
        timer = setTimeout(
          () =>
            setError(
              'The workspace is taking too long to connect. Check your connection and retry.',
            ),
          10000,
        );
        for (const name of ['epics', 'stories'] as const) {
          stops.push(
            watchQuery(
              query(
                userCollection(repo, name),
                where(
                  'status',
                  name === 'epics' ? '==' : '!=',
                  name === 'epics' ? 'active' : 'archived',
                ),
              ),
              (snapshot) => {
                if (abort.signal.aborted || failed) return;
                received.add(name);
                setData((previous) => ({ ...previous, [name]: records<Epic | Story>(snapshot) }));
                if (received.size === 2) {
                  clearTimeout(timer);
                  setReady(true);
                  setError(null);
                }
              },
              (e) => {
                failed = true;
                clearTimeout(timer);
                setError(errorMessage(e));
              },
            ),
          );
        }
      } catch (e) {
        if (!abort.signal.aborted) setError(errorMessage(e));
      }
    }
    void subscribe();
    return () => {
      abort.abort();
      clearTimeout(timer);
      stops.forEach((stop) => stop());
    };
  }, [client, repo]);
  if (error && !ready)
    return (
      <>
        <ErrorMessage>{error}</ErrorMessage>
        <Button variant="outlined" startIcon={<Icon icon={faRotateRight} />} onClick={retry}>
          Retry connection
        </Button>
      </>
    );
  if (!ready)
    return (
      <>
        <Loading />
        {migration && migration.completed < migration.total && (
          <p role="status">
            Updating task status times… {migration.completed}/{migration.total}
          </p>
        )}
      </>
    );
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
export function WorkspaceScope({ data, children }: { data: Workspace; children: ReactNode }) {
  const { repo } = useWorkspace();
  return <Context.Provider value={{ data, repo }}>{children}</Context.Provider>;
}
export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error('WorkspaceProvider is missing');
  return value;
}
