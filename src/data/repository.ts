import {
  collection,
  doc,
  limit,
  query,
  runTransaction as firestoreTransaction,
  serverTimestamp,
  where,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase/firestore';
import type { Epic, EpicTagColor, Priority, Story, StoryStatus, Task } from '@/domain/types';
import { dateSchema, epicTagColorSchema, titleSchema } from '@/domain/validation';
import { notifyDataChanged, readQuery, readInTransaction, beginReads } from './query-client';
import { chunks } from './queries';
import { activeCatalog } from './active-catalog';
import { normalizePlan, taskPlan, samePlan, type TaskPlan } from '@/domain/scheduling';
import { assertBaseline, ConflictError } from './conflict';
import { prepareLinkMove, moveLinks, type LinkMove } from './dependency-moves';
import { accountId, documentIdPart } from '@/domain/workspaces';

// Bounds the documents an Epic archive transaction re-reads.
export const MAX_EPIC_ARCHIVE_SCOPE = 500;

export { assertBaseline, ConflictError };
export interface TextInput {
  title: string;
  description?: string;
}
export interface StoryInput extends TextInput {
  epicId: string;
  status: Exclude<StoryStatus, 'archived'>;
}
export interface EpicInput extends TextInput {
  tagColor?: EpicTagColor;
}
export interface TaskInput extends TextInput {
  storyId: string;
  priority: Priority;
  dueDate?: string | null;
  assigneeUid?: string | null;
}
function clean(input: TextInput) {
  const title = titleSchema.parse(input.title);
  const description = input.description?.trim() ?? '';
  if (description.length > 10000)
    throw new Error('Description must be 10,000 characters or fewer.');
  return { title, description };
}
export function cleanTaskInput(input: TaskInput) {
  return {
    ...clean(input),
    storyId: input.storyId,
    priority: input.priority,
    dueDate: dateSchema.parse(input.dueDate ?? '') || null,
    ...(input.assigneeUid === undefined ? {} : { assigneeUid: input.assigneeUid }),
  };
}
function requireOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error(
      'The workspace is offline. Reconnect and retry. Your input is kept; nothing was queued.',
    );
}
export async function runTransaction<T>(
  repo: Repository,
  operation: (tx: Transaction) => Promise<T>,
) {
  requireOnline();
  repo.assertCurrent();
  const result = await firestoreTransaction(repo.db, async (tx) => {
    beginReads(tx);
    repo.assertCurrent();
    const value = await operation(tx);
    repo.assertCurrent();
    return value;
  });
  notifyDataChanged(repo);
  return result;
}

export interface ScheduleNotice {
  epicId: string;
  message: string;
  failed: boolean;
}
export class Repository {
  constructor(
    readonly db: Firestore,
    readonly uid: string,
    readonly teamId: string | null = null,
    private readonly isCurrent: () => boolean = () => true,
    private readonly onSchedule?: (notice: ScheduleNotice) => void,
    readonly planningMode: 'full' | 'schedule' | 'read-only' = 'full',
    readonly defaultName: string = uid,
  ) {
    if (!uid) throw new Error('An authenticated account is required.');
    documentIdPart(uid);
    if (teamId !== null) documentIdPart(teamId);
  }

  get key() {
    return JSON.stringify([this.uid, this.teamId]);
  }
  get base() {
    return this.teamId ? `/t/${encodeURIComponent(this.teamId)}` : '';
  }
  assertCurrent() {
    if (!this.isCurrent()) throw new Error('The account or workspace changed. Reopen this item.');
  }
  // Status timestamps only become known after commit. A failed follow-up
  // must never report a committed status change as an unsuccessful edit.
  async refreshLinked(
    epic: Pick<Epic, 'id' | 'scheduleOperationId'> | undefined,
    taskIds?: string[],
  ) {
    if (!epic?.scheduleOperationId || this.planningMode === 'read-only') return;
    try {
      this.assertCurrent();
      const { rescheduleProgress } = await import('./scheduling');
      const result = await rescheduleProgress(this, epic.id, taskIds);
      if (result && this.isCurrent() && (result.changes.length || result.warnings.size))
        this.onSchedule?.({
          epicId: epic.id,
          failed: false,
          message: [
            result.changes.length
              ? 'Schedule updated for ' + result.changes.length + ' task(s).'
              : '',
            result.warnings.size
              ? 'Review ' + result.warnings.size + ' scheduling warning(s).'
              : '',
          ]
            .filter(Boolean)
            .join(' '),
        });
    } catch {
      if (this.isCurrent())
        this.onSchedule?.({
          epicId: epic.id,
          failed: true,
          message: 'Your change was saved. Open Gantt to retry the schedule update.',
        });
    }
  }
  collection(name: string) {
    documentIdPart(name);
    if (this.teamId) {
      if (name === 'activity_logs') throw new Error('Legacy logs are personal only.');
      if (name === 'reviews')
        return collection(this.db, 'users', this.uid, 'teamJournals', this.teamId, 'reviews');
      return collection(this.db, 'teams', this.teamId, name);
    }
    return collection(this.db, 'users', this.uid, name);
  }
  ref(collectionName: string, id: string) {
    return doc(this.collection(collectionName), documentIdPart(id));
  }
  newId() {
    return doc(this.collection('tasks')).id;
  }
  async checkAssignee(tx: Transaction, value: string | null | undefined, previous?: string | null) {
    if (!this.teamId) {
      if (value != null) throw new Error('Only team tasks can be assigned.');
      return;
    }
    if (value == null || value === previous) return;
    if (
      accountId.parse(value) !== value ||
      !(await readInTransaction(tx, this.ref('teamMembers', value))).exists()
    )
      throw new Error('Choose a current member of this team.');
  }
  async read<T>(tx: Transaction, ref: DocumentReference): Promise<T> {
    const snap = await readInTransaction(tx, ref);
    if (!snap.exists()) throw new Error('This item no longer exists. Refresh the workspace.');
    return { ...snap.data(), id: snap.id } as T;
  }
  async epicParent(tx: Transaction, id: string) {
    const epic = await this.read<Epic>(tx, this.ref('epics', id));
    if (epic.status === 'archived')
      throw new Error('Restore the Epic before changing its descendants.');
    return epic;
  }
  // Parallelize the common Task / Story / Epic read round trip. The server
  // result for the Story below always selects the authoritative Epic. A move
  // between the last listener result and this attempt simply needs one more
  // read. Missing old parents must not break a successful operation retry.
  async readTaskContext(tx: Transaction, id: string, storyId: string) {
    const epicId = activeCatalog(this)?.get(storyId);
    const [task] = await Promise.all([
      readInTransaction(tx, this.ref('tasks', id)),
      ...(epicId
        ? [
            readInTransaction(tx, this.ref('stories', storyId)),
            readInTransaction(tx, this.ref('epics', epicId)),
          ]
        : []),
    ]);
    return task;
  }
  async readTask(tx: Transaction, task: Task) {
    const snapshot = await this.readTaskContext(tx, task.id, task.storyId);
    if (!snapshot.exists()) throw new Error('This item no longer exists. Refresh the workspace.');
    return { ...snapshot.data(), id: snapshot.id } as Task;
  }
  async taskParents(tx: Transaction, storyId: string) {
    const story = await this.read<Story>(tx, this.ref('stories', storyId));
    if (story.status === 'archived')
      throw new Error('Restore the Story before changing its tasks.');
    const epic = await this.epicParent(tx, story.epicId);
    return { story, epic };
  }
  touchParents(
    tx: Transaction,
    parents: { epic: Epic; story?: Story }[],
    scheduleOperationId?: string,
  ) {
    const paths = new Set<string>();
    for (const { epic, story } of parents) {
      paths.add(`epics/${epic.id}`);
      if (story) paths.add(`stories/${story.id}`);
    }
    // A child entering or leaving a group must invalidate pending cascade scopes.
    for (const path of paths) {
      const [collectionName, id] = path.split('/');
      tx.update(this.ref(collectionName, id), {
        updatedAt: serverTimestamp(),
        ...(scheduleOperationId && collectionName === 'epics' ? { scheduleOperationId } : {}),
      });
    }
  }
  async createEpic(input: EpicInput, sortOrder: number, op = this.newId()) {
    const fields = {
      ...clean(input),
      tagColor: epicTagColorSchema.parse(input.tagColor ?? 'neutral'),
    };
    const ref = this.ref('epics', op);
    await runTransaction(this, async (tx) => {
      const prior = await readInTransaction(tx, ref);
      if (prior.exists()) {
        if (
          prior.data().title !== fields.title ||
          prior.data().description !== fields.description ||
          (prior.data().tagColor ?? 'neutral') !== fields.tagColor
        )
          throw new ConflictError();
        return;
      }
      tx.set(ref, {
        id: op,
        ...fields,
        status: 'active',
        sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return op;
  }
  async editEpic(baseline: Epic, input: EpicInput, op = this.newId()) {
    const fields = {
      ...clean(input),
      tagColor: epicTagColorSchema.parse(input.tagColor ?? baseline.tagColor ?? 'neutral'),
    };
    await runTransaction(this, async (tx) => {
      const ref = this.ref('epics', baseline.id);
      const current = await this.read<Epic>(tx, ref);
      if (current.lastOperationId === 'edit:' + op) {
        if (
          current.status !== 'active' ||
          current.title !== fields.title ||
          current.description !== fields.description ||
          current.tagColor !== fields.tagColor
        )
          throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      if (current.status === 'archived') throw new Error('Restore this Epic before editing.');
      tx.update(ref, { ...fields, updatedAt: serverTimestamp(), lastOperationId: 'edit:' + op });
    });
  }
  // Every Story and Task of the Epic, including archived ones: restoring an archived
  // child does not touch the Epic, so the transaction must re-read it.
  async epicArchiveScope(epicId: string) {
    requireOnline();
    const stories = await readQuery(
      query(
        this.collection('stories'),
        where('epicId', '==', epicId),
        limit(MAX_EPIC_ARCHIVE_SCOPE + 1),
      ),
    );
    const storyIds = stories.docs.map((snap) => snap.id);
    const tasks = await Promise.all(
      chunks(storyIds).map((ids) =>
        readQuery(
          query(
            this.collection('tasks'),
            where('storyId', 'in', ids),
            limit(MAX_EPIC_ARCHIVE_SCOPE + 1),
          ),
        ),
      ),
    );
    const taskIds = tasks.flatMap((snapshot) => snapshot.docs.map((snap) => snap.id));
    if (storyIds.length + taskIds.length > MAX_EPIC_ARCHIVE_SCOPE)
      throw new Error(
        'This Epic has too many Stories and Tasks to check in one operation. Delete some first.',
      );
    return { storyIds, taskIds };
  }
  async archiveEpic(baseline: Epic, archived: boolean, op = this.newId()) {
    const scope = archived ? await this.epicArchiveScope(baseline.id) : null;
    await runTransaction(this, async (tx) => {
      const ref = this.ref('epics', baseline.id);
      const current = await this.read<Epic>(tx, ref);
      // Adding or moving a Story/Task into this Epic touches its updatedAt,
      // so the baseline check also rejects a scope that missed new children.
      const status = archived ? 'archived' : 'active';
      if (current.lastOperationId === 'archive:' + op) {
        if (current.status !== status) throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      if (current.status === status) return;
      if (scope) {
        const [stories, tasks] = await Promise.all([
          Promise.all(scope.storyIds.map((id) => readInTransaction(tx, this.ref('stories', id)))),
          Promise.all(scope.taskIds.map((id) => readInTransaction(tx, this.ref('tasks', id)))),
        ]);
        const storyIds = new Set<string>();
        let openStories = 0;
        for (const snap of stories) {
          if (!snap.exists()) continue;
          const story = snap.data() as Story;
          if (story.epicId !== baseline.id) throw new ConflictError();
          storyIds.add(snap.id);
          if (story.status !== 'archived' && story.status !== 'completed') openStories++;
        }
        let openTasks = 0;
        for (const snap of tasks) {
          if (!snap.exists()) continue;
          const task = snap.data() as Task;
          if (!storyIds.has(task.storyId)) throw new ConflictError();
          if (!task.archivedAt && task.status !== 'done') openTasks++;
        }
        const open = [
          openTasks && `${openTasks} task${openTasks === 1 ? ' is' : 's are'} not Done`,
          openStories &&
            `${openStories} Stor${openStories === 1 ? 'y is' : 'ies are'} not Completed`,
        ].filter(Boolean);
        if (open.length)
          throw new Error(
            `Finish this Epic before archiving it: ${open.join(' and ')}. Complete or archive them first.`,
          );
      }
      tx.update(ref, { status, updatedAt: serverTimestamp(), lastOperationId: 'archive:' + op });
    });
    if (!archived) await this.refreshLinked(baseline);
  }
  async createStory(input: StoryInput, op = this.newId()) {
    const fields = clean(input);
    const ref = this.ref('stories', op);
    await runTransaction(this, async (tx) => {
      const prior = await readInTransaction(tx, ref);
      if (prior.exists()) {
        const existing = prior.data() as Story;
        if (
          existing.title !== fields.title ||
          existing.description !== fields.description ||
          existing.epicId !== input.epicId ||
          existing.status !== input.status
        )
          throw new ConflictError();
        return;
      }
      const epic = await this.epicParent(tx, input.epicId);
      this.touchParents(tx, [{ epic }]);
      tx.set(ref, {
        id: op,
        ...fields,
        epicId: input.epicId,
        status: input.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return op;
  }
  async editStory(baseline: Story, input: StoryInput, confirmed?: LinkMove, op = this.newId()) {
    const fields = clean(input);
    if (baseline.status === 'archived') throw new Error('Restore this Story before editing.');
    if (input.status !== baseline.status)
      throw new Error('Use the Story status control to change its status.');
    const plan = await prepareLinkMove(this, baseline, input.epicId, confirmed);
    await runTransaction(this, async (tx) => {
      const ref = this.ref('stories', baseline.id);
      const current = await this.read<Story>(tx, ref);
      if (current.lastOperationId === 'edit:' + op) {
        if (
          current.title !== fields.title ||
          current.description !== fields.description ||
          current.epicId !== input.epicId ||
          current.status !== input.status
        )
          throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      const epic = await this.epicParent(tx, current.epicId);
      if (input.epicId !== current.epicId) {
        const destination = await this.epicParent(tx, input.epicId);
        await moveLinks(this, tx, epic, destination, plan);
        this.touchParents(
          tx,
          [{ epic }, { epic: destination }],
          plan && (plan.keep.length || plan.disconnect.length) ? 'move:' + op : undefined,
        );
      }
      tx.update(ref, {
        ...fields,
        epicId: input.epicId,
        status: input.status,
        lastOperationId: 'edit:' + op,
        updatedAt: serverTimestamp(),
      });
    });
    if (plan?.disconnect.length) await this.refreshLinked(plan.source);
    if (plan?.keep.length)
      await this.refreshLinked({ id: plan.destinationId, scheduleOperationId: 'move:' + op }, [
        ...new Set(plan.keep.map((edge) => edge.successorId)),
      ]);
  }
  async setStoryStatus(baseline: Story, status: StoryStatus, op = this.newId()) {
    const epic = await runTransaction(this, async (tx) => {
      const ref = this.ref('stories', baseline.id);
      const current = await this.read<Story>(tx, ref);
      if (current.lastOperationId === `status:${op}`) {
        if (current.status !== status) throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      const parent = await this.epicParent(tx, current.epicId);
      if (current.status === status) return;
      tx.update(ref, { status, lastOperationId: `status:${op}`, updatedAt: serverTimestamp() });
      return parent;
    });
    if (status === 'archived' || baseline.status === 'archived') await this.refreshLinked(epic);
  }
  async createTask(input: TaskInput & { plan?: TaskPlan }, sortOrder: number, op = this.newId()) {
    const fields = clean(input);
    const dueDate = dateSchema.parse(input.dueDate ?? '') || null;
    const plan = input.plan ? normalizePlan(input.plan) : undefined;
    const ref = this.ref('tasks', op);
    await runTransaction(this, async (tx) => {
      const prior = await this.readTaskContext(tx, op, input.storyId);
      if (prior.exists()) {
        const existing = prior.data() as Task;
        if (
          existing.title !== fields.title ||
          existing.description !== fields.description ||
          existing.storyId !== input.storyId ||
          existing.priority !== input.priority ||
          (plan && !samePlan(taskPlan(existing), plan)) ||
          existing.dueDate !== dueDate ||
          (existing.assigneeUid ?? null) !== (input.assigneeUid ?? null)
        )
          throw new ConflictError();
        return;
      }
      const [parents] = await Promise.all([
        this.taskParents(tx, input.storyId),
        this.checkAssignee(tx, input.assigneeUid),
      ]);
      const { story } = parents;
      this.touchParents(tx, [parents]);
      tx.set(ref, {
        id: op,
        ...fields,
        storyId: story.id,
        priority: input.priority,
        dueDate,
        ...(this.teamId ? { assigneeUid: input.assigneeUid ?? null } : {}),
        firstStartedAt: null,
        ...plan,
        status: 'todo',
        statusChangedAt: { todo: serverTimestamp(), doing: null, done: null },
        statusTimesVersion: 1,
        sortOrder,
        completedAt: null,
        archivedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return op;
  }
  async editTask(baseline: Task, input: TaskInput, op = this.newId(), confirmed?: LinkMove) {
    const plan = await prepareLinkMove(this, baseline, input.storyId, confirmed);
    const fields = cleanTaskInput(input);
    await runTransaction(this, async (tx) => {
      const ref = this.ref('tasks', baseline.id);
      const current = await this.readTask(tx, baseline);
      if (current.lastOperationId === `edit:${op}`) {
        if (
          current.status !== baseline.status ||
          current.archivedAt ||
          Object.entries(fields).some(([key, value]) => current[key as keyof Task] !== value)
        )
          throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      if (current.archivedAt) throw new Error('Restore this task before editing.');
      const [parents, destination] = await Promise.all([
        this.taskParents(tx, current.storyId),
        input.storyId !== current.storyId ? this.taskParents(tx, input.storyId) : undefined,
        this.checkAssignee(tx, fields.assigneeUid, current.assigneeUid),
      ]);
      if (destination) {
        await moveLinks(this, tx, parents.epic, destination.epic, plan);
        this.touchParents(
          tx,
          [parents, destination],
          plan?.disconnect.length ? 'move:' + op : undefined,
        );
      }
      tx.update(ref, {
        ...fields,
        lastOperationId: `edit:${op}`,
        updatedAt: serverTimestamp(),
      });
    });
    if (plan?.disconnect.length) await this.refreshLinked(plan.source);
  }
  async archiveTask(baseline: Task, archived: boolean, op = this.newId()) {
    const parent = await runTransaction(this, async (tx) => {
      const ref = this.ref('tasks', baseline.id);
      const current = await this.readTask(tx, baseline);
      if (current.lastOperationId === `archive:${op}`) {
        if (!!current.archivedAt !== archived) throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      const { epic } = await this.taskParents(tx, current.storyId);
      if (!!current.archivedAt === archived) return;
      tx.update(ref, {
        archivedAt: archived ? serverTimestamp() : null,
        lastOperationId: `archive:${op}`,
        updatedAt: serverTimestamp(),
      });
      return epic;
    });
    await this.refreshLinked(parent, [baseline.id]);
  }
}
