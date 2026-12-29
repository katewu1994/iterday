import { useT } from '@/i18n/language';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, RefreshCw } from 'lucide-react';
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
import { TaskStatusSelect } from '@/components/task-status-select';
import { useToast } from '@/components/toast';
import { DueBadge } from '@/components/due-badge';
import { statusLabels, taskStatuses, type Task } from '@/domain/types';

export default function DashboardPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { permissions } = useSpace();
  const today = useToday();
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const toast = useToast();
  const [projectsShown, setProjectsShown] = useState(5);
  const stories = visibleStories(data);
  const ids = stories.map((s) => s.id);
  const stats = useDashboardCounts(repo, ids, today);
  const { current, weekly, chart } = stats;
  const doingPage = useTaskPages(repo, ids, 'doing', 'all', true);
  const duePage = useDuePages(repo, ids, shiftDate(today, 7));
  const doing = doingPage.items,
    dated = duePage.items.filter((task) => isCalendarDate(task.dueDate)),
    // A Task in focus already shows its due date above.
    due = dated.filter((task) => !doing.some(({ id }) => id === task.id));
  const activeStories = activeStoryCount(data);
  const max = Math.max(1, ...chart.map((d) => d.metrics.done + d.metrics.doing));
  function taskRow(task: Task) {
    const { story, epic } = taskParents(task, data);
    return (
      <div className="focus-task" key={task.id}>
        <TaskStatusSelect
          task={task}
          onError={setMoveError}
          onMoved={(status) => {
            toast.show(t('Moved to {status}.', { status: t.label(statusLabels[status]) }));
            stats.refresh();
          }}
        />
        <button
          type="button"
          className="focus-task-open"
          onClick={() => setEditor({ kind: 'task', entity: task })}
        >
          <strong>{task.title}</strong>
          <Assignee uid={task.assigneeUid} />
          <small>
            {epic?.title} / {story?.title}
          </small>
        </button>
        <DueBadge task={task} today={today} />
      </div>
    );
  }
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{displayDate(today, 'EEEE, MMMM d', t.lang)}</p>
          <h1>{t('Overview')}</h1>
        </div>
        <div className="header-actions">
          <span className="muted" role="status">
            {stats.loading ? t('Updating totals…') : !stats.updatedAt && t('Totals unavailable')}
          </span>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('Refresh totals')}
            title={
              stats.updatedAt
                ? t('Totals updated {time}', {
                    time: stats.updatedAt.toLocaleTimeString(t.lang === 'ja' ? 'ja-JP' : 'en-US', {
                      timeZone: TIME_ZONE,
                      hour: 'numeric',
                      minute: '2-digit',
                    }),
                  })
                : t('Refresh totals')
            }
            onClick={stats.refresh}
            disabled={stats.loading}
          >
            <RefreshCw />
          </Button>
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
        </div>
      </header>
      {stats.error && <ErrorMessage>{stats.error}</ErrorMessage>}
      {moveError && <ErrorMessage>{moveError}</ErrorMessage>}
      {toast.element}
      {data.epics.length > 0 && (
        <section className="status-band" aria-label={t('Tasks by status')}>
          {taskStatuses.map((status) => (
            <Link
              className="status-segment"
              data-status={status}
              key={status}
              to={(repo.base ?? '') + '/board?status=' + status}
              style={{ flexGrow: stats.ready && current.total ? current[status] : 1 }}
            >
              <span>{t.label(statusLabels[status])}</span>
              <strong>{stats.ready ? current[status] : '—'}</strong>
            </Link>
          ))}
        </section>
      )}
      <div className="kpi-grid">
        <div
          className="kpi"
          title={
            stats.ready
              ? t('{done} Done / {total} visible tasks', {
                  done: current.done,
                  total: current.total,
                })
              : undefined
          }
        >
          <strong>
            {!stats.ready
              ? '—'
              : current.ratio === null
                ? t('N/A')
                : `${Math.round(current.ratio * 100)}%`}
          </strong>
          <span className="kpi-label">{t('Task completion ratio')}</span>
        </div>
        <div className="kpi">
          <strong>{stats.ready ? weekly.done : '—'}</strong>
          <span className="kpi-label">{t('Latest Done this week')}</span>
        </div>
        <div className="kpi">
          <strong>{activeStories}</strong>
          <span className="kpi-label">{t('Active Stories')}</span>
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
        <div>
          <section className="panel focus-panel">
            <div className="panel-title">
              <h2>{t('In focus')}</h2>
              <Link to={(repo.base ?? '') + '/board'} className="text-link">
                {t('Open board')}
              </Link>
            </div>
            {!doingPage.ready || doingPage.error ? null : doing.length ? (
              <div>{doing.map(taskRow)}</div>
            ) : (
              <div className="quiet-empty">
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
              <h2>{t('Coming up')}</h2>
            </div>
            {duePage.ready &&
              !duePage.error &&
              (due.length ? (
                due.map(taskRow)
              ) : (
                <p className="small-empty">
                  {dated.length ? t('Nothing else is due soon.') : t('No upcoming due dates.')}
                </p>
              ))}
            <QueryFeedback {...duePage} />
          </section>
        </div>
        <div>
          <section className="panel">
            <div className="panel-title">
              <h2>{t('The last 7 days')}</h2>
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
                      <small>{d.metrics.done + d.metrics.doing || ''}</small>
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
              </>
            )}
          </section>
          <section className="panel reflect-card">
            <h2>{t('Daily review')}</h2>
            <Button variant="outline" asChild>
              <Link to={(repo.base ?? '') + '/reviews/daily'}>
                {t('Write a daily review')} <ArrowRight />
              </Link>
            </Button>
          </section>
          <section className="panel project-progress">
            <div className="panel-title">
              <h2>{t('Project progress')}</h2>
              <Link to={(repo.base ?? '') + '/projects'} className="text-link">
                {t('All projects')}
              </Link>
            </div>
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
        </div>
      </div>
      <BaselineProgress through={today} />
      {editor && <EntityEditor target={editor} onClose={() => setEditor(null)} />}
    </>
  );
}
