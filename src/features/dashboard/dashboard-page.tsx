import { useT } from '@/i18n/language';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  CheckCheck,
  Circle,
  CircleCheck,
  Layers3,
  NotebookPen,
  Plus,
} from 'lucide-react';
import { BaselineProgress } from '@/features/planning/comparison';
import { useSpace } from '@/data/space-context';
import { Assignee } from '@/features/workspaces/assignment';
import { useWorkspace } from '@/data/workspace-context';
import { useToday } from '@/lib/use-today';
import { useDashboardCounts } from '@/data/dashboard-queries';
import { useTaskPages, useDuePages } from '@/data/use-task-queries';
import { QueryFeedback } from '@/components/query-feedback';
import { ProjectProgress } from './project-progress';
import { displayDate, shiftDate, TIME_ZONE } from '@/domain/dates';
import { isCalendarDate } from '@/domain/validation';
import { activeStoryCount } from '@/domain/metrics';
import { taskParents, visibleStories } from '@/domain/selectors';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorMessage, Loading } from '@/components/feedback';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import type { Task } from '@/domain/types';

export default function DashboardPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { permissions } = useSpace();
  const today = useToday();
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [projectsShown, setProjectsShown] = useState(5);
  const stories = visibleStories(data);
  const ids = stories.map((s) => s.id);
  const stats = useDashboardCounts(repo, ids, today);
  const { current, weekly, chart } = stats;
  const doingPage = useTaskPages(repo, ids, 'doing', 'all', true);
  const duePage = useDuePages(repo, ids, shiftDate(today, 7));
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
        <Circle size={16} />
        <span>
          <strong>{task.title}</strong>
          <Assignee uid={task.assigneeUid} />
          <small>
            {epic?.title} <span> / </span> {story?.title}
          </small>
        </span>
        {task.dueDate && (
          <span
            className={`badge ${isCalendarDate(task.dueDate) && task.dueDate < today ? 'danger' : ''}`}
          >
            {!isCalendarDate(task.dueDate)
              ? t('Invalid date')
              : task.dueDate < today
                ? t('Overdue')
                : task.dueDate === today
                  ? t('Today')
                  : displayDate(task.dueDate, 'MMM d', t.lang)}
          </span>
        )}
        <ArrowUpRight size={14} />
      </button>
    );
  }
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">
            {displayDate(today, 'EEEE, MMMM d', t.lang).toUpperCase()} · {t('JST')}
          </p>
          <h1>{t('Overview')}</h1>
        </div>
        {permissions.edit && (
          <Button
            onClick={() =>
              setEditor({
                kind: stories.length ? 'task' : 'epic',
                parentId: stories.length === 1 ? stories[0].id : undefined,
              })
            }
          >
            <Plus />
            {stories.length ? t('New Task') : t('New Epic')}
          </Button>
        )}
      </header>
      <div className="section-toolbar">
        <span className="muted" role="status">
          {stats.loading
            ? t('Updating totals…')
            : stats.updatedAt
              ? t('Totals updated {time}', {
                  time: stats.updatedAt.toLocaleTimeString(t.lang === 'ja' ? 'ja-JP' : 'en-US', {
                    timeZone: TIME_ZONE,
                  }),
                })
              : t('Totals unavailable')}
        </span>
        <Button size="sm" variant="ghost" onClick={stats.refresh} disabled={stats.loading}>
          {t('Refresh totals')}
        </Button>
      </div>
      {stats.error && <ErrorMessage>{stats.error}</ErrorMessage>}
      <div className="kpi-grid">
        <div className="kpi">
          <span className="kpi-label">
            <Layers3 size={16} />
            {t('Active Stories')}
          </span>
          <strong>{activeStories}</strong>
          <small>{t('Across active Epics')}</small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <Circle size={16} />
            {t('In progress')}
          </span>
          <strong>{stats.ready ? current.doing : '—'}</strong>
          <small>
            {t('{count} tasks ready to start', { count: stats.ready ? current.todo : '—' })}
          </small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <CheckCheck size={16} />
            {t('Latest Done this week')}
          </span>
          <strong>{stats.ready ? weekly.done : '—'}</strong>
          <small>{t('Each Task’s latest Done time')}</small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <CircleCheck size={16} />
            {t('Task completion ratio')}
          </span>
          <strong>
            {!stats.ready
              ? '—'
              : current.ratio === null
                ? t('N/A')
                : `${Math.round(current.ratio * 100)}%`}
          </strong>
          <small>
            {t('{done} Done / {total} visible tasks', {
              done: stats.ready ? current.done : '—',
              total: stats.ready ? current.total : '—',
            })}
          </small>
        </div>
      </div>
      {!data.epics.length && (
        <div className="panel onboarding">
          <EmptyState
            title={t('No projects yet')}
            action={
              permissions.edit && (
                <Button asChild>
                  <Link to={(repo.base ?? '') + '/projects'}>
                    {t('Create your first project')}
                    <ArrowRight />
                  </Link>
                </Button>
              )
            }
          >
            {permissions.edit
              ? t('Create an Epic, then add Stories and Tasks.')
              : t('No active projects in this team.')}
          </EmptyState>
        </div>
      )}
      <div className="dashboard-grid">
        <section className="panel focus-panel">
          <div className="panel-title">
            <h2>{t('In focus')}</h2>
            <Link to={(repo.base ?? '') + '/board'} className="text-link">
              {t('Open board')} <ArrowUpRight size={14} />
            </Link>
          </div>
          <p className="panel-subtitle">{t('The tasks you’re working on right now.')}</p>
          {!doingPage.ready || doingPage.error ? null : doing.length ? (
            <div>{doing.map(taskRow)}</div>
          ) : (
            <div className="quiet-empty">
              <Circle size={24} />
              <p>{t('Nothing in progress right now.')}</p>
              <Link to={(repo.base ?? '') + '/board'} className="text-link">
                {t('Choose a next step')} <ArrowRight size={13} />
              </Link>
            </div>
          )}
          <QueryFeedback {...doingPage} />
        </section>
        <section className="panel">
          <div className="panel-title">
            <h2>{t('The last 7 days')}</h2>
            <span className="badge">{t('Latest status times')}</span>
          </div>
          {stats.chartError && <ErrorMessage>{stats.chartError}</ErrorMessage>}
          {!stats.chartReady ? (
            stats.chartError ? null : (
              <Loading label={t('Loading status totals…')} />
            )
          ) : (
            <>
              <div
                className="activity-chart"
                role="img"
                aria-label={chart
                  .map((d) =>
                    t('{date}: {done} latest Done, {doing} latest Doing', {
                      date: d.key,
                      done: d.metrics.done,
                      doing: d.metrics.doing,
                    }),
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
                    <span>{displayDate(d.key, 'EEE', t.lang)}</span>
                    <small>{d.metrics.done + d.metrics.doing}</small>
                  </div>
                ))}
              </div>
              <div className="chart-legend">
                <span>
                  <i className="legend-done" />
                  {t('Latest Done')}
                </span>
                <span>
                  <i className="legend-doing" />
                  {t('Latest Doing')}
                </span>
              </div>
              <p className="chart-note">
                {t('One latest time per Task and status, including archived Tasks.')}
              </p>
            </>
          )}
        </section>
      </div>
      <div className="dashboard-grid secondary-grid">
        <section className="panel">
          <div className="panel-title">
            <h2>{t('Coming up')}</h2>
            <CalendarDays size={17} className="muted" />
          </div>
          <p className="panel-subtitle">{t('Overdue and due within the next 7 days.')}</p>
          {duePage.ready &&
            !duePage.error &&
            (due.length ? (
              due.map(taskRow)
            ) : (
              <p className="small-empty">{t('No upcoming due dates.')}</p>
            ))}
          <QueryFeedback {...duePage} />
        </section>
        <section className="panel reflect-card">
          <NotebookPen size={23} />
          <div>
            <h2>{t('Daily review')}</h2>
          </div>
          <Button variant="outline" asChild>
            <Link to={(repo.base ?? '') + '/reviews/daily'}>
              {t('Write a daily review')} <ArrowRight />
            </Link>
          </Button>
        </section>
      </div>
      <section className="panel project-progress">
        <div className="panel-title">
          <h2>{t('Project progress')}</h2>
          <Link to={(repo.base ?? '') + '/projects'} className="text-link">
            {t('All projects')} <ArrowUpRight size={14} />
          </Link>
        </div>
        <p className="panel-subtitle">
          {t('Current visible task counts, grouped by Epic and Story.')}
        </p>
        {!stats.ready && !stats.error && data.epics.length > 0 && (
          <Loading label={t('Loading project totals…')} />
        )}
        {(stats.ready || stats.error) &&
          data.epics
            .filter((e) => e.status === 'active')
            .slice(0, projectsShown)
            .map((epic) => <ProjectProgress key={epic.id} epic={epic} stories={stories} />)}
        {data.epics.filter((e) => e.status === 'active').length > projectsShown && (
          <Button variant="outline" onClick={() => setProjectsShown((n) => n + 5)}>
            {t('More projects')}
          </Button>
        )}
        {!data.epics.some((epic) => epic.status === 'active') && (
          <p className="small-empty">{t('No projects to show.')}</p>
        )}
      </section>
      <BaselineProgress through={today} />
      {editor && <EntityEditor target={editor} onClose={() => setEditor(null)} />}
    </>
  );
}
