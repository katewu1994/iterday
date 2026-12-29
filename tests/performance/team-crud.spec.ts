import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { serverTimestamp, writeBatch, getDocFromServer } from 'firebase/firestore';
import { client, resetData } from '../integration/helpers';
import { seedTeamTasks } from '../integration/team-fixture';
import { createTeam } from '../../src/data/access';
import { Repository } from '../../src/data/repository';
import {
  dependencyId,
  previewSchedule,
  workday,
  addCalendarDays,
  actualFinish,
} from '../../src/domain/scheduling';
import { readEpicGraph } from '../../src/data/epic-graph';
import { applySchedule } from '../../src/data/scheduling';
import type { Task } from '../../src/domain/types';
import { range } from '../integration/planning-fixture';
import type { queryMetrics } from '../../src/data/query-client';

type MetricsWindow = Window & { __ITERDAY_QUERY_METRICS__: typeof queryMetrics };
async function metrics(page: Page) {
  return page.evaluate(() => {
    const { queries, aggregates, listeners, documents, direct, transactionReads, transactions } = (
      window as unknown as MetricsWindow
    ).__ITERDAY_QUERY_METRICS__;
    return { queries, aggregates, listeners, documents, direct, transactionReads, transactions };
  });
}
async function measure(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => (window as unknown as MetricsWindow).__ITERDAY_QUERY_METRICS__.reset());
  const start = performance.now();
  await action();
  const ms = Math.round(performance.now() - start);
  // Include secondary listener activity after the visible completion. Do not
  // charge the observation window to the interaction's completion time.
  let previous = await metrics(page);
  let stable = 0;
  await expect
    .poll(
      async () => {
        const current = await metrics(page);
        stable = JSON.stringify(previous) === JSON.stringify(current) ? stable + 1 : 0;
        previous = current;
        return stable;
      },
      { intervals: [70] },
    )
    .toBeGreaterThanOrEqual(3);
  return { ms, ...previous };
}

async function seed(repo: Repository) {
  const ids: string[] = [];
  for (let e = 0; e < 8; e++) {
    const epicId = await repo.createEpic({ title: 'Project ' + e }, e * 1024, 'project-' + e);
    for (let s = 0; s < 8; s++) {
      const n = 8 * e + s;
      const story = 'story-' + String(n).padStart(2, '0');
      await repo.createStory({ title: 'Story ' + n, epicId, status: 'active' }, story);
      await seedTeamTasks(repo, story, 16, n * 16);
      if (!e) for (let k = 0; k < 16; k++) ids.push(story + '-' + (n * 16 + k));
    }
  }
  // Leave tasks 0 and 1 disconnected. Normal CRUD must not read every link
  // or task on this 128-row chart, let alone in all eight projects.
  for (let i = 2; i < 62; i += 4) {
    const batch = writeBatch(repo.db);
    const epicId = 'project-0';
    batch.update(repo.ref('epics', epicId), {
      updatedAt: serverTimestamp(),
      scheduleOperationId: 'schedule:perf-' + i,
    });
    for (let j = i; j < i + 4; j++) {
      const id = dependencyId(ids[j], ids[j + 1]);
      batch.set(repo.ref('taskDependencies', id), {
        id,
        epicId,
        predecessorId: ids[j],
        successorId: ids[j + 1],
        type: 'FS',
        createdBy: repo.uid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

test('team CRUD, switching and Gantt over 8 Epics, 64 Stories and 1,024 Tasks', async ({
  page,
}, info) => {
  if (
    process.env.ITERDAY_PERFORMANCE_ISOLATED !== '1' ||
    !process.env.FIRESTORE_EMULATOR_HOST?.endsWith(':8280')
  )
    throw new Error('Team performance tests require the isolated emulator.');
  await resetData();
  const c = await client();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const link = (name: string) => page.getByRole('link', { name, exact: true });
  const title = page.getByLabel('Title', { exact: true });
  const dialog = page.getByRole('dialog');
  try {
    const id = await createTeam(c.repo, 'Benchmark team');
    const repo = new Repository(c.db, c.repo.uid, id);
    await seed(repo);
    await page.goto('/board');
    await button('Continue as local owner').click();
    await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
    const milestones: Record<string, number> = {};
    const workspace = await measure(page, async () => {
      const start = performance.now();
      const mark = (name: string) => {
        milestones[name] = Math.round(performance.now() - start);
      };
      await button('Workspaces · Personal').click();
      const destination = dialog.getByRole('link', { name: /Benchmark team/ });
      await expect(destination).toBeVisible();
      mark('menu');
      await destination.click();
      // Measure the first ready frame. A locator assertion's increasing poll
      // intervals can otherwise mask the gap between navigation and totals.
      await page.waitForFunction(() =>
        document.querySelector('[aria-label="Workspaces · Benchmark team"]'),
      );
      mark('team');
      await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Overview');
      mark('overview');
      await page.waitForFunction(() =>
        document.querySelector('.kpi-grid')?.textContent?.includes('0 Done / 1024 visible tasks'),
      );
      mark('totals');
      await expect(button('Workspaces · Benchmark team')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
      await expect(page.getByText('0 Done / 1024 visible tasks')).toBeVisible();
    });
    await expect(page.locator('.activity-chart')).toBeVisible();
    await expect(page.getByText('0/128 tasks · 0%').first()).toBeVisible();
    const progress = await measure(page, async () => {
      await button('Show Stories · Project 0').click();
      await expect(page.locator('.story-progress').getByText('0/16 tasks')).toHaveCount(5);
    });
    const board = await measure(page, async () => {
      await link('Board').click();
      await expect(button('Task 0')).toBeVisible();
    });
    const filter = page.getByLabel('Filter by assignee');
    const mine = await measure(page, async () => {
      await filter.selectOption('mine');
      await expect(button('Task 1')).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(25);
      await expect(button('Task 0')).toHaveCount(0);
    });
    const unassigned = await measure(page, async () => {
      await filter.selectOption('unassigned');
      await expect(button('Task 0')).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(25);
      await expect(button('Task 1')).toHaveCount(0);
    });
    await filter.selectOption('all');
    await expect(button('Task 1')).toBeVisible();
    const details = await measure(page, async () => {
      await button('Task 0').click();
      await expect(title).toHaveValue('Task 0');
    });
    await title.fill('Updated name');
    const edit = await measure(page, async () => {
      await button('Save changes').click();
      await expect(dialog).toHaveCount(0);
      await expect(button('Updated name')).toBeVisible();
    });
    await button('Updated name').click();
    await dialog.getByLabel('Status', { exact: true }).selectOption('done');
    const complete = await measure(page, async () => {
      await button('Save changes').click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole('region', { name: 'Done column' }).getByText('Updated name'),
      ).toBeVisible();
    });
    const projects = await measure(page, async () => {
      await link('Projects').click();
      await expect(button('Updated name')).toBeVisible();
    });
    const first = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Story 0', exact: true }) });
    await first.getByRole('button', { name: 'Add Task', exact: true }).click();
    await title.fill('Temporary item');
    await dialog.getByLabel('Assignee', { exact: true }).selectOption(c.repo.uid);
    const create = await measure(page, async () => {
      await button('Create Task').click();
      await expect(button('Temporary item')).toBeVisible();
    });
    const deletePreview = await measure(page, async () => {
      await button('Delete Temporary item permanently').click();
      await expect(dialog.getByLabel('Type DELETE to confirm')).toBeVisible();
    });
    await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
    const remove = await measure(page, async () => {
      await button('Delete permanently').click();
      await expect(dialog).toHaveCount(0);
      await expect(button('Temporary item')).toHaveCount(0);
      await expect(button('Updated name')).toBeVisible();
    });
    const gantt = await measure(page, async () => {
      await link('Gantt · Project 0').click();
      await expect(button('Schedule Task 1')).toBeVisible();
      await expect(page.locator('.time-task')).toHaveCount(128);
    });
    await button('Schedule Task 1').click();
    await dialog.getByLabel('Planned start').fill('2027-03-01');
    await dialog.getByLabel('Duration (workdays)').fill('3');
    const schedule = await measure(page, async () => {
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText('Schedule saved.', { exact: true })).toBeVisible();
      await expect(page.locator('.plan-bar')).toHaveCount(1);
    });
    const task = await getDocFromServer(repo.ref('tasks', 'story-00-1'));
    expect(task.data()?.plannedFinishDate).toBe('2027-03-03');
    const baselinePreview = await measure(page, async () => {
      await button('Save baseline').click();
      await expect(dialog).toContainText('128 included · 127 unscheduled');
    });
    await dialog.getByLabel('Version name').fill('Agreed plan');
    const saveVersion = await measure(page, async () => {
      await dialog.getByRole('button', { name: 'Save baseline', exact: true }).click();
      await expect(dialog).toContainText('Baseline saved');
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.locator('.baseline-bar')).toHaveCount(1);
    });
    const select = page.getByLabel('Compare baseline');
    const selected = await select.inputValue();
    expect(selected).toBeTruthy();
    await select.selectOption('');
    await expect(page.locator('.baseline-bar')).toHaveCount(0);
    const repeatOverlay = await measure(page, async () => {
      await select.selectOption(selected);
      await expect(page.locator('.baseline-bar')).toHaveCount(1);
    });
    // Another client adds a two-task chain across Stories in the Epic that
    // already has 60 unrelated links. Completion must not read that chain.
    const pair = previewSchedule(await readEpicGraph(repo, 'project-0'), {
      taskId: 'story-03-63',
      plan: range(4, 5),
      predecessors: ['story-00-1'],
    });
    await applySchedule(repo, pair);
    await expect(page.locator('.plan-bar')).toHaveCount(2);
    await link('Board').click();
    await button('Task 1').click();
    await dialog.getByLabel('Status', { exact: true }).selectOption('done');
    const linkedComplete = await measure(page, async () => {
      await button('Save changes').click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole('region', { name: 'Done column' }).getByText('Task 1', { exact: true }),
      ).toBeVisible();
    });
    const completed = (await getDocFromServer(repo.ref('tasks', 'story-00-1'))).data() as Task;
    const successor = (await getDocFromServer(repo.ref('tasks', 'story-03-63'))).data() as Task;
    const expected = workday(addCalendarDays(actualFinish(completed)!, 1));
    expect(successor.plannedStartDate).toBe(expected);
    const report = {
      workspace,
      milestones,
      progress,
      board,
      mine,
      unassigned,
      details,
      edit,
      complete,
      projects,
      create,
      deletePreview,
      remove,
      gantt,
      schedule,
      baselinePreview,
      saveVersion,
      repeatOverlay,
      linkedComplete,
    };
    await mkdir('performance-results', { recursive: true });
    const suffix = info.repeatEachIndex ? '-' + (info.repeatEachIndex + 1) : '';
    await writeFile(
      'performance-results/team-crud' + suffix + '.json',
      JSON.stringify(report, null, 2),
    );
    console.log('Team CRUD ' + JSON.stringify(report));
    // Budget the fan-out, independent of machine load, animations and network.
    expect(workspace.aggregates).toBeLessThanOrEqual(34);
    expect(workspace.documents).toBeLessThanOrEqual(76);
    expect(progress.aggregates).toBe(10);
    for (const column of [board, mine, unassigned]) {
      expect(column.listeners).toBe(3);
      expect(column.documents).toBe(26);
    }
    expect(details).toMatchObject({
      direct: 0,
      transactionReads: 0,
      queries: 0,
      documents: 0,
      listeners: 0,
    });
    for (const mutation of [edit, complete, create, remove, schedule]) {
      expect(mutation.listeners).toBe(0);
      expect(mutation.documents).toBeLessThanOrEqual(4);
      expect(mutation.transactionReads).toBeLessThanOrEqual(4);
      expect(mutation.transactions).toBe(1);
    }
    expect(projects).toMatchObject({ listeners: 5, documents: 80 });
    expect(deletePreview).toMatchObject({ documents: 0, direct: 3 });
    expect(gantt.documents).toBeLessThanOrEqual(200);
    expect(linkedComplete.listeners).toBe(0);
    expect(linkedComplete.documents).toBeLessThanOrEqual(12);
    expect(linkedComplete.transactionReads).toBeLessThanOrEqual(10);
    expect(linkedComplete.transactions).toBe(expected === '2027-03-04' ? 1 : 2);
    expect(saveVersion).toMatchObject({
      queries: 0,
      aggregates: 2,
      listeners: 0,
      direct: 0,
      transactions: 1,
      transactionReads: 138,
    });
    expect(saveVersion.documents).toBe(1);
    for (const cached of [baselinePreview, repeatOverlay])
      expect(cached).toMatchObject({
        direct: 0,
        documents: 0,
        queries: 0,
        aggregates: 0,
        transactionReads: 0,
        listeners: 0,
      });
  } finally {
    await c.close();
  }
});
