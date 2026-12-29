import { test, expect, type Page } from '@playwright/test';
import { client, resetData } from '../integration/helpers';
import { project, march } from '../integration/planning-fixture';
import type { Task } from '../../src/domain/types';

const saveVersion = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Save baseline', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/3 included · 0 unscheduled/)).toBeVisible();
  await dialog.getByLabel('Version name').fill(name);
  await dialog.getByLabel('Reason').fill('Approved dates for launch');
  await dialog.getByRole('button', { name: 'Save baseline', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Baseline saved' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
};
const fits = async (page: Page) => {
  const clipped = await page
    .getByRole('navigation', { name: 'Main navigation' })
    .locator('a')
    .evaluateAll((links) =>
      links.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
  expect(clipped).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
};

test('schedule dependencies, propagate delays, cancel or undo changes and compare two frozen plans', async ({
  page,
  browserName,
}, info) => {
  test.setTimeout(100000);
  await resetData();
  const c = await client();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const photo = async (label: string) => {
    await fits(page);
    await page.screenshot({
      scale: 'css',
      path: '.cache/screenshots/workspaces/' + info.project.name + '-' + label + '.png',
      fullPage: true,
    });
  };
  try {
    const { read } = await project(c.repo, false);
    await page.goto('/gantt/launch');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    const dialog = page.getByRole('dialog', { name: 'Task schedule' });
    const open = async (name: string) => {
      const button = page.getByRole('button', { name: 'Schedule ' + name, exact: true });
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
    };
    for (const [task, pred] of [
      ['Build', 'design'],
      ['Accept', 'build'],
    ]) {
      await open(task);
      await dialog.getByLabel('Predecessors', { exact: true }).selectOption(pred);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    await expect(page.locator('.timeline-links .link-hit')).toHaveCount(2);
    const inspect = page.getByRole('button', {
      name: 'Dependency from Design to Build',
      exact: true,
    });
    await inspect.focus();
    await page.keyboard.press('Enter');
    const edge = page.getByRole('dialog', { name: 'Finish-to-start dependency' });
    await expect(edge).toContainText('Design');
    await edge.getByRole('button', { name: 'Locate successor' }).click();
    await expect(page.locator('.time-task[data-focused=true]')).toContainText('Build');
    await page.getByRole('button', { name: /^Delivery .*done/ }).click();
    await expect(page.locator('.time-epic')).toContainText('0/3 done');
    await page.getByText('1 hidden dependency').click();
    await page.getByRole('button', { name: 'Design → Build' }).click();
    await edge.getByRole('button', { name: 'Locate successor' }).click();
    await expect(page.getByRole('button', { name: 'Restore view' })).toBeVisible();
    await page.getByRole('button', { name: 'Restore view' }).click();
    await page.getByRole('button', { name: 'Expand all', exact: true }).click();
    await page.getByRole('button', { name: 'First task', exact: true }).click();
    await inspect.focus();
    await page.keyboard.press('Space');
    await edge.getByRole('button', { name: 'Remove link' }).click();
    await expect(page.locator('.timeline-links .link-hit')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.timeline-links .link-hit')).toHaveCount(2);
    await open('Design');
    await dialog.getByLabel('Predecessors', { exact: true }).selectOption('qa');
    await expect(dialog.getByRole('alert')).toContainText('Circular dependency');
    await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await saveVersion(page, 'V1');
    await expect(page.locator('.baseline-bar')).toHaveCount(3);
    await photo('gantt');
    if (info.project.use.isMobile && browserName === 'chromium') {
      const session = await page.context().newCDPSession(page);
      const handle = page.getByRole('button', { name: 'Adjust finish Design' });
      await handle.scrollIntoViewIfNeeded();
      const touchDrag = async (cancel: boolean) => {
        const box = await handle.boundingBox();
        if (!box) throw new Error('Missing touch handle');
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y }],
        });
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + 76, y }],
        });
        await expect(page.locator('.drag-preview')).toContainText('3 affected');
        await session.send('Input.dispatchTouchEvent', {
          type: cancel ? 'touchCancel' : 'touchEnd',
          touchPoints: [],
        });
        await expect(page.locator('.drag-preview')).toHaveCount(0);
      };
      await touchDrag(true);
      expect((await read<Task>('tasks', 'design')).plannedFinishDate).toBe(march(3));
      await touchDrag(false);
      await expect
        .poll(async () => (await read<Task>('tasks', 'qa')).plannedStartDate)
        .toBe(march(10));
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(page.getByText('Schedule restored.')).toBeVisible();
      expect((await read<Task>('tasks', 'qa')).plannedStartDate).toBe(march(8));
      await session.detach();
    } else {
      await expect(page.locator('.plan-bar').first()).toBeInViewport();
      const drag = async (cancel: boolean) => {
        const edge = page.getByRole('button', { name: 'Adjust finish Design' });
        const box = await edge.boundingBox();
        if (!box) throw new Error('Missing date handle');
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 76, y, { steps: 8 });
        await expect(page.locator('.drag-preview')).toContainText('3 affected');
        if (cancel) await page.keyboard.press('Escape');
        await page.mouse.up();
        await expect(page.locator('.drag-preview')).toHaveCount(0);
      };
      await drag(true);
      expect((await read<Task>('tasks', 'design')).plannedFinishDate).toBe(march(3));
      await drag(false);
      await expect
        .poll(async () => (await read<Task>('tasks', 'qa')).plannedStartDate)
        .toBe(march(10));
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(page.getByText('Schedule restored.')).toBeVisible();
      expect((await read<Task>('tasks', 'qa')).plannedStartDate).toBe(march(8));
    }
    await page.getByRole('button', { name: 'Task details Design' }).click();
    await page.getByRole('button', { name: 'Edit schedule & dependencies' }).click();
    await dialog.getByLabel('Planned finish').fill(march(5));
    await expect(dialog).toContainText('3 plan changes');
    await expect(dialog).toContainText('1 calendar day past the deadline');
    await photo('preview');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '1 at risk' })).toBeVisible();
    expect((await read<Task>('tasks', 'build')).plannedStartDate).toBe(march(8));
    expect((await read<Task>('tasks', 'qa')).plannedStartDate).toBe(march(10));
    expect((await read<Task>('tasks', 'qa')).dueDate).toBe(march(9));
    await page.getByRole('button', { name: 'Weeks', exact: true }).click();
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await photo('gantt-dark');
    await page.getByRole('button', { name: 'Task table' }).click();
    await expect(page.getByRole('region', { name: 'Gantt task table' })).toContainText(march(10));
    await photo('task-table');
    await page.emulateMedia({ colorScheme: 'light' });
    await saveVersion(page, 'V2');
    await page.getByRole('link', { name: 'Compare', exact: true }).click();
    const base = page.getByRole('combobox', { name: 'Baseline', exact: true });
    await base.selectOption({ index: 1 });
    await expect(page.getByRole('region', { name: 'Task variance' })).toContainText('+2d');
    await photo('baseline-current');
    await page
      .getByRole('combobox', { name: 'Compare with', exact: true })
      .selectOption({ index: 2 });
    await expect(page.getByRole('columnheader', { name: 'Actual', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Task variance' })).toContainText('+2d');
    await photo('versions');
    await page.getByRole('link', { name: 'Weekly review', exact: true }).click();
    await page.getByLabel('Week containing').fill(march(2));
    await page.getByLabel('Baseline Epic').selectOption('launch');
    await expect(page.getByRole('heading', { name: 'Weekly progress · V1' })).toBeVisible();
    await expect(page.locator('.progress-grid dd')).toHaveText(['2', '0', '-2']);
    await fits(page);
    expect(errors).toEqual([]);
  } finally {
    await c.close();
  }
});

test('plans an unscheduled task from duration, supports a fixed date and keeps the deadline independent', async ({
  page,
}) => {
  await resetData();
  const session = await client();
  try {
    const { graph } = await project(session.repo);
    await page.goto('/gantt/launch');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await page.getByRole('button', { name: 'New Task', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title', { exact: true }).fill('Hand over');
    await dialog.getByLabel('Story', { exact: true }).selectOption('delivery');
    await dialog.getByLabel(/Due date/).fill(march(10));
    await dialog.getByText('Add a schedule (optional)').click();
    const duration = dialog.getByLabel('Duration (workdays)');
    await duration.fill('0');
    await expect(duration).toHaveAttribute('aria-invalid', 'true');
    await expect(duration).toHaveAccessibleDescription(/Duration must be/);
    await duration.fill('2');
    await dialog.getByRole('button', { name: 'Create Task', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const item = async () => (await graph()).tasks.find((t) => t.title === 'Hand over')!;
    expect(await item()).toMatchObject({
      durationWorkdays: 2,
      plannedFinishDate: null,
      dueDate: march(10),
    });
    await page.getByRole('button', { name: '1 unscheduled', exact: true }).click();
    const open = page.getByRole('button', { name: 'Schedule Hand over' });
    await open.click();
    await dialog.getByLabel('Predecessors', { exact: true }).selectOption('qa');
    await expect(dialog).toContainText('2027-03-09 – 2027-03-10');
    await dialog.getByLabel('Start no earlier than').fill(march(11));
    await expect(dialog).toContainText('2027-03-11 – 2027-03-12');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await item()).toMatchObject({
      plannedStartDate: march(11),
      plannedFinishDate: march(12),
      dueDate: march(10),
    });
    await open.click();
    await dialog.getByLabel('Schedule mode').selectOption('manual');
    await dialog.getByLabel('Planned start').fill(march(6));
    await dialog.getByLabel('Planned finish').fill(march(7));
    await expect(dialog).toContainText('Predecessor requires a start on or after 2027-03-09');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await item()).toMatchObject({
      scheduleMode: 'manual',
      durationWorkdays: null,
      startNoEarlierThan: null,
      plannedStartDate: march(6),
      plannedFinishDate: march(7),
      dueDate: march(10),
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByText('Schedule restored.')).toBeVisible();
    expect(await item()).toMatchObject({
      scheduleMode: 'auto',
      plannedStartDate: march(11),
      plannedFinishDate: march(12),
      durationWorkdays: 2,
    });
  } finally {
    await session.close();
  }
});
