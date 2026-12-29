import { expect, it } from 'vitest';
import { migrateTaskStatusTimes } from '@/data/status-times-migration';
import { client, resetData } from './helpers';
import { originalPersonal, personalSnapshot } from './personal-fixture';

it('opens the original personal paths without backfilling new features or rewriting reviews', async () => {
  await resetData();
  const owner = await client();
  try {
    const { repo } = owner;
    await originalPersonal(repo);
    const before = await personalSnapshot(repo);
    expect(before.map((items) => items.length)).toEqual([1, 1, 4, 2, 0, 0, 0]);
    await migrateTaskStatusTimes(repo);
    expect(await personalSnapshot(repo)).toEqual(before);
  } finally {
    await owner.close();
  }
});
