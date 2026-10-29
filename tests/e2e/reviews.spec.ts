import { test, expect } from '@playwright/test';
import { resetData } from '../integration/helpers';
test('daily and ISO weekly reflections persist and historical periods load honestly', async ({
  page,
}) => {
  await resetData();
  await page.goto('/reviews/daily');
  await page.getByRole('button', { name: 'Continue as local owner' }).click();
  await page.getByLabel('Review date').fill('2021-01-01');
  await expect(
    page.getByRole('heading', { name: 'No activity recorded', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Achievements', { exact: true }).fill('完成了小小的一步。');
  await page.getByLabel('Notes', { exact: true }).fill('毎日、少しずつ。');
  await page.getByLabel('Tomorrow’s Focus', { exact: true }).fill('Read one page');
  await page.getByRole('button', { name: 'Save review', exact: true }).click();
  await expect(page.getByText('Review saved.', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel('Review date').fill('2021-01-01');
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('毎日、少しずつ。');
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Next period', exact: true }).click();
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('毎日、少しずつ。');
  await page.getByRole('link', { name: 'Weekly review', exact: true }).click();
  await page.getByLabel('Week containing', { exact: true }).fill('2021-01-01');
  await expect(page.getByText('2020-W53', { exact: true })).toBeAttached();
  await expect(page.getByText('N/A', { exact: true })).toBeVisible();
  await page.getByLabel('Wins', { exact: true }).fill('A small but steady week.');
  await page.getByLabel('What Didn’t Work', { exact: true }).fill('Too many things at once.');
  await page.getByLabel('Next Week’s Focus', { exact: true }).fill('One Story at a time.');
  await page.getByRole('button', { name: 'Save review', exact: true }).click();
  await expect(page.getByText('Review saved.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Wins', { exact: true })).toHaveValue('A small but steady week.');
  await expect(
    page.getByText('A newer saved version is available. Your text has been kept.'),
  ).toHaveCount(0);
  await page.getByLabel('Week containing', { exact: true }).fill('2020-12-31');
  await expect(page.getByLabel('Wins', { exact: true })).toHaveValue('A small but steady week.');
  await page.reload();
  await page.getByLabel('Week containing', { exact: true }).fill('2021-01-01');
  await expect(page.getByLabel('Next Week’s Focus', { exact: true })).toHaveValue(
    'One Story at a time.',
  );
});
