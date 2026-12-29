import { useT } from '@/i18n/language';
import { Link, useSearchParams } from 'react-router-dom';
import { useSpace } from '@/data/space-context';
import { Assignee, AssigneePicker } from '@/features/workspaces/assignment';
import { visibleStories } from '@/domain/selectors';
import type { AssigneeFilter } from '@/domain/workspaces';
import { taskStatuses, type TaskStatus } from '@/domain/types';
import { BaselineDialog } from '@/features/planning/baseline-dialog';
import { childQueries, epicQueries } from '@/data/queries';
import { usePagedQueries } from '@/data/use-query-data';
import { QueryFeedback } from '@/components/query-feedback';
import { useMemo, useState, type ReactNode } from 'react';
import { Archive, ChevronDown, ChevronRight, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { DueBadge } from '@/components/due-badge';
import { TaskStatusSelect } from '@/components/task-status-select';
import { useToast } from '@/components/toast';
import { useToday } from '@/lib/use-today';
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
import { RowActions } from './row-actions';
import { DeleteDialog } from './delete-dialog';
import type { DeletionTarget } from '@/data/entity-deletion';

const projectKey = (item: Epic | Story | Task) =>
  'sortOrder' in item ? item.sortOrder : item.createdAt.valueOf();
const compareCreated = (a: Story, b: Story) =>
  a.createdAt.valueOf().localeCompare(b.createdAt.valueOf()) || a.id.localeCompare(b.id);
function ProjectChildren<T extends Story | Task>({
  kind,
  parentId,
  archived,
  assignee = 'all',
  status,
  only,
  children,
}: {
  kind: 'stories' | 'tasks';
  parentId: string;
  archived: boolean;
  assignee?: AssigneeFilter;
  status?: TaskStatus;
  only?: T[];
  children: (items: T[], ready: boolean) => ReactNode;
}) {
  const t = useT();
  const { repo } = useWorkspace();
  const [shown, setShown] = useState(5);
  const local = !!only;
  const queries = useMemo(
    () => (local ? [] : childQueries(repo, kind, parentId, archived, assignee, status)),
    [repo, kind, parentId, archived, assignee, status, local],
  );
  const page = usePagedQueries<T>(
    repo,
    queries,
    (kind === 'stories' ? compareCreated : compareOrder) as (a: T, b: T) => number,
    kind === 'stories' ? 5 : 25,
    undefined,
    projectKey,
  );
  return (
    <>
      {children(only?.slice(0, shown) ?? page.items, local || (page.ready && !page.error))}
      {only && only.length > shown && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + 5)}>
          {t('Load more Stories')}
        </Button>
      )}
      {!only && <QueryFeedback {...page} />}
    </>
  );
}

export default function ProjectsPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { permissions } = useSpace();
  const [params, setParams] = useSearchParams();
  const epicId = params.get('epic') ?? '';
  const storyId = params.get('story') ?? '';
  const activeStories = visibleStories(data);
  const [assignee, setAssignee] = useState<AssigneeFilter>('all');
  const [taskStatus, setTaskStatus] = useState<TaskStatus | ''>('');
  const [saveVersion, setSaveVersion] = useState<Epic | null>(null);
  const filtered = assignee !== 'all' || !!taskStatus;
  const [showArchived, setShowArchived] = useState(false);
  const [collapsed, setCollapsed] = useState<Map<string, boolean>>(new Map());
  const [shown, setShown] = useState(5);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [details, setDetails] = useState<Task | null>(null);
  const [archive, setArchive] = useState<ArchiveTarget | null>(null);
  const [deletion, setDeletion] = useState<DeletionTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const today = useToday();
  function toggle(id: string, value: boolean) {
    setCollapsed((previous) => new Map(previous).set(id, value));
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
    if (!permissions.edit) return null;
    const archived = 'archivedAt' in entity ? !!entity.archivedAt : entity.status === 'archived';
    const ancestorHidden = hidden && hidden !== `${kind[0].toUpperCase() + kind.slice(1)} archived`;
    return (
      <RowActions name={entity.title}>
        {!hidden && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Edit {name}', { name: entity.title })}
            onClick={() => setEditor({ kind, entity })}
          >
            <Pencil />
            <span>{t('Edit')}</span>
          </Button>
        )}
        {(kind !== 'epic' || permissions.manage) && (
          <Button
            variant="ghost"
            size="icon"
            disabled={!!ancestorHidden}
            aria-label={t(archived ? 'Restore {name}' : 'Archive {name}', { name: entity.title })}
            title={ancestorHidden ? t('Restore the parent first') : undefined}
            onClick={() => setArchive({ kind, entity, restore: archived })}
          >
            {archived ? <RotateCcw /> : <Archive />}
            <span>{t(archived ? 'Restore' : 'Archive')}</span>
          </Button>
        )}
        {permissions.delete && repo.planningMode !== 'read-only' && (
          <Button
            variant="ghost"
            size="icon"
            className="delete-action"
            aria-label={t('Delete {name} permanently', { name: entity.title })}
            title={t('Delete permanently')}
            onClick={() => setDeletion({ kind, entity })}
          >
            <Trash2 />
            <span>{t('Delete')}</span>
          </Button>
        )}
      </RowActions>
    );
  }
  const remote = showArchived && !epicId;
  const queries = useMemo(() => (remote ? epicQueries(repo, true) : []), [repo, remote]);
  const epicPage = usePagedQueries<Epic>(repo, queries, compareOrder, 5, undefined, projectKey);
  const epics = epicId
    ? data.epics.filter((e) => e.id === epicId)
    : remote
      ? epicPage.items
      : [...data.epics].sort(compareOrder).slice(0, shown);
  // Active parent metadata is already watched by the workspace. Only mount
  // Task listeners beneath expanded branches. Archived branches page remotely.
  const foldOthers = !showArchived && !epicId && !filtered && activeStories.length > 10;
  return (
    <>
      <header className="page-header">
        <div>
          <h1>{t('Projects')}</h1>
        </div>
        {permissions.edit && (
          <Button onClick={() => setEditor({ kind: 'epic' })}>
            <Plus />
            {t('New Epic')}
          </Button>
        )}
      </header>
      <div className="filter-row project-filters">
        <select
          className="filter-select"
          value={epicId}
          aria-label={t('Filter by Epic')}
          onChange={(e) => setParams(e.target.value ? { epic: e.target.value } : {})}
        >
          <option value="">{t('All Epics')}</option>
          {data.epics.map((epic) => (
            <option key={epic.id} value={epic.id}>
              {epic.title}
            </option>
          ))}
        </select>
        <select
          className="filter-select"
          value={storyId}
          aria-label={t('Filter by Story')}
          onChange={(e) => {
            const story = activeStories.find((s) => s.id === e.target.value);
            setParams(
              story ? { epic: story.epicId, story: story.id } : epicId ? { epic: epicId } : {},
            );
          }}
        >
          <option value="">{t('All Stories')}</option>
          {activeStories
            .filter((s) => !epicId || s.epicId === epicId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
        </select>
        <select
          className="filter-select"
          value={taskStatus}
          aria-label={t('Filter by status')}
          onChange={(e) => setTaskStatus(e.target.value as TaskStatus | '')}
        >
          <option value="">{t('All statuses')}</option>
          {taskStatuses.map((status) => (
            <option key={status} value={status}>
              {t.label(statusLabels[status])}
            </option>
          ))}
        </select>
        <AssigneePicker value={assignee} onChange={setAssignee} />
        {(filtered || epicId || storyId) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setParams({});
              setTaskStatus('');
              setAssignee('all');
            }}
          >
            {t('Clear filters')}
          </Button>
        )}
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          {t('Show archived')}
        </label>
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {toast.element}
      {(!remote || (epicPage.ready && !epicPage.error)) && !epics.length ? (
        <div className="panel">
          <EmptyState
            title={
              epicId
                ? t('No matching active Epic')
                : showArchived
                  ? t('No projects yet')
                  : t('No active Epics')
            }
            action={
              !epicId &&
              permissions.edit && (
                <Button onClick={() => setEditor({ kind: 'epic' })}>
                  <Plus />
                  {t('Create your first Epic')}
                </Button>
              )
            }
          >
            {epicId
              ? t('Clear the filter to view other projects.')
              : permissions.edit
                ? t('Create an Epic, then add Stories and Tasks.')
                : t('There are no active Epics.')}
          </EmptyState>
        </div>
      ) : (
        <div className="project-list">
          {epics.map((epic) => {
            const hidden = epic.status === 'archived';
            const isCollapsed =
              collapsed.get('epic:' + epic.id) ?? (foldOthers && epic.id !== epics[0].id);
            return (
              <section className={`project panel ${hidden ? 'archived-item' : ''}`} key={epic.id}>
                <div className="project-header">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t(isCollapsed ? 'Expand {name}' : 'Collapse {name}', {
                      name: epic.title,
                    })}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggle('epic:' + epic.id, !isCollapsed)}
                  >
                    {isCollapsed ? <ChevronRight /> : <ChevronDown />}
                  </Button>
                  <span
                    className="epic-swatch"
                    data-color={epic.tagColor ?? 'neutral'}
                    aria-hidden="true"
                  />
                  <div className="item-heading">
                    <h2>{epic.title}</h2>
                    {epic.description && <p className="muted description">{epic.description}</p>}
                  </div>
                  {hidden && <span className="badge">{t('Archived')}</span>}
                  {actions('epic', epic, hidden ? 'Epic archived' : null)}
                  <div className="project-planning">
                    {!hidden && (
                      <Link
                        aria-label={t('Gantt · {name}', { name: epic.title })}
                        className="text-link"
                        to={repo.base + '/gantt/' + encodeURIComponent(epic.id)}
                      >
                        {t('Gantt')}
                      </Link>
                    )}
                    <Link
                      aria-label={t(
                        repo.planningMode === 'full' ? 'Compare · {name}' : 'Saved plans · {name}',
                        { name: epic.title },
                      )}
                      className="text-link"
                      to={repo.base + '/baselines/' + encodeURIComponent(epic.id)}
                    >
                      {repo.planningMode === 'full' ? t('Compare') : t('Saved plans')}
                    </Link>
                    {!hidden && permissions.manage && repo.planningMode === 'full' && (
                      <button
                        className="text-link"
                        type="button"
                        aria-label={t('Save baseline · {name}', { name: epic.title })}
                        onClick={() => setSaveVersion(epic)}
                      >
                        {t('Save baseline')}
                      </button>
                    )}
                  </div>
                </div>
                {!isCollapsed && (
                  <div className="stories">
                    <ProjectChildren<Story>
                      kind="stories"
                      only={
                        storyId || !showArchived
                          ? activeStories
                              .filter((s) => (!storyId || s.id === storyId) && s.epicId === epic.id)
                              .sort(compareCreated)
                          : undefined
                      }
                      parentId={epic.id}
                      archived={showArchived}
                    >
                      {(stories, storiesReady) => (
                        <>
                          {stories.map((story) => {
                            const reason = storyHiddenReason(story, [epic]);
                            const folded = collapsed.get('story:' + story.id) ?? false;
                            return (
                              <article
                                className={`story ${reason ? 'archived-item' : ''}`}
                                key={story.id}
                              >
                                <div className="story-header">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={t(folded ? 'Expand {name}' : 'Collapse {name}', {
                                      name: story.title,
                                    })}
                                    aria-expanded={!folded}
                                    onClick={() => toggle('story:' + story.id, !folded)}
                                  >
                                    {folded ? <ChevronRight /> : <ChevronDown />}
                                  </Button>
                                  <div className="item-heading">
                                    <h3>{story.title}</h3>
                                    {story.description && (
                                      <p className="muted description">{story.description}</p>
                                    )}
                                  </div>
                                  {actions('story', story, reason)}
                                  {reason ? (
                                    <span className="badge">{t.label(reason)}</span>
                                  ) : (
                                    <select
                                      className="status-select"
                                      aria-label={t('Status of {name}', { name: story.title })}
                                      value={story.status}
                                      disabled={!permissions.edit || busy === story.id}
                                      onChange={(e) =>
                                        void changeStory(story, e.target.value as Story['status'])
                                      }
                                    >
                                      {storyStatuses.map((s) => (
                                        <option key={s} value={s}>
                                          {t.label(statusLabels[s])}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                                {!folded && (
                                  <div className="task-list">
                                    <ProjectChildren<Task>
                                      kind="tasks"
                                      assignee={assignee}
                                      status={taskStatus || undefined}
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
                                              <div
                                                className="project-task"
                                                data-status={task.status}
                                                key={task.id}
                                              >
                                                {taskReason ? (
                                                  <span className="badge">
                                                    {t.label(taskReason)}
                                                  </span>
                                                ) : (
                                                  <TaskStatusSelect
                                                    task={task}
                                                    onError={setError}
                                                    onMoved={(status) =>
                                                      toast.show(
                                                        t('Moved to {status}.', {
                                                          status: t.label(statusLabels[status]),
                                                        }),
                                                      )
                                                    }
                                                  />
                                                )}
                                                <button
                                                  className="task-title-button"
                                                  onClick={() =>
                                                    taskReason || !permissions.edit
                                                      ? setDetails(task)
                                                      : setEditor({ kind: 'task', entity: task })
                                                  }
                                                >
                                                  {task.title}
                                                </button>
                                                <Assignee uid={task.assigneeUid} />
                                                {actions('task', task, taskReason)}
                                                <DueBadge task={task} today={today} />
                                              </div>
                                            );
                                          })}
                                          {tasksReady && !tasks.length && (
                                            <p className="small-empty">
                                              {filtered
                                                ? t('No matching tasks.')
                                                : t('No tasks yet.')}
                                            </p>
                                          )}
                                        </>
                                      )}
                                    </ProjectChildren>
                                    {!reason && permissions.edit && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="add-row"
                                        onClick={() =>
                                          setEditor({ kind: 'task', parentId: story.id })
                                        }
                                      >
                                        <Plus />
                                        {t('Add Task')}
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </article>
                            );
                          })}
                          {storiesReady && !stories.length && (
                            <p className="small-empty">{t('No Stories yet.')}</p>
                          )}
                        </>
                      )}
                    </ProjectChildren>
                    {!hidden && permissions.edit && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="add-row"
                        onClick={() => setEditor({ kind: 'story', parentId: epic.id })}
                      >
                        <Plus />
                        {t('Add Story')}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {remote && <QueryFeedback {...epicPage} />}
      {!epicId && !remote && data.epics.length > shown && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + 5)}>
          {t('Load more Epics')}
        </Button>
      )}
      {saveVersion && (
        <BaselineDialog epicId={saveVersion.id} onClose={() => setSaveVersion(null)} />
      )}

      {editor && (
        <EntityEditor
          key={`${editor.kind}-${editor.entity?.id ?? 'new'}`}
          target={editor}
          onClose={() => setEditor(null)}
        />
      )}
      {archive && permissions.edit && (archive.kind !== 'epic' || permissions.manage) && (
        <ArchiveDialog target={archive} onClose={() => setArchive(null)} />
      )}
      {details && (
        <Dialog
          open
          title={details.title}
          onOpenChange={(open) => {
            if (!open) setDetails(null);
          }}
        >
          <Assignee uid={details.assigneeUid} />
          {details.plannedStartDate && (
            <p>
              {t('Plan')} · {details.plannedStartDate} – {details.plannedFinishDate}
            </p>
          )}
          {details.description && <p className="description">{details.description}</p>}
          <TaskStatusTimes task={data.tasks.find((task) => task.id === details.id) ?? details} />
          <div className="form-actions">
            <Button onClick={() => setDetails(null)}>{t('Close')}</Button>
          </div>
        </Dialog>
      )}
      {deletion && permissions.delete && (
        <DeleteDialog target={deletion} onClose={() => setDeletion(null)} />
      )}
    </>
  );
}
