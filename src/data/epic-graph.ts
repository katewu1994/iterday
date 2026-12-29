import {
  documentId,
  limit,
  or,
  orderBy,
  query,
  startAfter,
  where,
  type Query,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase/firestore';
import type { Epic, Story, Task } from '@/domain/types';
import type { Dependency, EpicGraph } from '@/domain/scheduling';
import { assertBaseline, ConflictError } from './conflict';
import type { Repository } from './repository';
import { chunks } from './queries';
import { readQuery, records, readDocument, countQuery } from './query-client';

export function graphStories(repo: Repository, epicId: string) {
  return query(repo.collection('stories'), where('epicId', '==', epicId), orderBy(documentId()));
}
export function graphDependencies(repo: Repository, epicId: string) {
  return query(
    repo.collection('taskDependencies'),
    where('epicId', '==', epicId),
    orderBy(documentId()),
  );
}
export function graphTasks(repo: Repository, ids: string[]) {
  return chunks(ids).map((group) =>
    query(repo.collection('tasks'), where('storyId', 'in', group), orderBy(documentId())),
  );
}

// Endpoint IDs are unique within one workspace. The two "in" filters share
// the disjunction budget, so at most 15 IDs fit in one OR query.
function incidentQuery(repo: Repository, ids: string[]) {
  return query(
    repo.collection('taskDependencies'),
    or(where('predecessorId', 'in', ids), where('successorId', 'in', ids)),
    orderBy(documentId()),
  );
}
export async function incidentLinks(repo: Repository, epicId: string, ids: Set<string>) {
  repo.assertCurrent();
  if (!ids.size) return [];
  const results = await Promise.all(
    chunks([...ids], 15).map((group) => readPages<Dependency>(incidentQuery(repo, group))),
  );
  const edges = new Map<string, Dependency>();
  for (const edge of results.flat()) {
    if (edge.epicId !== epicId) throw new ConflictError();
    edges.set(edge.id, edge);
  }
  return [...edges.values()];
}

async function byIds<T>(repo: Repository, name: 'stories' | 'tasks', ids: string[]) {
  const rows = (
    await Promise.all(
      chunks([...new Set(ids)]).map(async (part) =>
        records<T>(await readQuery(query(repo.collection(name), where(documentId(), 'in', part)))),
      ),
    )
  ).flat();
  if (rows.length !== new Set(ids).size) throw new ConflictError();
  return rows;
}

// Only use this for a single Epic, version or another bounded parent scope.
// Never infer the end of the graph from a visible page or the Board's filters.
export async function readPages<T>(source: Query, pageSize = 100) {
  let cursor: QueryDocumentSnapshot | undefined;
  const items: T[] = [];
  while (true) {
    const page = await readQuery(
      query(source, ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)),
    );
    items.push(...records<T>(page));
    if (page.size < pageSize) return items;
    cursor = page.docs.at(-1);
  }
}
export async function readEpicGraph(
  repo: Repository,
  id: string,
  includeLinks = true,
): Promise<EpicGraph> {
  repo.assertCurrent();
  const snapshot = await readDocument(repo.ref('epics', id));
  if (!snapshot.exists()) throw new Error('This Epic is no longer available.');
  const epic = snapshot.data() as Epic;
  const [stories, dependencies] = await Promise.all([
    readPages<Story>(graphStories(repo, id)),
    includeLinks ? readPages<Dependency>(graphDependencies(repo, id)) : [],
  ]);
  repo.assertCurrent();
  const tasks = (
    await Promise.all(
      graphTasks(
        repo,
        stories.map((s) => s.id),
      ).map((q) => readPages<Task>(q)),
    )
  ).flat();
  return { scope: repo.key, epic, stories, tasks, dependencies };
}
// Use both directions. A forward path alone misses another predecessor
// on a join, which can change the earliest date of the entire branch.
function connectedEdges(edges: Dependency[], roots: string[]) {
  const byTask = new Map<string, Dependency[]>();
  for (const edge of edges) {
    for (const id of [edge.predecessorId, edge.successorId]) {
      const group = byTask.get(id) ?? [];
      group.push(edge);
      byTask.set(id, group);
    }
  }
  const reached = new Set(roots);
  for (const id of reached)
    for (const edge of byTask.get(id) ?? []) {
      reached.add(edge.predecessorId);
      reached.add(edge.successorId);
    }
  return edges.filter((edge) => reached.has(edge.predecessorId));
}

// A status change does not require an entire Gantt read. Check whether
// the task participates first. Only dependency endpoints can change dates
// on a progress/visibility refresh. Isolated rows have no scheduling input.
export async function readLinkedGraph(
  repo: Repository,
  id: string,
  taskIds?: string[],
): Promise<EpicGraph | undefined> {
  repo.assertCurrent();
  let candidates: Set<string> | undefined;
  if (taskIds && taskIds.length <= 15) {
    if (!taskIds.length) return;
    // An empty result ends an isolated edit here. Use hits only as hints,
    // never as authority for writes before the Epic version is known.
    const probe = await readQuery(query(incidentQuery(repo, taskIds), limit(15)));
    if (probe.empty) return;
    candidates = new Set([
      ...taskIds,
      ...records<Dependency>(probe).flatMap((edge) => [edge.predecessorId, edge.successorId]),
    ]);
  }
  const header = await readDocument(repo.ref('epics', id));
  const epic = header.data() as Epic | undefined;
  if (!epic || epic.status !== 'active') return;
  // For a short, self-contained chain, one post-header incident query
  // proves that no other boundary edge exists. Otherwise enumerate the
  // Epic's links once, then fetch only rows in the connected components.
  const near =
    candidates && candidates.size <= 15 ? await incidentLinks(repo, id, candidates) : null;
  const closed =
    near &&
    candidates &&
    near.every((edge) => candidates.has(edge.predecessorId) && candidates.has(edge.successorId));
  const edges = closed ? near : await readPages<Dependency>(graphDependencies(repo, id));
  const dependencies = taskIds ? connectedEdges(edges, taskIds) : edges;
  if (!dependencies.length) return;
  repo.assertCurrent();
  const tasks = await byIds<Task>(
    repo,
    'tasks',
    dependencies.flatMap((d) => [d.predecessorId, d.successorId]),
  );
  const stories = await byIds<Story>(
    repo,
    'stories',
    tasks.map((t) => t.storyId),
  );
  return { scope: repo.key, epic, dependencies, stories, tasks };
}

function sameMembers(a: { id: string }[], b: { id: string }[]) {
  const ids = new Set(a.map((x) => x.id));
  return a.length === b.length && a.length === ids.size && b.every((x) => ids.has(x.id));
}

// A listener can receive an ancestor version before the new child. Count
// the full server scope, then verify EACH distinct expected ID, its parent,
// and version in the transaction. A swap at constant cardinality fails too.
export async function completeTaskSet(repo: Repository, graph: EpicGraph) {
  repo.assertCurrent();
  const ids = new Set(graph.stories.map((s) => s.id));
  if (
    ids.size !== graph.stories.length ||
    new Set(graph.tasks.map((t) => t.id)).size !== graph.tasks.length ||
    graph.tasks.some((t) => !ids.has(t.storyId))
  )
    return false;
  const [stories, ...groups] = await Promise.all([
    countQuery(graphStories(repo, graph.epic.id)),
    ...graphTasks(repo, [...ids]).map(countQuery),
  ]);
  return stories === ids.size && groups.reduce((sum, n) => sum + n, 0) === graph.tasks.length;
}
// Only for server-discovered progress changes. Verify the exact incident
// set of every input and output node. This cannot authorize a link edit.
export async function completeProgressLinks(
  repo: Repository,
  graph: EpicGraph,
  checked: Set<string>,
) {
  repo.assertCurrent();
  const touches = (edge: Dependency) =>
    checked.has(edge.predecessorId) || checked.has(edge.successorId);
  const edges =
    checked.size <= 15
      ? await incidentLinks(repo, graph.epic.id, checked)
      : (await readPages<Dependency>(graphDependencies(repo, graph.epic.id))).filter(touches);
  return sameMembers(graph.dependencies.filter(touches), edges);
}

export async function completeLinkSet(repo: Repository, graph: EpicGraph, checked?: Set<string>) {
  repo.assertCurrent();
  // For a small date-only change, verify the exact incoming and outgoing
  // scope at every visited node, and the Epic-wide edge count. Editing a
  // link still needs all edges for cycle detection, including paused ones.
  if (checked && checked.size <= 15 && graph.dependencies.length > 8) {
    const [count, edges] = await Promise.all([
      countQuery(graphDependencies(repo, graph.epic.id)),
      incidentLinks(repo, graph.epic.id, checked),
    ]);
    return (
      count === graph.dependencies.length &&
      sameMembers(
        edges,
        graph.dependencies.filter(
          (d) => checked.has(d.predecessorId) || checked.has(d.successorId),
        ),
      )
    );
  }
  const edges = await readPages<Dependency>(graphDependencies(repo, graph.epic.id));
  return sameMembers(graph.dependencies, edges);
}

export async function verifyGraph(
  repo: Repository,
  tx: Transaction,
  graph: EpicGraph,
  epic: Epic,
  taskIds?: Set<string>,
) {
  if (repo.key !== graph.scope || epic.status !== 'active') throw new ConflictError();
  assertBaseline(epic, graph.epic);
  const tasks = taskIds ? graph.tasks.filter((t) => taskIds.has(t.id)) : graph.tasks;
  const storyIds = new Set(tasks.map((t) => t.storyId));
  const stories = taskIds ? graph.stories.filter((s) => storyIds.has(s.id)) : graph.stories;
  const links = taskIds
    ? graph.dependencies.filter((d) => taskIds.has(d.successorId) || taskIds.has(d.predecessorId))
    : [];
  if (stories.length + tasks.length + links.length > 800)
    throw new Error(
      'Too many related items to verify in one transaction. Narrow the change or split the Epic.',
    );
  if (
    (taskIds && (taskIds.size !== tasks.length || storyIds.size !== stories.length)) ||
    stories.some((s) => s.epicId !== epic.id)
  )
    throw new ConflictError();
  await Promise.all([
    ...stories.map(async (s) => {
      const story = await repo.read<Story>(tx, repo.ref('stories', s.id));
      assertBaseline(story, s);
      if (story.epicId !== epic.id) throw new ConflictError();
    }),
    ...tasks.map(async (t) =>
      assertBaseline(await repo.read<Task>(tx, repo.ref('tasks', t.id)), t),
    ),
    ...links.map(async (edge) => {
      const d = await repo.read<Dependency>(tx, repo.ref('taskDependencies', edge.id));
      if (
        !d.createdAt.isEqual(edge.createdAt) ||
        d.epicId !== epic.id ||
        d.predecessorId !== edge.predecessorId ||
        d.successorId !== edge.successorId
      )
        throw new ConflictError();
    }),
  ]);
}
