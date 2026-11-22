import {
  collection,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { assertBaseline, ConflictError, Repository, runTransaction } from './repository';
import type { AnyEntity, EntityKind, Story, Task } from '@/domain/types';

// Keep both the transaction size and the distinct-ancestor Rules reads bounded.
export const MAX_DELETE_ENTITIES = 200;
export const MAX_DELETE_STORIES = 12;
const collections = { epic: 'epics', story: 'stories', task: 'tasks' } as const;
export interface DeletionTarget {
  kind: EntityKind;
  entity: AnyEntity;
}
type Entry = DeletionTarget;
export interface DeletionPlan {
  target: DeletionTarget;
  entries: readonly Entry[];
  ancestors: readonly Entry[];
}

function requireOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error('The workspace is offline. Reconnect and retry. Nothing was deleted.');
}
function assertBounds(entries: readonly Entry[]) {
  if (
    entries.length > MAX_DELETE_ENTITIES ||
    entries.filter(({ kind }) => kind === 'story').length > MAX_DELETE_STORIES
  )
    throw new Error(
      'This group is too large to delete in one operation. Delete some Stories or Tasks first.',
    );
}
async function readEntry(repo: Repository, kind: EntityKind, id: string): Promise<Entry> {
  const snap = await getDocFromServer(repo.ref(collections[kind], id));
  if (!snap.exists())
    throw new Error('This item no longer exists. Close this dialog and refresh the workspace.');
  return { kind, entity: { ...snap.data(), id: snap.id } as AnyEntity };
}
async function readTasks(repo: Repository, storyIds: string | string[]): Promise<Entry[]> {
  const tasks = await getDocsFromServer(
    query(
      collection(repo.db, 'users', repo.uid, 'tasks'),
      where('storyId', Array.isArray(storyIds) ? 'in' : '==', storyIds),
      limit(MAX_DELETE_ENTITIES + 1),
    ),
  );
  return tasks.docs.map((snap) => ({
    kind: 'task',
    entity: { ...snap.data(), id: snap.id } as Task,
  }));
}

export function deletionCounts(plan: DeletionPlan) {
  return plan.entries.reduce(
    (counts, { kind }) => {
      counts[kind]++;
      return counts;
    },
    { epic: 0, story: 0, task: 0 },
  );
}

export type DeletionRead = 'Epic' | 'Story' | 'Task' | 'child Stories' | 'associated Tasks';

export async function prepareDeletion(
  repo: Repository,
  target: DeletionTarget,
  onPending?: (reads: DeletionRead[]) => void,
): Promise<DeletionPlan> {
  requireOnline();
  const pending = new Set<DeletionRead>();
  async function track<T>(read: DeletionRead, request: Promise<T>) {
    pending.add(read);
    onPending?.([...pending]);
    try {
      return await request;
    } finally {
      pending.delete(read);
      onPending?.([...pending]);
    }
  }
  if (target.kind === 'task') {
    const [task, story] = await Promise.all([
      track('Task', readEntry(repo, 'task', target.entity.id)),
      track('Story', readEntry(repo, 'story', (target.entity as Task).storyId)),
    ]);
    // The displayed storyId is only a read hint. Check it against the server Task.
    assertBaseline(task.entity, target.entity);
    const epic = await track('Epic', readEntry(repo, 'epic', (story.entity as Story).epicId));
    return { target: task, entries: [task], ancestors: [story, epic] };
  }
  const root = await track(
    target.kind === 'story' ? 'Story' : 'Epic',
    readEntry(repo, target.kind, target.entity.id),
  );
  assertBaseline(root.entity, target.entity);
  const ancestors: Entry[] = [];
  const entries: Entry[] = [root];
  // Read the root first: creating or moving descendants updates its baseline.
  if (root.kind === 'story') {
    const [epic, tasks] = await Promise.all([
      track('Epic', readEntry(repo, 'epic', (root.entity as Story).epicId)),
      track('associated Tasks', readTasks(repo, root.entity.id)),
    ]);
    ancestors.push(epic);
    entries.push(...tasks);
  } else {
    const stories = await track(
      'child Stories',
      getDocsFromServer(
        query(
          collection(repo.db, 'users', repo.uid, 'stories'),
          where('epicId', '==', root.entity.id),
          limit(MAX_DELETE_STORIES + 1),
        ),
      ),
    );
    entries.push(
      ...stories.docs.map((snap): Entry => ({
        kind: 'story',
        entity: { ...snap.data(), id: snap.id } as Story,
      })),
    );
    assertBounds(entries);
    if (!stories.empty) {
      const storyIds = stories.docs.map((snap) => snap.id);
      const tasks = await track('associated Tasks', readTasks(repo, storyIds));
      entries.push(...tasks);
    }
  }
  assertBounds(entries);
  return { target: root, entries, ancestors };
}

export async function deleteEntities(repo: Repository, plan: DeletionPlan) {
  requireOnline();
  assertBounds(plan.entries);
  await runTransaction(repo.db, async (tx) => {
    const snapshots = await Promise.all(
      plan.entries.map((entry) => tx.get(repo.ref(collections[entry.kind], entry.entity.id))),
    );
    // No tombstones or history: a completely absent confirmed scope is already deleted.
    // A partially deleted scope still conflicts and must never widen the deletion.
    if (snapshots.every((snapshot) => !snapshot.exists())) return;
    const current = await Promise.all(
      [...plan.entries, ...plan.ancestors].map(async (entry) => {
        const entity = await repo.read<AnyEntity>(
          tx,
          repo.ref(collections[entry.kind], entry.entity.id),
        );
        assertBaseline(entity, entry.entity);
        return { kind: entry.kind, entity };
      }),
    );
    const root = current[0];
    if (!root || root.kind !== plan.target.kind || root.entity.id !== plan.target.entity.id)
      throw new ConflictError();
    const stories = new Map(
      current
        .filter(({ kind }) => kind === 'story')
        .map(({ entity }) => [entity.id, entity as Story]),
    );
    const epicId =
      root.kind === 'epic'
        ? root.entity.id
        : root.kind === 'story'
          ? (root.entity as Story).epicId
          : stories.get((root.entity as Task).storyId)?.epicId;
    const paths = new Set<string>();
    for (const entry of plan.entries) {
      const path = `${entry.kind}/${entry.entity.id}`;
      if (paths.has(path)) throw new ConflictError();
      paths.add(path);
      if (entry === plan.entries[0]) continue;
      const included =
        root.kind === 'epic'
          ? entry.kind === 'story'
            ? (entry.entity as Story).epicId === root.entity.id
            : entry.kind === 'task' &&
              stories.get((entry.entity as Task).storyId)?.epicId === root.entity.id
          : root.kind === 'story' &&
            entry.kind === 'task' &&
            (entry.entity as Task).storyId === root.entity.id;
      if (!included) throw new ConflictError();
    }
    if (!epicId) throw new ConflictError();
    for (const entry of plan.entries) tx.delete(repo.ref(collections[entry.kind], entry.entity.id));
  });
}
