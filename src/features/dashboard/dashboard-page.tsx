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
import { useWorkspace } from '@/data/workspace-context';
import { useActivity } from '@/data/use-activity';
import { useToday } from '@/lib/use-today';
import { currentMetrics, eventMetrics, logsInRange } from '@/domain/metrics';
import { displayDate, period, shiftDate } from '@/domain/dates';
import { isCalendarDate } from '@/domain/validation';
import { taskParents, visibleStories, visibleTasks } from '@/domain/selectors';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorMessage, Loading } from '@/components/feedback';
import { ActivityList } from '@/components/activity-list';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import type { Task } from '@/domain/types';

export default function DashboardPage() {
  const { data } = useWorkspace();
  const today = useToday();
  const [days, setDays] = useState(7);
  const [shown, setShown] = useState(12);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const current = currentMetrics(data);
  const tasks = visibleTasks(data);
  const stories = visibleStories(data);
  const start = period('daily', shiftDate(today, -Math.max(days - 1, 6))).start;
  const end = period('daily', today).end;
  const activity = useActivity(start, end);
  const week = period('weekly', today);
  const weekly = eventMetrics(logsInRange(activity.logs, week.start, week.end));
  const doing = tasks.filter((t) => t.status === 'doing');
  const due = tasks
    .filter(
      (t) => t.status !== 'done' && isCalendarDate(t.dueDate) && t.dueDate <= shiftDate(today, 7),
    )
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const chart = Array.from({ length: 7 }, (_, i) => {
    const key = shiftDate(today, i - 6);
    const range = period('daily', key);
    return { key, metrics: eventMetrics(logsInRange(activity.logs, range.start, range.end)) };
  });
  const max = Math.max(1, ...chart.map((d) => d.metrics.completionEvents + d.metrics.movesToDoing));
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
          <small>
            {epic?.title} <span> / </span> {story?.title}
          </small>
        </span>
        {task.dueDate && (
          <span
            className={`badge ${isCalendarDate(task.dueDate) && task.dueDate < today ? 'danger' : ''}`}
          >
            {!isCalendarDate(task.dueDate)
              ? 'Invalid date'
              : task.dueDate < today
                ? 'Overdue'
                : task.dueDate === today
                  ? 'Today'
                  : displayDate(task.dueDate, 'MMM d')}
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
          <p className="eyebrow">{displayDate(today, 'EEEE, MMMM d').toUpperCase()} · JST</p>
          <h1>Overview</h1>
        </div>
        <Button
          onClick={() =>
            setEditor({
              kind: stories.length ? 'task' : 'epic',
              parentId: stories.length === 1 ? stories[0].id : undefined,
            })
          }
        >
          <Plus />
          {stories.length ? 'New Task' : 'New Epic'}
        </Button>
      </header>
      {activity.error && <ErrorMessage>{activity.error}</ErrorMessage>}
      <div className="kpi-grid">
        <div className="kpi">
          <span className="kpi-label">
            <Layers3 size={16} />
            Active Stories
          </span>
          <strong>{current.activeStories}</strong>
          <small>Across all Epics</small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <Circle size={16} />
            In progress
          </span>
          <strong>{current.doing}</strong>
          <small>{current.todo} tasks ready to start</small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <CheckCheck size={16} />
            Completion events this week
          </span>
          <strong>{activity.ready ? weekly.completionEvents : '—'}</strong>
          <small>
            {activity.ready ? 'Every move into Done counts' : 'Loading activity history…'}
          </small>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <CircleCheck size={16} />
            Task completion ratio
          </span>
          <strong>{current.ratio === null ? 'N/A' : `${Math.round(current.ratio * 100)}%`}</strong>
          <small>
            {current.done} Done / {current.total} visible tasks
          </small>
        </div>
      </div>
      {!data.epics.length && (
        <div className="panel onboarding">
          <EmptyState
            title="No projects yet"
            action={
              <Button asChild>
                <Link to="/projects">
                  Create your first project
                  <ArrowRight />
                </Link>
              </Button>
            }
          >
            Create an Epic, then add Stories and Tasks.
          </EmptyState>
        </div>
      )}
      <div className="dashboard-grid">
        <section className="panel focus-panel">
          <div className="panel-title">
            <h2>In focus</h2>
            <Link to="/board" className="text-link">
              Open board <ArrowUpRight size={14} />
            </Link>
          </div>
          <p className="panel-subtitle">The tasks you’re working on right now.</p>
          {doing.length ? (
            <div>{doing.map(taskRow)}</div>
          ) : (
            <div className="quiet-empty">
              <Circle size={24} />
              <p>Nothing in progress right now.</p>
              <Link to="/board" className="text-link">
                Choose a next step <ArrowRight size={13} />
              </Link>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel-title">
            <h2>The last 7 days</h2>
            <span className="badge">Activity events</span>
          </div>
          {!activity.ready ? (
            <Loading label={activity.error ? 'Activity unavailable' : 'Loading activity…'} />
          ) : (
            <>
              <div
                className="activity-chart"
                role="img"
                aria-label={chart
                  .map(
                    (d) =>
                      `${d.key}: ${d.metrics.completionEvents} completions, ${d.metrics.movesToDoing} moves to Doing`,
                  )
                  .join('; ')}
              >
                {chart.map((d) => (
                  <div className={`chart-day ${d.key === today ? 'today' : ''}`} key={d.key}>
                    <div className="bar-track">
                      <div
                        className="bar-doing"
                        style={{ height: `${(d.metrics.movesToDoing / max) * 100}%` }}
                      />
                      <div
                        className="bar-done"
                        style={{ height: `${(d.metrics.completionEvents / max) * 100}%` }}
                      />
                    </div>
                    <span>{displayDate(d.key, 'EEE')}</span>
                    <small>{d.metrics.completionEvents + d.metrics.movesToDoing}</small>
                  </div>
                ))}
              </div>
              <div className="chart-legend">
                <span>
                  <i className="legend-done" />
                  Completion events
                </span>
                <span>
                  <i className="legend-doing" />
                  Moves to Doing
                </span>
              </div>
              {!activity.logs.length && <p className="chart-note">No activity recorded.</p>}
            </>
          )}
        </section>
      </div>
      <div className="dashboard-grid secondary-grid">
        <section className="panel">
          <div className="panel-title">
            <h2>Coming up</h2>
            <CalendarDays size={17} className="muted" />
          </div>
          <p className="panel-subtitle">Overdue and due within the next 7 days.</p>
          {due.length ? due.map(taskRow) : <p className="small-empty">No upcoming due dates.</p>}
        </section>
        <section className="panel reflect-card">
          <NotebookPen size={23} />
          <div>
            <h2>Daily review</h2>
          </div>
          <Button variant="outline" asChild>
            <Link to="/reviews/daily">
              Write a daily review <ArrowRight />
            </Link>
          </Button>
        </section>
      </div>
      <section className="panel project-progress">
        <div className="panel-title">
          <h2>Project progress</h2>
          <Link to="/projects" className="text-link">
            All projects <ArrowUpRight size={14} />
          </Link>
        </div>
        <p className="panel-subtitle">Current visible task counts, grouped by Epic and Story.</p>
        {data.epics
          .filter((e) => e.status === 'active')
          .map((epic) => {
            const epicStories = stories.filter((s) => s.epicId === epic.id);
            const epicTasks = tasks.filter((t) => epicStories.some((s) => s.id === t.storyId));
            const done = epicTasks.filter((t) => t.status === 'done').length;
            return (
              <div className="progress-project" key={epic.id}>
                <div className="progress-heading">
                  <strong>{epic.title}</strong>
                  <span className="muted">
                    {epicTasks.length
                      ? `${done}/${epicTasks.length} tasks · ${Math.round((done / epicTasks.length) * 100)}%`
                      : 'Task completion ratio: N/A'}
                  </span>
                </div>
                <div className="progress-track">
                  <span
                    style={{ width: `${epicTasks.length ? (done / epicTasks.length) * 100 : 0}%` }}
                  />
                </div>
                <div className="story-progress">
                  {epicStories.map((story) => {
                    const items = epicTasks.filter((t) => t.storyId === story.id);
                    return (
                      <span key={story.id}>
                        {story.title}
                        <small>
                          {items.filter((t) => t.status === 'done').length}/{items.length} tasks
                        </small>
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        {!data.epics.some((epic) => epic.status === 'active') && (
          <p className="small-empty">No projects to show.</p>
        )}
      </section>
      <section className="panel history-panel">
        <div className="panel-title">
          <h2>Activity history</h2>
          <select
            aria-label="Activity history range"
            className="filter-select"
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setShown(12);
            }}
          >
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </select>
        </div>
        <p className="panel-subtitle">
          A record of what changed, including archived work. All times JST.
        </p>
        {activity.error ? (
          <ErrorMessage>{activity.error}</ErrorMessage>
        ) : activity.ready ? (
          <>
            <ActivityList logs={activity.logs.slice(0, shown)} />
            {activity.logs.length > shown && (
              <Button variant="ghost" onClick={() => setShown((v) => v + 20)}>
                Show more activity
              </Button>
            )}
          </>
        ) : (
          <Loading label="Loading history…" />
        )}
      </section>
      {editor && <EntityEditor target={editor} onClose={() => setEditor(null)} />}
    </>
  );
}
