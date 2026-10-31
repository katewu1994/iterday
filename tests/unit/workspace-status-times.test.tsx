import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceProvider, useWorkspace } from '@/data/workspace-context';
import { migrateTaskStatusTimes } from '@/data/status-times-migration';

const subscriptions = vi.hoisted(() => new Map<string, (snapshot: unknown) => void>());
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  collection: (_db: unknown, ...path: string[]) => path.at(-1),
  query: (name: string) => name,
}));
vi.mock('@/data/query-client', () => ({
  watchQuery: (name: string, callback: (snapshot: unknown) => void) => {
    subscriptions.set(name, callback);
    return () => subscriptions.delete(name);
  },
  records: () => [],
}));
vi.mock('@/lib/firebase', () => ({
  firebaseRuntime: { client: { db: {}, config: { emulator: false } } },
  checkEmulators: vi.fn(),
}));
vi.mock('@/features/auth/auth-context', () => {
  const user = { uid: 'demo-owner' };
  return { useAuth: () => ({ user }) };
});
vi.mock('@/data/status-times-migration', () => ({ migrateTaskStatusTimes: vi.fn() }));
function Probe() {
  const { data } = useWorkspace();
  return <p>Catalog ready; {data.tasks.length} global tasks</p>;
}
beforeEach(() => {
  subscriptions.clear();
  vi.clearAllMocks();
  vi.mocked(migrateTaskStatusTimes).mockResolvedValue(undefined);
});
it('gates the catalog on migration and never subscribes to global Tasks or logs', async () => {
  let resolve!: () => void;
  vi.mocked(migrateTaskStatusTimes).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  render(
    <WorkspaceProvider>
      <Probe />
    </WorkspaceProvider>,
  );
  expect(subscriptions.size).toBe(0);
  await act(async () => {
    resolve();
  });
  expect([...subscriptions.keys()]).toEqual(['epics', 'stories']);
  act(() => {
    subscriptions.get('epics')!({});
    subscriptions.get('stories')!({});
  });
  expect(screen.getByText('Catalog ready; 0 global tasks')).toBeInTheDocument();
});
it('shows migration failures and leaves incomplete data unavailable', async () => {
  vi.mocked(migrateTaskStatusTimes).mockRejectedValue(new Error('Upgrade interrupted'));
  render(
    <WorkspaceProvider>
      <Probe />
    </WorkspaceProvider>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Upgrade interrupted');
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeInTheDocument();
  expect(subscriptions.size).toBe(0);
});
it('aborts obsolete migration work and ignores its result after unmount', async () => {
  let resolve!: () => void;
  vi.mocked(migrateTaskStatusTimes).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const view = render(
    <WorkspaceProvider>
      <Probe />
    </WorkspaceProvider>,
  );
  await waitFor(() => expect(migrateTaskStatusTimes).toHaveBeenCalledOnce());
  const signal = vi.mocked(migrateTaskStatusTimes).mock.calls[0][2]!;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    resolve();
  });
  expect(subscriptions.size).toBe(0);
});
