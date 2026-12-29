import { test, expect, type Page, type Locator } from '@playwright/test';
import { archiveEpicWithOpenWork, client, list, read, resetData } from '../integration/helpers';
import type { Task } from '../../src/domain/types';
import { compareOrder } from '../../src/domain/selectors';
async function dragTaskTo(page: Page, title: string, destination: Locator) {
  // Hover retries if React replaces the card. boundingBox() alone returns null then.
  await page.getByRole('button', { name: title, exact: true }).hover();
  const target = await destination.boundingBox();
  if (!target) throw new Error('Missing drag surface');
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });
  await page.mouse.up();
}
// Each status column has its own query, so the old card can still be on screen
// when the message appears. Wait until only the moved card is left.
async function expectMoved(page: Page, title: string, status: 'Doing' | 'Done') {
  await expect(page.getByText(`Moved to ${status}.`, { exact: true })).toBeVisible();
  const card = { name: title, exact: true };
  await expect(page.getByRole('article', card)).toHaveCount(1);
  await expect(
    page.getByRole('region', { name: `${status} column`, exact: true }).getByRole('article', card),
  ).toBeVisible();
}
test('global filtered order, status changes, refresh and pointer drag', async ({ page }, info) => {
  await resetData();
  const c = await client();
  try {
    const a = await c.repo.createEpic({ title: 'Focus A' }, 1024);
    const b = await c.repo.createEpic({ title: 'Focus B' }, 2048);
    const sa = await c.repo.createStory({ title: 'Story A', epicId: a, status: 'active' });
    const sb = await c.repo.createStory({ title: 'Story B', epicId: b, status: 'active' });
    const a1 = await c.repo.createTask({ title: 'A1', storyId: sa, priority: 'high' }, 1024);
    const b1 = await c.repo.createTask({ title: 'B1', storyId: sb, priority: 'low' }, 2048);
    const a2 = await c.repo.createTask({ title: 'A2', storyId: sa, priority: 'medium' }, 3072);
    await page.goto('/board');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await page.getByLabel('Filter by Epic').selectOption(a);
    await expect(page.getByRole('article', { name: 'B1', exact: true })).toHaveCount(0);
    await page.getByRole('article', { name: 'A2', exact: true }).focus();
    // KeyboardSensor installs its document listener on the next timer turn.
    // Hold the activation key like a user so ArrowUp cannot race that attachment.
    await page.keyboard.press('Space', { delay: 100 });
    await expect(page.getByRole('article', { name: 'A2', exact: true })).toHaveAttribute(
      'data-dragging',
      'true',
    );
    await page.keyboard.press('ArrowUp');
    await expect(
      page.getByRole('status').filter({ hasText: `over droppable area ${a1}` }),
    ).toHaveCount(1);
    await page.keyboard.press('Space');
    await expect(page.getByText('Task order saved.', { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await list<Task>(c.db, 'tasks')).sort(compareOrder).map((t) => t.id))
      .toEqual([a2, a1, b1]);
    await page.getByLabel('Filter by Epic').selectOption('');
    await expect(page.getByRole('article', { name: 'B1', exact: true })).toBeVisible();
    const destination = (status: 'Doing' | 'Done') =>
      info.project.name === 'mobile'
        ? page.getByRole('tab', { name: new RegExp(`^${status} `) })
        : page.getByRole('region', { name: `${status} column`, exact: true });
    await dragTaskTo(page, 'A2', destination('Done'));
    await expectMoved(page, 'A2', 'Done');
    expect((await read<Task>(c.db, 'tasks', a2)).completedAt).not.toBeNull();
    await dragTaskTo(page, 'A2', destination('Doing'));
    await expectMoved(page, 'A2', 'Doing');
    expect((await read<Task>(c.db, 'tasks', a2)).completedAt).toBeNull();
    await dragTaskTo(page, 'A2', destination('Done'));
    await expectMoved(page, 'A2', 'Done');
    if (info.project.name === 'desktop') {
      const column = await page
        .getByRole('region', { name: 'Doing column', exact: true })
        .boundingBox();
      if (!column) throw new Error('Missing drag surface');
      await page.getByRole('button', { name: 'A1', exact: true }).hover();
      await page.mouse.down();
      await page.mouse.move(column.x + column.width / 2, column.y + 160, { steps: 15 });
      await page.mouse.up();
      await expect.poll(async () => (await read<Task>(c.db, 'tasks', a1)).status).toBe('doing');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await page.reload();
    if (info.project.name === 'mobile') await page.getByRole('tab', { name: /Done/ }).tap();
    await expect(
      page
        .getByRole('region', { name: 'Done column', exact: true })
        .getByRole('article', { name: 'A2', exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await list<Task>(c.db, 'tasks'))
          .filter((t) => t.status === 'todo')
          .sort(compareOrder)
          .map((t) => t.id),
      )
      .toEqual(info.project.name === 'desktop' ? [b1] : [a1, b1]);
    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(
      page.locator('.kpi').filter({ hasText: 'Latest Done this week' }).locator('strong'),
    ).toHaveText('1');
    await expect(
      page.locator('.kpi').filter({ hasText: 'Task completion ratio' }).locator('strong'),
    ).toHaveText('33%');
    await archiveEpicWithOpenWork(c.repo, a);
    await expect(
      page.locator('.kpi').filter({ hasText: 'Task completion ratio' }).locator('strong'),
    ).toHaveText('0%');
    await expect(
      page.locator('.kpi').filter({ hasText: 'Latest Done this week' }).locator('strong'),
    ).toHaveText('1');
    await expect(page.getByRole('heading', { name: 'Activity history', exact: true })).toHaveCount(
      0,
    );
  } finally {
    await c.close();
  }
});
