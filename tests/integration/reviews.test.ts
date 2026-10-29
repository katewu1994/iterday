import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onSnapshot } from 'firebase/firestore';
import { saveReview } from '@/data/reviews';
import type { Review } from '@/domain/types';
import { client, list, read, resetData } from './helpers';
let c: Awaited<ReturnType<typeof client>>;
const empty = { achievements: '', blockers: '', notes: '', nextFocus: '' };
const summary = { tasksCreated: 1, movesToDoing: 1, completionEvents: 2, reopenEvents: 1 };
beforeEach(async () => {
  await resetData();
  c = await client();
});
afterEach(async () => {
  await c?.close();
});
describe('fixed-ID review upserts', () => {
  it('returns committed text and timestamps while a live listener observes the first save', async () => {
    let unsubscribe = () => {};
    try {
      await new Promise<void>((resolve, reject) => {
        unsubscribe = onSnapshot(
          c.repo.ref('reviews', 'weekly_2020-W53'),
          { includeMetadataChanges: true },
          (snapshot) => {
            if (!snapshot.metadata.fromCache && !snapshot.exists()) resolve();
          },
          reject,
        );
      });
      const text = {
        ...empty,
        achievements: 'A small but steady week.',
        blockers: 'Too many things at once.',
        nextFocus: 'One Story at a time.',
      };
      const saved = await saveReview(c.repo, 'weekly', '2021-01-01', text, summary, null);
      expect(saved).toMatchObject({ ...text, id: 'weekly_2020-W53' });
      expect(saved.createdAt.toMillis()).toBeGreaterThan(0);
      expect(saved.updatedAt.toMillis()).toBeGreaterThanOrEqual(saved.createdAt.toMillis());
      const next = await saveReview(c.repo, 'weekly', '2020-12-31', text, summary, saved);
      expect(next.createdAt.isEqual(saved.createdAt)).toBe(true);
      expect(next).toMatchObject(text);
    } finally {
      unsubscribe();
    }
  });
  it('keeps one daily document, its createdAt, multilingual text and an explicit snapshot', async () => {
    const first = await saveReview(
      c.repo,
      'daily',
      '2026-10-21',
      { ...empty, notes: '今天前进了一步。\n明日も続ける。' },
      summary,
      null,
    );
    const next = await saveReview(
      c.repo,
      'daily',
      '2026-10-21',
      { ...empty, notes: first.notes!, nextFocus: 'Read one page' },
      { ...summary, completionEvents: 3 },
      first,
    );
    expect(await list(c.db, 'reviews')).toHaveLength(1);
    expect(next.createdAt.isEqual(first.createdAt)).toBe(true);
    expect(next.notes).toBe(first.notes);
    expect(next.summarySnapshot?.completionEvents).toBe(3);
    expect(next.nextFocus).toBe('Read one page');
    expect((await read<Review>(c.db, 'reviews', 'daily_2026-10-21')).notes).toContain('明日');
  });
  it('normalizes all dates in a week to the same ISO week-year document', async () => {
    const first = await saveReview(
      c.repo,
      'weekly',
      '2021-01-01',
      { ...empty, achievements: 'A good week' },
      summary,
      null,
    );
    const second = await saveReview(
      c.repo,
      'weekly',
      '2020-12-31',
      { ...empty, achievements: 'Updated wins' },
      summary,
      first,
    );
    expect(first.id).toBe('weekly_2020-W53');
    expect(second.id).toBe(first.id);
    expect(await list(c.db, 'reviews')).toHaveLength(1);
  });
  it('rejects stale and racing first saves without overwriting text', async () => {
    const first = await saveReview(
      c.repo,
      'daily',
      '2026-10-21',
      { ...empty, notes: 'Original' },
      summary,
      null,
    );
    await saveReview(c.repo, 'daily', '2026-10-21', { ...empty, notes: 'Newer' }, summary, first);
    await expect(
      saveReview(c.repo, 'daily', '2026-10-21', { ...empty, notes: 'Stale' }, summary, first),
    ).rejects.toThrow('changed');
    await expect(saveReview(c.repo, 'daily', '2026-10-21', empty, summary, null)).rejects.toThrow(
      'changed',
    );
    expect((await read<Review>(c.db, 'reviews', first.id)).notes).toBe('Newer');
  });
  it('saves an honest empty-activity reflection without generating logs', async () => {
    await saveReview(
      c.repo,
      'daily',
      '2026-10-21',
      { ...empty, notes: 'Worked outside the app.' },
      { tasksCreated: 0, movesToDoing: 0, completionEvents: 0, reopenEvents: 0 },
      null,
    );
    expect(await list(c.db, 'activity_logs')).toHaveLength(0);
    expect(await list(c.db, 'reviews')).toHaveLength(1);
  });
});
