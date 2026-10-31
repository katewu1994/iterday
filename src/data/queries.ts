import {
  collection,
  documentId,
  orderBy,
  query,
  Timestamp,
  where,
  type Query,
  type QueryConstraint,
} from 'firebase/firestore';
import type { Repository } from './repository';
import type { TaskStatus } from '@/domain/types';

export const PAGE_SIZE = 25;
export function chunks<T>(items: T[], size = 30): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}
export function userCollection(repo: Repository, name: string) {
  return collection(repo.db, 'users', repo.uid, name);
}
export function taskFilters(storyIds: string[], status?: TaskStatus): QueryConstraint[][] {
  return chunks([...new Set(storyIds)].sort()).map((ids) => [
    where('storyId', 'in', ids),
    where('archivedAt', '==', null),
    ...(status ? [where('status', '==', status)] : []),
  ]);
}
export function taskQueries(repo: Repository, storyIds: string[], status?: TaskStatus): Query[] {
  return taskFilters(storyIds, status).map((filters) =>
    query(userCollection(repo, 'tasks'), ...filters, orderBy('sortOrder'), orderBy(documentId())),
  );
}
export function periodQueries(repo: Repository, start: Date, end: Date): Query[] {
  return ['createdAt', 'statusChangedAt.todo', 'statusChangedAt.doing', 'statusChangedAt.done'].map(
    (field) =>
      query(
        userCollection(repo, 'tasks'),
        where(field, '>=', Timestamp.fromDate(start)),
        where(field, '<', Timestamp.fromDate(end)),
        orderBy(field),
        orderBy(documentId()),
      ),
  );
}

export function epicQueries(repo: Repository, archived: boolean): Query[] {
  return [
    query(
      userCollection(repo, 'epics'),
      ...(!archived ? [where('status', '==', 'active')] : []),
      orderBy('sortOrder'),
      orderBy(documentId()),
    ),
  ];
}
export function childQueries(
  repo: Repository,
  kind: 'stories' | 'tasks',
  parentId: string,
  archived: boolean,
): Query[] {
  return [
    query(
      userCollection(repo, kind),
      where(kind === 'stories' ? 'epicId' : 'storyId', '==', parentId),
      ...(!archived
        ? [
            kind === 'stories'
              ? where('status', 'in', ['backlog', 'active', 'paused', 'completed'])
              : where('archivedAt', '==', null),
          ]
        : []),
      orderBy(kind === 'stories' ? 'createdAt' : 'sortOrder'),
      orderBy(documentId()),
    ),
  ];
}
export function dueTaskQueries(repo: Repository, storyIds: string[], through: string): Query[] {
  return (['todo', 'doing'] as const).flatMap((status) =>
    taskFilters(storyIds, status).map((filters) =>
      query(
        userCollection(repo, 'tasks'),
        ...filters,
        where('dueDate', '>', ''),
        where('dueDate', '<=', through),
        orderBy('dueDate'),
        orderBy(documentId()),
      ),
    ),
  );
}
export function progressQueries(repo: Repository, ids: string[], shown: number) {
  const groups = [ids, ...ids.slice(0, shown).map((id) => [id])].map((group) =>
    [undefined, 'done' as const].map((status) =>
      taskFilters(group, status).map((filters) => query(userCollection(repo, 'tasks'), ...filters)),
    ),
  );
  return { groups, ids, queries: groups.flat(2) };
}
