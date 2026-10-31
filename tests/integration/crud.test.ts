import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteField, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ConflictError } from '@/data/repository';
import { moveTask } from '@/data/task-mutations';
import { visibleTasks } from '@/domain/selectors';
import type { ActivityLog, Epic, Story, Task } from '@/domain/types';
import { archiveEpicWithOpenWork, client, hierarchy, list, read, resetData } from './helpers';
let c: Awaited<ReturnType<typeof client>>;
beforeEach(async () => {
  await resetData();
  c = await client();
});
afterEach(async () => {
  await c?.close();
});
describe('transactional hierarchy CRUD', () => {
  it('persists Epic colors, rejects changed retries and stale edits, and preserves color through restoration', async () => {
    const input = { title: 'Learning', tagColor: 'sage' as const };
    const id = await c.repo.createEpic(input, 1024);
    const original = await read<Epic>(c.db, 'epics', id);
    expect(original.tagColor).toBe('sage');
    await c.repo.createEpic(input, 1024, id);
    await expect(
      c.repo.createEpic({ ...input, tagColor: 'rose' }, 1024, id),
    ).rejects.toBeInstanceOf(ConflictError);
    await c.repo.editEpic(original, { title: original.title, tagColor: 'lavender' });
    await expect(
      c.repo.editEpic(original, { title: original.title, tagColor: 'blue' }),
    ).rejects.toBeInstanceOf(ConflictError);
    const edited = await read<Epic>(c.db, 'epics', id);
    expect(edited.tagColor).toBe('lavender');
    expect(edited.createdAt.isEqual(original.createdAt)).toBe(true);
    await c.repo.archiveEpic(edited, true);
    await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', id), false);
    expect((await read<Epic>(c.db, 'epics', id)).tagColor).toBe('lavender');
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
  });
  it('keeps legacy Epics editable and preserves a saved color when an edit omits it', async () => {
    const id = await c.repo.createEpic({ title: 'Legacy' }, 1024);
    await updateDoc(c.repo.ref('epics', id), {
      tagColor: deleteField(),
      updatedAt: serverTimestamp(),
    });
    await c.repo.editEpic(await read<Epic>(c.db, 'epics', id), {
      title: 'Legacy updated',
      tagColor: 'blue',
    });
    await c.repo.editEpic(await read<Epic>(c.db, 'epics', id), { title: 'Title only' });
    expect(await read<Epic>(c.db, 'epics', id)).toMatchObject({
      title: 'Title only',
      tagColor: 'blue',
    });
  });
  it('creates the sibling hierarchy and preserves initial To Do time on retried creation', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await c.repo.createStory({ title: story.title, epicId: epic.id, status: 'active' }, story.id);
    await c.repo.createTask(
      { title: task.title, storyId: story.id, priority: 'medium' },
      1024,
      task.id,
    );
    expect(await list(c.db, 'tasks')).toHaveLength(1);
    expect(await list(c.db, 'stories')).toHaveLength(1);
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
    const retried = await read<Task>(c.db, 'tasks', task.id);
    expect(retried.statusChangedAt).toEqual({ todo: task.createdAt, doing: null, done: null });
    expect(retried.updatedAt.isEqual(task.updatedAt)).toBe(true);
    await c.repo.editTask(task, {
      title: '読書',
      storyId: story.id,
      priority: 'high',
      dueDate: '2028-02-29',
    });
    expect(await read<Task>(c.db, 'tasks', task.id)).toMatchObject({
      title: '読書',
      priority: 'high',
      dueDate: '2028-02-29',
    });
  });
  it('rejects stale edits without changing data or logs', async () => {
    const { task, story } = await hierarchy(c.repo);
    const second = await client();
    try {
      await second.repo.editTask(task, {
        title: 'Newer title',
        storyId: story.id,
        priority: 'low',
      });
      await expect(
        c.repo.editTask(task, { title: 'Stale title', storyId: story.id, priority: 'high' }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect((await read<Task>(c.db, 'tasks', task.id)).title).toBe('Newer title');
      expect(await list(c.db, 'activity_logs')).toHaveLength(0);
    } finally {
      await second.close();
    }
  });
  it('archives only the parent, preserves status timestamps and requires ancestors before restoration', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await c.repo.archiveTask(task, true);
    const archivedTask = await read<Task>(c.db, 'tasks', task.id);
    await c.repo.setStoryStatus(story, 'archived');
    const archivedStory = await read<Story>(c.db, 'stories', story.id);
    await c.repo.archiveEpic(epic, true);
    await expect(c.repo.setStoryStatus(archivedStory, 'active')).rejects.toThrow(
      'Restore the Epic',
    );
    await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), false);
    expect((await read<Story>(c.db, 'stories', story.id)).status).toBe('archived');
    await expect(c.repo.archiveTask(archivedTask, false)).rejects.toThrow('Restore the Story');
    await c.repo.setStoryStatus(archivedStory, 'paused');
    expect((await read<Task>(c.db, 'tasks', task.id)).archivedAt).not.toBeNull();
    const before = await list(c.db, 'activity_logs');
    await c.repo.archiveTask(archivedTask, false);
    expect(await list(c.db, 'activity_logs')).toHaveLength(before.length);
    expect(
      visibleTasks({
        epics: await list(c.db, 'epics'),
        stories: await list(c.db, 'stories'),
        tasks: await list(c.db, 'tasks'),
      }),
    ).toHaveLength(1);
  });
  it('archives an Epic only after every unarchived Story is Completed and Task is Done', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await expect(c.repo.archiveEpic(epic, true)).rejects.toThrow(
      '1 task is not Done and 1 Story is not Completed',
    );
    await moveTask(c.repo, task, 'done', []);
    await expect(c.repo.archiveEpic(epic, true)).rejects.toThrow('1 Story is not Completed');
    await c.repo.setStoryStatus(story, 'completed');
    // Archived children do not block, but an unarchived Task inside an archived Story does.
    const shelved = await c.repo.createStory({
      title: 'Shelved',
      epicId: epic.id,
      status: 'active',
    });
    await expect(c.repo.archiveEpic(epic, true)).rejects.toBeInstanceOf(ConflictError);
    const open = await c.repo.createTask(
      { title: 'Open', storyId: shelved, priority: 'low' },
      2048,
    );
    await c.repo.setStoryStatus(await read<Story>(c.db, 'stories', shelved), 'archived');
    await expect(
      c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), true),
    ).rejects.toThrow('1 task is not Done.');
    await c.repo.setStoryStatus(await read<Story>(c.db, 'stories', shelved), 'paused');
    await c.repo.archiveTask(await read<Task>(c.db, 'tasks', open), true);
    await c.repo.setStoryStatus(await read<Story>(c.db, 'stories', shelved), 'archived');
    await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), true);
    expect((await read<Epic>(c.db, 'epics', epic.id)).status).toBe('archived');
    expect((await read<Task>(c.db, 'tasks', task.id)).status).toBe('done');
  });
  it('re-reads the archive scope so a concurrently restored Task blocks Epic archiving', async () => {
    const { epic, story, task } = await hierarchy(c.repo);
    await c.repo.archiveTask(task, true);
    await c.repo.setStoryStatus(story, 'completed');
    const scope = c.repo.epicArchiveScope.bind(c.repo);
    vi.spyOn(c.repo, 'epicArchiveScope').mockImplementation(async (id) => {
      const result = await scope(id);
      await c.repo.archiveTask(await read<Task>(c.db, 'tasks', task.id), false);
      return result;
    });
    await expect(c.repo.archiveEpic(epic, true)).rejects.toThrow('1 task is not Done');
    expect((await read<Epic>(c.db, 'epics', epic.id)).status).toBe('active');
  });
  it('rejects invalid parents and dates before a partial entity can exist', async () => {
    const { epic, story } = await hierarchy(c.repo);
    const count = (await list(c.db, 'activity_logs')).length;
    await expect(
      c.repo.createTask(
        { title: 'Bad date', storyId: story.id, priority: 'low', dueDate: '2026-02-30' },
        0,
      ),
    ).rejects.toThrow();
    await archiveEpicWithOpenWork(c.repo, epic.id);
    await expect(
      c.repo.createTask({ title: 'Hidden', storyId: story.id, priority: 'low' }, 0),
    ).rejects.toThrow('Restore the Epic');
    expect(await list(c.db, 'tasks')).toHaveLength(1);
    expect(await list(c.db, 'activity_logs')).toHaveLength(count);
  });
  it('rejects offline transactions and does not enqueue a write', async () => {
    const { task, story } = await hierarchy(c.repo);
    vi.stubGlobal('navigator', { onLine: false });
    try {
      await expect(
        c.repo.editTask(task, { title: 'Offline', storyId: story.id, priority: 'low' }),
      ).rejects.toThrow('offline');
    } finally {
      vi.unstubAllGlobals();
    }
    expect((await read<Task>(c.db, 'tasks', task.id)).title).toBe(task.title);
  });
  it('compares Timestamp nanoseconds, not only millisecond precision', async () => {
    const { task, story } = await hierarchy(c.repo);
    await updateDoc(c.repo.ref('tasks', task.id), {
      description: 'Concurrent',
      updatedAt: serverTimestamp(),
    });
    await expect(
      c.repo.editTask(task, { title: 'Old baseline', storyId: story.id, priority: 'low' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
  it('a server-rejected write commits neither the Task nor any history', async () => {
    const { story } = await hierarchy(c.repo);
    const op = c.repo.newId();
    await expect(
      c.repo.createTask(
        { title: 'Invalid priority', storyId: story.id, priority: 'invalid' as Task['priority'] },
        2048,
        op,
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await list<Task>(c.db, 'tasks')).some((t) => t.id === op)).toBe(false);
    expect((await list<ActivityLog>(c.db, 'activity_logs')).some((l) => l.id === op)).toBe(false);
  });
});
