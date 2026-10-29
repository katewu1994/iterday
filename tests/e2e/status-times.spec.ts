import { test, expect } from '@playwright/test';
import { formatInTimeZone } from 'date-fns-tz';
import { client, hierarchy, list, read, resetData } from '../integration/helpers';
import type { Task } from '../../src/domain/types';
import { TIME_ZONE } from '../../src/domain/dates';

test('shows latest status times after edits and reload, keeps them on archived Tasks, and removes history', async ({
  page,
}, info) => {
  await resetData();
  const c = await client();
  try {
    const { task } = await hierarchy(c.repo);
    await page.goto('/board');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    const card = page.getByRole('article', { name: task.title, exact: true });
    await card.getByRole('button', { name: task.title, exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit Task', exact: true });
    const times = editor.getByRole('region', { name: 'Latest status times' });
    await expect(times.getByText('Not recorded')).toHaveCount(2);
    const todo = await times.locator('time').getAttribute('datetime');
    await editor.getByLabel('Status', { exact: true }).selectOption('done');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor).toHaveCount(0);
    const done = await read<Task>(c.db, 'tasks', task.id);
    expect(done.statusChangedAt?.done).toEqual(done.completedAt);
    await page.reload();
    if (info.project.name === 'mobile') await page.getByRole('tab', { name: /Done/ }).click();
    await card.getByRole('button', { name: task.title, exact: true }).click();
    await expect(times.locator('time')).toHaveCount(2);
    await expect(times.locator('time').first()).toHaveAttribute('datetime', todo!);
    await expect(times).toContainText(
      formatInTimeZone(done.completedAt!.toDate(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss'),
    );
    await editor.getByLabel('Status', { exact: true }).selectOption('doing');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor).toHaveCount(0);
    const doing = await read<Task>(c.db, 'tasks', task.id);
    expect(doing.completedAt).toBeNull();
    expect(doing.statusChangedAt?.done).toEqual(done.completedAt);
    if (info.project.name === 'mobile') await page.getByRole('tab', { name: /Doing/ }).click();
    await card.getByRole('button', { name: task.title, exact: true }).click();
    await expect(times.locator('time')).toHaveCount(3);
    await times.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `.cache/screenshots/${info.project.name}-task-status-times.png`,
      fullPage: true,
    });
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
    await c.repo.archiveTask(doing, true);
    await page.goto('/projects');
    await page.getByLabel('Show archived').check();
    await page.getByRole('button', { name: task.title, exact: true }).click();
    const details = page.getByRole('dialog', { name: task.title, exact: true });
    await expect(details.locator('time')).toHaveCount(3);
    await expect(details.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await details.getByRole('button', { name: 'Close', exact: true }).click();
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Activity history' })).toHaveCount(0);
    await expect(
      page.locator('.kpi').filter({ hasText: 'Latest Done this week' }).locator('strong'),
    ).toHaveText('1');
    await page.goto('/reviews/daily');
    await expect(page.getByRole('heading', { name: 'Task summary' })).toBeVisible();
    await expect(page.getByText('Recorded events')).toHaveCount(0);
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
  } finally {
    await c.close();
  }
});
