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
export function deletionCounts(plan: DeletionPlan) {
  return plan.entries.reduce(
    (counts, { kind }) => {
      counts[kind]++;
      return counts;
    },
    { epic: 0, story: 0, task: 0 },
  );
}

export async function prepareDeletion(
  repo: Repository,
  target: DeletionTarget,
): Promise<DeletionPlan> {
  requireOnline();
  const root = await readEntry(repo, target.kind, target.entity.id);
  assertBaseline(root.entity, target.entity);
  const ancestors: Entry[] = [];
  if (root.kind === 'task') {
    const story = await readEntry(repo, 'story', (root.entity as Task).storyId);
    ancestors.push(story, await readEntry(repo, 'epic', (story.entity as Story).epicId));
  } else if (root.kind === 'story') {
    ancestors.push(await readEntry(repo, 'epic', (root.entity as Story).epicId));
  }
  // Read the root before discovering children. Creating or moving descendants
  // updates their ancestors in the same transaction, invalidating an old scope.
  const entries: Entry[] = [root];
  let storyIds: string[] = [];
  if (root.kind === 'epic') {
    const stories = await getDocsFromServer(
      query(
        collection(repo.db, 'users', repo.uid, 'stories'),
        where('epicId', '==', root.entity.id),
        limit(MAX_DELETE_STORIES + 1),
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
    const tasks = await getDocsFromServer(
      query(
        collection(repo.db, 'users', repo.uid, 'tasks'),
        where(
          'storyId',
          root.kind === 'story' ? '==' : 'in',
          root.kind === 'story' ? storyIds[0] : storyIds,
        ),
        limit(MAX_DELETE_ENTITIES + 1),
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
  return { target: root, entries, ancestors };
}

export async function deleteEntities(
  repo: Repository,
  plan: DeletionPlan,
  operation = repo.newId(),
) {
  requireOnline();
  assertBounds(plan.entries);
  const type = `${plan.target.kind}_deleted` as const;
  await runTransaction(repo.db, async (tx) => {
    if (await repo.logged(tx, operation, type, plan.target.entity.id)) return;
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
    repo.log(tx, operation, {
      type,
      entityId: root.entity.id,
      epicId,
      ...(root.kind === 'epic'
        ? {}
        : { storyId: root.kind === 'story' ? root.entity.id : (root.entity as Task).storyId }),
      titleSnapshot: root.entity.title,
    });
  });
}
