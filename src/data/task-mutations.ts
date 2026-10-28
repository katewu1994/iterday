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

export async function moveTask(
  repo: Repository,
  baseline: Task,
  target: TaskStatus,
  globalColumn: Task[],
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
  globalColumn: Task[],
  op = repo.newId(),
) {
  if (target === baseline.status) return repo.editTask(baseline, input);
  return mutateTask(repo, baseline, target, globalColumn, {}, op, cleanTaskInput(input));
}

async function mutateTask(
  repo: Repository,
  baseline: Task,
  target: TaskStatus,
  globalColumn: Task[],
  placement: Placement,
  op: string,
  fields?: ReturnType<typeof cleanTaskInput>,
) {
  const changingStatus = baseline.status !== target;
  if (!changingStatus && !placement.anchorId) return; // Selecting the current state is not a reorder.
  const plan = planOrder(globalColumn, baseline, placement);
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
  await runTransaction(repo.db, async (tx) => {
    if (changingStatus && (await repo.logged(tx, op, 'task_status_changed', baseline.id, target))) {
      if (fields) {
        const saved = await repo.read<Task>(tx, repo.ref('tasks', baseline.id));
        if (
          saved.status !== target ||
          saved.archivedAt ||
          saved.title !== fields.title ||
          (saved.description ?? '') !== fields.description ||
          saved.storyId !== fields.storyId ||
          saved.priority !== fields.priority ||
          (saved.dueDate ?? null) !== fields.dueDate
        )
          throw new ConflictError();
      }
      return;
    }
    const current = await repo.read<Task>(tx, repo.ref('tasks', baseline.id));
    assertBaseline(current, baseline);
    if (current.archivedAt) throw new Error('Restore the task before moving it.');
    const oldParents = await repo.taskParents(tx, current.storyId);
    const parents =
      fields && fields.storyId !== current.storyId
        ? await repo.taskParents(tx, fields.storyId)
        : oldParents;
    for (const candidate of candidates) {
      if (candidate.id === current.id) continue;
      const latest = await repo.read<Task>(tx, repo.ref('tasks', candidate.id));
      assertBaseline(latest, candidate);
      if (latest.archivedAt || latest.status !== target || latest.sortOrder !== candidate.sortOrder)
        throw new Error('The neighboring tasks changed. Refresh and retry the move.');
      await repo.taskParents(tx, latest.storyId);
    }
    if (fields && fields.storyId !== current.storyId) repo.touchParents(tx, [oldParents, parents]);
    for (const update of plan.updates) {
      const isMoving = update.task.id === baseline.id;
      tx.update(repo.ref('tasks', update.task.id), {
        ...(isMoving ? fields : {}),
        sortOrder: update.sortOrder,
        updatedAt: serverTimestamp(),
        ...(isMoving && changingStatus
          ? { status: target, completedAt: target === 'done' ? serverTimestamp() : null }
          : {}),
      });
    }
    if (changingStatus)
      repo.log(tx, op, {
        type: 'task_status_changed',
        entityId: current.id,
        storyId: parents.story.id,
        epicId: parents.epic.id,
        titleSnapshot: fields?.title ?? current.title,
        fromStatus: current.status,
        toStatus: target,
      });
  });
}
