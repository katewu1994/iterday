import { test, expect, type Page } from '@playwright/test';
import { client, resetData } from '../integration/helpers';
import { originalPersonal, personalSnapshot } from '../integration/personal-fixture';
import { createTeam } from '../../src/data/access';
import { Repository } from '../../src/data/repository';
import { saveReview } from '../../src/data/reviews';
import { range, march } from '../integration/planning-fixture';

test('preserves every original field across old bookmarks and two teams with identical IDs', async ({
  page,
}) => {
  test.setTimeout(80000);
  await resetData();
  const owner = await client();
  const { repo, db } = owner;
  const errors: string[] = [];
  const observe = (tab: Page) => tab.on('pageerror', (error) => errors.push(error.message));
  observe(page);
  async function bookmark(path: string) {
    const tab = observe(await page.context().newPage());
    await tab.goto(path);
    return tab;
  }
  try {
    await originalPersonal(repo);
    const before = await personalSnapshot(repo);
    expect(before.map((rows) => rows.length)).toEqual([1, 1, 4, 2, 0, 0, 0]);
    await page.goto('/board');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    const original = page.getByRole('article', { name: 'original', exact: true });
    await expect(original).toBeVisible();
    await expect(page.getByRole('article', { name: 'archived' })).toHaveCount(0);
    await expect(page.getByLabel('Filter by assignee')).toHaveCount(0);
    for (const team of ['Tokyo', 'Osaka']) {
      const id = await createTeam(repo, team);
      const shared = new Repository(db, repo.uid, id);
      const epicId = await shared.createEpic({ title: team + ' launch' }, 512, 'same-epic');
      const storyId = await shared.createStory(
        { title: team + ' delivery', epicId, status: 'active' },
        'same-story',
      );
      await shared.createTask(
        {
          title: team + ' release',
          storyId,
          priority: 'high',
          plan: range(1, 5),
          assigneeUid: repo.uid,
        },
        1024,
        'original',
      );
      for (const type of ['daily', 'weekly'] as const)
        await saveReview(
          shared,
          type,
          march(8),
          { achievements: team, blockers: '', notes: team + ' notes', nextFocus: '' },
          { tasksCreated: 1, todo: 1, doing: 0, done: 0 },
          null,
        );
      await page.getByRole('button', { name: /^Workspaces ·/ }).click();
      await page
        .getByRole('dialog', { name: 'Workspaces' })
        .getByRole('link', { name: new RegExp(team) })
        .click();
      await expect(page.getByRole('button', { name: 'Workspaces · ' + team })).toBeVisible();
      await page.getByRole('link', { name: 'Gantt', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Schedule ' + team + ' release', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.plan-bar')).toHaveCount(1);
      await page.getByRole('link', { name: 'Daily review', exact: true }).click();
      await page.getByLabel('Review date').fill(march(8));
      await expect(page.getByLabel('Notes', { exact: true })).toHaveValue(team + ' notes');
      await expect(page.getByLabel('Wins', { exact: true })).toHaveCount(0);
      expect(await personalSnapshot(repo)).toEqual(before);
    }
    await page.getByRole('button', { name: 'Workspaces · Osaka' }).click();
    await page
      .getByRole('dialog', { name: 'Workspaces' })
      .getByRole('link', { name: /Personal/ })
      .click();
    await expect(page.getByRole('button', { name: 'Workspaces · Personal' })).toBeVisible();
    await page.getByRole('link', { name: 'Gantt', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Schedule original', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.plan-bar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '3 unscheduled', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Baselines', exact: true }).click();
    await expect(page.getByText('No baseline yet', { exact: true })).toBeVisible();
    // Open each old bookmark independently. Keep all listeners alive and
    // recheck the earlier tabs after the new one restores the same identity.
    const daily = await bookmark('/reviews/daily');
    await daily.getByLabel('Review date').fill(march(8));
    const notes = daily.getByLabel('Notes', { exact: true });
    await expect(notes).toHaveValue('Private');
    const weekly = await bookmark('/reviews/weekly');
    await weekly.getByLabel('Week containing').fill(march(8));
    const wins = weekly.getByLabel('Wins', { exact: true });
    await expect(wins).toHaveValue('Personal');
    const board = await bookmark('/board');
    await expect(board.getByRole('article', { name: 'original', exact: true })).toBeVisible();
    await expect(board.getByLabel('Filter by assignee')).toHaveCount(0);
    await expect(notes).toHaveValue('Private');
    await expect(wins).toHaveValue('Personal');
    await expect(page.getByText('No baseline yet', { exact: true })).toBeVisible();
    expect(await personalSnapshot(repo)).toEqual(before);
    expect(errors).toEqual([]);
  } finally {
    await owner.close();
  }
});
