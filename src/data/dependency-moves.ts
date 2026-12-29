import { readDocument } from './query-client';
import { type Transaction } from 'firebase/firestore';
import type { Epic, Story, Task } from '@/domain/types';
import type { Dependency } from '@/domain/scheduling';
import type { Repository } from './repository';
import { assertBaseline, ConflictError } from './conflict';
import { graphDependencies, graphTasks, incidentLinks, readPages } from './epic-graph';

export interface LinkMove {
  scope: string;
  source: Epic;
  destinationId: string;
  entityId: string;
  keep: Dependency[];
  disconnect: Dependency[];
}
export class ConfirmLinkMove extends Error {
  constructor(readonly preview: LinkMove) {
    super('Review dependencies before moving work to another Epic.');
  }
}

async function parentEpic(repo: Repository, storyId: string) {
  const story = await readDocument(repo.ref('stories', storyId));
  if (!story.exists()) throw new ConflictError();
  return (story.data() as Story).epicId;
}

// Discover affected links only when crossing an Epic boundary. Touching the
// source Epic on every link change closes the query-to-transaction race.
export async function prepareLinkMove(
  repo: Repository,
  entity: Task | Story,
  parentId: string,
  confirmed?: LinkMove,
) {
  const single = 'storyId' in entity;
  if ((single ? entity.storyId : entity.epicId) === parentId) return;
  const [from, to] = single
    ? await Promise.all([parentEpic(repo, entity.storyId), parentEpic(repo, parentId)])
    : [entity.epicId, parentId];
  if (from === to) return;
  if (confirmed) {
    if (
      confirmed.scope !== repo.key ||
      confirmed.entityId !== entity.id ||
      confirmed.source.id !== from ||
      confirmed.destinationId !== to
    )
      throw new ConflictError();
    return confirmed;
  }
  const source = (await readDocument(repo.ref('epics', from))).data() as Epic | undefined;
  if (!source) throw new ConflictError();
  const links = single
    ? await incidentLinks(repo, from, new Set([entity.id]))
    : await readPages<Dependency>(graphDependencies(repo, from));
  const preview: LinkMove = {
    scope: repo.key,
    source,
    destinationId: to,
    entityId: entity.id,
    keep: [],
    disconnect: [],
  };
  if (!links.length) return preview;
  const ids = new Set(
    single
      ? [entity.id]
      : (await readPages<Task>(graphTasks(repo, [entity.id])[0])).map((t) => t.id),
  );
  for (const d of links) {
    const left = ids.has(d.predecessorId),
      right = ids.has(d.successorId);
    if (left && right) preview.keep.push(d);
    else if (left || right) preview.disconnect.push(d);
  }
  if (preview.keep.length + preview.disconnect.length > 0) throw new ConfirmLinkMove(preview);
  return preview;
}

export async function verifyLinks(repo: Repository, tx: Transaction, edges: Dependency[]) {
  await Promise.all(
    edges.map(async (edge) => {
      const d = await repo.read<Dependency>(tx, repo.ref('taskDependencies', edge.id));
      if (
        d.epicId !== edge.epicId ||
        !d.createdAt.isEqual(edge.createdAt) ||
        d.predecessorId !== edge.predecessorId ||
        d.successorId !== edge.successorId
      )
        throw new ConflictError();
    }),
  );
}
export async function moveLinks(
  repo: Repository,
  tx: Transaction,
  source: Epic,
  destination: Epic,
  plan: LinkMove | undefined,
) {
  if (source.id === destination.id) {
    if (plan) throw new ConflictError();
    return;
  }
  if (!plan || plan.scope !== repo.key || destination.id !== plan.destinationId)
    throw new ConflictError();
  assertBaseline(source, plan.source);
  if (plan.keep.length + plan.disconnect.length > 400)
    throw new Error('Too many dependencies to move at once. Remove some links first.');
  await verifyLinks(repo, tx, [...plan.keep, ...plan.disconnect]);
  for (const d of plan.keep)
    tx.update(repo.ref('taskDependencies', d.id), { epicId: destination.id });
  for (const d of plan.disconnect) tx.delete(repo.ref('taskDependencies', d.id));
}
