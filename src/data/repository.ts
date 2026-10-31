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
import type {
  AnyEntity,
  Epic,
  EpicTagColor,
  Priority,
  Story,
  StoryStatus,
  Task,
} from '@/domain/types';
import { dateSchema, epicTagColorSchema, titleSchema } from '@/domain/validation';
import { notifyDataChanged, readQuery } from './query-client';
import { chunks } from './queries';

// Bounds the documents an Epic archive transaction re-reads.
export const MAX_EPIC_ARCHIVE_SCOPE = 500;

export class ConflictError extends Error {
  constructor() {
    super(
      'This item changed in another window. Your input is kept. Close and reopen it to review the latest version before trying again.',
    );
  }
}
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
}
export function assertBaseline(current: AnyEntity, baseline: AnyEntity) {
  if (
    current.id !== baseline.id ||
    !current.updatedAt?.isEqual(baseline.updatedAt) ||
    current.status !== baseline.status ||
    ('storyId' in current && (!('storyId' in baseline) || current.storyId !== baseline.storyId))
  )
    throw new ConflictError();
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
  };
}
function requireOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error(
      'The workspace is offline. Reconnect and retry. Your input is kept; nothing was queued.',
    );
}
export async function runTransaction<T>(db: Firestore, operation: (tx: Transaction) => Promise<T>) {
  requireOnline();
  const result = await firestoreTransaction(db, operation);
  notifyDataChanged();
  return result;
}

export class Repository {
  constructor(
    readonly db: Firestore,
    readonly uid: string,
  ) {
    if (!uid) throw new Error('An authenticated owner is required.');
  }
  ref(collectionName: string, id: string) {
    return doc(this.db, 'users', this.uid, collectionName, id);
  }
  newId() {
    return doc(collection(this.db, 'users', this.uid, 'tasks')).id;
  }
  async read<T>(tx: Transaction, ref: DocumentReference): Promise<T> {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This item no longer exists. Refresh the workspace.');
    return { ...snap.data(), id: snap.id } as T;
  }
  async epicParent(tx: Transaction, id: string) {
    const epic = await this.read<Epic>(tx, this.ref('epics', id));
    if (epic.status === 'archived')
      throw new Error('Restore the Epic before changing its descendants.');
    return epic;
  }
  async taskParents(tx: Transaction, storyId: string) {
    const story = await this.read<Story>(tx, this.ref('stories', storyId));
    if (story.status === 'archived')
      throw new Error('Restore the Story before changing its tasks.');
    const epic = await this.epicParent(tx, story.epicId);
    return { story, epic };
  }
  touchParents(tx: Transaction, parents: { epic: Epic; story?: Story }[]) {
    const paths = new Set<string>();
    for (const { epic, story } of parents) {
      paths.add(`epics/${epic.id}`);
      if (story) paths.add(`stories/${story.id}`);
    }
    // A child entering or leaving a group must invalidate pending cascade scopes.
    for (const path of paths) {
      const [collectionName, id] = path.split('/');
      tx.update(this.ref(collectionName, id), { updatedAt: serverTimestamp() });
    }
  }
  async createEpic(input: EpicInput, sortOrder: number, op = this.newId()) {
    const fields = {
      ...clean(input),
      tagColor: epicTagColorSchema.parse(input.tagColor ?? 'neutral'),
    };
    const ref = this.ref('epics', op);
    await runTransaction(this.db, async (tx) => {
      const prior = await tx.get(ref);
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
  async editEpic(baseline: Epic, input: EpicInput) {
    const fields = {
      ...clean(input),
      tagColor: epicTagColorSchema.parse(input.tagColor ?? baseline.tagColor ?? 'neutral'),
    };
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('epics', baseline.id);
      const current = await this.read<Epic>(tx, ref);
      assertBaseline(current, baseline);
      if (current.status === 'archived') throw new Error('Restore this Epic before editing.');
      tx.update(ref, { ...fields, updatedAt: serverTimestamp() });
    });
  }
  // Every Story and Task of the Epic, including archived ones: restoring an archived
  // child does not touch the Epic, so the transaction must re-read it.
  async epicArchiveScope(epicId: string) {
    requireOnline();
    const stories = await readQuery(
      query(
        collection(this.db, 'users', this.uid, 'stories'),
        where('epicId', '==', epicId),
        limit(MAX_EPIC_ARCHIVE_SCOPE + 1),
      ),
    );
    const storyIds = stories.docs.map((snap) => snap.id);
    const tasks = await Promise.all(
      chunks(storyIds).map((ids) =>
        readQuery(
          query(
            collection(this.db, 'users', this.uid, 'tasks'),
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
  async archiveEpic(baseline: Epic, archived: boolean) {
    const scope = archived ? await this.epicArchiveScope(baseline.id) : null;
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('epics', baseline.id);
      const current = await this.read<Epic>(tx, ref);
      // Adding or moving a Story/Task into this Epic touches its updatedAt,
      // so the baseline check also rejects a scope that missed new children.
      assertBaseline(current, baseline);
      const status = archived ? 'archived' : 'active';
      if (current.status === status) return;
      if (scope) {
        const [stories, tasks] = await Promise.all([
          Promise.all(scope.storyIds.map((id) => tx.get(this.ref('stories', id)))),
          Promise.all(scope.taskIds.map((id) => tx.get(this.ref('tasks', id)))),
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
      tx.update(ref, { status, updatedAt: serverTimestamp() });
    });
  }
  async createStory(input: StoryInput, op = this.newId()) {
    const fields = clean(input);
    const ref = this.ref('stories', op);
    await runTransaction(this.db, async (tx) => {
      const prior = await tx.get(ref);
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
  async editStory(baseline: Story, input: StoryInput) {
    const fields = clean(input);
    if (baseline.status === 'archived') throw new Error('Restore this Story before editing.');
    if (input.status !== baseline.status)
      throw new Error('Use the Story status control to change its status.');
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('stories', baseline.id);
      const current = await this.read<Story>(tx, ref);
      assertBaseline(current, baseline);
      const epic = await this.epicParent(tx, current.epicId);
      if (input.epicId !== current.epicId) {
        const destination = await this.epicParent(tx, input.epicId);
        this.touchParents(tx, [{ epic }, { epic: destination }]);
      }
      tx.update(ref, {
        ...fields,
        epicId: input.epicId,
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    });
  }
  async setStoryStatus(baseline: Story, status: StoryStatus, op = this.newId()) {
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('stories', baseline.id);
      const current = await this.read<Story>(tx, ref);
      if (current.lastOperationId === `status:${op}`) {
        if (current.status !== status) throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      await this.epicParent(tx, current.epicId);
      if (current.status === status) return;
      tx.update(ref, { status, lastOperationId: `status:${op}`, updatedAt: serverTimestamp() });
    });
  }
  async createTask(input: TaskInput, sortOrder: number, op = this.newId()) {
    const fields = clean(input);
    const dueDate = dateSchema.parse(input.dueDate ?? '') || null;
    const ref = this.ref('tasks', op);
    await runTransaction(this.db, async (tx) => {
      const prior = await tx.get(ref);
      if (prior.exists()) {
        const existing = prior.data() as Task;
        if (
          existing.title !== fields.title ||
          existing.description !== fields.description ||
          existing.storyId !== input.storyId ||
          existing.priority !== input.priority ||
          existing.dueDate !== dueDate
        )
          throw new ConflictError();
        return;
      }
      const parents = await this.taskParents(tx, input.storyId);
      const { story } = parents;
      this.touchParents(tx, [parents]);
      tx.set(ref, {
        id: op,
        ...fields,
        storyId: story.id,
        priority: input.priority,
        dueDate,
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
  async editTask(baseline: Task, input: TaskInput, op = this.newId()) {
    const fields = cleanTaskInput(input);
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('tasks', baseline.id);
      const current = await this.read<Task>(tx, ref);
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
      const parents = await this.taskParents(tx, current.storyId);
      if (input.storyId !== current.storyId) {
        const destination = await this.taskParents(tx, input.storyId);
        this.touchParents(tx, [parents, destination]);
      }
      tx.update(ref, {
        ...fields,
        lastOperationId: `edit:${op}`,
        updatedAt: serverTimestamp(),
      });
    });
  }
  async archiveTask(baseline: Task, archived: boolean, op = this.newId()) {
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('tasks', baseline.id);
      const current = await this.read<Task>(tx, ref);
      if (current.lastOperationId === `archive:${op}`) {
        if (!!current.archivedAt !== archived) throw new ConflictError();
        return;
      }
      assertBaseline(current, baseline);
      await this.taskParents(tx, current.storyId);
      if (!!current.archivedAt === archived) return;
      tx.update(ref, {
        archivedAt: archived ? serverTimestamp() : null,
        lastOperationId: `archive:${op}`,
        updatedAt: serverTimestamp(),
      });
    });
  }
}
