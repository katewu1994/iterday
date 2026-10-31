import { expect, it, vi } from 'vitest';
import { pendingIndexes, waitForIndexes } from '../../scripts/wait-firestore-indexes.mjs';
const index = {
  collectionGroup: 'tasks',
  queryScope: 'COLLECTION',
  fields: [
    { fieldPath: 'storyId', order: 'ASCENDING' },
    { fieldPath: 'sortOrder', order: 'DESCENDING' },
  ],
};
const ready = {
  name: 'projects/test-target/databases/(default)/collectionGroups/tasks/indexes/test',
  queryScope: 'COLLECTION',
  fields: [...index.fields, { fieldPath: '__name__', order: 'DESCENDING' }],
  state: 'READY',
};
it('requires each matching index to be READY, accounting for the implicit ID suffix', () => {
  expect(pendingIndexes([index], [ready])).toEqual([]);
  expect(
    pendingIndexes(
      [index],
      [{ ...ready, fields: ready.fields.map(({ fieldPath, order }) => ({ order, fieldPath })) }],
    ),
  ).toEqual([]);
  expect(pendingIndexes([index], [{ ...ready, state: 'CREATING' }])).toEqual([index]);
  expect(pendingIndexes([index], [{ ...ready, queryScope: 'COLLECTION_GROUP' }])).toEqual([index]);
});
it('waits for building indexes and fails closed on missing or broken indexes', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce([{ ...ready, state: 'CREATING' }])
    .mockResolvedValue([ready]);
  const sleep = vi.fn();
  await waitForIndexes({ wanted: [index], list, sleep, report: vi.fn() });
  expect(sleep).toHaveBeenCalledOnce();
  await expect(
    waitForIndexes({ wanted: [index], list: async () => [], timeoutMs: 0, report: vi.fn() }),
  ).rejects.toThrow('not ready');
  await expect(
    waitForIndexes({
      wanted: [index],
      list: async () => [{ ...ready, state: 'NEEDS_REPAIR' }],
      report: vi.fn(),
    }),
  ).rejects.toThrow('repair');
});
