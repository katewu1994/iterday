import { childQueries, epicQueries } from '@/data/queries';
import { usePagedQueries } from '@/data/use-query-data';
import { QueryFeedback } from '@/components/query-feedback';
import { useMemo, useState, type ReactNode } from 'react';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import {
  faBoxArchive,
  faChevronDown,
  faChevronRight,
  faCircleCheck,
  faCircleHalfStroke,
  faLayerGroup,
  faPen,
  faPlus,
  faRotateLeft,
  faTrashCan,
} from '@fortawesome/free-solid-svg-icons';
import { faCircle } from '@fortawesome/free-regular-svg-icons';
import { Icon } from '@/components/icon';
import { Select } from '@/components/ui/input';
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
  type Epic,
  type Story,
  type Task,
} from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { EntityEditor, type EditorTarget } from './entity-editor';
import { ArchiveDialog, type ArchiveTarget } from './archive-dialog';
import { DeleteDialog } from './delete-dialog';
import type { DeletionTarget } from '@/data/entity-deletion';

const taskIcons = { todo: faCircle, doing: faCircleHalfStroke, done: faCircleCheck } as const;
const compareCreated = (a: Story, b: Story) =>
  a.createdAt.valueOf().localeCompare(b.createdAt.valueOf()) || a.id.localeCompare(b.id);
function ProjectChildren<T extends Story | Task>({
  kind,
  parentId,
  archived,
  children,
}: {
  kind: 'stories' | 'tasks';
  parentId: string;
  archived: boolean;
  children: (items: T[], ready: boolean) => ReactNode;
}) {
  const { repo } = useWorkspace();
  const queries = useMemo(
    () => childQueries(repo, kind, parentId, archived),
    [repo, kind, parentId, archived],
  );
  const page = usePagedQueries<T>(
    queries,
    (kind === 'stories' ? compareCreated : compareOrder) as (a: T, b: T) => number,
    kind === 'stories' ? 5 : 25,
  );
  return (
    <>
      {children(page.items, page.ready && !page.error)}
      <QueryFeedback {...page} />
    </>
  );
}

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
          <IconButton
            size="small"
            aria-label={`Edit ${entity.title}`}
            title="Edit"
            onClick={() => setEditor({ kind, entity })}
          >
            <Icon icon={faPen} />
          </IconButton>
        )}
        <IconButton
          size="small"
          disabled={!!ancestorHidden}
          aria-label={`${archived ? 'Restore' : 'Archive'} ${entity.title}`}
          title={ancestorHidden ? 'Restore the parent first' : archived ? 'Restore' : 'Archive'}
          onClick={() => setArchive({ kind, entity, restore: archived })}
        >
          <Icon icon={archived ? faRotateLeft : faBoxArchive} />
        </IconButton>
        <IconButton
          size="small"
          color="error"
          className="delete-action"
          aria-label={`Delete ${entity.title} permanently`}
          title="Delete permanently"
          onClick={() => setDeletion({ kind, entity })}
        >
          <Icon icon={faTrashCan} />
        </IconButton>
      </div>
    );
  }
  const queries = useMemo(() => epicQueries(repo, showArchived), [repo, showArchived]);
  const epicPage = usePagedQueries<Epic>(queries, compareOrder, 5);
  const epics = epicPage.items;
  return (
    <>
      <header className="page-header">
        <div>
          <h1>Projects</h1>
        </div>
        <Button startIcon={<Icon icon={faPlus} />} onClick={() => setEditor({ kind: 'epic' })}>
          New Epic
        </Button>
      </header>
      <div className="section-toolbar">
        <span className="muted">
          {data.epics.filter((e) => e.status === 'active').length} active Epics
        </span>
        <FormControlLabel
          className="checkbox-label"
          control={
            <Checkbox checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          }
          label="Show archived"
        />
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {epicPage.ready && !epicPage.error && !epics.length ? (
        <Paper variant="outlined" className="panel">
          <EmptyState
            title={showArchived ? 'No projects yet' : 'No active Epics'}
            action={
              <Button
                startIcon={<Icon icon={faPlus} />}
                onClick={() => setEditor({ kind: 'epic' })}
              >
                Create your first Epic
              </Button>
            }
          >
            Create an Epic, then add Stories and Tasks.
          </EmptyState>
        </Paper>
      ) : (
        <div className="project-list">
          {epics.map((epic) => {
            const hidden = epic.status === 'archived';
            const isCollapsed = collapsed.has(epic.id);
            return (
              <Paper
                component="section"
                variant="outlined"
                className={`project panel ${hidden ? 'archived-item' : ''}`}
                key={epic.id}
              >
                <div className="project-header">
                  <IconButton
                    size="small"
                    aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${epic.title}`}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggle(epic.id)}
                  >
                    <Icon icon={isCollapsed ? faChevronRight : faChevronDown} />
                  </IconButton>
                  <div className="project-icon">
                    <Icon icon={faLayerGroup} />
                  </div>
                  <div className="item-heading">
                    <h2>{epic.title}</h2>
                    {epic.description && <p className="muted description">{epic.description}</p>}
                  </div>
                  <Chip
                    color={hidden ? 'default' : 'secondary'}
                    icon={hidden ? <Icon icon={faBoxArchive} /> : undefined}
                    label={hidden ? 'Archived' : 'Active'}
                  />
                  {actions('epic', epic, hidden ? 'Epic archived' : null)}
                </div>
                {!isCollapsed && (
                  <div className="stories">
                    <ProjectChildren<Story>
                      kind="stories"
                      parentId={epic.id}
                      archived={showArchived}
                    >
                      {(stories, storiesReady) => (
                        <>
                          {stories.map((story) => {
                            const reason = storyHiddenReason(story, [epic]);
                            const folded = collapsed.has(story.id);
                            return (
                              <article
                                className={`story ${reason ? 'archived-item' : ''}`}
                                key={story.id}
                              >
                                <div className="story-header">
                                  <IconButton
                                    size="small"
                                    aria-label={`${folded ? 'Expand' : 'Collapse'} ${story.title}`}
                                    aria-expanded={!folded}
                                    onClick={() => toggle(story.id)}
                                  >
                                    <Icon icon={folded ? faChevronRight : faChevronDown} />
                                  </IconButton>
                                  <div className="item-heading">
                                    <h3>{story.title}</h3>
                                    {story.description && (
                                      <p className="muted description">{story.description}</p>
                                    )}
                                  </div>
                                  {reason ? (
                                    <Chip label={reason} />
                                  ) : (
                                    <Select
                                      className="status-select"
                                      size="small"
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
                                    </Select>
                                  )}
                                  {actions('story', story, reason)}
                                </div>
                                {!folded && (
                                  <div className="task-list">
                                    <ProjectChildren<Task>
                                      kind="tasks"
                                      parentId={story.id}
                                      archived={showArchived}
                                    >
                                      {(tasks, tasksReady) => (
                                        <>
                                          {tasks.map((task) => {
                                            const taskReason = taskHiddenReason(task, {
                                              epics: [epic],
                                              stories: [story],
                                              tasks: [],
                                            });
                                            return (
                                              <div className="project-task" key={task.id}>
                                                <Icon
                                                  icon={taskIcons[task.status]}
                                                  className={`project-task-icon status-${task.status}`}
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
                                                <Chip
                                                  color={
                                                    !taskReason && task.status === 'done'
                                                      ? 'success'
                                                      : 'default'
                                                  }
                                                  label={taskReason ?? statusLabels[task.status]}
                                                />
                                                {actions('task', task, taskReason)}
                                              </div>
                                            );
                                          })}
                                          {tasksReady && !tasks.length && (
                                            <p className="small-empty">No tasks yet.</p>
                                          )}
                                        </>
                                      )}
                                    </ProjectChildren>
                                    {!reason && (
                                      <Button
                                        variant="text"
                                        size="small"
                                        startIcon={<Icon icon={faPlus} />}
                                        onClick={() =>
                                          setEditor({ kind: 'task', parentId: story.id })
                                        }
                                      >
                                        Add Task
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </article>
                            );
                          })}
                          {storiesReady && !stories.length && (
                            <p className="small-empty">No Stories yet.</p>
                          )}
                        </>
                      )}
                    </ProjectChildren>
                    {!hidden && (
                      <Button
                        variant="text"
                        size="small"
                        startIcon={<Icon icon={faPlus} />}
                        onClick={() => setEditor({ kind: 'story', parentId: epic.id })}
                      >
                        Add Story
                      </Button>
                    )}
                  </div>
                )}
              </Paper>
            );
          })}
        </div>
      )}
      <QueryFeedback {...epicPage} />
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
