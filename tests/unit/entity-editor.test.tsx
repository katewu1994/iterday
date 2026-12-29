import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Timestamp } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityEditor } from '@/features/projects/entity-editor';
import { useWorkspace } from '@/data/workspace-context';
import { saveTask } from '@/data/task-mutations';
import { deleteEntities, prepareDeletion, type DeletionTarget } from '@/data/entity-deletion';
import type { Repository } from '@/data/repository';
import type { Task, Workspace } from '@/domain/types';

vi.mock('@/data/workspace-context', () => ({ useWorkspace: vi.fn() }));
vi.mock('@/data/global-task-order', () => ({ nextTaskOrder: vi.fn(async () => 1024) }));
vi.mock('@/data/task-mutations', () => ({ saveTask: vi.fn() }));
vi.mock('@/data/entity-deletion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/entity-deletion')>()),
  prepareDeletion: vi.fn(),
  deleteEntities: vi.fn(),
}));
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
const repo = {
  newId: vi.fn(() => 'stable-operation'),
  createTask: vi.fn(),
  createEpic: vi.fn(),
  editEpic: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useWorkspace).mockReturnValue({ data, repo: repo as unknown as Repository });
  vi.mocked(saveTask).mockResolvedValue(undefined);
  vi.mocked(prepareDeletion).mockImplementation(async (_repo, target) => ({
    target,
    scope: 'test',
    dependencies: [],
    entries: [target],
    ancestors: [],
  }));
  vi.mocked(deleteEntities).mockResolvedValue(undefined);
});

describe('deleting from an editor', () => {
  const targets: DeletionTarget[] = [
    { kind: 'epic', entity: data.epics[0] },
    { kind: 'story', entity: data.stories[0] },
    { kind: 'task', entity: task },
  ];
  it.each(targets)(
    'requires confirmation before deleting an edited $kind and closes after success',
    async (target) => {
      const user = userEvent.setup();
      const close = vi.fn();
      render(<EntityEditor target={target} onClose={close} />);
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      const confirmation = await screen.findByLabelText('Type DELETE to confirm');
      expect(prepareDeletion).toHaveBeenCalledWith(repo, target, expect.any(Function));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(deleteEntities).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      await user.type(confirmation, 'DELETE');
      expect(deleteEntities).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
      await waitFor(() => expect(close).toHaveBeenCalledOnce());
      expect(deleteEntities).toHaveBeenCalledOnce();
      expect(saveTask).not.toHaveBeenCalled();
      expect(repo.editEpic).not.toHaveBeenCalled();
    },
  );

  it.each(['epic', 'story', 'task'] as const)(
    'does not offer deletion when creating a %s',
    (kind) => {
      render(<EntityEditor target={{ kind }} onClose={vi.fn()} />);
      expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    },
  );

  it('keeps every unsaved task field after cancelling or dismissing deletion, and can still save', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<EntityEditor target={{ kind: 'task', entity: task }} onClose={close} />);
    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Unsaved title');
    await user.type(screen.getByLabelText('Description (optional)'), 'Unsaved description');
    await user.selectOptions(screen.getByLabelText('Story'), 'other-story');
    await user.selectOptions(screen.getByLabelText('Status'), 'doing');
    await user.selectOptions(screen.getByLabelText('Priority'), 'high');
    await user.type(screen.getByLabelText('Due date (optional)'), '2026-12-31');
    for (const dismiss of ['cancel', 'escape']) {
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await screen.findByLabelText('Type DELETE to confirm');
      expect(screen.getByText('Original', { exact: true })).toBeInTheDocument();
      if (dismiss === 'cancel') await user.click(screen.getByRole('button', { name: 'Cancel' }));
      else await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog', { name: 'Edit Task' })).toBeInTheDocument();
      expect(screen.getByLabelText('Title')).toHaveValue('Unsaved title');
      expect(screen.getByLabelText('Description (optional)')).toHaveValue('Unsaved description');
      expect(screen.getByLabelText('Story')).toHaveValue('other-story');
      expect(screen.getByLabelText('Status')).toHaveValue('doing');
      expect(screen.getByLabelText('Priority')).toHaveValue('high');
      expect(screen.getByLabelText('Due date (optional)')).toHaveValue('2026-12-31');
    }
    expect(deleteEntities).not.toHaveBeenCalled();
    expect(saveTask).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(saveTask).toHaveBeenCalledWith(
      repo,
      task,
      expect.objectContaining({
        title: 'Unsaved title',
        storyId: 'other-story',
        dueDate: '2026-12-31',
      }),
      'doing',
      undefined,
      'stable-operation',
    );
  });

  it('preserves an unsaved Epic tag color when deletion is cancelled', async () => {
    const user = userEvent.setup();
    render(<EntityEditor target={targets[0]} onClose={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: 'Rose' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByLabelText('Type DELETE to confirm');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('radio', { name: 'Rose' })).toBeChecked();
    expect(repo.editEpic).not.toHaveBeenCalled();
  });
});

describe('Epic tag colors', () => {
  it('defaults legacy Epics to neutral and preserves the selected color after a failed save', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    repo.editEpic
      .mockRejectedValueOnce(new Error('Offline. Your input is kept.'))
      .mockResolvedValueOnce(undefined);
    render(<EntityEditor target={{ kind: 'epic', entity: data.epics[0] }} onClose={close} />);
    expect(screen.getByRole('radio', { name: 'Neutral' })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(7);
    await user.click(screen.getByRole('radio', { name: 'Sage' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
    expect(screen.getByRole('radio', { name: 'Sage' })).toBeChecked();
    expect(close).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(repo.editEpic).toHaveBeenLastCalledWith(
      data.epics[0],
      expect.objectContaining({ tagColor: 'sage' }),
      'stable-operation',
    );
  });

  it('loads a saved color and supports native arrow-key color selection', async () => {
    const user = userEvent.setup();
    render(
      <EntityEditor
        target={{ kind: 'epic', entity: { ...data.epics[0], tagColor: 'blue' } }}
        onClose={vi.fn()}
      />,
    );
    const blue = screen.getByRole('radio', { name: 'Blue' });
    expect(blue).toBeChecked();
    blue.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeChecked();
  });

  it('saves a chosen color when creating an Epic', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<EntityEditor target={{ kind: 'epic' }} onClose={close} />);
    await user.type(screen.getByLabelText('Title'), 'Learning');
    await user.click(screen.getByRole('radio', { name: 'Lavender' }));
    await user.click(screen.getByRole('button', { name: 'Create Epic' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(repo.createEpic).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Learning', tagColor: 'lavender' }),
      2048,
      'stable-operation',
    );
  });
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
      undefined,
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
