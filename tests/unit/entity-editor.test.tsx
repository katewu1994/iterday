import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Timestamp } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityEditor } from '@/features/projects/entity-editor';
import { useWorkspace } from '@/data/workspace-context';
import { saveTask } from '@/data/task-mutations';
import type { Repository } from '@/data/repository';
import type { Task, Workspace } from '@/domain/types';

vi.mock('@/data/workspace-context', () => ({ useWorkspace: vi.fn() }));
vi.mock('@/data/task-mutations', () => ({ saveTask: vi.fn() }));
const clocks = { createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1) };
const task: Task = {
  ...clocks,
  id: 't',
  title: 'Original',
  storyId: 's',
  status: 'done',
  priority: 'medium',
  sortOrder: 2048,
  completedAt: Timestamp.fromMillis(1),
};
const neighbor: Task = {
  ...task,
  id: 'other',
  storyId: 'other-story',
  status: 'doing',
  completedAt: null,
};
const data: Workspace = {
  epics: [{ ...clocks, id: 'e', title: 'Epic', status: 'active', sortOrder: 1024 }],
  stories: [
    { ...clocks, id: 's', title: 'Story', epicId: 'e', status: 'active' },
    { ...clocks, id: 'other-story', title: 'Other Story', epicId: 'e', status: 'active' },
  ],
  tasks: [task, neighbor],
};
const repo = { newId: vi.fn(() => 'stable-operation'), createTask: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useWorkspace).mockReturnValue({ data, repo: repo as unknown as Repository });
  vi.mocked(saveTask).mockResolvedValue(undefined);
});

describe('task editor status saves', () => {
  it('loads the current status, keeps edited values on failure, and retries the same operation', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    vi.mocked(saveTask).mockRejectedValueOnce(new Error('Offline. Your input is kept.'));
    render(<EntityEditor target={{ kind: 'task', entity: task }} onClose={close} />);
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('done');
    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Updated');
    await user.selectOptions(screen.getByLabelText('Status'), 'doing');
    await user.selectOptions(screen.getByLabelText('Priority'), 'high');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Title')).toHaveValue('Updated');
    expect(screen.getByLabelText('Status')).toHaveValue('doing');
    expect(screen.getByLabelText('Priority')).toHaveValue('high');
    expect(saveTask).toHaveBeenCalledWith(
      repo,
      task,
      expect.objectContaining({
        title: 'Updated',
        priority: 'high',
        storyId: 's',
      }),
      'doing',
      [neighbor],
      'stable-operation',
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(saveTask).toHaveBeenCalledTimes(2);
    expect(vi.mocked(saveTask).mock.calls[1][5]).toBe('stable-operation');
  });

  it('keeps new tasks in the existing To Do creation flow', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<EntityEditor target={{ kind: 'task', parentId: 's' }} onClose={close} />);
    expect(screen.queryByRole('combobox', { name: 'Status' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Title'), 'New task');
    await user.click(screen.getByRole('button', { name: 'Create Task' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(repo.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'New task',
        storyId: 's',
        priority: 'medium',
      }),
      1024,
      'stable-operation',
    );
    expect(saveTask).not.toHaveBeenCalled();
  });
});
