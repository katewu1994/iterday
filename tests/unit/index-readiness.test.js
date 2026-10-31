import { expect, it, vi } from 'vitest';
import {
  listIndexes,
  pendingIndexes,
  waitForIndexes,
} from '../../scripts/wait-firestore-indexes.mjs';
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
it('omits unsupported page sizes while collecting every page of indexes', async () => {
  const building = { ...ready, state: 'CREATING' };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ data: { indexes: [building], nextPageToken: 'next-page' } })
    .mockResolvedValueOnce({ data: { indexes: [ready] } });

  await expect(listIndexes('test-target', { request })).resolves.toEqual([building, ready]);
  expect(request.mock.calls.map(([options]) => options.params)).toEqual([
    {},
    { pageToken: 'next-page' },
  ]);
  for (const [options] of request.mock.calls) {
    expect(options.url).toBe(
      'https://firestore.googleapis.com/v1/projects/test-target/databases/(default)/collectionGroups/-/indexes',
    );
  }
});
it('rejects failed later pages instead of returning a partial index list', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ data: { indexes: [ready], nextPageToken: 'next-page' } })
    .mockRejectedValueOnce(new Error('Index request failed'));

  await expect(listIndexes('test-target', { request })).rejects.toThrow('Index request failed');
});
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
