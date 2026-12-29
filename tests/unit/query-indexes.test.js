import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const { indexes, fieldOverrides } = JSON.parse(readFileSync('firestore.indexes.json', 'utf8'));

// The local emulator does not enforce composite indexes. Lock the required
// paths, scope and ordering in the manifest as well as exercising the SDK.
function required(collectionGroup, fields, queryScope = 'COLLECTION') {
  expect(indexes).toContainEqual({
    collectionGroup,
    queryScope,
    fields: fields.map((path) => ({
      fieldPath: path.replace(/^-/, ''),
      order: path.startsWith('-') ? 'DESCENDING' : 'ASCENDING',
    })),
  });
}
it('covers active columns, both rank directions, assignment, due dates and archive filters', () => {
  for (const scope of [[], ['storyId']]) {
    const column = [...scope, 'archivedAt', 'status'];
    required('tasks', [...column, 'sortOrder', '__name__']);
    required('tasks', [...column, '-sortOrder', '-__name__']);
    required('tasks', [...column, 'assigneeUid', 'sortOrder', '__name__']);
    required('tasks', [...column, 'dueDate', '__name__']);
  }
  for (const archived of [[], ['archivedAt']])
    for (const status of [[], ['status']])
      for (const assignee of [[], ['assigneeUid']])
        required('tasks', [
          'storyId',
          ...archived,
          ...status,
          ...assignee,
          'sortOrder',
          '__name__',
        ]);
  required('tasks', ['storyId', 'archivedAt']);
  required('tasks', ['storyId', 'archivedAt', 'status']);
  required('stories', ['epicId', 'createdAt', '__name__']);
  required('activity_logs', ['entityId', 'type', 'toStatus', '-occurredAt']);
});
it('discovers only team memberships through collection-group queries and orders versions newest first', () => {
  required('teamMembers', ['uid', '-joinedAt', '-__name__'], 'COLLECTION_GROUP');
  expect(indexes.filter((index) => index.queryScope === 'COLLECTION_GROUP')).toHaveLength(1);
  required('baselines', ['epicId', '-createdAt', '-__name__']);
  expect(new Set(indexes.map((index) => JSON.stringify(index))).size).toBe(indexes.length);
});
it('exempts unqueried text and receipts but keeps required single-field paths indexable', () => {
  const exempt = fieldOverrides
    .filter((field) => !field.indexes.length)
    .map((f) => f.collectionGroup + '.' + f.fieldPath);
  expect(exempt).toEqual(
    expect.arrayContaining([
      'settings.*',
      'teamNames.*',
      'teamNameAccess.*',
      'tasks.description',
      'reviews.notes',
      'reviews.summarySnapshot',
      'tasks.lastOperationId',
      'tasks.plannedStartDate',
      'items.title',
      'items.plannedFinishDate',
    ]),
  );
  for (const [name, fields] of Object.entries({
    tasks: [
      'storyId',
      'status',
      'statusTimesVersion',
      'createdAt',
      'statusChangedAt',
      'statusChangedAt.todo',
      'statusChangedAt.doing',
      'statusChangedAt.done',
      'assigneeUid',
      'dueDate',
      'sortOrder',
      'archivedAt',
    ],
    stories: ['status', 'epicId'],
    epics: ['status', 'sortOrder'],
    teamMembers: ['uid', 'joinedAt'],
    baselines: ['epicId', 'createdAt'],
    taskDependencies: ['epicId', 'predecessorId', 'successorId'],
    accountAccess: ['updatedAt'],
    teamJournals: ['updatedAt'],
    reviews: ['updatedAt'],
  })) {
    for (const field of ['*', ...fields]) expect(exempt).not.toContain(name + '.' + field);
  }
});
