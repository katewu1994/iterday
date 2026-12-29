import { readInTransaction } from './query-client';
import { deleteField, serverTimestamp, type Transaction } from 'firebase/firestore';
import type { Epic, Task } from '@/domain/types';
import {
  hasScheduleChanges,
  planKeys,
  previewSchedule,
  samePlan,
  taskPlan,
  type Dependency,
  type Link,
  type SchedulePreview,
} from '@/domain/scheduling';
import {
  assertBaseline as assertUnchanged,
  ConflictError,
  runTransaction,
  type Repository,
} from './repository';
import { completeLinkSet, completeProgressLinks, readLinkedGraph, verifyGraph } from './epic-graph';

export interface AppliedSchedule {
  preview: SchedulePreview;
  operationId: string;
}
function verifyScope(repo: Repository, preview: SchedulePreview) {
  if (preview.graph.scope !== repo.key || preview.graph.epic.status !== 'active')
    throw new ConflictError();
  const writes = preview.changes.length + preview.added.length + preview.removed.length;
  if (writes > 400)
    throw new Error(
      'This would change over 400 items at once. Narrow the change. Nothing has been saved.',
    );
}
function writeLinks(repo: Repository, tx: Transaction, added: Link[], removed: Link[]) {
  for (const edge of removed) tx.delete(repo.ref('taskDependencies', edge.id));
  for (const edge of added)
    tx.set(repo.ref('taskDependencies', edge.id), {
      ...edge,
      createdAt: serverTimestamp(),
      createdBy: repo.uid,
    });
}
async function verifyReceipt(
  repo: Repository,
  tx: Transaction,
  epic: Epic,
  preview: SchedulePreview,
  receipt: string,
  undo = false,
) {
  if (epic.status !== 'active' || epic.scheduleOperationId !== receipt) throw new ConflictError();
  const present = undo ? preview.removed : preview.added;
  const absent = undo ? preview.added : preview.removed;
  await Promise.all([
    ...preview.changes.map(async (change) => {
      const row = await repo.read<Task>(tx, repo.ref('tasks', change.task.id));
      if (
        row.lastOperationId !== receipt ||
        !row.updatedAt.isEqual(epic.updatedAt) ||
        !samePlan(taskPlan(row), undo ? change.before : change.after)
      )
        throw new ConflictError();
    }),
    ...present.map(async (edge) => {
      const row = await repo.read<Dependency>(tx, repo.ref('taskDependencies', edge.id));
      if (
        row.epicId !== epic.id ||
        !row.createdAt.isEqual(epic.updatedAt) ||
        row.createdBy !== repo.uid ||
        row.predecessorId !== edge.predecessorId ||
        row.successorId !== edge.successorId
      )
        throw new ConflictError();
    }),
    ...absent.map(async (edge) => {
      if ((await readInTransaction(tx, repo.ref('taskDependencies', edge.id))).exists())
        throw new ConflictError();
    }),
  ]);
}
// Production Rules also limit related document reads. The exact number
// depends on per-request caching, so do not silently omit rows or split a
// long chain if the service refuses a large atomic write.
function reportScope(error: unknown, preview: SchedulePreview): never {
  const stories = new Set(preview.changes.map((c) => c.task.storyId));
  const targets = new Set(preview.added.flatMap((d) => [d.predecessorId, d.successorId]));
  const count = preview.changes.length + preview.added.length + preview.removed.length;
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    (error.code === 'resource-exhausted' ||
      (error.code === 'permission-denied' && (stories.size + targets.size > 12 || count > 100)))
  ) {
    throw new Error(
      'Could not apply ' +
        count +
        ' changes in one transaction. Verify workspace access and service limits, then retry or narrow the scope. No partial schedule was written.',
      { cause: error },
    );
  }
  throw error;
}
export async function applySchedule(
  repo: Repository,
  preview: SchedulePreview,
  operationId = repo.newId(),
): Promise<AppliedSchedule> {
  return commitSchedule(repo, preview, operationId, 'interactive');
}

async function commitSchedule(
  repo: Repository,
  preview: SchedulePreview,
  operationId: string,
  source: 'interactive' | 'progress',
): Promise<AppliedSchedule> {
  verifyScope(repo, preview);
  if (!hasScheduleChanges(preview)) throw new Error('No schedule changes to save.');
  const graph = preview.graph;
  const receipt = `schedule:${operationId}`;
  const epicRef = repo.ref('epics', graph.epic.id);
  const changingLinks = preview.added.length > 0 || preview.removed.length > 0;
  if (source === 'progress' && changingLinks) throw new ConflictError();
  const complete =
    source === 'progress'
      ? await completeProgressLinks(repo, graph, preview.checked)
      : await completeLinkSet(repo, graph, changingLinks ? undefined : preview.checked);
  await runTransaction(repo, async (tx) => {
    const epic = await repo.read<Epic>(tx, epicRef);
    if (epic.scheduleOperationId === receipt)
      return verifyReceipt(repo, tx, epic, preview, receipt);
    if (!complete) throw new ConflictError();
    await Promise.all([
      verifyGraph(repo, tx, graph, epic, preview.checked),
      ...preview.added.map(async (edge) => {
        if ((await readInTransaction(tx, repo.ref('taskDependencies', edge.id))).exists())
          throw new ConflictError();
      }),
    ]);
    tx.update(epicRef, { updatedAt: serverTimestamp(), scheduleOperationId: receipt });
    for (const change of preview.changes) {
      tx.update(repo.ref('tasks', change.task.id), {
        ...change.after,
        updatedAt: serverTimestamp(),
        lastOperationId: receipt,
      });
    }
    writeLinks(repo, tx, preview.added, preview.removed);
  }).catch((e) => reportScope(e, preview));
  return { preview, operationId };
}

// Undo is a new guarded transaction. Old tasks with no schedule fields return
// to that exact representation. Unrelated edits never get written back.
export async function undoSchedule(
  repo: Repository,
  applied: AppliedSchedule,
  operationId = repo.newId(),
) {
  const { preview } = applied;
  verifyScope(repo, preview);
  const graph = preview.graph;
  const receipt = `undo:${operationId}`;
  const epicRef = repo.ref('epics', graph.epic.id);
  await runTransaction(repo, async (tx) => {
    const epic = await repo.read<Epic>(tx, epicRef);
    if (epic.scheduleOperationId === receipt)
      return verifyReceipt(repo, tx, epic, preview, receipt, true);
    await verifyReceipt(repo, tx, epic, preview, `schedule:${applied.operationId}`);
    const unchanged = new Set(preview.checked);
    for (const { task } of preview.changes) unchanged.delete(task.id);
    const parents = new Set(
      graph.tasks.filter((t) => preview.checked.has(t.id)).map((t) => t.storyId),
    );
    await Promise.all([
      ...graph.stories
        .filter((s) => parents.has(s.id))
        .map(async (s) =>
          assertUnchanged(await repo.read<typeof s>(tx, repo.ref('stories', s.id)), s),
        ),
      ...graph.tasks
        .filter((t) => unchanged.has(t.id))
        .map(async (t) => assertUnchanged(await repo.read<Task>(tx, repo.ref('tasks', t.id)), t)),
    ]);
    tx.update(epicRef, { updatedAt: serverTimestamp(), scheduleOperationId: receipt });
    for (const { task } of preview.changes) {
      const previous = Object.fromEntries(
        planKeys.map((k) => [k, k in task ? task[k] : deleteField()]),
      );
      tx.update(repo.ref('tasks', task.id), {
        ...previous,
        updatedAt: serverTimestamp(),
        lastOperationId: receipt,
      });
    }
    writeLinks(repo, tx, preview.removed, preview.added);
  }).catch((e) => reportScope(e, preview));
}

export async function rescheduleProgress(repo: Repository, epicId: string, taskIds?: string[]) {
  const graph = await readLinkedGraph(repo, epicId, taskIds);
  if (!graph) return;
  const preview = previewSchedule(graph, undefined, taskIds);
  if (hasScheduleChanges(preview)) await commitSchedule(repo, preview, repo.newId(), 'progress');
  return preview;
}
