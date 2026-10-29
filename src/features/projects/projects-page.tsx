import { useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Layers3,
  Circle,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { TaskStatusTimes } from '@/components/task-status-times';
import { EmptyState, ErrorMessage } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import { compareOrder, storyHiddenReason, taskHiddenReason } from '@/domain/selectors';
import {
  statusLabels,
  storyStatuses,
  type AnyEntity,
  type EntityKind,
  type Story,
  type Task,
} from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { EntityEditor, type EditorTarget } from './entity-editor';
import { ArchiveDialog, type ArchiveTarget } from './archive-dialog';
import { DeleteDialog } from './delete-dialog';
import type { DeletionTarget } from '@/data/entity-deletion';

export default function ProjectsPage() {
  const { data, repo } = useWorkspace();
  const [showArchived, setShowArchived] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [details, setDetails] = useState<Task | null>(null);
  const [archive, setArchive] = useState<ArchiveTarget | null>(null);
  const [deletion, setDeletion] = useState<DeletionTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  function toggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function changeStory(story: Story, status: Story['status']) {
    setBusy(story.id);
    setError(null);
    try {
      await repo.setStoryStatus(story, status);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  function actions(kind: EntityKind, entity: AnyEntity, hidden: string | null) {
    const archived = 'archivedAt' in entity ? !!entity.archivedAt : entity.status === 'archived';
    const ancestorHidden = hidden && hidden !== `${kind[0].toUpperCase() + kind.slice(1)} archived`;
    return (
      <div className="item-actions">
        {!hidden && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Edit ${entity.title}`}
            onClick={() => setEditor({ kind, entity })}
          >
            <Pencil />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          disabled={!!ancestorHidden}
          aria-label={`${archived ? 'Restore' : 'Archive'} ${entity.title}`}
          title={ancestorHidden ? 'Restore the parent first' : undefined}
          onClick={() => setArchive({ kind, entity, restore: archived })}
        >
          {archived ? <RotateCcw /> : <Archive />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="delete-action"
          aria-label={`Delete ${entity.title} permanently`}
          title="Delete permanently"
          onClick={() => setDeletion({ kind, entity })}
        >
          <Trash2 />
        </Button>
      </div>
    );
  }
  const epics = data.epics.filter((e) => showArchived || e.status === 'active').sort(compareOrder);
  return (
    <>
      <header className="page-header">
        <div>
          <h1>Projects</h1>
        </div>
        <Button onClick={() => setEditor({ kind: 'epic' })}>
          <Plus />
          New Epic
        </Button>
      </header>
      <div className="section-toolbar">
        <span className="muted">
          {data.epics.filter((e) => e.status === 'active').length} active Epics
        </span>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Show archived
        </label>
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!epics.length ? (
        <div className="panel">
          <EmptyState
            title={showArchived ? 'No projects yet' : 'No active Epics'}
            action={
              <Button onClick={() => setEditor({ kind: 'epic' })}>
                <Plus />
                Create your first Epic
              </Button>
            }
          >
            Create an Epic, then add Stories and Tasks.
          </EmptyState>
        </div>
      ) : (
        <div className="project-list">
          {epics.map((epic) => {
            const stories = data.stories
              .filter(
                (s) => s.epicId === epic.id && (showArchived || !storyHiddenReason(s, data.epics)),
              )
              .sort(
                (a, b) =>
                  a.createdAt.toMillis() - b.createdAt.toMillis() || a.id.localeCompare(b.id),
              );
            const hidden = epic.status === 'archived';
            const isCollapsed = collapsed.has(epic.id);
            return (
              <section className={`project panel ${hidden ? 'archived-item' : ''}`} key={epic.id}>
                <div className="project-header">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${epic.title}`}
                    onClick={() => toggle(epic.id)}
                  >
                    {isCollapsed ? <ChevronRight /> : <ChevronDown />}
                  </Button>
                  <div className="project-icon">
                    <Layers3 size={21} />
                  </div>
                  <div className="item-heading">
                    <h2>{epic.title}</h2>
                    {epic.description && <p className="muted description">{epic.description}</p>}
                  </div>
                  <span className="badge">{hidden ? 'Archived' : `${stories.length} Stories`}</span>
                  {actions('epic', epic, hidden ? 'Epic archived' : null)}
                </div>
                {!isCollapsed && (
                  <div className="stories">
                    {stories.map((story) => {
                      const reason = storyHiddenReason(story, data.epics);
                      const tasks = data.tasks
                        .filter(
                          (t) =>
                            t.storyId === story.id && (showArchived || !taskHiddenReason(t, data)),
                        )
                        .sort(compareOrder);
                      const folded = collapsed.has(story.id);
                      return (
                        <article
                          className={`story ${reason ? 'archived-item' : ''}`}
                          key={story.id}
                        >
                          <div className="story-header">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`${folded ? 'Expand' : 'Collapse'} ${story.title}`}
                              onClick={() => toggle(story.id)}
                            >
                              {folded ? <ChevronRight /> : <ChevronDown />}
                            </Button>
                            <div className="item-heading">
                              <h3>{story.title}</h3>
                              {story.description && (
                                <p className="muted description">{story.description}</p>
                              )}
                            </div>
                            {reason ? (
                              <span className="badge">{reason}</span>
                            ) : (
                              <select
                                className="status-select"
                                aria-label={`Status of ${story.title}`}
                                value={story.status}
                                disabled={busy === story.id}
                                onChange={(e) =>
                                  void changeStory(story, e.target.value as Story['status'])
                                }
                              >
                                {storyStatuses.map((s) => (
                                  <option key={s} value={s}>
                                    {statusLabels[s]}
                                  </option>
                                ))}
                              </select>
                            )}
                            {actions('story', story, reason)}
                          </div>
                          {!folded && (
                            <div className="task-list">
                              {tasks.map((task) => {
                                const taskReason = taskHiddenReason(task, data);
                                return (
                                  <div className="project-task" key={task.id}>
                                    <Circle
                                      size={14}
                                      className={task.status === 'done' ? 'done-icon' : 'muted'}
                                    />
                                    <button
                                      className="task-title-button"
                                      onClick={() =>
                                        taskReason
                                          ? setDetails(task)
                                          : setEditor({ kind: 'task', entity: task })
                                      }
                                    >
                                      {task.title}
                                    </button>
                                    <span
                                      className={`badge ${task.status === 'done' ? 'success' : ''}`}
                                    >
                                      {taskReason ?? statusLabels[task.status]}
                                    </span>
                                    {actions('task', task, taskReason)}
                                  </div>
                                );
                              })}
                              {!tasks.length && <p className="small-empty">No tasks yet.</p>}
                              {!reason && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setEditor({ kind: 'task', parentId: story.id })}
                                >
                                  <Plus />
                                  Add Task
                                </Button>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                    {!stories.length && <p className="small-empty">No Stories yet.</p>}
                    {!hidden && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditor({ kind: 'story', parentId: epic.id })}
                      >
                        <Plus />
                        Add Story
                      </Button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {editor && (
        <EntityEditor
          key={`${editor.kind}-${editor.entity?.id ?? 'new'}`}
          target={editor}
          onClose={() => setEditor(null)}
        />
      )}
      {archive && <ArchiveDialog target={archive} onClose={() => setArchive(null)} />}
      {details && (
        <Dialog
          open
          title={details.title}
          onOpenChange={(open) => {
            if (!open) setDetails(null);
          }}
        >
          {details.description && <p className="description">{details.description}</p>}
          <TaskStatusTimes task={data.tasks.find((task) => task.id === details.id) ?? details} />
          <div className="form-actions">
            <Button onClick={() => setDetails(null)}>Close</Button>
          </div>
        </Dialog>
      )}
      {deletion && <DeleteDialog target={deletion} onClose={() => setDeletion(null)} />}
    </>
  );
}
