import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Timestamp } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteDialog } from '@/features/projects/delete-dialog';
import { useWorkspace } from '@/data/workspace-context';
import { deleteEntities, prepareDeletion, type DeletionPlan } from '@/data/entity-deletion';
import type { Repository } from '@/data/repository';
import type { Epic, Story, Task } from '@/domain/types';

vi.mock('@/data/workspace-context', () => ({ useWorkspace: vi.fn() }));
vi.mock('@/data/entity-deletion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/entity-deletion')>()),
  prepareDeletion: vi.fn(),
  deleteEntities: vi.fn(),
}));
const clocks = { createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(2) };
const epic: Epic = { ...clocks, id: 'e', title: 'Learning', status: 'active', sortOrder: 1024 };
const story: Story = { ...clocks, id: 's', title: 'Study', status: 'active', epicId: 'e' };
const task: Task = {
  ...clocks,
  id: 't',
  title: 'Read',
  storyId: 's',
  status: 'todo',
  priority: 'low',
  sortOrder: 1024,
};
const target = { kind: 'epic' as const, entity: epic };
const plan: DeletionPlan = {
  scope: 'test',
  dependencies: [],
  target,
  entries: [target, { kind: 'story', entity: story }, { kind: 'task', entity: task }],
  ancestors: [],
};
const repo = { newId: vi.fn(() => 'stable-delete-operation') };
beforeEach(() => {
  vi.resetAllMocks();
  repo.newId.mockReturnValue('stable-delete-operation');
  vi.mocked(useWorkspace).mockReturnValue({
    data: { epics: [epic], stories: [story], tasks: [task] },
    repo: repo as unknown as Repository,
  });
  vi.mocked(prepareDeletion).mockResolvedValue(plan);
  vi.mocked(deleteEntities).mockResolvedValue(undefined);
});

describe('permanent deletion confirmation', () => {
  it.each([true, false])('can retry a slow check or wait for it (retry: %s)', async (retry) => {
    vi.useFakeTimers();
    try {
      let finish!: (value: DeletionPlan) => void;
      vi.mocked(prepareDeletion).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      render(<DeleteDialog target={target} onClose={vi.fn()} />);
      await act(() => vi.advanceTimersByTimeAsync(10000));
      const reportPending = vi.mocked(prepareDeletion).mock.calls[0][2]!;
      act(() => reportPending(['Epic', 'associated Tasks']));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Still checking Epic and associated Tasks',
      );
      act(() => reportPending(['associated Tasks']));
      expect(screen.getByRole('status')).toHaveTextContent('Still checking associated Tasks');
      expect(screen.getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
      if (retry) {
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
        });
        expect(prepareDeletion).toHaveBeenCalledTimes(2);
      }
      await act(async () => {
        finish(retry ? { ...plan, entries: [] } : plan);
      });
      expect(screen.getByText('1 Story')).toBeInTheDocument();
      expect(screen.getByLabelText('Type DELETE to confirm')).toHaveValue('');
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(deleteEntities).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('shows the affected items and never deletes just by opening, typing the wrong text, or cancelling', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<DeleteDialog target={target} onClose={close} />);
    const button = screen.getByRole('button', { name: 'Delete permanently' });
    expect(button).toBeDisabled();
    const input = await screen.findByLabelText('Type DELETE to confirm');
    expect(screen.getByText('1 Epic')).toBeInTheDocument();
    expect(screen.getByText('1 Story')).toBeInTheDocument();
    expect(screen.getByText('1 Task')).toBeInTheDocument();
    expect(screen.getByText(/This cannot be undone/)).toBeInTheDocument();
    expect(deleteEntities).not.toHaveBeenCalled();
    await user.type(input, 'delete');
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(close).toHaveBeenCalledOnce();
    expect(deleteEntities).not.toHaveBeenCalled();
  });
  it('requires explicit confirmation and keeps it on failure, reusing the operation when retried', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    vi.mocked(deleteEntities).mockRejectedValueOnce(new Error('Offline. Nothing was deleted.'));
    render(<DeleteDialog target={target} onClose={close} />);
    const input = await screen.findByLabelText('Type DELETE to confirm');
    await user.type(input, 'DELETE');
    expect(deleteEntities).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
    expect(input).toHaveValue('DELETE');
    expect(close).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(vi.mocked(deleteEntities).mock.calls).toEqual([
      [repo, plan],
      [repo, plan],
    ]);
  });
  it('keeps deletion disabled when the server cannot load the scope and allows loading to be retried', async () => {
    const user = userEvent.setup();
    vi.mocked(prepareDeletion).mockRejectedValueOnce(new Error('Cannot connect.'));
    render(<DeleteDialog target={target} onClose={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot connect');
    expect(screen.getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry loading' }));
    await screen.findByLabelText('Type DELETE to confirm');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(deleteEntities).not.toHaveBeenCalled();
  });
});
