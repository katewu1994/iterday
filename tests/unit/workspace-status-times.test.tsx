import { act, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceProvider, useWorkspace } from '@/data/workspace-context';
import { readLegacyTaskTimes } from '@/data/legacy-task-times';
import type { Task, TaskStatusTimes } from '@/domain/types';

const subscriptions = vi.hoisted(() => new Map<string, (snapshot: unknown) => Promise<void>>());
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: (_db: unknown, ...path: string[]) => path.at(-1),
  onSnapshot: (name: string, _options: unknown, callback: (snapshot: unknown) => Promise<void>) => {
    subscriptions.set(name, callback);
    return () => subscriptions.delete(name);
  },
}));
vi.mock('@/lib/firebase', () => ({
  firebaseRuntime: { client: { db: {}, config: { emulator: false } } },
  checkEmulators: vi.fn(),
}));
vi.mock('@/features/auth/auth-context', () => {
  const user = { uid: 'demo-owner' };
  return { useAuth: () => ({ user }) };
});
vi.mock('@/data/legacy-task-times', () => ({ readLegacyTaskTimes: vi.fn() }));

const createdAt = Timestamp.fromMillis(1);
const task: Task = {
  id: 't',
  title: 'Task',
  storyId: 's',
  status: 'todo',
  priority: 'medium',
  sortOrder: 1024,
  createdAt,
  updatedAt: createdAt,
};
function Probe() {
  const { data } = useWorkspace();
  return (
    <p>
      {data.tasks
        .map((task) => `${task.title}:${task.statusChangedAt?.done?.toMillis() ?? 'none'}`)
        .join(',')}
    </p>
  );
}
function emit(name: string, tasks: Task[] = []) {
  return subscriptions.get(name)!({
    metadata: { fromCache: false },
    docs: tasks.map((task) => ({ id: task.id, data: () => task })),
  });
}
async function start() {
  render(
    <WorkspaceProvider>
      <Probe />
    </WorkspaceProvider>,
  );
  await act(async () => {
    await emit('epics');
    await emit('stories');
  });
}
beforeEach(() => {
  subscriptions.clear();
  vi.clearAllMocks();
});

it('skips legacy reads for new Tasks with all three timestamp slots', async () => {
  await start();
  await act(async () => {
    await emit('tasks', [
      { ...task, statusChangedAt: { todo: createdAt, doing: null, done: null } },
    ]);
  });
  expect(screen.getByText('Task:none')).toBeInTheDocument();
  expect(readLegacyTaskTimes).not.toHaveBeenCalled();
});

it('reads legacy data once and applies it only to the newest task snapshot', async () => {
  let resolve!: (times: Map<string, TaskStatusTimes>) => void;
  vi.mocked(readLegacyTaskTimes).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await start();
  act(() => {
    void emit('tasks', [task]);
    void emit('tasks', [
      { ...task, title: 'Latest', statusChangedAt: { done: Timestamp.fromMillis(3) } },
    ]);
  });
  await act(async () => {
    resolve(new Map([['t', { done: Timestamp.fromMillis(2) }]]));
  });
  expect(screen.getByText('Latest:3')).toBeInTheDocument();
  expect(readLegacyTaskTimes).toHaveBeenCalledTimes(1);
});

it('does not surface a failed obsolete legacy read after all legacy Tasks have disappeared', async () => {
  let reject!: (error: Error) => void;
  vi.mocked(readLegacyTaskTimes).mockReturnValue(
    new Promise((_resolve, fail) => {
      reject = fail;
    }),
  );
  await start();
  act(() => {
    void emit('tasks', [task]);
  });
  await act(async () => {
    await emit('tasks', [
      { ...task, title: 'New', statusChangedAt: { todo: createdAt, doing: null, done: null } },
    ]);
  });
  await act(async () => {
    reject(new Error('Legacy request failed'));
  });
  expect(screen.getByText('New:none')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reports required legacy data failures instead of showing incomplete times as success', async () => {
  vi.mocked(readLegacyTaskTimes).mockRejectedValue(new Error('Legacy request failed'));
  await start();
  await act(async () => {
    await emit('tasks', [task]);
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Legacy request failed');
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeInTheDocument();
});
