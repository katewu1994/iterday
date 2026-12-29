import { useT } from '@/i18n/language';
import { useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
  BookmarkPlus,
  ChartGantt,
  Table2,
  Plus,
  RefreshCw,
  Undo2,
  GitCompareArrows,
  TriangleAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useWorkspace } from '@/data/workspace-context';
import { useSpace } from '@/data/space-context';
import { useEpicGraph, useVersions, useVersion } from '@/data/use-planning';
import { applySchedule, undoSchedule, type AppliedSchedule } from '@/data/scheduling';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { statusLabels, taskStatuses, type Task, type Epic, type TaskStatus } from '@/domain/types';
import { assignmentValue, type AssigneeFilter } from '@/domain/workspaces';
import { AssigneePicker } from '@/features/workspaces/assignment';
import { errorMessage } from '@/domain/validation';
import {
  hasScheduleChanges,
  previewSchedule,
  visibleGraphTasks,
  type EpicGraph,
  type SchedulePreview,
} from '@/domain/scheduling';
import { ErrorMessage, Loading, EmptyState } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import { ScheduleEditor, Impact, type ScheduleTarget } from './schedule-editor';
import { BaselineDialog } from './baseline-dialog';
import { versionLabel, RetryMessage } from './comparison';
import { Timeline } from './timeline';
import { TaskTable } from './task-table';
import './gantt.css';

interface PlannerProps {
  graph: EpicGraph;
  refreshing: boolean;
  reload: () => void;
}

function Planner({ graph, refreshing, reload }: PlannerProps) {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { permissions } = useSpace();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const epic = graph.epic;
  const url = repo.base + '/baselines/' + encodeURIComponent(epic.id);
  const comparisons = repo.planningMode === 'full';
  const versions = useVersions(repo, comparisons ? epic.id : undefined);
  const [baseId, setBaseId] = useState(() => params.get('base') ?? '');
  const version = versions.error ? undefined : versions.items?.find((v) => v.id === baseId);
  const compare = useVersion(repo, version);
  const [view, setView] = useState<'timeline' | 'table'>('timeline');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [story, setStory] = useState('');
  const [status, setStatus] = useState<TaskStatus | ''>('');
  const [assignee, setAssignee] = useState<AssigneeFilter>('all');
  const [mode, setMode] = useState<'all' | 'unscheduled' | 'risk'>('all');
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [message, setMessage] = useState('');
  const [last, setLast] = useState<AppliedSchedule | null>(null);
  const [retry, setRetry] = useState<{ preview: SchedulePreview; op: string } | null>(null);
  const [destination, setDestination] = useState<{ anchor: string; taskId: string }>();
  const [focus, setFocus] = useState(() => params.get('task') ?? '');
  const all = useMemo(() => visibleGraphTasks(graph), [graph]);
  const [target, setTarget] = useState<ScheduleTarget | null>(() => {
    const task = all.find((t) => t.id === focus);
    return task && params.get('edit') === '1' ? { graph, task } : null;
  });
  useUnsavedChanges(busy);
  const review = useMemo(() => {
    try {
      return { preview: previewSchedule(graph), error: null };
    } catch (e) {
      return { preview: null, error: errorMessage(e) };
    }
  }, [graph]);
  const preview = review.preview;
  const warnings = preview?.warnings ?? new Map<string, string[]>();
  const risk = new Set(
    [...warnings]
      .filter(([, messages]) => messages.some((message) => message !== 'Unscheduled'))
      .map(([id]) => id),
  );
  const assigned = assignmentValue(repo.uid, assignee);
  const activeStories = graph.stories.filter((s) => s.status !== 'archived');
  const ids = new Map(activeStories.map((s, i) => [s.id, i]));
  const tasks = all
    .filter(
      (t) =>
        (!story || t.storyId === story) &&
        (!status || t.status === status) &&
        (assigned === undefined || t.assigneeUid === assigned) &&
        (mode === 'all' || (mode === 'unscheduled' ? !t.plannedStartDate : risk.has(t.id))),
    )
    .sort((a, b) => ids.get(a.storyId)! - ids.get(b.storyId)!);
  const filtered = !!(story || status || assignee !== 'all' || mode !== 'all');
  const mayPlan = permissions.edit && repo.planningMode !== 'read-only';
  const editable = mayPlan && !refreshing;
  const unscheduled = all.filter((t) => !t.plannedStartDate).length;
  const highlighted = new Set(last?.preview.changes.map((c) => c.task.id));
  function reset() {
    setStory('');
    setStatus('');
    setAssignee('all');
    setMode('all');
  }
  function open(task: Task) {
    setFocus(task.id);
    setTarget({ graph, task });
  }
  function edit(task: Task) {
    setFocus(task.id);
    setEditor({ kind: 'task', entity: task });
  }
  async function apply(change: SchedulePreview, op: string) {
    if (!editable || busy) throw new Error('Wait for the current plan to finish loading.');
    setBusy(true);
    setFailure('');
    setRetry(null);
    setMessage('');
    try {
      const receipt = await applySchedule(repo, change, op);
      setLast(receipt);
      const direct = change.changes.find((c) => c.task.id === target?.task.id);
      if (direct?.after.plannedStartDate) {
        setDestination({ anchor: direct.after.plannedStartDate, taskId: direct.task.id });
        if (mode === 'unscheduled') setMode('all');
      }
      setMessage('Schedule saved.');
    } finally {
      setBusy(false);
    }
  }
  async function commit(change: SchedulePreview, op = repo.newId()) {
    try {
      await apply(change, op);
    } catch (e) {
      setFailure(errorMessage(e));
      setRetry({ preview: change, op });
    }
  }
  async function undo() {
    if (!last || busy || !editable) return;
    setBusy(true);
    setFailure('');
    setRetry(null);
    try {
      await undoSchedule(repo, last, 'undo-' + last.operationId);
      setLast(null);
      setMessage('Schedule restored.');
    } catch (e) {
      setFailure(errorMessage(e));
      reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="planning-page gantt-page">
      <header className="page-header">
        <div className="gantt-heading">
          <h1>{t('Gantt')}</h1>
          <div className="gantt-project">
            <select
              aria-label={t('Gantt Epic')}
              className="filter-select"
              value={epic.id}
              onChange={(e) =>
                void navigate(repo.base + '/gantt/' + encodeURIComponent(e.target.value))
              }
            >
              {data.epics.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
            <Link
              className="text-link"
              to={repo.base + '/projects?epic=' + encodeURIComponent(epic.id)}
            >
              {t('Projects')}
            </Link>
          </div>
        </div>
        <div className="row flex-wrap gantt-actions">
          {comparisons && (
            <Button asChild variant="outline" size="sm">
              <Link to={url + (version ? '?base=' + encodeURIComponent(version.id) : '')}>
                <GitCompareArrows /> {t('Compare')}
              </Link>
            </Button>
          )}
          {permissions.manage && repo.planningMode === 'full' && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || refreshing}
              onClick={() => setSave(true)}
            >
              <BookmarkPlus /> {t('Save baseline')}
            </Button>
          )}
          {mayPlan && (
            <Button
              variant="outline"
              size="sm"
              className="reschedule-action"
              title={t('Reschedule')}
              aria-label={t('Reschedule')}
              disabled={busy || refreshing || !preview}
              onClick={() => {
                if (!preview || !hasScheduleChanges(preview)) {
                  setMessage('The schedule is up to date.');
                  return;
                }
                void commit(preview);
              }}
            >
              <RefreshCw /> <span>{t('Reschedule')}</span>
            </Button>
          )}
          {permissions.edit && activeStories.length > 0 && (
            <Button
              size="sm"
              className="new-chart-task"
              aria-label={t('New Task')}
              title={t('New Task')}
              onClick={() =>
                setEditor({
                  kind: 'task',
                  parentId: story || (activeStories.length === 1 ? activeStories[0].id : undefined),
                })
              }
            >
              <Plus /> <span>{t('New Task')}</span>
            </Button>
          )}
        </div>
      </header>
      <div className="gantt-filterbar">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="filter-disclosure"
          aria-controls="chart-filters"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <SlidersHorizontal /> {t('Filters')}
          {filtered || version ? ' •' : ''}
        </Button>
        <div id="chart-filters" className="filter-row" data-open={filtersOpen}>
          <select
            className="filter-select"
            aria-label={t('Filter by Story')}
            value={story}
            onChange={(e) => setStory(e.target.value)}
          >
            <option value="">{t('All Stories')}</option>
            {activeStories.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <select
            className="filter-select"
            aria-label={t('Filter by status')}
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus | '')}
          >
            <option value="">{t('All statuses')}</option>
            {taskStatuses.map((key) => (
              <option key={key} value={key}>
                {t.label(statusLabels[key])}
              </option>
            ))}
          </select>
          <AssigneePicker value={assignee} onChange={setAssignee} />
          {comparisons && (
            <select
              aria-label={t('Compare baseline')}
              className="filter-select"
              value={version?.id ?? ''}
              disabled={!versions.items?.length}
              onChange={(e) => setBaseId(e.target.value)}
            >
              <option value="">
                {versions.error
                  ? t('Versions unavailable')
                  : !versions.items
                    ? t('Loading versions…')
                    : versions.items.length
                      ? t('No overlay')
                      : t('No baseline yet')}
              </option>
              {versions.items?.map((v) => (
                <option key={v.id} value={v.id}>
                  {versionLabel(v, t)}
                </option>
              ))}
            </select>
          )}
          {filtered && (
            <Button variant="ghost" size="sm" type="button" onClick={reset}>
              {t('Clear filters')}
            </Button>
          )}
        </div>
        <div className="segmented" role="group" aria-label={t('Gantt view')}>
          <button
            type="button"
            aria-pressed={view === 'timeline'}
            onClick={() => setView('timeline')}
          >
            <ChartGantt size={15} /> {t('Timeline')}
          </button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
            <Table2 size={15} /> {t('Task table')}
          </button>
        </div>
      </div>
      <div className="schedule-summary">
        <span>
          {filtered
            ? t('{visible} of {total} tasks', { visible: tasks.length, total: all.length })
            : t('{count} tasks', { count: all.length })}
        </span>
        <button
          type="button"
          aria-pressed={mode === 'unscheduled'}
          onClick={() => setMode(mode === 'unscheduled' ? 'all' : 'unscheduled')}
        >
          {t('{count} unscheduled', { count: unscheduled })}
        </button>
        <button
          type="button"
          aria-pressed={mode === 'risk'}
          className={risk.size ? 'risk-text' : ''}
          onClick={() => setMode(mode === 'risk' ? 'all' : 'risk')}
        >
          {risk.size > 0 && <TriangleAlert size={13} />}{' '}
          {t('{count} at risk', { count: risk.size })}
        </button>
        <span role="status">
          {busy
            ? t('Saving schedule…')
            : refreshing
              ? t('Refreshing…')
              : compare.loading
                ? t('Loading overlay…')
                : t.message(message)}
        </span>
        {last && mayPlan && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || refreshing}
            onClick={() => void undo()}
          >
            <Undo2 /> {t('Undo')}
          </Button>
        )}
      </div>
      {repo.planningMode === 'read-only' && (
        <p className="workspace-notice">{t('Scheduling is in read-only mode.')}</p>
      )}
      {review.error && <ErrorMessage>{review.error}</ErrorMessage>}
      {versions.error && <RetryMessage message={versions.error} retry={versions.retry} />}
      {compare.error && <RetryMessage message={compare.error} retry={compare.retry} />}
      {preview && hasScheduleChanges(preview) && !busy && !refreshing && (
        <div className="workspace-notice">
          {t('The saved plan needs recalculation.')}{' '}
          {mayPlan ? t('Choose Reschedule to apply the suggested dates.') : ''}
          <Impact preview={preview} />
        </div>
      )}
      {failure && (
        <ErrorMessage>
          {t.message(failure)}{' '}
          {retry && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !editable}
              onClick={() => void commit(retry.preview, retry.op)}
            >
              {t('Retry change')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFailure('');
              setRetry(null);
              reload();
            }}
          >
            {t('Refresh')}
          </Button>
        </ErrorMessage>
      )}
      {last && <Impact preview={last.preview} />}
      {!tasks.length ? (
        <div className="panel">
          <EmptyState
            title={
              filtered
                ? t('No matching tasks')
                : activeStories.length
                  ? t('No tasks yet')
                  : t('Add a Story to start')
            }
            action={
              filtered ? (
                <Button variant="outline" onClick={reset}>
                  {t('Clear filters')}
                </Button>
              ) : (
                <Button asChild>
                  <Link to={repo.base + '/projects?epic=' + encodeURIComponent(epic.id)}>
                    {t('Open project')}
                  </Link>
                </Button>
              )
            }
          >
            {filtered
              ? t('Try another Story, status or assignee.')
              : t('The timeline uses the tasks in this Epic.')}
          </EmptyState>
        </div>
      ) : view === 'timeline' ? (
        <Timeline
          graph={graph}
          tasks={tasks}
          baseline={compare.value}
          warnings={warnings}
          highlighted={highlighted}
          focusId={focus}
          destination={destination}
          editable={editable && !review.error}
          busy={busy}
          open={open}
          edit={edit}
          commit={(change) => void commit(change)}
        />
      ) : (
        <TaskTable
          graph={graph}
          tasks={tasks}
          warnings={warnings}
          baseline={compare.value}
          open={open}
          edit={edit}
        />
      )}
      {risk.size > 0 && (
        <details className="risk-list">
          <summary>{t('Scheduling warnings · {count}', { count: risk.size })}</summary>
          {all
            .filter((t) => risk.has(t.id))
            .map((task) => (
              <div key={task.id}>
                <button type="button" className="text-link" onClick={() => open(task)}>
                  {task.title}
                </button>
                <p>{warnings.get(task.id)?.map(t.message).join(' · ')}</p>
              </div>
            ))}
        </details>
      )}
      {target && (
        <ScheduleEditor
          {...target}
          close={() => setTarget(null)}
          editable={mayPlan}
          busy={busy}
          apply={apply}
          latest={refreshing ? null : graph}
        />
      )}
      {editor && (
        <EntityEditor
          target={editor}
          onClose={() => setEditor(null)}
          onSchedule={(task) => {
            const current = all.find((t) => t.id === task.id);
            setEditor(null);
            if (current) open(current);
            else setFailure('This task is no longer active in this Epic.');
          }}
        />
      )}
      {save && (
        <BaselineDialog
          initialGraph={graph}
          epicId={epic.id}
          onClose={() => setSave(false)}
          onSaved={setBaseId}
        />
      )}
    </div>
  );
}

function LivePlanner({ epic }: { epic: Epic }) {
  const t = useT();
  const { repo } = useWorkspace();
  const source = useEpicGraph(repo, epic);
  const [last, setLast] = useState<EpicGraph | null>(null);
  if (source.graph && source.graph !== last) setLast(source.graph);
  // Keep drafts and undo state mounted during a refresh, but never make a
  // partial page editable. The workspace gate unmounts immediately on denial.
  const graph = source.graph ?? last;
  return (
    <>
      {source.error && <RetryMessage message={source.error} retry={source.retry} />}
      {graph ? (
        <Planner graph={graph} refreshing={!source.graph} reload={source.retry} />
      ) : (
        !source.error && <Loading label={t('Loading the whole Epic…')} />
      )}
    </>
  );
}
export default function GanttPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { epicId } = useParams();
  const epic = data.epics.find((e) => e.id === epicId);
  if (!epicId && data.epics.length)
    return <Navigate replace to={repo.base + '/gantt/' + encodeURIComponent(data.epics[0].id)} />;
  if (!epic)
    return (
      <>
        <header className="page-header">
          <h1>{t('Gantt')}</h1>
        </header>
        <div className="panel">
          <EmptyState
            title={epicId ? t('Epic unavailable') : t('No active Epics')}
            action={
              <Button asChild>
                <Link to={repo.base + '/projects'}>{t('Go to Projects')}</Link>
              </Button>
            }
          >
            {epicId
              ? t('Choose another active Epic or restore an archived one.')
              : t('Create an Epic and a Story, then schedule your tasks here.')}
          </EmptyState>
        </div>
      </>
    );
  return <LivePlanner key={epic.id} epic={epic} />;
}
