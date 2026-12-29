import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { client, read, resetData } from '../integration/helpers';
import { moveTask } from '../../src/data/task-mutations';
import { todayKey, shiftDate } from '../../src/domain/dates';
import type { Task } from '../../src/domain/types';
import { follow } from './navigation';
test('all pages fit the viewport in light and dark appearance without runtime errors', async ({
  page,
}, info) => {
  await resetData();
  const c = await client();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const epic = await c.repo.createEpic(
      {
        title: 'Build a thoughtful daily practice',
        description: 'Make room for learning, one manageable step at a time.',
        tagColor: 'lavender',
      },
      1024,
    );
    const story = await c.repo.createStory({
      title: 'Read, reflect, and put it into practice',
      epicId: epic,
      status: 'active',
    });
    const titles = [
      'Read a chapter and take one useful note',
      'Write a short reflection · 毎日少しずつ',
      'Try the idea in a small project',
    ];
    for (const [i, title] of titles.entries()) {
      const id = await c.repo.createTask(
        {
          title,
          storyId: story,
          priority: i === 0 ? 'high' : 'medium',
          dueDate: shiftDate(todayKey(), i - 1),
        },
        (i + 1) * 1024,
      );
      if (i)
        await moveTask(c.repo, await read<Task>(c.db, 'tasks', id), i === 1 ? 'doing' : 'done', []);
    }
    await mkdir('.cache/screenshots', { recursive: true });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Continue as local owner' })).toBeVisible();
    await page.screenshot({
      path: `.cache/screenshots/${info.project.name}-login.png`,
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
    // Exercise the actual in-app navigation and keep the authenticated session
    // open. The auth and bookmark tests also cover full document loads.
    for (const [route, label] of [
      ['dashboard', 'Overview'],
      ['board', 'Board'],
      ['projects', 'Projects'],
      ['reviews/daily', 'Daily review'],
      ['reviews/weekly', 'Weekly review'],
    ]) {
      if (route !== 'dashboard') await follow(page, label);
      await expect(page.getByRole('heading', { level: 1, name: label, exact: true })).toBeVisible();
      if (route.startsWith('reviews'))
        await expect(page.getByRole('button', { name: 'Save review', exact: true })).toBeEnabled();
      else if (route === 'dashboard')
        await expect(
          page.locator('.kpi').filter({ hasText: 'Latest Done this week' }).locator('strong'),
        ).toHaveText('1');
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBe(true);
      await page.screenshot({
        path: `.cache/screenshots/${info.project.name}-${route.replace('/', '-')}.png`,
        fullPage: true,
      });
    }
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await follow(page, 'Board');
    await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({
      path: `.cache/screenshots/${info.project.name}-board-dark.png`,
      fullPage: true,
    });
    await page.getByRole('button', { name: 'New Task', exact: true }).click();
    await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await c.close();
  }
});

test('the phone menu stays closed after returning to the page it was opened on', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'Only phones fold navigation into a menu');
  await page.goto('/board');
  await page.getByRole('button', { name: 'Continue as local owner' }).click();
  await follow(page, 'Daily review');
  await expect(page.getByRole('heading', { name: 'Daily review', level: 1 })).toBeVisible();
  await follow(page, 'Board');
  await expect(page.getByRole('heading', { name: 'Board', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});
