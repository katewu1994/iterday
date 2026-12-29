import {
  documentId,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type Query,
  type QueryConstraint,
} from 'firebase/firestore';
import type { Repository } from './repository';
import type { TaskStatus } from '@/domain/types';
import { assignmentValue, type AssigneeFilter } from '@/domain/workspaces';

function assignmentFilters(repo: Repository, filter: AssigneeFilter) {
  const uid = assignmentValue(repo.uid, filter);
  return repo.teamId && uid !== undefined ? [where('assigneeUid', '==', uid)] : [];
}

export const PAGE_SIZE = 25;
export function chunks<T>(items: T[], size = 30): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}
export function userCollection(repo: Repository, name: string) {
  return repo.collection(name);
}
// Firestore expands "in" to one conjunction per Story. Reserve two sort
// orders plus the parent path within the 100-component query budget.
export function taskFilters(
  storyIds: string[],
  status?: TaskStatus,
  extraFilters = 0,
): QueryConstraint[][] {
  const perStory = 2 + Number(!!status) + extraFilters;
  const size = Math.min(30, Math.floor((100 - 3) / perStory));
  return chunks([...new Set(storyIds)].sort(), size).map((ids) => [
    where('storyId', 'in', ids),
    where('archivedAt', '==', null),
    ...(status ? [where('status', '==', status)] : []),
  ]);
}
export function taskQueries(
  repo: Repository,
  storyIds: string[],
  status?: TaskStatus,
  assignee: AssigneeFilter = 'all',
): Query[] {
  const assignment = assignmentFilters(repo, assignee);
  return taskFilters(storyIds, status, assignment.length).map((filters) =>
    query(
      userCollection(repo, 'tasks'),
      ...filters,
      ...assignment,
      orderBy('sortOrder'),
      orderBy(documentId()),
    ),
  );
}
// Seek directly by status only for a workspace-wide list. The UI checks
// returned parents before showing any rows and can retry through the strict
// Story ranges if archived ancestry would distort a page.
export function columnQuery(
  repo: Repository,
  status: TaskStatus,
  assignee: AssigneeFilter = 'all',
) {
  return query(
    repo.collection('tasks'),
    where('archivedAt', '==', null),
    where('status', '==', status),
    ...assignmentFilters(repo, assignee),
    orderBy('sortOrder'),
    orderBy(documentId()),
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

// Weekly comparison only needs the exact Done set and the existence of
// any activity. Never use the three one-row probes as counts.
export function previousWeekQueries(repo: Repository, start: Date, end: Date): Query[] {
  const [created, todo, doing, done] = periodQueries(repo, start, end);
  return [...[created, todo, doing].map((source) => query(source, limit(1))), done];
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
  assignee: AssigneeFilter = 'all',
  status?: TaskStatus,
): Query[] {
  return [
    query(
      userCollection(repo, kind),
      where(kind === 'stories' ? 'epicId' : 'storyId', '==', parentId),
      ...(kind === 'tasks' ? assignmentFilters(repo, assignee) : []),
      ...(kind === 'tasks' && status ? [where('status', '==', status)] : []),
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
export function dueTaskQueries(
  repo: Repository,
  storyIds: string[] | null,
  through: string,
): Query[] {
  return (['todo', 'doing'] as const).flatMap((status) =>
    (storyIds === null
      ? [[where('archivedAt', '==', null), where('status', '==', status)]]
      : taskFilters(storyIds, status, 2)
    ).map((filters) =>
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
export function progressQueries(repo: Repository, ids: string[]) {
  return [undefined, 'done' as const].flatMap((status) =>
    taskFilters(ids, status).map((filters) => query(userCollection(repo, 'tasks'), ...filters)),
  );
}
