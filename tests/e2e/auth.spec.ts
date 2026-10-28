import { test, expect } from '@playwright/test';
import { EMULATORS, isLoopbackHost } from '../../src/lib/config';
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
  expect(externalRequests).toEqual([]);
  await context.unroute(emulatorRequest);
  await signIn.click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('Local emulator', { exact: true })).toHaveCount(1);
  expect(externalRequests).toEqual([]);
});
