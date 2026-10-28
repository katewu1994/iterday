import { test, expect } from '@playwright/test';
import { client, hierarchy, list, read, resetData } from '../integration/helpers';
import type { ActivityLog, Epic, Task } from '../../src/domain/types';

test('deletes a task from its Board editor only after confirmation and preserves cancelled edits', async ({
  page,
}) => {
  await resetData();
  const c = await client();
  try {
    const { task } = await hierarchy(c.repo);
    await page.goto('/board');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    const card = page.getByRole('article', { name: task.title, exact: true });
    await card.getByRole('button', { name: task.title, exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit Task', exact: true });
    await editor.getByLabel('Title', { exact: true }).fill('Unsaved task title');
    await editor.getByLabel('Priority', { exact: true }).selectOption('high');
    await editor.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirmation = page.getByRole('dialog', {
      name: 'Delete Task permanently?',
      exact: true,
    });
    await expect(confirmation.getByText('1 Task', { exact: true })).toBeVisible();
    await expect(confirmation.getByText(task.title, { exact: true })).toBeVisible();
    await expect(confirmation.getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
    expect((await read<Task>(c.db, 'tasks', task.id)).title).toBe(task.title);
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('Unsaved task title');
    await expect(editor.getByLabel('Priority', { exact: true })).toHaveValue('high');
    await editor.getByRole('button', { name: 'Delete', exact: true }).click();
    await confirmation.getByLabel('Type DELETE to confirm').fill('DELETE');
    expect(await list(c.db, 'tasks')).toHaveLength(1);
    await confirmation.getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
    expect(await list(c.db, 'tasks')).toHaveLength(0);
    expect(await list(c.db, 'epics')).toHaveLength(1);
    expect(await list(c.db, 'stories')).toHaveLength(1);
    const logs = await list<ActivityLog>(c.db, 'activity_logs');
    expect(logs.filter((log) => log.type === 'task_deleted')).toHaveLength(1);
    expect(logs.find((log) => log.type === 'task_deleted')?.titleSnapshot).toBe(task.title);
  } finally {
    await c.close();
  }
});

for (const archived of [false, true]) {
  test(`confirms ${archived ? 'archived' : 'active'} cascade deletion, supports cancellation and offline retry, and preserves History`, async ({
    page,
    context,
  }) => {
    await resetData();
    const c = await client();
    try {
      const { epic, story, task } = await hierarchy(c.repo);
      const extra = await c.repo.createTask(
        { title: 'Archived child', storyId: story.id, priority: 'medium' },
        2048,
      );
      await c.repo.archiveTask(await read<Task>(c.db, 'tasks', extra), true);
      await page.goto('/projects');
      await page.getByRole('button', { name: 'Continue as local owner' }).click();
      const project = page
        .locator('section.project')
        .filter({ has: page.getByRole('heading', { name: epic.title, exact: true }) });
      const remove = () =>
        project.getByRole('button', { name: `Delete ${epic.title} permanently`, exact: true });
      await expect(project.getByRole('heading', { name: epic.title, exact: true })).toBeVisible();
      await expect(remove()).toBeVisible();
      await expect(
        project.getByRole('button', { name: `Archive ${epic.title}`, exact: true }),
      ).toBeVisible();
      await expect(
        project.getByRole('button', { name: `Delete ${story.title} permanently`, exact: true }),
      ).toBeVisible();
      await expect(
        project.getByRole('button', { name: `Delete ${task.title} permanently`, exact: true }),
      ).toBeVisible();
      if (archived) {
        await c.repo.archiveEpic(await read<Epic>(c.db, 'epics', epic.id), true);
        await page.getByLabel('Show archived').check();
      }
      await remove().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: 'Delete Epic permanently?' })).toBeVisible();
      await expect(dialog.getByText('1 Epic', { exact: true })).toBeVisible();
      await expect(dialog.getByText('1 Story', { exact: true })).toBeVisible();
      await expect(dialog.getByText('2 Tasks', { exact: true })).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Delete permanently', exact: true }),
      ).toBeDisabled();
      expect(await list(c.db, 'tasks')).toHaveLength(2);
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      expect(await list(c.db, 'epics')).toHaveLength(1);
      await remove().click();
      const confirmation = dialog.getByLabel('Type DELETE to confirm');
      await confirmation.fill('delete');
      await expect(
        dialog.getByRole('button', { name: 'Delete permanently', exact: true }),
      ).toBeDisabled();
      await confirmation.fill('DELETE');
      expect(await list(c.db, 'epics')).toHaveLength(1);
      await context.setOffline(true);
      await dialog.getByRole('button', { name: 'Delete permanently', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('offline');
      await expect(confirmation).toHaveValue('DELETE');
      expect(await list(c.db, 'tasks')).toHaveLength(2);
      await context.setOffline(false);
      await dialog.getByRole('button', { name: 'Delete permanently', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(project).toHaveCount(0);
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'No active Epics', exact: true }),
      ).toBeVisible();
      expect(await list<Epic>(c.db, 'epics')).toHaveLength(0);
      expect(await list(c.db, 'stories')).toHaveLength(0);
      expect(await list(c.db, 'tasks')).toHaveLength(0);
      const logs = await list<ActivityLog>(c.db, 'activity_logs');
      expect(logs.filter((log) => log.type === 'epic_deleted')).toHaveLength(1);
      expect(logs.some((log) => log.type === 'task_created' && log.entityId === task.id)).toBe(
        true,
      );
      await page.getByRole('link', { name: 'Overview', exact: true }).click();
      await expect(page.getByText('Epic deleted', { exact: true })).toBeVisible();
    } finally {
      await context.setOffline(false);
      await c.close();
    }
  });
}
