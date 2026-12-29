import { expect, type Locator, type Page } from '@playwright/test';

/** Follow a sidebar link, opening "More" first where phones fold it away. */
export async function follow(page: Page, name: string) {
  const nav = page.getByRole('complementary').first();
  await expect(nav).toBeVisible();
  const link = nav.getByRole('link', { name, exact: true });
  const more = nav.locator('.nav-more-toggle');
  if (!(await link.isVisible()) && (await more.isVisible())) await more.click();
  await link.click();
}

/** The named button of a Projects row, opening the row's menu first on touch screens. */
export async function rowTool(scope: Page | Locator, row: string, tool: string | RegExp) {
  const button = scope.getByRole('button', { name: tool, exact: true });
  const more = scope.getByRole('button', {
    name: new RegExp(`^(Actions for ${escape(row)}|「${escape(row)}」の操作)$`),
  });
  const ready = button.or(more).first();
  await expect(ready).toBeVisible();
  if (!(await button.isVisible())) await more.click();
  await expect(button).toBeVisible();
  return button;
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
