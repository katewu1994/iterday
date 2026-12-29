import { test, expect, type Page } from '@playwright/test';
import { client, hierarchy, resetData } from '../integration/helpers';
import type { queryMetrics } from '../../src/data/query-client';
import { follow } from './navigation';

// Importing a route during access checks must never start its data hooks.
async function noWorkspaceReads(page: Page) {
  const reads = await page.evaluate(() => {
    const { documents, aggregates, queries, transactions } = (
      window as unknown as { __ITERDAY_QUERY_METRICS__: typeof queryMetrics }
    ).__ITERDAY_QUERY_METRICS__;
    return { documents, aggregates, queries, transactions };
  });
  expect(reads).toEqual({ documents: 0, aggregates: 0, queries: 0, transactions: 0 });
}

async function link(page: Page, name: string) {
  await follow(page, name);
}
async function workspaces(page: Page) {
  await page.getByRole('button', { name: /^Workspaces ·/ }).click();
  return page.getByRole('dialog', { name: 'Workspaces' });
}
async function create(page: Page, team: string) {
  const switcher = await workspaces(page);
  await switcher.getByRole('button', { name: 'Create team' }).click();
  const form = page.getByRole('dialog', { name: 'Create team' });
  await expect(form.getByRole('textbox')).toHaveCount(1);
  await expect(form.getByText(/nickname/i)).toHaveCount(0);
  if (team === 'Alpha') {
    await page.screenshot({
      scale: 'css',
      path: '.cache/screenshots/workspaces/' + test.info().project.name + '-create-team.png',
    });
  }
  await form.getByLabel('Team name').fill(team);
  await form.getByRole('button', { name: 'Create team' }).click();
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Workspaces · ' + team })).toBeVisible();
}
async function setUsername(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save username', exact: true }).click();
  await expect(page.getByText('Username saved.')).toBeVisible();
}
async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Use another local account' }).click();
  await page.getByLabel('Local account ID').fill('demo-partner');
  await page.getByRole('button', { name: 'Continue with local ID' }).click();
}
async function fits(page: Page) {
  const clipped = await page
    .getByRole('navigation', { name: 'Main navigation' })
    .locator('a')
    .evaluateAll((links) =>
      links.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
  expect(clipped).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
}

test('approve accounts, manage two teams, assign work, isolate reviews and remove access', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120000);
  await resetData();
  const owner = await client();
  const partnerContext = await browser.newContext({
    viewport: page.viewportSize(),
    baseURL: 'http://127.0.0.1:5174',
  });
  const guest = await partnerContext.newPage();
  const errors: string[] = [];
  const observe = (tab: Page) => tab.on('pageerror', (e) => errors.push(e.message));
  observe(page);
  observe(guest);
  async function bookmark(tab: Page, url: string) {
    const other = observe(await tab.context().newPage());
    await other.goto(url);
    return other;
  }
  try {
    const personal = await hierarchy(owner.repo);
    await signIn(guest);
    await expect(guest.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Copy account ID' })).toBeVisible();
    await noWorkspaceReads(guest);
    await page.goto('/accounts');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await page.getByLabel('Account ID', { exact: true }).fill('demo-partner');
    // The account list is still empty. Opening Accounts has not loaded
    // the existing personal hierarchy or queried legacy task counts.
    await noWorkspaceReads(page);
    await page.getByRole('button', { name: 'Invite account' }).click();
    await guest.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(guest.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(guest.getByRole('link', { name: 'Accounts' })).toHaveCount(0);
    await link(guest, 'Settings');
    await setUsername(guest, 'Morgan');
    await create(guest, 'Private team');
    await expect(guest.getByRole('heading', { name: 'Morgan · You' })).toBeVisible();
    const guestTeam = guest.url();
    await create(page, 'Alpha');
    const shared = page.url().replace(/\/members$/, '');
    await page.getByRole('button', { name: 'Add member' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Account ID').fill('demo-partner');
    await expect(dialog.getByRole('textbox')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByText('Member added.', { exact: false })).toBeVisible();
    await expect(page.getByText('Morgan', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /nickname/i })).toHaveCount(0);
    const settings = await bookmark(guest, '/settings');
    await setUsername(settings, 'Morgan 李');
    await expect(page.getByRole('heading', { name: 'Morgan 李', exact: true })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Morgan 李 · You' })).toBeVisible();
    await fits(page);
    await page.screenshot({
      scale: 'css',
      path: '.cache/screenshots/workspaces/' + info.project.name + '-members.png',
    });
    await link(page, 'Projects');
    await expect(page.getByText(personal.epic.title)).toHaveCount(0);
    await page.getByRole('button', { name: 'New Epic' }).click();
    await dialog.getByLabel('Title', { exact: true }).fill('Shared launch');
    await dialog.getByRole('button', { name: 'Create Epic' }).click();
    await page.getByRole('button', { name: 'Add Story', exact: true }).click();
    await dialog.getByLabel('Title', { exact: true }).fill('Team story');
    await dialog.getByRole('button', { name: 'Create Story' }).click();
    for (const [label, assignee] of [
      ['Assigned task', 'demo-partner'],
      ['Unclaimed task', ''],
    ]) {
      await page.getByRole('button', { name: 'Add Task', exact: true }).click();
      await dialog.getByLabel('Title', { exact: true }).fill(label);
      await expect(
        dialog.getByLabel('Assignee', { exact: true }).locator('option[value="demo-partner"]'),
      ).toHaveText('Morgan 李 (demo-partner)');
      await dialog.getByLabel('Assignee', { exact: true }).selectOption(assignee);
      await dialog.getByRole('button', { name: 'Create Task' }).click();
      await expect(dialog).toHaveCount(0);
    }
    await page.getByLabel('Filter by assignee').selectOption('unassigned');
    await expect(page.getByRole('button', { name: 'Unclaimed task', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assigned task', exact: true })).toHaveCount(0);
    const choices = await workspaces(guest);
    await expect(choices.getByRole('link', { name: /Private team/ })).toBeVisible();
    await choices.getByRole('link', { name: /Alpha/ }).click();
    await link(guest, 'Board');
    await expect(guest.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
    await guest.getByLabel('Filter by assignee').selectOption('mine');
    await expect(guest.getByRole('article', { name: 'Assigned task' })).toBeVisible();
    await expect(guest.getByRole('article', { name: 'Unclaimed task' })).toHaveCount(0);
    const badge = guest.getByRole('article', { name: 'Assigned task' }).locator('.assignee');
    await expect(badge).toHaveText('Morgan 李');
    await settings.getByRole('button', { name: 'Use default' }).click();
    await settings.getByRole('button', { name: 'Save username' }).click();
    await expect(badge).toHaveText('demo-partner');
    await setUsername(settings, 'Morgan');
    await expect(badge).toHaveText('Morgan');
    await settings.close();
    await fits(guest);
    await guest.screenshot({
      scale: 'css',
      path: '.cache/screenshots/workspaces/' + info.project.name + '-assigned.png',
    });
    await link(guest, 'Gantt');
    await expect(guest.getByRole('heading', { name: 'Gantt', exact: true })).toBeVisible();
    const toggle = guest.getByRole('button', { name: 'Filters', exact: true });
    if (await toggle.isVisible()) await toggle.click();
    await guest.getByLabel('Filter by assignee').selectOption('mine');
    await expect(guest.getByRole('button', { name: 'Schedule Assigned task' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Schedule Unclaimed task' })).toHaveCount(0);
    await expect(guest.getByRole('button', { name: 'Save baseline' })).toHaveCount(0);
    for (const [p, text] of [
      [page, 'Owner only'],
      [guest, 'Partner only'],
    ] as const) {
      await link(p, 'Daily review');
      await expect(p.getByRole('heading', { name: 'Team statistics' })).toBeVisible();
      await expect(p.getByLabel('Notes', { exact: true })).toHaveValue('');
      await p.getByLabel('Notes', { exact: true }).fill(text);
      await p.getByRole('button', { name: 'Save review' }).click();
      await expect(p.getByText('Review saved.', { exact: true })).toBeVisible();
    }
    const review = await bookmark(page, page.url());
    await expect(review.getByLabel('Notes', { exact: true })).toHaveValue('Owner only');
    await expect(guest.getByLabel('Notes', { exact: true })).toHaveValue('Partner only');
    await link(page, 'Members');
    await page
      .getByRole('button', { name: 'Transfer ownership to Morgan (demo-partner)', exact: true })
      .click();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Remove Morgan (demo-partner)', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(dialog.getByText('Assigned task', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove member', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(guest.getByRole('heading', { name: 'Team unavailable' })).toBeVisible();
    await guest.getByRole('link', { name: 'Return to Personal', exact: true }).click();
    await link(guest, 'Team history');
    await guest.getByRole('button', { name: /Alpha/ }).click();
    await guest.locator('.journal-entries > details > summary').first().click();
    await expect(guest.getByText('Partner only')).toBeVisible();
    await expect(guest.getByText('Owner only')).toHaveCount(0);
    await link(page, 'Board');
    await expect(page.getByText('Former member')).toBeVisible();
    await page.getByRole('button', { name: 'Assigned task', exact: true }).click();
    await dialog.getByLabel('Assignee', { exact: true }).selectOption('');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await page.getByLabel('Filter by assignee').selectOption('unassigned');
    await expect(page.getByRole('article')).toHaveCount(2);
    const privateTeam = await bookmark(page, guestTeam);
    await expect(privateTeam.getByRole('heading', { name: 'Team unavailable' })).toBeVisible();
    await noWorkspaceReads(privateTeam);
    const board = await bookmark(page, '/board');
    await expect(board.getByRole('article', { name: personal.task.title })).toBeVisible();
    await expect(board.getByText('Assigned task')).toHaveCount(0);
    const revoked = await bookmark(guest, shared + '/projects');
    await expect(revoked.getByRole('heading', { name: 'Team unavailable' })).toBeVisible();
    await noWorkspaceReads(revoked);
    await expect(guest.getByText('Partner only')).toBeVisible();
    await expect(review.getByLabel('Notes', { exact: true })).toHaveValue('Owner only');
    await expect(page.getByRole('article')).toHaveCount(2);
    expect(errors).toEqual([]);
  } finally {
    await partnerContext.close();
    await owner.close();
  }
});
