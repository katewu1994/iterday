import { test, expect } from '@playwright/test';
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
