import {
  collection,
  doc,
  runTransaction as firestoreTransaction,
  serverTimestamp,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase/firestore';
import type {
  ActivityLog,
  ActivityType,
  AnyEntity,
  Epic,
  EpicTagColor,
  Priority,
  Story,
  StoryStatus,
  Task,
} from '@/domain/types';
import { dateSchema, epicTagColorSchema, titleSchema } from '@/domain/validation';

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
export async function runTransaction<T>(db: Firestore, operation: (tx: Transaction) => Promise<T>) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error(
      'The workspace is offline. Reconnect and retry. Your input is kept; nothing was queued.',
    );
  return firestoreTransaction(db, operation);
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
    return doc(collection(this.db, 'users', this.uid, 'activity_logs')).id;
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
  async logged(
    tx: Transaction,
    op: string,
    type: ActivityType,
    entityId: string,
    toStatus?: string,
  ) {
    const prior = await tx.get(this.ref('activity_logs', op));
    if (!prior.exists()) return false;
    const log = prior.data();
    if (
      log.type !== type ||
      log.entityId !== entityId ||
      (toStatus !== undefined && log.toStatus !== toStatus)
    )
      throw new Error(
        'This operation ID was already used for a different change. Reopen the form.',
      );
    return true;
  }
  log(tx: Transaction, op: string, values: Omit<ActivityLog, 'id' | 'occurredAt'>) {
    tx.set(this.ref('activity_logs', op), { ...values, id: op, occurredAt: serverTimestamp() });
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
  async archiveEpic(baseline: Epic, archived: boolean) {
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('epics', baseline.id);
      const current = await this.read<Epic>(tx, ref);
      assertBaseline(current, baseline);
      const status = archived ? 'archived' : 'active';
      if (current.status !== status) tx.update(ref, { status, updatedAt: serverTimestamp() });
    });
  }
  async createStory(input: StoryInput, op = this.newId()) {
    const fields = clean(input);
    const ref = this.ref('stories', op);
    await runTransaction(this.db, async (tx) => {
      if (await this.logged(tx, op, 'story_created', op)) {
        const existing = await this.read<Story>(tx, ref);
        if (
          existing.title !== fields.title ||
          existing.description !== fields.description ||
          existing.epicId !== input.epicId
        )
          throw new ConflictError();
        return;
      }
      const epic = await this.epicParent(tx, input.epicId);
      if ((await tx.get(ref)).exists()) throw new ConflictError();
      this.touchParents(tx, [{ epic }]);
      tx.set(ref, {
        id: op,
        ...fields,
        epicId: input.epicId,
        status: input.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      this.log(tx, op, {
        type: 'story_created',
        entityId: op,
        storyId: op,
        epicId: input.epicId,
        titleSnapshot: fields.title,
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
      if (await this.logged(tx, op, 'story_status_changed', baseline.id, status)) return;
      const ref = this.ref('stories', baseline.id);
      const current = await this.read<Story>(tx, ref);
      assertBaseline(current, baseline);
      await this.epicParent(tx, current.epicId);
      if (current.status === status) return;
      tx.update(ref, { status, updatedAt: serverTimestamp() });
      this.log(tx, op, {
        type: 'story_status_changed',
        entityId: current.id,
        storyId: current.id,
        epicId: current.epicId,
        titleSnapshot: current.title,
        fromStatus: current.status,
        toStatus: status,
      });
    });
  }
  async createTask(input: TaskInput, sortOrder: number, op = this.newId()) {
    const fields = clean(input);
    const dueDate = dateSchema.parse(input.dueDate ?? '') || null;
    const ref = this.ref('tasks', op);
    await runTransaction(this.db, async (tx) => {
      if (await this.logged(tx, op, 'task_created', op)) {
        const existing = await this.read<Task>(tx, ref);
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
      if ((await tx.get(ref)).exists()) throw new ConflictError();
      this.touchParents(tx, [parents]);
      tx.set(ref, {
        id: op,
        ...fields,
        storyId: story.id,
        priority: input.priority,
        dueDate,
        status: 'todo',
        sortOrder,
        completedAt: null,
        archivedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      this.log(tx, op, {
        type: 'task_created',
        entityId: op,
        storyId: story.id,
        epicId: story.epicId,
        titleSnapshot: fields.title,
      });
    });
    return op;
  }
  async editTask(baseline: Task, input: TaskInput) {
    const fields = cleanTaskInput(input);
    await runTransaction(this.db, async (tx) => {
      const ref = this.ref('tasks', baseline.id);
      const current = await this.read<Task>(tx, ref);
      assertBaseline(current, baseline);
      if (current.archivedAt) throw new Error('Restore this task before editing.');
      const parents = await this.taskParents(tx, current.storyId);
      if (input.storyId !== current.storyId) {
        const destination = await this.taskParents(tx, input.storyId);
        this.touchParents(tx, [parents, destination]);
      }
      tx.update(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    });
  }
  async archiveTask(baseline: Task, archived: boolean, op = this.newId()) {
    await runTransaction(this.db, async (tx) => {
      if (archived && (await this.logged(tx, op, 'task_archived', baseline.id))) return;
      const ref = this.ref('tasks', baseline.id);
      const current = await this.read<Task>(tx, ref);
      assertBaseline(current, baseline);
      const { story } = await this.taskParents(tx, current.storyId);
      if (!!current.archivedAt === archived) return;
      tx.update(ref, {
        archivedAt: archived ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
      if (archived)
        this.log(tx, op, {
          type: 'task_archived',
          entityId: current.id,
          storyId: story.id,
          epicId: story.epicId,
          titleSnapshot: current.title,
        });
    });
  }
}
