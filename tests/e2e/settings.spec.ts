import { test, expect, type Page } from '@playwright/test';
import { getDocFromServer } from 'firebase/firestore';
import { client, resetData } from '../integration/helpers';
import { profileRef, saveUsername } from '../../src/data/profile';
import { accessRef, changeAccount, createTeam } from '../../src/data/access';
import type { AccountAccess } from '../../src/domain/workspaces';
import type { queryMetrics } from '../../src/data/query-client';

const input = (page: Page) => page.getByRole('textbox', { name: 'Username', exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save username', exact: true });
const link = (page: Page) => page.getByRole('link', { name: 'Settings', exact: true });

test('Settings uses the email prefix, saves an app-wide name and resets it', async ({
  page,
}, info) => {
  await resetData();
  const c = await client();
  try {
    const ref = profileRef(c.db, c.repo.uid);
    await page.goto('/my-space?lang=en');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page).toHaveTitle('Settings · Iterday');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.locator('aside select[name="language"]')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('combobox', { name: 'Language' })).toHaveValue(
      'en',
    );
    await expect(page.getByText('demo-owner@iterday.test')).toBeVisible();
    await expect(input(page)).toHaveValue('demo-owner');
    await expect(save(page)).toBeDisabled();
    await expect(link(page)).toHaveAttribute('aria-current', 'page');
    await expect(link(page)).toHaveAccessibleDescription('demo-owner');
    if (!info.project.use.isMobile) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await expect(link(page)).toBeInViewport({ ratio: 1 });
      expect(
        await link(page)
          .locator('bdi')
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
    }
    expect((await getDocFromServer(ref)).exists()).toBe(false);
    const work = await page.evaluate(() => {
      const { queries, aggregates, transactions } = (
        window as unknown as { __ITERDAY_QUERY_METRICS__: typeof queryMetrics }
      ).__ITERDAY_QUERY_METRICS__;
      return { queries, aggregates, transactions };
    });
    expect(work).toEqual({ queries: 0, aggregates: 0, transactions: 0 });
    await page.screenshot({
      path: `.cache/screenshots/${info.project.name}-settings.png`,
      animations: 'disabled',
      scale: 'css',
    });
    await input(page).fill('　 ');
    await expect(input(page)).toHaveAttribute('aria-invalid', 'false');
    await input(page).blur();
    await expect(input(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(input(page)).toHaveAccessibleDescription(/Enter a visible, single-line username/);
    await expect(page.getByRole('alert')).toContainText('username');
    await input(page).fill('A'.repeat(81));
    await expect(page.getByRole('alert')).toContainText('80 characters');
    await input(page).fill('  小林 Kai  ');
    await expect(input(page)).toHaveAttribute('aria-invalid', 'false');
    await expect(input(page)).not.toHaveAccessibleDescription(/80 characters/);
    await input(page).press('Enter');
    await expect(page.getByText('Username saved.')).toBeVisible();
    await expect(link(page)).toContainText('小林 Kai');
    await expect(input(page)).toHaveValue('小林 Kai');
    await page.getByRole('button', { name: /^Workspaces ·/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Workspaces' });
    const accountLink = dialog.getByRole('link', { name: 'Settings', exact: true });
    await expect(accountLink).toContainText('小林 Kai');
    await expect(accountLink).toHaveAttribute('href', '/settings');
    await accountLink.click();
    expect((await getDocFromServer(ref)).data()?.username).toBe('小林 Kai');
    await page.reload();
    await expect(input(page)).toHaveValue('小林 Kai');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('ja');
    await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();
    await expect(page).toHaveTitle('設定 · Iterday');
    const language = page.getByRole('combobox', { name: '表示言語' });
    await expect(language).toHaveValue('ja');
    await expect(page.getByRole('button', { name: 'ユーザー名を保存' })).toBeDisabled();
    if (info.project.use.isMobile) {
      await page.setViewportSize({ width: 320, height: 720 });
      await page.reload();
      await expect(page.getByLabel('ユーザー名', { exact: true })).toHaveValue('小林 Kai');
      const bounds = await page.getByRole('link', { name: '設定', exact: true }).boundingBox();
      expect(Math.min(bounds!.width, bounds!.height)).toBeGreaterThanOrEqual(44);
    } else {
      await expect(page.getByRole('link', { name: '設定', exact: true })).toBeInViewport({
        ratio: 1,
      });
      expect(
        await page
          .locator('.profile-link > span')
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
    }
    const picker = await language.boundingBox();
    expect(picker!.height).toBeGreaterThanOrEqual(info.project.use.isMobile ? 44 : 40);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.getByRole('navigation')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: `.cache/screenshots/${info.project.name}-settings-ja.png`,
      animations: 'disabled',
      fullPage: true,
      scale: 'css',
    });
    await page.getByRole('button', { name: '初期値に戻す' }).click();
    await expect(page.getByLabel('ユーザー名', { exact: true })).toHaveValue('demo-owner');
    await page.getByRole('button', { name: 'ユーザー名を保存' }).click();
    await expect(page.getByText('ユーザー名を保存しました。')).toBeVisible();
    expect((await getDocFromServer(ref)).data()?.username).toBeNull();
    await page.reload();
    await expect(page.getByLabel('ユーザー名', { exact: true })).toHaveValue('demo-owner');
  } finally {
    await c.close();
  }
});

test('language changes immediately in Settings without submitting the username draft', async ({
  page,
}) => {
  await resetData();
  const c = await client();
  try {
    await page.goto('/dashboard?lang=en');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await expect(link(page)).toHaveAttribute('href', '/settings');
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveCount(0);
    await link(page).click();
    await expect(page).toHaveURL(/\/settings$/);
    await input(page).fill('Draft name');
    const language = page.getByRole('combobox', { name: 'Language' });
    await language.focus();
    await language.selectOption('ja');
    await expect(page.getByRole('combobox', { name: '表示言語' })).toBeFocused();
    await expect(page.getByLabel('ユーザー名', { exact: true })).toHaveValue('Draft name');
    await expect(page.getByRole('button', { name: 'ユーザー名を保存' })).toBeEnabled();
    expect((await getDocFromServer(profileRef(c.db, c.repo.uid))).exists()).toBe(false);
    await page.getByRole('combobox', { name: '表示言語' }).selectOption('en');
    await expect(input(page)).toHaveValue('Draft name');
    await page.getByRole('button', { name: 'Use default' }).click();
    await expect(save(page)).toBeDisabled();
    await page.goto('/my-space?flag=one#profile');
    await expect(page).toHaveURL(/\/settings\?flag=one#profile$/);
    await expect(input(page)).toHaveValue('demo-owner');
  } finally {
    await c.close();
  }
});

test('keeps the username across workspaces and clears it when switching accounts', async ({
  page,
}) => {
  await resetData();
  const [owner, guest] = await Promise.all([client(), client('demo-guest')]);
  try {
    await createTeam(owner.repo, 'Alpha', 'alpha');
    await saveUsername(owner.repo, null, 'Studio lead');
    await changeAccount(owner.repo, guest.repo.uid, null, 'invite');
    const invitation = await getDocFromServer(accessRef(guest.db, guest.repo.uid));
    await changeAccount(guest.repo, guest.repo.uid, invitation.data() as AccountAccess, 'accept');
    await page.goto('/t/alpha/members');
    await page.getByRole('button', { name: 'Continue as local owner' }).click();
    await expect(link(page)).toHaveAccessibleDescription('Studio lead');
    await expect(page.getByRole('heading', { name: 'Studio lead · You' })).toBeVisible();
    await expect(page.getByRole('button', { name: /nickname/i })).toHaveCount(0);
    await link(page).click();
    await expect(input(page)).toHaveValue('Studio lead');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Use another local account' }).click();
    await page.getByLabel('Local account ID').fill(guest.repo.uid);
    await page.getByRole('button', { name: 'Continue with local ID' }).click();
    await expect(link(page)).toHaveAccessibleDescription('demo-guest');
    await link(page).click();
    await expect(input(page)).toHaveValue('demo-guest');
    await expect(page.getByText('Studio lead')).toHaveCount(0);
  } finally {
    await Promise.all([owner.close(), guest.close()]);
  }
});

test('keeps the draft on navigation, a competing edit and an offline save', async ({
  page,
  context,
}) => {
  await resetData();
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Continue as local owner' }).click();
  await link(page).click();
  await input(page).fill('Draft');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(input(page)).toHaveValue('Draft');
  const other = await context.newPage();
  try {
    await other.goto('/settings');
    await input(other).fill('Second window');
    await save(other).click();
    await expect(other.getByText('Username saved.')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('another window');
    await expect(input(page)).toHaveValue('Draft');
    await page.getByRole('button', { name: 'Load saved name' }).click();
    await expect(input(page)).toHaveValue('Second window');
    await context.setOffline(true);
    await expect(page.getByText(/Offline. You’re viewing/)).toBeVisible();
    await input(page).fill('After reconnect');
    await save(page).click();
    await expect(page.getByRole('alert')).toContainText('offline');
    await expect(input(page)).toHaveValue('After reconnect');
    await context.setOffline(false);
    await save(page).click();
    await expect(page.getByText('Username saved.')).toBeVisible();
    await expect(input(other)).toHaveValue('After reconnect');
  } finally {
    await context.setOffline(false);
    await other.close();
  }
});
