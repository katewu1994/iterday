import { test, expect, type Page } from '@playwright/test';
import { getDocFromServer } from 'firebase/firestore';
import { client, resetData } from '../integration/helpers';
import { seedTeamTasks } from '../integration/team-fixture';
import { project, march } from '../integration/planning-fixture';
import { accessRef, changeAccount, createTeam, changeTeam, teamRef } from '../../src/data/access';
import { Repository } from '../../src/data/repository';
import type { Team, AccountAccess } from '../../src/domain/workspaces';
import type { Story, Task } from '../../src/domain/types';

async function setup() {
  await resetData();
  const [lead, partner] = await Promise.all([client(), client('demo-collaborator')]);
  const uid = partner.repo.uid;
  const access = async () =>
    (await getDocFromServer(accessRef(lead.db, uid))).data() as AccountAccess;
  await changeAccount(lead.repo, uid, null, 'invite');
  await changeAccount(partner.repo, uid, await access(), 'accept');
  const id = await createTeam(lead.repo, 'Launch team');
  const repo = new Repository(lead.db, lead.repo.uid, id);
  const team = async () => (await getDocFromServer(teamRef(lead.db, id))).data() as Team;
  await changeTeam(repo, await team(), { type: 'add', uid });
  return {
    uid,
    lead,
    partner,
    repo,
    access,
    team,
    close: () => Promise.all([lead.close(), partner.close()]),
  };
}
async function login(page: Page, path: string, uid?: string) {
  await page.goto(path);
  if (!uid) {
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    return;
  }
  await page.getByRole('button', { name: 'Use another local account' }).click();
  await page.getByLabel('Local account ID').fill(uid);
  await page.getByRole('button', { name: 'Continue with local ID' }).click();
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const wins = (page: Page) => page.getByLabel('Wins', { exact: true });
const notes = (page: Page) => page.getByLabel('Notes', { exact: true });

test('keeps drafts on cancelled navigation and conceals prior work across tabs, identities and suspension', async ({
  page,
  context,
}) => {
  test.setTimeout(80000);
  const { uid, lead, access, close } = await setup();
  const other = await context.newPage();
  try {
    await login(page, '/board');
    await page.getByRole('link', { name: 'Daily review', exact: true }).click();
    const draft = 'Only the original user sees this';
    await notes(page).fill(draft);
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    const dismissals: string[] = [];
    page.on('dialog', async (dialog) => {
      dismissals.push(dialog.message());
      await dialog.dismiss();
    });
    await page.goBack();
    await expect.poll(() => dismissals.length).toBe(1);
    await expect(notes(page)).toHaveValue(draft);
    await button(page, 'Workspaces · Personal').click();
    await page.getByRole('link', { name: /Launch team/ }).click();
    await expect.poll(() => dismissals.length).toBe(2);
    await expect(notes(page)).toHaveValue(draft);
    await other.goto('/dashboard');
    await button(other, 'Sign out').click();
    await expect(page.getByRole('heading', { name: 'Welcome to Iterday' })).toBeVisible({
      timeout: 12000,
    });
    await expect(notes(page)).toHaveCount(0);
    await login(page, '/reviews/daily', uid);
    await expect(notes(page)).toHaveValue('');
    await notes(page).fill('My own private draft');
    await changeAccount(lead.repo, uid, await access(), 'suspend');
    await expect(page.getByRole('heading', { name: 'Account suspended' })).toBeVisible();
    await expect(notes(page)).toHaveCount(0);
    await changeAccount(lead.repo, uid, await access(), 'resume');
    await expect(notes(page)).toHaveValue('');
    expect(dismissals).toHaveLength(2);
    await button(page, 'Workspaces · Personal').click();
    await button(page, 'Switch account').click();
    await expect(page.getByRole('heading', { name: 'Welcome to Iterday' })).toBeVisible();
    await button(page, 'Continue as local owner').click();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  } finally {
    await other.close();
    await close();
  }
});

test('a manager and a member resolve a concurrent plan edit, deliver work and independently review the same baseline', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(100000);
  const { repo, uid, close, team } = await setup();
  const context = await browser.newContext({
    baseURL,
    viewport: page.viewportSize(),
    timezoneId: 'America/Los_Angeles',
  });
  const member = await context.newPage();
  const errors: string[] = [];
  for (const p of [page, member]) p.on('pageerror', (e) => errors.push(e.message));
  try {
    const { read } = await project(repo);
    const task = await read<Task>('tasks', 'design');
    await repo.editTask(task, { ...task, assigneeUid: uid });
    const url = repo.base + '/gantt/launch';
    await login(page, url);
    await login(member, url + '?task=design&edit=1', uid);
    const dialog = member.getByRole('dialog', { name: 'Task schedule' });
    await expect(dialog).toBeVisible();
    await expect(button(member, 'Save baseline')).toHaveCount(0);
    const finish = dialog.getByLabel('Planned finish');
    await finish.fill(march(5));

    await button(page, 'Save baseline').click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Version name').fill('Approved');
    await modal.getByRole('button', { name: 'Save baseline', exact: true }).click();
    await expect(modal.getByRole('heading', { name: 'Baseline saved' })).toBeVisible();
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    await button(page, 'Schedule Design').click();
    await modal.getByLabel('Planned finish').fill(march(4));
    await button(page, 'Save').click();
    await expect(modal).toHaveCount(0);
    await expect(
      member.getByRole('button', { name: /^Plan for Design/, includeHidden: true }),
    ).toHaveAttribute('aria-label', /2027-03-04/);
    await button(member, 'Save').click();
    await expect(dialog.getByRole('alert')).toContainText('another window');
    await expect(finish).toHaveValue(march(5));
    await button(member, 'Review latest').click();
    await expect(dialog).toContainText('Latest saved plan');
    await expect(finish).toHaveValue(march(5));
    await button(member, 'Save').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Plan for Accept/ })).toHaveAttribute(
      'aria-label',
      /2027-03-10/,
    );
    await expect(page.locator('.baseline-bar')).toHaveCount(3);
    await page.screenshot({
      scale: 'css',
      path: '.cache/screenshots/workspaces/' + info.project.name + '-shared-plan.png',
    });
    await button(page, 'Undo').click();
    await expect(page.getByRole('alert')).toContainText('another window');
    expect((await read<Task>('tasks', 'design')).plannedFinishDate).toBe(march(5));
    await button(member, 'Task details Design').click();
    await member.getByRole('dialog').getByLabel('Status', { exact: true }).selectOption('done');
    await button(member, 'Save changes').click();
    await expect(member.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.time-task[data-status="done"]')).toHaveCount(1);
    for (const [p, text] of [
      [page, 'Lead text'],
      [member, 'Member text'],
    ] as const) {
      await p.getByRole('link', { name: 'Weekly review', exact: true }).click();
      await p.getByLabel('Baseline Epic').selectOption('launch');
      await expect(p.getByRole('heading', { name: 'Weekly progress · Approved' })).toBeVisible();
      await expect(p.locator('.progress-grid dd').nth(1)).toHaveText('1');
      await expect(wins(p)).toHaveValue('');
      await wins(p).fill(text);
      await button(p, 'Save review').click();
      await expect(p.getByText('Review saved.', { exact: true })).toBeVisible();
    }
    await expect(wins(page)).toHaveValue('Lead text');
    await changeTeam(repo, await team(), { type: 'archive', archived: true });
    await expect(wins(member)).toHaveAttribute('readonly', '');
    await member.getByRole('link', { name: 'Gantt', exact: true }).click();
    await expect(button(member, 'Schedule Design')).toBeVisible();
    await expect(button(member, 'Reschedule')).toHaveCount(0);
    await expect(button(member, 'New Task')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await close();
  }
});

test('paginates assignee filters and builds a complete Epic on a narrow screen with long names', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await resetData();
  const user = await client();
  try {
    const name = '多言語のプロジェクト'.repeat(7);
    const team = await createTeam(user.repo, name);
    const repo = new Repository(user.db, user.repo.uid, team);
    const epicId = await repo.createEpic({ title: name }, 1);
    const storyId = await repo.createStory({ title: name, epicId, status: 'active' });
    await seedTeamTasks(repo, storyId, 110);
    if (info.project.use.isMobile) await page.setViewportSize({ width: 320, height: 740 });
    await login(page, repo.base + '/board');
    await expect(button(page, 'Workspaces · ' + name)).toBeVisible();
    const fits = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        page.viewportSize()!.width,
      );
      if (info.project.use.isMobile) {
        const tooSmall = await page
          .locator('select.filter-select:visible')
          .evaluateAll((controls) =>
            controls
              .filter((control) => control.getBoundingClientRect().height < 44)
              .map((control) => control.getAttribute('aria-label')),
          );
        expect(tooSmall).toEqual([]);
      }
    };
    const filter = page.getByLabel('Filter by assignee');
    await filter.selectOption('mine');
    await expect(page.getByRole('article')).toHaveCount(25);
    await expect(page.getByRole('article', { name: 'Task 1', exact: true })).toBeVisible();
    await fits();
    await button(page, 'Load more').click();
    await expect(page.getByRole('article')).toHaveCount(50);
    await button(page, 'Load more').click();
    await expect(page.getByRole('article')).toHaveCount(55);
    await expect(page.getByRole('article', { name: 'Task 109', exact: true })).toBeVisible();
    await filter.selectOption('unassigned');
    await expect(page.getByRole('article')).toHaveCount(25);
    await expect(page.getByRole('article', { name: 'Task 0', exact: true })).toBeVisible();
    await button(page, 'Clear filters').click();
    await expect(filter).toHaveValue('all');
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    await filter.selectOption('unassigned');
    await expect(button(page, 'Task 48')).toBeVisible();
    await button(page, 'Load more').click();
    await expect(button(page, 'Task 98')).toBeVisible();
    await fits();
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Gantt · ' + name, exact: true })
      .click();
    await expect(page.locator('.time-task')).toHaveCount(110);
    await fits();
    const toggle = button(page, 'Filters');
    if (await toggle.isVisible()) await toggle.click();
    await filter.selectOption('mine');
    await expect(page.locator('.time-task')).toHaveCount(55);
    await fits();
    await expect(page.locator('.time-epic')).toContainText('0/110 done · 110 unscheduled');
    await expect(page.locator('.time-story').last()).toContainText('0/110 done · 110 unscheduled');
    await button(page, 'Schedule Task 109').focus();
    await expect(button(page, 'Schedule Task 109')).toBeInViewport();
    await page.keyboard.press('Enter');
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('Task 109');
    await fits();
    await button(page, 'Cancel').click();
    await button(page, 'Save baseline').click();
    await expect(modal).toContainText('110 included · 110 unscheduled');
    await button(page, 'Cancel').click();
    await fits();
  } finally {
    await user.close();
  }
});

test('excludes hidden ancestors on later workspace-wide pages, assignee filters and upcoming tasks', async ({
  page,
}) => {
  test.setTimeout(90000);
  await resetData();
  const owner = await client();
  try {
    const team = await createTeam(owner.repo, 'Wide board');
    const repo = new Repository(owner.db, owner.repo.uid, team);
    const epicId = await repo.createEpic({ title: 'Current project' }, 1);
    // More active parents than a single Story "in" filter permits.
    for (let i = 0; i < 31; i++) {
      await repo.createStory(
        { title: 'Phase ' + i, epicId, status: 'active' },
        'phase-' + String(i).padStart(2, '0'),
      );
    }
    await seedTeamTasks(repo, 'phase-00', 30);
    const storyId = await repo.createStory({ title: 'Paused work', epicId, status: 'active' });
    await repo.createTask(
      {
        title: 'Hidden assignment',
        priority: 'high',
        storyId,
        assigneeUid: repo.uid,
        dueDate: '2024-01-01',
      },
      25 * 1024 - 1,
    );
    const hiddenStory = (await getDocFromServer(repo.ref('stories', storyId))).data() as Story;
    await repo.setStoryStatus(hiddenStory, 'archived');
    await repo.createTask(
      {
        title: 'Visible follow up',
        priority: 'low',
        storyId: 'phase-00',
        assigneeUid: null,
        dueDate: '2024-01-02',
      },
      31 * 1024,
    );
    await login(page, repo.base + '/board');
    await expect(page.getByRole('article')).toHaveCount(25);
    await button(page, 'Load more').click();
    await expect(page.getByRole('article')).toHaveCount(31);
    await expect(button(page, 'Visible follow up')).toBeVisible();
    await expect(page.getByText('Hidden assignment')).toHaveCount(0);
    await page.getByLabel('Filter by assignee').selectOption('mine');
    await expect(page.getByRole('article')).toHaveCount(15);
    await expect(button(page, 'Task 29')).toBeVisible();
    await expect(page.getByText('Hidden assignment')).toHaveCount(0);
    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(page.getByText('0 Done / 31 visible tasks')).toBeVisible();
    await expect(page.getByText('Visible follow up', { exact: true })).toBeVisible();
    await expect(page.getByText('Hidden assignment')).toHaveCount(0);
  } finally {
    await owner.close();
  }
});

test('keeps a full-chart baseline preview stable across a concurrent edit until refreshed', async ({
  page,
}) => {
  await resetData();
  const owner = await client();
  try {
    const { epicId } = await project(owner.repo);
    await login(page, '/gantt/' + epicId);
    await button(page, 'Save baseline').click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('3 included · 0 unscheduled');
    await modal.getByLabel('Version name').fill('Commitment');
    await owner.repo.createTask(
      { title: 'New before commit', priority: 'high', storyId: 'delivery' },
      42,
    );
    await expect(page.locator('.time-task')).toHaveCount(4);
    await expect(modal).toContainText('3 included · 0 unscheduled');
    const submit = modal.getByRole('button', { name: 'Save baseline', exact: true });
    await submit.click();
    await expect(modal.getByRole('alert')).toContainText('another window');
    await button(page, 'Refresh preview').click();
    await expect(modal).toContainText('4 included · 1 unscheduled');
    await expect(modal.getByLabel('Version name')).toHaveValue('Commitment');
    await submit.click();
    await expect(modal.getByRole('heading', { name: 'Baseline saved' })).toBeVisible();
    await expect(modal).toContainText('4 tasks saved');
  } finally {
    await owner.close();
  }
});
