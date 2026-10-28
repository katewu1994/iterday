import type { Epic, Story, Task, Workspace } from './types';
export function compareOrder(
  a: { sortOrder: number; id: string },
  b: { sortOrder: number; id: string },
) {
  return a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function storyHiddenReason(story: Story, epics: Epic[]) {
  const epic = epics.find((e) => e.id === story.epicId);
  if (!epic) return 'Epic unavailable';
  if (epic.status === 'archived') return 'Epic archived';
  return story.status === 'archived' ? 'Story archived' : null;
}
export function taskHiddenReason(task: Task, data: Workspace) {
  const story = data.stories.find((s) => s.id === task.storyId);
  if (!story) return 'Story unavailable';
  return storyHiddenReason(story, data.epics) ?? (task.archivedAt ? 'Task archived' : null);
}
export function visibleStories(data: Workspace) {
  return data.stories.filter((s) => !storyHiddenReason(s, data.epics));
}
export function visibleTasks(data: Workspace) {
  return data.tasks.filter((t) => !taskHiddenReason(t, data)).sort(compareOrder);
}
export function taskParents(task: Task, data: Workspace) {
  const story = data.stories.find((s) => s.id === task.storyId);
  return { story, epic: data.epics.find((e) => e.id === story?.epicId) };
}
