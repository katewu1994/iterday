import {
  collection,
  doc,
  documentId,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { z } from 'zod';
import {
  baselineItems,
  compareBaseline,
  type Baseline,
  type BaselineItem,
  type SavedBaseline,
} from '@/domain/baselines';
import type { EpicGraph } from '@/domain/scheduling';
import type { Epic } from '@/domain/types';
import { chunks } from './queries';
import { readQuery, readDocument, readInTransaction, records } from './query-client';
import { completeTaskSet, verifyGraph } from './epic-graph';
import { runTransaction, ConflictError, type Repository } from './repository';

export const MAX_BASELINE_TASKS = 400;
export const baselineSchema = z.object({
  name: z.string().trim().min(1, 'Name this version.').max(80, 'Use 80 characters or fewer.'),
  reason: z.string().trim().max(1000, 'Use 1,000 characters or fewer.'),
});
export function baselineQuery(repo: Repository, epicId?: string) {
  return query(
    repo.collection('baselines'),
    ...(epicId ? [where('epicId', '==', epicId)] : []),
    orderBy('createdAt', 'desc'),
    orderBy(documentId(), 'desc'),
  );
}
function equalValues(data: Record<string, unknown>, expected: object) {
  return Object.entries(expected).every(([key, value]) => data[key] === value);
}

export async function saveBaseline(
  repo: Repository,
  graph: EpicGraph,
  input: z.infer<typeof baselineSchema>,
  id = repo.newId(),
) {
  if (repo.key !== graph.scope || graph.epic.status !== 'active') throw new ConflictError();
  const items = baselineItems(graph);
  if (!items.length) throw new Error('Add an active task before saving a baseline.');
  if (items.length > MAX_BASELINE_TASKS)
    throw new Error(
      `A baseline can include up to ${MAX_BASELINE_TASKS} tasks. No version was saved.`,
    );
  const header: Omit<Baseline, 'createdAt'> = {
    id,
    epicTitle: graph.epic.title,
    epicId: graph.epic.id,
    ...baselineSchema.parse(input),
    version: 1,
    createdBy: repo.uid,
    taskCount: items.length,
    unscheduledCount: items.filter((t) => !t.plannedFinishDate).length,
  };
  const ref = repo.ref('baselines', id);
  const complete = await completeTaskSet(repo, graph);
  const created = await runTransaction(repo, async (tx) => {
    const existing = await readInTransaction(tx, ref);
    if (existing.exists()) {
      if (!equalValues(existing.data(), header)) throw new ConflictError();
      await Promise.all(
        items.map(async (t) => {
          const saved = await readInTransaction(tx, doc(ref, 'items', t.id));
          if (!saved.exists() || !equalValues(saved.data(), t)) throw new ConflictError();
        }),
      );
      return false;
    }
    if (!complete) throw new ConflictError();
    const epic = await repo.read<Epic>(tx, repo.ref('epics', graph.epic.id));
    await verifyGraph(repo, tx, graph, epic);
    tx.set(ref, { ...header, createdAt: serverTimestamp() });
    for (const row of items) tx.set(doc(ref, 'items', row.id), row);
    return true;
  });
  if (created) rememberRows(repo, header, Promise.resolve(items));
  return id;
}
export async function readBaseline(repo: Repository, id: string): Promise<SavedBaseline> {
  const ref = repo.ref('baselines', id);
  const snap = await readDocument(ref);
  if (!snap.exists()) throw new Error('This baseline is unavailable.');
  const header = snap.data() as Baseline;
  if (header.id !== id) throw new ConflictError();
  return readBaselineItems(repo, header);
}

// A previously confirmed header provides the exact bounded scope. Include
// one lookahead document so an extra row cannot pass as a valid version.
async function readBaselineItems(repo: Repository, header: Baseline): Promise<SavedBaseline> {
  repo.assertCurrent();
  const ref = repo.ref('baselines', header.id);
  const items = records<BaselineItem>(
    await readQuery(
      query(collection(ref, 'items'), orderBy(documentId()), limit(MAX_BASELINE_TASKS + 1)),
    ),
  );
  repo.assertCurrent();
  if (
    header.taskCount < 1 ||
    header.taskCount > MAX_BASELINE_TASKS ||
    header.version !== 1 ||
    items.length !== header.taskCount ||
    items.filter((i) => !i.plannedFinishDate).length !== header.unscheduledCount
  )
    throw new Error('This version is incomplete. Comparison is unavailable.');
  return { scope: repo.key, header, items };
}

// These rows are immutable by Rules. Only the UI with a current, committed
// version header from this workspace can reuse them. Public point reads
// above deliberately check permissions at the server every time.
interface VersionRows {
  expected: Omit<Baseline, 'createdAt'>;
  timestamp?: string;
  items: Promise<BaselineItem[]>;
}
const recentVersions = new WeakMap<Repository, Map<string, VersionRows>>();
function rememberRows(
  repo: Repository,
  header: VersionRows['expected'],
  items: VersionRows['items'],
  timestamp?: string,
) {
  let cache = recentVersions.get(repo);
  if (!cache) {
    cache = new Map();
    recentVersions.set(repo, cache);
  }
  cache.delete(header.id);
  cache.set(header.id, { expected: header, timestamp, items });
  if (cache.size > 3) cache.delete(cache.keys().next().value!);
  void items.catch(() => {
    if (cache.get(header.id)?.items === items) cache.delete(header.id);
  });
}

export async function confirmedVersion(repo: Repository, header: Baseline): Promise<SavedBaseline> {
  repo.assertCurrent();
  const { createdAt, ...expected } = header;
  const timestamp = createdAt.valueOf();
  const recent = recentVersions.get(repo)?.get(header.id);
  const hit =
    recent &&
    (!recent.timestamp || recent.timestamp === timestamp) &&
    equalValues(expected, recent.expected);
  const rows = hit
    ? recent.items
    : readBaselineItems(repo, header).then((version) => version.items);
  rememberRows(repo, expected, rows, timestamp);
  const items = await rows;
  repo.assertCurrent();
  return { scope: repo.key, header, items };
}

// A missing row in one Epic may have moved to a different Epic. A failed read
// must leave the comparison unavailable, never mark that row as deleted.
export async function compareCurrent(repo: Repository, baseline: SavedBaseline, graph: EpicGraph) {
  if (
    repo.key !== graph.scope ||
    baseline.scope !== repo.key ||
    baseline.header.epicId !== graph.epic.id
  )
    throw new ConflictError();
  const present = new Set(graph.tasks.map((t) => t.id));
  const missing = baseline.items.map((t) => t.id).filter((id) => !present.has(id));
  const outside = new Map<string, 'moved' | 'deleted'>();
  await Promise.all(
    chunks(missing).map(async (ids) => {
      const result = await readQuery(
        query(repo.collection('tasks'), where(documentId(), 'in', ids)),
      );
      const moved = new Set(result.docs.map((d) => d.id));
      for (const id of ids) outside.set(id, moved.has(id) ? 'moved' : 'deleted');
    }),
  );
  return compareBaseline(baseline, { graph, outside });
}
