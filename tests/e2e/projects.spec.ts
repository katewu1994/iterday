import { test, expect } from '@playwright/test';
test('creates and edits multilingual hierarchy, archives and explicitly restores a Story', async ({
  page,
  context,
}, info) => {
  const epic = `日本語 · ${info.project.name}`;
  const story = `毎日の練習 · ${info.project.name}`;
  const task = `阅读一页 · ${info.project.name}`;
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Continue as local owner' }).click();
  await page.getByRole('button', { name: 'New Epic', exact: true }).click();
  await page.getByRole('button', { name: 'Create Epic', exact: true }).click();
  await expect(page.getByText('Give this a title.')).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill(epic);
  await page.getByRole('radio', { name: 'Sage', exact: true }).check();
  await page.getByRole('button', { name: 'Create Epic', exact: true }).click();
  const project = page
    .locator('section.project')
    .filter({ has: page.getByRole('heading', { name: epic, exact: true }) });
  await project.getByRole('button', { name: 'Add Story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(story);
  await page.getByLabel('Status', { exact: true }).selectOption('active');
  await page.getByRole('button', { name: 'Create Story', exact: true }).click();
  await project.getByRole('button', { name: 'Add Task', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(task);
  await page.getByLabel('Due date (optional)').fill('2026-12-31');
  await page.getByRole('button', { name: 'Create Task', exact: true }).click();
  await expect(project.getByRole('button', { name: task, exact: true })).toBeVisible();
  await project.getByRole('button', { name: `Edit ${task}`, exact: true }).click();
  await page.getByLabel('Description (optional)').fill('一歩ずつ · one small step');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await project.getByRole('button', { name: `Archive ${story}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(project.getByRole('heading', { name: story, exact: true })).toHaveCount(0);
  await page.getByLabel('Show archived').check();
  await project.getByRole('button', { name: `Restore ${story}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Choose a status');
  await page.getByLabel('Restore to').selectOption('paused');
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(project.getByRole('button', { name: task, exact: true })).toBeVisible();
  await expect(project.getByRole('combobox', { name: `Status of ${story}` })).toHaveValue('paused');
  await project.getByRole('button', { name: `Edit ${task}`, exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(`${task} saved`);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('offline');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(`${task} saved`);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(project.getByRole('button', { name: `${task} saved`, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Board', exact: true }).click();
  const card = page.getByRole('article', { name: `${task} saved`, exact: true });
  const tag = card.getByRole('button', { name: `Edit Epic tag: ${epic}`, exact: true });
  await expect(tag).toHaveAttribute('data-color', 'sage');
  await tag.click();
  await expect(page.getByRole('heading', { name: 'Edit Epic', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Sage', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Rose', exact: true }).check();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(tag).toHaveAttribute('data-color', 'rose');
  await page.reload();
  await expect(tag).toHaveAttribute('data-color', 'rose');
});
