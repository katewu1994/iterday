import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { collection, getDocsFromServer, serverTimestamp, writeBatch } from 'firebase/firestore';
import { client, read, resetData } from '../integration/helpers';
import type { queryMetrics } from '../../src/data/query-client';
import type { Task } from '../../src/domain/types';

for (const size of [1000, 10000])
  test(`${size} Tasks: bounded reads and responsive interaction`, async ({ page }) => {
    if (
      process.env.ITERDAY_PERFORMANCE_ISOLATED !== '1' ||
      !process.env.FIRESTORE_EMULATOR_HOST?.endsWith(':8280')
    )
      throw new Error('Performance tests require the dedicated local emulator.');
    await resetData();
    const c = await client();
    try {
      const epic = await c.repo.createEpic({ title: 'Synthetic benchmark' }, 1024);
      const story = await c.repo.createStory({
        title: 'Generated workload',
        epicId: epic,
        status: 'active',
      });
      const seedStart = performance.now();
      for (let first = 0; first < size; first += 50) {
        const create = writeBatch(c.db);
        create.update(c.repo.ref('epics', epic), { updatedAt: serverTimestamp() });
        create.update(c.repo.ref('stories', story), { updatedAt: serverTimestamp() });
        for (let i = first; i < Math.min(size, first + 50); i++) {
          const id = `synthetic-${String(i).padStart(5, '0')}`;
          create.set(c.repo.ref('tasks', id), {
            id,
            title: `Synthetic Task ${i}`,
            storyId: story,
            priority: 'medium',
            status: 'todo',
            sortOrder: (i + 1) * 1024,
            completedAt: null,
            archivedAt: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
            statusTimesVersion: 1,
          });
        }
        await create.commit();
        const moves = writeBatch(c.db);
        for (let i = first; i < Math.min(size, first + 50); i++)
          if (i % 3) {
            const status = i % 3 === 1 ? 'doing' : 'done';
            moves.update(c.repo.ref('tasks', `synthetic-${String(i).padStart(5, '0')}`), {
              status,
              completedAt: status === 'done' ? serverTimestamp() : null,
              [`statusChangedAt.${status}`]: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        await moves.commit();
      }
      const seedMs = performance.now() - seedStart;
      const baselineStart = performance.now();
      const baseline = await getDocsFromServer(collection(c.db, 'users', c.repo.uid, 'tasks'));
      const fullCollectionReadMs = performance.now() - baselineStart;
      const opened = performance.now();
      await page.goto('/board');
      await page.getByRole('button', { name: 'Continue as local owner' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.task-card').length === 75);
      const boardReadyMs = performance.now() - opened;
      await expect(page.locator('.task-card')).toHaveCount(75);
      const activity = () =>
        page.evaluate(() => {
          const {
            documents,
            queries,
            aggregates,
            listeners,
            direct,
            transactionReads,
            transactions,
          } = (window as unknown as { __ITERDAY_QUERY_METRICS__: typeof queryMetrics })
            .__ITERDAY_QUERY_METRICS__;
          return {
            documents,
            queries,
            aggregates,
            listeners,
            direct,
            transactionReads,
            transactions,
          };
        });
      const delivered = await activity();
      expect(delivered.documents).toBeLessThanOrEqual(80);

      // Keep Settings open in another tab. Exclude its startup from the switch
      // measurement and check that the live board needs no new data.
      const settings = await page.context().newPage();
      await settings.goto('/settings');
      const picker = settings.getByRole('combobox', { name: 'Language' });
      await expect(picker).toHaveValue('en');
      const japaneseStart = performance.now();
      await picker.selectOption('ja');
      await expect(page.getByRole('heading', { level: 1, name: 'ボード' })).toBeVisible();
      const japaneseSwitchMs = performance.now() - japaneseStart;
      await expect(page.locator('.task-card')).toHaveCount(75);
      await expect(
        page.getByRole('button', { name: 'Synthetic Task 0', exact: true }),
      ).toBeVisible();
      expect(await activity()).toEqual(delivered);
      await settings.getByRole('combobox', { name: '表示言語' }).selectOption('en');
      await expect(page.getByRole('heading', { level: 1, name: 'Board' })).toBeVisible();
      await settings.close();
      expect(await activity()).toEqual(delivered);
      const editStart = performance.now();
      await page.getByRole('button', { name: 'Synthetic Task 0', exact: true }).click();
      await page.getByLabel('Title', { exact: true }).fill('Edited benchmark task');
      await page.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const editSaveMs = performance.now() - editStart;
      const source = page.getByRole('article', { name: 'Edited benchmark task', exact: true });
      const target = page.getByRole('region', { name: 'Doing column', exact: true });
      const from = await source.boundingBox(),
        to = await target.boundingBox();
      if (!from || !to) throw new Error('Missing drag surfaces');
      const dragStart = performance.now();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + 30, { steps: 15 });
      await page.mouse.up();
      await expect(page.getByText('Moved to Doing.', { exact: true })).toBeVisible();
      const dragSaveMs = performance.now() - dragStart;
      expect((await read<Task>(c.db, 'tasks', 'synthetic-00000')).status).toBe('doing');
      await page.getByRole('link', { name: 'Overview', exact: true }).click();
      await expect(
        page.getByTitle(`${Math.floor(size / 3)} Done / ${size} visible tasks`),
      ).toBeVisible();
      const report = {
        size,
        seedMs,
        baselineDocuments: baseline.size,
        fullCollectionReadMs,
        boardReadyMs,
        japaneseSwitchMs,
        boardDocumentsDelivered: delivered.documents,
        boardAggregates: delivered.aggregates,
        editSaveMs,
        dragSaveMs,
        note: 'Synthetic same-day workload, real Owner SDK and canonical rules. Local emulator timings are not production latency or billed reads.',
      };
      await mkdir('performance-results', { recursive: true });
      await writeFile(`performance-results/${size}.json`, JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));
    } finally {
      await c.close();
    }
  });
