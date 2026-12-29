import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { client, resetData } from '../integration/helpers';
import { project } from '../integration/planning-fixture';
import type { queryMetrics } from '../../src/data/query-client';
import type { Task } from '../../src/domain/types';
import { follow, rowTool } from './navigation';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function open(page: Page, name: string) {
  await follow(page, name);
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}
const chooseLanguage = async (page: Page, language: 'ja' | 'en') => {
  const picker = page.getByRole('combobox', { name: language === 'ja' ? 'Language' : '表示言語' });
  await picker.selectOption(language);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
};

// Exercise a real preference change without navigating away from an open draft,
// the filtered board or the current Gantt scroll position.
async function switchTo(page: Page, language: 'ja' | 'en') {
  const settings = await page.context().newPage();
  try {
    await settings.goto('/settings');
    await chooseLanguage(settings, language);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
  } finally {
    await settings.close();
  }
}

async function metrics(page: Page) {
  return page.evaluate(() => {
    const { queries, aggregates, listeners, direct, documents, transactionReads, transactions } = (
      window as unknown as { __ITERDAY_QUERY_METRICS__: typeof queryMetrics }
    ).__ITERDAY_QUERY_METRICS__;
    return { queries, aggregates, listeners, direct, documents, transactionReads, transactions };
  });
}

async function capture(page: Page, info: TestInfo, name: string) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  await page.screenshot({
    path: `.cache/screenshots/japanese/${info.project.name}-${name}.png`,
    fullPage: true,
    scale: 'css',
  });
}

test('a Japanese deep link keeps the destination, personal data, filters and pending review intact', async ({
  page,
}, info) => {
  await resetData();
  const c = await client();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const { read } = await project(c.repo);
    const original = await read<Task>('tasks', 'design');
    await page.goto('/projects?lang=ja&epic=launch#top');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.getByRole('heading', { name: 'Iterday へようこそ' })).toBeVisible();
    await capture(page, info, 'login');
    await button(page, 'ローカルオーナーとして続行').click();
    await expect(page).toHaveURL(/\/projects\?epic=launch#top$/);
    await expect(page).toHaveTitle('プロジェクト · Iterday');
    await expect(button(page, 'Build')).toBeVisible();
    await expect(page.getByLabel('エピックで絞り込む')).toHaveValue('launch');
    await capture(page, info, 'projects');
    await open(page, 'ボード');
    const filter = page.getByLabel('ストーリーで絞り込む');
    await filter.selectOption('delivery');
    await expect(page.getByRole('article', { name: 'Build' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Design' })).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(2);
    await capture(page, info, 'board');
    const boardReads = await metrics(page);
    await switchTo(page, 'en');
    await expect(page.getByLabel('Filter by Story')).toHaveValue('delivery');
    await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible();
    await switchTo(page, 'ja');
    await expect(filter).toHaveValue('delivery');
    expect(await metrics(page)).toEqual(boardReads);
    await open(page, '日次レビュー');
    await page.getByLabel('レビューの日付').fill('2027-01-01');
    const text = 'Done — {name} 進捗の共有 / 保留原文';
    await page.getByLabel('メモ', { exact: true }).fill(text);
    await expect(page.getByText('未保存の変更あり')).toBeVisible();
    await expect(page.getByText('この期間にはタスクの記録がありません')).toBeVisible();
    await capture(page, info, 'review');
    const reviewReads = await metrics(page);
    await switchTo(page, 'en');
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue(text);
    await expect(page.getByLabel('Review date')).toHaveValue('2027-01-01');
    await switchTo(page, 'ja');
    await expect(page.getByLabel('メモ', { exact: true })).toHaveValue(text);
    expect(await metrics(page)).toEqual(reviewReads);
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toBe('未保存のレビューを破棄して期間を変更しますか？');
      await dialog.dismiss();
    });
    await button(page, '前の期間').click();
    await expect(page.getByLabel('メモ', { exact: true })).toHaveValue(text);
    await button(page, 'レビューを保存').click();
    await expect(page.getByText('レビューを保存しました。')).toBeVisible();
    // A second live tab restores the preference and the saved review. A language
    // change there must update this tab without navigating or losing its state.
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await other.getByLabel('レビューの日付').fill('2027-01-01');
      await expect(other.getByLabel('メモ', { exact: true })).toHaveValue(text);
      await other.getByRole('link', { name: '設定', exact: true }).click();
      await chooseLanguage(other, 'en');
      await expect(page.getByLabel('Notes', { exact: true })).toHaveValue(text);
      await chooseLanguage(other, 'ja');
      await expect(page.getByLabel('メモ', { exact: true })).toHaveValue(text);
    } finally {
      await other.close();
    }
    await open(page, '週次レビュー');
    await page.getByLabel('週に含まれる日付').fill('2027-01-01');
    await expect(page.getByText('2026年第53週')).toBeAttached();
    await expect(page.getByText(/2026年12月28日～2027年1月3日/)).toBeVisible();
    await expect(page.getByLabel('来週の重点', { exact: true })).toBeVisible();
    await open(page, '概要');
    await expect(page.getByRole('heading', { name: 'プロジェクトの進捗' })).toBeVisible();
    await expect(page.locator('.progress-track')).toBeVisible();
    await capture(page, info, 'overview');
    if (info.project.use.isMobile) {
      await page.setViewportSize({ width: 320, height: 740 });
      await capture(page, info, 'narrow');
      await expect(page.locator('.language-picker')).toHaveCount(0);
      for (const selector of ['.space-picker', '.profile-link', '.profile button']) {
        const box = await page.locator(selector).boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    }
    expect(await read<Task>('tasks', 'design')).toEqual(original);
    expect(errors).toEqual([]);
  } finally {
    await c.close();
  }
});

test.describe('Japanese browser', () => {
  test.use({ locale: 'ja-JP' });
  test('uses Japanese at first login, switches outside of auth and honors a saved English choice', async ({
    page,
  }) => {
    await resetData();
    await page.goto('/login');
    await button(page, '別のローカルアカウントを使用').click();
    await page.getByLabel('ローカルアカウント ID').fill('demo-language');
    await button(page, 'ローカル ID で続行').click();
    await expect(page.getByRole('heading', { name: '承認待ち' })).toBeVisible();
    await chooseLanguage(page, 'en');
    await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();
    await page.reload();
    await button(page, 'Sign out').click();
    await expect(page.getByRole('heading', { name: 'Welcome to Iterday' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto('/login?lang=ja');
    await expect(button(page, 'ローカルオーナーとして続行')).toBeVisible();
  });

  test('keeps schedule dates and scroll position while switching and saves a Japanese baseline', async ({
    page,
  }, info) => {
    await resetData();
    const c = await client();
    try {
      const { read } = await project(c.repo);
      const before = await read<Task>('tasks', 'build');
      await page.goto('/gantt/launch');
      await button(page, 'ローカルオーナーとして続行').click();
      const timeline = page.locator('.timeline-scroll');
      await expect(page.locator('.timeline-links .link-hit')).toHaveCount(2);
      await expect(page.locator('.time-epic')).toContainText('3件中0件完了');
      await expect(page.locator('.time-months')).toContainText('2027年3月');
      await expect(button(page, '「Design」から「Build」への依存関係')).toBeAttached();
      const position = await timeline.evaluate((el) => {
        el.scrollLeft += 110;
        return el.scrollLeft;
      });
      await switchTo(page, 'en');
      await expect(page.locator('.time-months')).toContainText('Mar 2027');
      await switchTo(page, 'ja');
      expect(await timeline.evaluate((el) => el.scrollLeft)).toBe(position);
      await button(page, '最初のタスク').click();
      await capture(page, info, 'gantt');
      await button(page, '「Design」のスケジュール').click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('先行タスク', { exact: true }).selectOption('qa');
      await expect(dialog.getByRole('alert')).toContainText('依存関係が循環しています');
      await expect(button(page, '保存')).toBeDisabled();
      await capture(page, info, 'schedule');
      await page.keyboard.press('Escape');
      await button(page, '基準計画を保存').click();
      await dialog.getByLabel('バージョン名').fill('Done');
      await dialog.getByLabel('保存理由').fill('確認用');
      await dialog.getByRole('button', { name: '基準計画を保存', exact: true }).click();
      await expect(dialog.getByText('タスク3件を保存しました。')).toBeVisible();
      await dialog.getByRole('link', { name: '比較' }).click();
      await expect(page.getByRole('heading', { name: 'タスクごとの差異' })).toBeVisible();
      await expect(
        page.getByRole('combobox', { name: '基準計画', exact: true }).locator('option:checked'),
      ).toContainText('Done');
      await expect(page.getByText('確認用')).toBeVisible();
      await capture(page, info, 'baseline');
      await switchTo(page, 'en');
      await expect(page.getByRole('heading', { name: 'Task variance' })).toBeVisible();
      expect(await read<Task>('tasks', 'build')).toEqual(before);
    } finally {
      await c.close();
    }
  });
});

test('Japanese projects can be restored and team roles, assignees and titles use independent values', async ({
  page,
}, info) => {
  await resetData();
  await page.goto('/projects?lang=ja');
  await button(page, 'ローカルオーナーとして続行').click();
  const dialog = page.getByRole('dialog');
  const action = (name: string) => dialog.getByRole('button', { name, exact: true }).click();
  async function createEpic(title: string) {
    await button(page, '新規エピック').click();
    await dialog.getByLabel('タイトル', { exact: true }).fill(title);
    await action('エピックを作成');
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await createEpic('Done');
  await (await rowTool(page, 'Done', '「Done」をアーカイブ')).click();
  await expect(dialog.getByRole('heading')).toHaveText('エピックをアーカイブしますか？');
  await action('アーカイブ');
  await page.getByLabel('アーカイブ済みを表示').check();
  await (await rowTool(page, 'Done', '「Done」を復元')).click();
  await action('復元');
  await rowTool(page, 'Done', '「Done」をアーカイブ');

  await open(page, 'アカウント管理');
  await page.getByLabel('アカウント ID', { exact: true }).fill('bad/id');
  await button(page, '招待する').click();
  await expect(page.getByRole('alert')).toContainText('有効なアカウント ID');
  await page.getByLabel('アカウント ID', { exact: true }).fill('');
  await page.getByRole('link', { name: '設定', exact: true }).click();
  await page.getByLabel('ユーザー名', { exact: true }).fill('Unassigned');
  await button(page, 'ユーザー名を保存').click();
  await expect(page.getByText('ユーザー名を保存しました。')).toBeVisible();
  await button(page, 'ワークスペース ・ 個人スペース').click();
  await action('チームを作成');
  await expect(dialog.getByRole('textbox')).toHaveCount(1);
  await expect(dialog.getByText(/ニックネーム/)).toHaveCount(0);
  await capture(page, info, 'create-team');
  await dialog.getByLabel('チーム名', { exact: true }).fill('Overview');
  await action('チームを作成');
  await expect(page.getByRole('heading', { name: 'メンバー', exact: true })).toBeVisible();
  await expect(page.getByText('オーナー', { exact: true })).toBeVisible();
  await capture(page, info, 'team');
  await open(page, 'プロジェクト');
  await expect(page.getByRole('heading', { name: 'Done', exact: true })).toHaveCount(0);
  await createEpic('リリース');
  await button(page, 'ストーリーを追加').click();
  await dialog.getByLabel('タイトル', { exact: true }).fill('Backlog');
  await dialog.getByLabel('ステータス', { exact: true }).selectOption('active');
  await action('ストーリーを作成');
  await button(page, 'タスクを追加').click();
  await action('タスクを作成');
  await expect(dialog.getByText('タイトルを入力してください。')).toBeVisible();
  await dialog.getByLabel('タイトル', { exact: true }).fill('Build {name} 日本語');
  const person = dialog.getByLabel('担当者', { exact: true });
  await expect(person.locator('option:checked')).toHaveText('未割り当て');
  await person.selectOption('demo-owner');
  await dialog.getByLabel('優先度', { exact: true }).selectOption('high');
  await action('タスクを作成');
  await expect(button(page, 'Build {name} 日本語')).toBeVisible();
  await (await rowTool(page, 'リリース', '「リリース」をアーカイブ')).click();
  await action('アーカイブ');
  await expect(dialog.getByRole('alert')).toContainText('未完了のタスク1件とストーリー1件');
  await action('キャンセル');
  await open(page, 'ボード');
  await page.getByLabel('担当者で絞り込む').selectOption('mine');
  const card = page.getByRole('article', { name: 'Build {name} 日本語', exact: true });
  await expect(card.getByText('Unassigned', { exact: true })).toBeVisible();
  await expect(card.getByRole('img', { name: '優先度 高' })).toBeVisible();
  await capture(page, info, 'assigned');
  await card.focus();
  await page.keyboard.press('Space', { delay: 100 });
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: '「Build {name} 日本語 · 未着手」を選択しました。' }),
  ).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByLabel('担当者で絞り込む').selectOption('unassigned');
  await expect(card).toHaveCount(0);
  await open(page, '日次レビュー');
  await expect(page.getByRole('heading', { name: 'チームの統計' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '自分だけの振り返り' })).toBeVisible();
  await switchTo(page, 'en');
  await expect(button(page, 'Workspaces · Overview')).toBeVisible();
  await open(page, 'Board');
  await expect(card.getByText('Unassigned', { exact: true })).toBeVisible();
  await button(page, 'Workspaces · Overview').click();
  await dialog.getByRole('link', { name: /Personal/ }).click();
  await open(page, 'Projects');
  await rowTool(page, 'Done', 'Archive Done');
  await expect(page.getByRole('heading', { name: 'リリース', exact: true })).toHaveCount(0);
});

const japaneseChunk = /\/(?:src\/i18n\/japanese\.ts|assets\/japanese-[^/]+\.js)(?:\?.*)?$/;

test('a slow Japanese startup allows English login without losing the original link', async ({
  page,
}) => {
  await resetData();
  const c = await client();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await project(c.repo);
    await page.route(japaneseChunk, async (route) => {
      const response = await route.fetch();
      await pending;
      return route.fulfill({ response });
    });
    await page.goto('/projects?lang=ja&epic=launch#top', { waitUntil: 'commit' });
    await expect(page.getByRole('status')).toContainText('日本語を読み込んでいます');
    await button(page, 'Continue in English').click();
    await button(page, 'Continue as local owner').click();
    await expect(page).toHaveURL(/\/projects\?epic=launch#top$/);
    const filter = page.getByLabel('Filter by Epic');
    await expect(filter).toHaveValue('launch');
    const loaded = page.waitForResponse(japaneseChunk);
    release();
    expect((await loaded).ok()).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(filter).toHaveValue('launch');
    await switchTo(page, 'ja');
    await expect(page.getByLabel('エピックで絞り込む')).toHaveValue('launch');
  } finally {
    release();
    await c.close();
  }
});

test('English defers the Japanese catalog and a download failure preserves a usable form', async ({
  page,
}) => {
  await resetData();
  let attempts = 0;
  await page.route(japaneseChunk, (route) => {
    attempts++;
    return route.abort();
  });
  await page.goto('/settings?lang=en');
  await button(page, 'Continue as local owner').click();
  const name = page.getByLabel('Username', { exact: true });
  await name.fill('Draft / 入力中');
  expect(attempts).toBe(0);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ja');
  await expect(page.getByRole('alert')).toContainText('日本語を読み込めませんでした');
  expect(attempts).toBeGreaterThan(0);
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
  await expect(name).toHaveValue('Draft / 入力中');
  await button(page, 'Save username').click();
  await expect(page.getByText('Username saved.', { exact: true })).toBeVisible();
  await page.goto('/dashboard?lang=ja');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('日本語を読み込めませんでした');
  await page.unrouteAll();
  await page.reload();
  await expect(page.getByRole('heading', { name: '概要', exact: true })).toBeVisible();
});
