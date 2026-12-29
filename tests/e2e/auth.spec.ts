import { test, expect } from '@playwright/test';
import { DEMO_TEST_UID, EMULATORS, isLoopbackHost } from '../../src/lib/config';
import { changeTeam, createTeam, teamRef } from '../../src/data/access';
import { Repository } from '../../src/data/repository';
import type { Team } from '../../src/domain/workspaces';
import { getDocFromServer } from 'firebase/firestore';
import { client, resetData } from '../integration/helpers';
import { passwordFixture } from '../integration/password-fixture';

test('the pre-provisioned login keeps its name, creates and joins teams without site administration', async ({
  page,
  context,
}, info) => {
  await resetData();
  const { account, password } = await passwordFixture();
  const external: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (isLoopbackHost(url.hostname)) await route.continue();
    else {
      external.push(url.hostname);
      await route.abort();
    }
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const accountField = page.getByLabel('Test account', { exact: true });
  const passwordField = page.getByLabel('Password', { exact: true });
  const capture = async (step: string) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: '.cache/screenshots/' + info.project.name + '-password-' + step + '.png',
      scale: 'css',
      fullPage: true,
    });
  };
  if (info.project.use.isMobile) await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/settings?lang=en');
  await button('Sign in with a password').click();
  await expect(accountField).toHaveAttribute('autocomplete', 'username');
  await expect(passwordField).toHaveAttribute('autocomplete', 'current-password');
  await expect(passwordField).toHaveAttribute('type', 'password');
  await button('Show password').click();
  await expect(passwordField).toHaveAttribute('type', 'text');
  await expect(button('Show password')).toHaveAttribute('aria-pressed', 'true');
  await button('Show password').click();
  await button('Back to sign-in options').click();
  await expect(passwordField).toHaveCount(0);
  await capture('choices');
  await button('Sign in with a password').click();
  await capture('login');
  await expect(page.getByRole('button', { name: /create|register|sign up/i })).toHaveCount(0);
  await expect(page.locator('input[autocomplete="new-password"]')).toHaveCount(0);
  await accountField.focus();
  await expect(accountField).toHaveAttribute('aria-invalid', 'false');
  await accountField.blur();
  await expect(accountField).toHaveAccessibleDescription(/Enter your test account/);
  await accountField.fill('wrong');
  await passwordField.fill(password);
  await button('Sign in').click();
  await expect(page.getByRole('alert')).toContainText('Incorrect test account or password');
  await accountField.fill(account);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await passwordField.clear();
  await button('Sign in').click();
  await expect(passwordField).toHaveAttribute('aria-invalid', 'true');
  await expect(passwordField).toBeFocused();
  const picker = page.getByRole('combobox', { name: 'Language' });
  await picker.selectOption('ja');
  await expect(page.getByRole('heading', { name: 'テスト用ログイン' })).toBeVisible();
  await expect(page.getByText('テストアカウントを作成')).toHaveCount(0);
  await capture('login-ja');
  await page.getByRole('combobox', { name: '表示言語' }).selectOption('en');
  await passwordField.fill(password);
  await passwordField.press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  // Phones fold these links into the More menu.
  const link = (name: string) => page.getByRole('link', { name, includeHidden: true });
  await expect(link('Accounts')).toHaveCount(0);
  await expect(link('Team history')).toHaveCount(1);
  await expect(page.locator('.profile-account')).toHaveText('Test account' + account);
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue(account);
  await page.getByLabel('Username', { exact: true }).fill('テスト 李');
  await button('Save username').click();
  await expect(page.getByText('Username saved.')).toBeVisible();
  await page.getByRole('button', { name: /^Workspaces ·/ }).click();
  const switcher = page.getByRole('dialog', { name: 'Workspaces' });
  await expect(switcher.getByRole('link', { name: 'Settings' })).toContainText(account);
  await expect(switcher).not.toContainText('@login.iterday.test');
  await expect(switcher.getByRole('button', { name: 'Copy account ID' })).toBeVisible();
  const uid = await switcher.locator('.account-id code').innerText();
  expect(uid).toBe(DEMO_TEST_UID);
  await switcher.getByRole('button', { name: 'Create team' }).click();
  const form = page.getByRole('dialog', { name: 'Create team' });
  await form.getByLabel('Team name').fill('Test project');
  await form.getByRole('button', { name: 'Create team' }).click();
  await expect(page.getByRole('heading', { name: 'テスト 李 · You' })).toBeVisible();
  const owner = await client();
  try {
    await button('Add member').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Account ID').fill(owner.repo.uid);
    await dialog.getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByText('Member added.', { exact: false })).toBeVisible();
    const id = await createTeam(owner.repo, 'Shared workspace');
    const team = (await getDocFromServer(teamRef(owner.db, id))).data() as Team;
    await changeTeam(new Repository(owner.db, owner.repo.uid, id), team, { type: 'add', uid });
    await page.getByRole('button', { name: 'Workspaces · Test project' }).click();
    await switcher.getByRole('link', { name: /Shared workspace/ }).click();
    await expect(page.getByRole('button', { name: 'Workspaces · Shared workspace' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  } finally {
    await owner.close();
  }
  await button('Sign out').click();
  await button('Sign in with a password').click();
  await accountField.fill(account);
  await passwordField.fill(crypto.randomUUID());
  await expect(accountField).toHaveValue(account);
  await button('Sign in').click();
  await expect(page.getByRole('alert')).toContainText('Incorrect test account or password');
  await passwordField.fill(password);
  await button('Sign in').click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'Settings', exact: true }),
  ).toHaveAccessibleDescription('テスト 李');
  await page.goto('/journals');
  await expect(page.getByRole('heading', { name: 'Team history' })).toBeVisible();
  await page.goto('/accounts');
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(external).toEqual([]);
});
test('protected route → local Google identity → reload → sign out', async ({ page }) => {
  await page.goto('/board');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('button', { name: 'Continue as local owner' }).click();
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to Iterday' })).toBeVisible();
});
test('localhost keeps both Firebase services local and reports disconnected emulators without cloud fallback', async ({
  page,
  context,
}) => {
  const externalRequests: string[] = [];
  await context.route('**/*', async (route) => {
    if (!isLoopbackHost(new URL(route.request().url()).hostname)) {
      externalRequests.push(route.request().url());
      await route.abort();
    } else await route.continue();
  });
  await page.goto('/login');
  const signIn = page.getByRole('button', { name: 'Continue as local owner', exact: true });
  await expect(signIn).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google', exact: true })).toHaveCount(
    0,
  );
  const emulatorRequest = (url: URL) =>
    url.hostname === '127.0.0.1' && Object.values(EMULATORS).includes(Number(url.port));
  await context.route(emulatorRequest, (route) => route.abort());
  await signIn.click();
  await expect(page.getByRole('alert')).toContainText('Local emulators are unavailable');
  await expect(signIn).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with a password' }).click();
  await page.getByLabel('Test account', { exact: true }).fill('interday');
  await page.getByLabel('Password', { exact: true }).fill(crypto.randomUUID());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Local emulators are unavailable');
  await page.getByRole('button', { name: 'Back to sign-in options' }).click();
  expect(externalRequests).toEqual([]);
  await context.unroute(emulatorRequest);
  await signIn.click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('Local emulator', { exact: true })).toHaveCount(1);
  expect(externalRequests).toEqual([]);
});
