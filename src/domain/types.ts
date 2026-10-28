import type { Timestamp } from 'firebase/firestore';
export type TaskStatus = 'todo' | 'doing' | 'done';
export type StoryStatus = 'backlog' | 'active' | 'paused' | 'completed' | 'archived';
export type Priority = 'low' | 'medium' | 'high';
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
}
export interface Story extends Entity {
  epicId: string;
  status: StoryStatus;
}
export interface Task extends Entity {
  storyId: string;
  status: TaskStatus;
  priority: Priority;
  dueDate?: string | null;
  sortOrder: number;
  completedAt?: Timestamp | null;
  archivedAt?: Timestamp | null;
}
export type ActivityType =
  | 'task_created'
  | 'task_status_changed'
  | 'task_archived'
  | 'story_created'
  | 'story_status_changed';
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
