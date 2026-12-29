import { serverTimestamp } from 'firebase/firestore';
import {
  assertBaseline,
  cleanTaskInput,
  ConflictError,
  Repository,
  runTransaction,
  type TaskInput,
} from './repository';
import { planOrder, type Placement } from '@/domain/ordering';
import type { Task, TaskStatus } from '@/domain/types';
import { prepareLinkMove, moveLinks, type LinkMove } from './dependency-moves';
import { globalOrderWindow } from './global-task-order';

export async function moveTask(
  repo: Repository,
  baseline: Task,
  target: TaskStatus,
  globalColumn?: Task[],
  placement: Placement = {},
  op = repo.newId(),
) {
  return mutateTask(repo, baseline, target, globalColumn, placement, op);
}

export async function saveTask(
  repo: Repository,
  baseline: Task,
  input: TaskInput,
  target: TaskStatus,
  globalColumn?: Task[],
  op = repo.newId(),
  confirmed?: LinkMove,
) {
  if (target === baseline.status) return repo.editTask(baseline, input, op, confirmed);
  return mutateTask(repo, baseline, target, globalColumn, {}, op, cleanTaskInput(input), confirmed);
}

async function mutateTask(
  repo: Repository,
  baseline: Task,
  target: TaskStatus,
  globalColumn: Task[] | undefined,
  placement: Placement,
  op: string,
  fields?: ReturnType<typeof cleanTaskInput>,
  confirmed?: LinkMove,
) {
  const changingStatus = baseline.status !== target;
  if (!changingStatus && !placement.anchorId && !placement.end) return;
  const column = globalColumn ?? (await globalOrderWindow(repo, baseline, target, placement));
  const plan = planOrder(column, baseline, placement);
  const candidates = [
    ...new Map(
      [baseline, ...plan.guards, ...plan.updates.map((u) => u.task)].map((t) => [t.id, t]),
    ).values(),
  ];
  const affectedStories = new Set(plan.updates.map((u) => u.task.storyId));
  if (fields) affectedStories.add(fields.storyId);
  if (affectedStories.size > 8)
    throw new Error(
      'This reorder spans too many Stories for a single safe write. Choose a different insertion point.',
    );
  const links = fields
    ? await prepareLinkMove(repo, baseline, fields.storyId, confirmed)
    : undefined;
  const epic = await runTransaction(repo, async (tx) => {
    const current = await repo.readTask(tx, baseline);
    if (current.lastOperationId === `move:${op}`) {
      if (current.status !== target || current.archivedAt) throw new ConflictError();
      if (fields) {
        const saved = current;
        if (
          saved.status !== target ||
          saved.archivedAt ||
          saved.title !== fields.title ||
          (saved.description ?? '') !== fields.description ||
          saved.storyId !== fields.storyId ||
          saved.priority !== fields.priority ||
          (saved.dueDate ?? null) !== fields.dueDate ||
          (fields.assigneeUid !== undefined && saved.assigneeUid !== fields.assigneeUid)
        )
          throw new ConflictError();
      }
      return;
    }
    assertBaseline(current, baseline);
    if (current.archivedAt) throw new Error('Restore the task before moving it.');
    const [oldParents, destination] = await Promise.all([
      repo.taskParents(tx, current.storyId),
      fields && fields.storyId !== current.storyId
        ? repo.taskParents(tx, fields.storyId)
        : undefined,
      fields ? repo.checkAssignee(tx, fields.assigneeUid, current.assigneeUid) : undefined,
      ...candidates
        .filter((candidate) => candidate.id !== current.id)
        .map(async (candidate) => {
          const latest = await repo.readTask(tx, candidate);
          assertBaseline(latest, candidate);
          if (
            latest.archivedAt ||
            latest.status !== target ||
            latest.sortOrder !== candidate.sortOrder
          )
            throw new Error('The neighboring tasks changed. Refresh and retry the move.');
          await repo.taskParents(tx, latest.storyId);
        }),
    ]);
    const parents = destination ?? oldParents;
    if (destination) {
      await moveLinks(repo, tx, oldParents.epic, parents.epic, links);
      repo.touchParents(
        tx,
        [oldParents, parents],
        links?.disconnect.length ? 'move:' + op : undefined,
      );
    }
    for (const update of plan.updates) {
      const isMoving = update.task.id === baseline.id;
      tx.update(repo.ref('tasks', update.task.id), {
        ...(isMoving ? fields : {}),
        ...(isMoving ? { lastOperationId: `move:${op}` } : {}),
        sortOrder: update.sortOrder,
        updatedAt: serverTimestamp(),
        ...(isMoving && changingStatus
          ? {
              status: target,
              ...(target === 'doing' &&
              current.firstStartedAt === null &&
              !current.statusChangedAt?.done &&
              !current.completedAt
                ? { firstStartedAt: serverTimestamp() }
                : {}),
              completedAt: target === 'done' ? serverTimestamp() : null,
              [`statusChangedAt.${target}`]: serverTimestamp(),
              ...(target !== 'done' && !current.statusChangedAt?.done && current.completedAt
                ? { 'statusChangedAt.done': current.completedAt }
                : {}),
            }
          : {}),
      });
    }
    return parents.epic;
  });
  if (links?.disconnect.length) await repo.refreshLinked(links.source);
  if (changingStatus && (baseline.status === 'done' || target === 'done'))
    await repo.refreshLinked(epic, [baseline.id]);
}
