import { readDocument, readQuery, readInTransaction, records } from './query-client';
import { serverTimestamp, limit, query, where } from 'firebase/firestore';
import { assertBaseline, ConflictError, Repository, runTransaction } from './repository';
import { verifyLinks } from './dependency-moves';
import { graphDependencies, incidentLinks } from './epic-graph';
import { activeCatalog } from './active-catalog';
import type { Dependency } from '@/domain/scheduling';
import type { AnyEntity, Epic, EntityKind, Story, Task } from '@/domain/types';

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
  scope: string;
  dependencies: Dependency[];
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
  const snap = await readDocument(repo.ref(collections[kind], id));
  if (!snap.exists())
    throw new Error('This item no longer exists. Close this dialog and refresh the workspace.');
  return { kind, entity: { ...snap.data(), id: snap.id } as AnyEntity };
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

export type DeletionRead =
  'Epic' | 'Story' | 'Task' | 'child Stories' | 'associated Tasks' | 'dependencies';
const readNames = { epic: 'Epic', story: 'Story', task: 'Task' } as const;

export async function prepareDeletion(
  repo: Repository,
  target: DeletionTarget,
  onPending?: (reads: DeletionRead[]) => void,
): Promise<DeletionPlan> {
  requireOnline();
  repo.assertCurrent();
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
  const entry = (kind: EntityKind, id: string) => track(readNames[kind], readEntry(repo, kind, id));
  const storyId = target.kind === 'task' ? (target.entity as Task).storyId : undefined;
  const hint = storyId
    ? activeCatalog(repo)?.get(storyId)
    : target.kind === 'story'
      ? (target.entity as Story).epicId
      : undefined;
  const [root, story, parent] = await Promise.all([
    entry(target.kind, target.entity.id),
    storyId ? entry('story', storyId) : undefined,
    hint ? entry('epic', hint) : undefined,
  ]);
  assertBaseline(root.entity, target.entity);
  const ancestors: Entry[] = [];
  if (story) ancestors.push(story);
  const from = story ?? root;
  if (from.kind === 'story') {
    const epicId = (from.entity as Story).epicId;
    ancestors.push(parent?.entity.id === epicId ? parent : await entry('epic', epicId));
  }
  // Read the root before discovering children. Creating or moving descendants
  // updates their ancestors in the same transaction, invalidating an old scope.
  const entries: Entry[] = [root];
  let storyIds: string[] = [];
  if (root.kind === 'epic') {
    const stories = await track(
      'child Stories',
      readQuery(
        query(
          repo.collection('stories'),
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
    storyIds = stories.docs.map((snap) => snap.id);
  } else if (root.kind === 'story') {
    storyIds = [root.entity.id];
  }
  if (storyIds.length) {
    const tasks = await track(
      'associated Tasks',
      readQuery(
        query(
          repo.collection('tasks'),
          where(
            'storyId',
            root.kind === 'story' ? '==' : 'in',
            root.kind === 'story' ? storyIds[0] : storyIds,
          ),
          limit(MAX_DELETE_ENTITIES + 1),
        ),
      ),
    );
    entries.push(
      ...tasks.docs.map((snap): Entry => ({
        kind: 'task',
        entity: { ...snap.data(), id: snap.id } as Task,
      })),
    );
  }
  assertBounds(entries);
  const epic = (root.kind === 'epic' ? root : ancestors.find((e) => e.kind === 'epic'))?.entity;
  if (!epic) throw new ConflictError();
  const tasks = new Set(
    entries.filter((entry) => entry.kind === 'task').map((entry) => entry.entity.id),
  );
  const dependencies = await track(
    'dependencies',
    root.kind === 'epic'
      ? readQuery(query(graphDependencies(repo, epic.id), limit(401 - entries.length))).then(
          (links) => records<Dependency>(links),
        )
      : incidentLinks(repo, epic.id, tasks),
  );
  if (entries.length + dependencies.length > 400)
    throw new Error('Too many dependencies for a single deletion. Remove some links first.');
  return { scope: repo.key, target: root, entries, ancestors, dependencies };
}

export async function deleteEntities(repo: Repository, plan: DeletionPlan) {
  requireOnline();
  if (repo.key !== plan.scope) throw new ConflictError();
  assertBounds(plan.entries);
  const refresh = await runTransaction(repo, async (tx) => {
    const snapshots = await Promise.all([
      ...plan.entries.map((entry) =>
        readInTransaction(tx, repo.ref(collections[entry.kind], entry.entity.id)),
      ),
      ...plan.dependencies.map((d) => readInTransaction(tx, repo.ref('taskDependencies', d.id))),
      ...plan.ancestors.map((entry) =>
        readInTransaction(tx, repo.ref(collections[entry.kind], entry.entity.id)),
      ),
    ]);
    // No tombstones or history: a completely absent confirmed scope is already deleted.
    // A partially deleted scope still conflicts and must never widen the deletion.
    if (
      snapshots
        .slice(0, plan.entries.length + plan.dependencies.length)
        .every((snapshot) => !snapshot.exists())
    )
      return;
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
    const ids = new Set(plan.entries.filter((e) => e.kind === 'task').map((e) => e.entity.id));
    if (
      plan.dependencies.some(
        (edge) =>
          edge.epicId !== epicId ||
          (root.kind !== 'epic' && !ids.has(edge.predecessorId) && !ids.has(edge.successorId)),
      )
    )
      throw new ConflictError();
    await verifyLinks(repo, tx, plan.dependencies);
    const epic = current.find((c) => c.kind === 'epic')?.entity as Epic | undefined;
    if (plan.dependencies.length && root.kind !== 'epic' && epic?.status === 'active')
      tx.update(repo.ref('epics', epicId), { updatedAt: serverTimestamp() });
    for (const edge of plan.dependencies) tx.delete(repo.ref('taskDependencies', edge.id));
    for (const entry of plan.entries) tx.delete(repo.ref(collections[entry.kind], entry.entity.id));
    return root.kind !== 'epic' && plan.dependencies.length ? epic : undefined;
  });
  await repo.refreshLinked(refresh);
}
