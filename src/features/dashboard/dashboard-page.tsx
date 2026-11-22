import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import {
  faArrowRight,
  faArrowsRotate,
  faBullseye,
  faCalendarDay,
  faChartColumn,
  faChartPie,
  faCheckDouble,
  faChevronRight,
  faCircleHalfStroke,
  faLayerGroup,
  faPenToSquare,
  faPlus,
} from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { Icon } from '@/components/icon';
import { useWorkspace } from '@/data/workspace-context';
import { useToday } from '@/lib/use-today';
import { useDashboardCounts } from '@/data/dashboard-queries';
import { useTaskPages, useRelatedWorkspace } from '@/data/use-task-queries';
import { usePagedQueries } from '@/data/use-query-data';
import { dueTaskQueries } from '@/data/queries';
import { QueryFeedback } from '@/components/query-feedback';
import { ProjectProgress } from './project-progress';
import { displayDate, shiftDate } from '@/domain/dates';
import { isCalendarDate } from '@/domain/validation';
import { activeStoryCount } from '@/domain/metrics';
import { taskParents, visibleStories } from '@/domain/selectors';
import { EmptyState, ErrorMessage, Loading } from '@/components/feedback';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import type { Task } from '@/domain/types';

function PanelTitle({
  icon,
  title,
  children,
}: {
  icon: IconDefinition;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="panel-title">
      <h2>
        <Icon icon={icon} className="panel-icon" />
        {title}
      </h2>
      {children}
    </div>
  );
}
function Kpi({
  icon,
  label,
  value,
  note,
}: {
  icon: IconDefinition;
  label: string;
  value: ReactNode;
  note: ReactNode;
}) {
  return (
    <Paper variant="outlined" className="kpi">
      <span className="kpi-label">
        <span className="kpi-icon">
          <Icon icon={icon} />
        </span>
        {label}
      </span>
      <strong>{value}</strong>
      <small>{note}</small>
    </Paper>
  );
}
const compareDue = (a: Task, b: Task) =>
  (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.id.localeCompare(b.id);
export default function DashboardPage() {
  const { data: catalog, repo } = useWorkspace();
  const related = useRelatedWorkspace(repo, catalog, []);
  const { data } = related;
  const today = useToday();
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [projectsShown, setProjectsShown] = useState(5);
  const stories = visibleStories(data);
  const ids = stories.map((s) => s.id);
  const stats = useDashboardCounts(repo, ids, today);
  const { current, weekly, chart } = stats;
  const doingPage = useTaskPages(repo, ids, 'doing');
  const dueKey = JSON.stringify([...ids].sort());
  const dueQueries = useMemo(
    () => dueTaskQueries(repo, JSON.parse(dueKey) as string[], shiftDate(today, 7)),
    [repo, dueKey, today],
  );
  const duePage = usePagedQueries<Task>(dueQueries, compareDue);
  const doing = doingPage.items,
    due = duePage.items.filter((task) => isCalendarDate(task.dueDate));
  const activeStories = activeStoryCount(data);
  const max = Math.max(1, ...chart.map((d) => d.metrics.done + d.metrics.doing));
  function taskRow(task: Task) {
    const { story, epic } = taskParents(task, data);
    return (
      <button
        className="focus-task"
        key={task.id}
        onClick={() => setEditor({ kind: 'task', entity: task })}
      >
        <Icon icon={faCircleHalfStroke} className="focus-task-icon" />
        <span>
          <strong>{task.title}</strong>
          <small>
            {epic?.title} <span> / </span> {story?.title}
          </small>
        </span>
        {task.dueDate && (
          <Chip
            color={isCalendarDate(task.dueDate) && task.dueDate < today ? 'error' : 'default'}
            label={
              !isCalendarDate(task.dueDate)
                ? 'Invalid date'
                : task.dueDate < today
                  ? 'Overdue'
                  : task.dueDate === today
                    ? 'Today'
                    : displayDate(task.dueDate, 'MMM d')
            }
          />
        )}
        <Icon icon={faChevronRight} className="focus-task-arrow" />
      </button>
    );
  }
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{displayDate(today, 'EEEE, MMMM d').toUpperCase()} · JST</p>
          <h1>Overview</h1>
        </div>
        <Button
          startIcon={<Icon icon={faPlus} />}
          onClick={() =>
            setEditor({
              kind: stories.length ? 'task' : 'epic',
              parentId: stories.length === 1 ? stories[0].id : undefined,
            })
          }
        >
          {stories.length ? 'New Task' : 'New Epic'}
        </Button>
      </header>
      <div className="section-toolbar">
        <span className="muted" role="status">
          {stats.loading
            ? 'Updating totals…'
            : stats.updatedAt
              ? `Totals updated ${stats.updatedAt.toLocaleTimeString()}`
              : 'Totals unavailable'}
        </span>
        <Button
          size="small"
          variant="text"
          startIcon={<Icon icon={faArrowsRotate} spin={stats.loading} />}
          onClick={stats.refresh}
          disabled={stats.loading}
        >
          Refresh totals
        </Button>
      </div>
      {(stats.error || related.error) && (
        <ErrorMessage>{stats.error ?? related.error}</ErrorMessage>
      )}
      <div className="kpi-grid">
        <Kpi
          icon={faLayerGroup}
          label="Active Stories"
          value={related.ready ? activeStories : '—'}
          note="Across active Epics"
        />
        <Kpi
          icon={faCircleHalfStroke}
          label="In progress"
          value={stats.ready ? current.doing : '—'}
          note={`${stats.ready ? current.todo : '—'} tasks ready to start`}
        />
        <Kpi
          icon={faCheckDouble}
          label="Latest Done this week"
          value={stats.ready ? weekly.done : '—'}
          note="Each Task’s latest Done time"
        />
        <Kpi
          icon={faChartPie}
          label="Task completion ratio"
          value={
            !stats.ready
              ? '—'
              : current.ratio === null
                ? 'N/A'
                : `${Math.round(current.ratio * 100)}%`
          }
          note={`${stats.ready ? current.done : '—'} Done / ${stats.ready ? current.total : '—'} visible tasks`}
        />
      </div>
      {!catalog.epics.length && (
        <Paper variant="outlined" className="panel onboarding">
          <EmptyState
            title="No projects yet"
            action={
              <Button component={Link} to="/projects" endIcon={<Icon icon={faArrowRight} />}>
                Create your first project
              </Button>
            }
          >
            Create an Epic, then add Stories and Tasks.
          </EmptyState>
        </Paper>
      )}
      <div className="dashboard-grid">
        <Paper component="section" variant="outlined" className="panel focus-panel">
          <PanelTitle icon={faBullseye} title="In focus">
            <Link to="/board" className="text-link">
              Open board <Icon icon={faArrowRight} />
            </Link>
          </PanelTitle>
          <p className="panel-subtitle">The tasks you’re working on right now.</p>
          {!doingPage.ready || doingPage.error ? null : doing.length ? (
            <div>{doing.map(taskRow)}</div>
          ) : (
            <div className="quiet-empty">
              <Icon icon={faBullseye} className="quiet-empty-icon" />
              <p>Nothing in progress right now.</p>
              <Link to="/board" className="text-link">
                Choose a next step <Icon icon={faArrowRight} />
              </Link>
            </div>
          )}
          <QueryFeedback {...doingPage} />
        </Paper>
        <Paper component="section" variant="outlined" className="panel">
          <PanelTitle icon={faChartColumn} title="The last 7 days">
            <Chip label="Latest status times" />
          </PanelTitle>
          {!stats.ready ? (
            <Loading label="Loading status totals…" />
          ) : (
            <>
              <div
                className="activity-chart"
                role="img"
                aria-label={chart
                  .map(
                    (d) =>
                      `${d.key}: ${d.metrics.done} latest Done, ${d.metrics.doing} latest Doing`,
                  )
                  .join('; ')}
              >
                {chart.map((d) => (
                  <div className={`chart-day ${d.key === today ? 'today' : ''}`} key={d.key}>
                    <div className="bar-track">
                      <div
                        className="bar-doing"
                        style={{ height: `${(d.metrics.doing / max) * 100}%` }}
                      />
                      <div
                        className="bar-done"
                        style={{ height: `${(d.metrics.done / max) * 100}%` }}
                      />
                    </div>
                    <span>{displayDate(d.key, 'EEE')}</span>
                    <small>{d.metrics.done + d.metrics.doing}</small>
                  </div>
                ))}
              </div>
              <div className="chart-legend">
                <span>
                  <i className="legend-done" />
                  Latest Done
                </span>
                <span>
                  <i className="legend-doing" />
                  Latest Doing
                </span>
              </div>
              <p className="chart-note">
                One latest time per Task and status, including archived Tasks.
              </p>
            </>
          )}
        </Paper>
      </div>
      <div className="dashboard-grid secondary-grid">
        <Paper component="section" variant="outlined" className="panel">
          <PanelTitle icon={faCalendarDay} title="Coming up" />
          <p className="panel-subtitle">Overdue and due within the next 7 days.</p>
          {duePage.ready &&
            !duePage.error &&
            (due.length ? due.map(taskRow) : <p className="small-empty">No upcoming due dates.</p>)}
          <QueryFeedback {...duePage} />
        </Paper>
        <Paper component="section" variant="outlined" className="panel reflect-card">
          <span className="reflect-icon">
            <Icon icon={faPenToSquare} />
          </span>
          <div>
            <h2>Daily review</h2>
          </div>
          <Button
            variant="outlined"
            component={Link}
            to="/reviews/daily"
            endIcon={<Icon icon={faArrowRight} />}
          >
            Write a daily review
          </Button>
        </Paper>
      </div>
      <Paper component="section" variant="outlined" className="panel project-progress">
        <PanelTitle icon={faLayerGroup} title="Project progress">
          <Link to="/projects" className="text-link">
            All projects <Icon icon={faArrowRight} />
          </Link>
        </PanelTitle>
        <p className="panel-subtitle">Current visible task counts, grouped by Epic and Story.</p>
        {data.epics
          .filter((e) => e.status === 'active')
          .slice(0, projectsShown)
          .map((epic) => (
            <ProjectProgress key={epic.id} epic={epic} stories={stories} />
          ))}
        {data.epics.filter((e) => e.status === 'active').length > projectsShown && (
          <Button
            variant="outlined"
            startIcon={<Icon icon={faPlus} />}
            onClick={() => setProjectsShown((n) => n + 5)}
          >
            More projects
          </Button>
        )}
        {!data.epics.some((epic) => epic.status === 'active') && (
          <p className="small-empty">No projects to show.</p>
        )}
      </Paper>
      {editor && <EntityEditor target={editor} onClose={() => setEditor(null)} />}
    </>
  );
}
