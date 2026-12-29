import type { Timestamp } from 'firebase/firestore';
export type TaskStatus = 'todo' | 'doing' | 'done';
export type StoryStatus = 'backlog' | 'active' | 'paused' | 'completed' | 'archived';
export type Priority = 'low' | 'medium' | 'high';
export const epicTagColors = [
  'neutral',
  'blue',
  'teal',
  'sage',
  'lavender',
  'rose',
  'sand',
] as const;
export type EpicTagColor = (typeof epicTagColors)[number];
export const epicTagColorLabels: Record<EpicTagColor, string> = {
  neutral: 'Neutral',
  blue: 'Blue',
  teal: 'Teal',
  sage: 'Sage',
  lavender: 'Lavender',
  rose: 'Rose',
  sand: 'Sand',
};
export interface Entity {
  id: string;
  title: string;
  description?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
export interface Epic extends Entity {
  status: 'active' | 'archived';
  sortOrder: number;
  tagColor?: EpicTagColor;
  scheduleOperationId?: string;
  lastOperationId?: string;
}
export interface Story extends Entity {
  epicId: string;
  status: StoryStatus;
  lastOperationId?: string;
}
export type TaskStatusTimes = Partial<Record<TaskStatus, Timestamp | null>>;
export interface Task extends Entity {
  storyId: string;
  status: TaskStatus;
  priority: Priority;
  dueDate?: string | null;
  assigneeUid?: string | null;
  firstStartedAt?: Timestamp | null;
  plannedStartDate?: string | null;
  plannedFinishDate?: string | null;
  scheduleMode?: 'auto' | 'manual';
  durationWorkdays?: number | null;
  startNoEarlierThan?: string | null;
  sortOrder: number;
  completedAt?: Timestamp | null;
  archivedAt?: Timestamp | null;
  statusChangedAt?: TaskStatusTimes;
  statusTimesVersion?: 1;
  legacyStatusSources?: Partial<Record<TaskStatus, string>>;
  lastOperationId?: string;
}
// Read-only compatibility with records written before per-task status timestamps.
export type ActivityType =
  | 'task_created'
  | 'task_status_changed'
  | 'task_archived'
  | 'story_created'
  | 'story_status_changed'
  | 'task_deleted'
  | 'story_deleted'
  | 'epic_deleted';
export interface ActivityLog {
  id: string;
  type: ActivityType;
  entityId: string;
  storyId?: string;
  epicId?: string;
  titleSnapshot: string;
  fromStatus?: TaskStatus | StoryStatus;
  toStatus?: TaskStatus | StoryStatus;
  occurredAt: Timestamp;
}
export interface Review {
  id: string;
  type: 'daily' | 'weekly';
  periodKey: string;
  achievements?: string;
  blockers?: string;
  notes?: string;
  nextFocus?: string;
  summarySnapshot?: Record<string, unknown>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
export interface Workspace {
  epics: Epic[];
  stories: Story[];
  tasks: Task[];
}
export type EntityKind = 'epic' | 'story' | 'task';
export type AnyEntity = Epic | Story | Task;
export const taskStatuses: TaskStatus[] = ['todo', 'doing', 'done'];
export const storyStatuses: Exclude<StoryStatus, 'archived'>[] = [
  'backlog',
  'active',
  'paused',
  'completed',
];
export const statusLabels: Record<TaskStatus | StoryStatus, string> = {
  todo: 'To Do',
  doing: 'Doing',
  done: 'Done',
  backlog: 'Backlog',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  archived: 'Archived',
};
