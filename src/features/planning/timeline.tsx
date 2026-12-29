import { useT } from '@/i18n/language';
import { useState, useLayoutEffect, useMemo, useRef, useId, type CSSProperties } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Clock3,
  TriangleAlert,
  Check,
  SquarePen,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Assignee } from '@/features/workspaces/assignment';
import { useToday } from '@/lib/use-today';
import { statusLabels, type Task } from '@/domain/types';
import { isCalendarDate } from '@/domain/validation';
import { monthDay } from './timeline-model';
import {
  actualFinish,
  taskStarted,
  taskPlan,
  visibleGraphTasks,
  type Dependency,
  type EpicGraph,
  type SchedulePreview,
  type TaskPlan,
} from '@/domain/scheduling';
import type { SavedBaseline } from '@/domain/baselines';
import { planLabel } from './schedule-editor';
import { DependencyInspector } from './dependency-inspector';
import {
  summaryRange,
  barRange,
  chartRows,
  connectorPath,
  markerPosition,
  shiftWindow,
  storyHeight,
  taskHeight,
  timeAxis,
  timePosition,
  type ChartRow,
  type Scale,
  type TimeAxis,
} from './timeline-model';
import { usePlanDrag } from './use-plan-drag';

interface TimelineProps {
  graph: EpicGraph;
  tasks: Task[];
  baseline: SavedBaseline | null;
  warnings: Map<string, string[]>;
  highlighted: Set<string>;
  focusId?: string;
  destination?: { anchor: string; taskId: string };
  editable: boolean;
  busy: boolean;
  open: (task: Task) => void;
  edit: (task: Task) => void;
  commit: (preview: SchedulePreview) => void;
}
function Axis({ axis, today }: { axis: TimeAxis; today: string }) {
  return (
    <div className="time-ruler" aria-hidden="true">
      <div className="time-months">
        {axis.months.map((m, i) => (
          <div key={i} style={{ width: m.width }}>
            <span>{m.label}</span>
          </div>
        ))}
      </div>
      <div className="time-ticks">
        {axis.ticks.map((t) => (
          <span
            key={t.key}
            className={t.key === today ? 'tick-today' : t.weekend ? 'tick-weekend' : ''}
            style={{ width: t.width }}
          >
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}
function Dependencies({
  axis,
  graph,
  rows,
  height,
  plans,
  inspect,
}: {
  axis: TimeAxis;
  graph: EpicGraph;
  rows: ChartRow[];
  height: number;
  plans: Map<string, TaskPlan>;
  inspect: (d: Dependency) => void;
}) {
  const t = useT();
  const arrow = useId();
  const positions = new Map<string, { start: number; end: number; y: number }>();
  for (const row of rows) {
    if (row.type === 'story') continue;
    const plan = plans.get(row.task.id) ?? row.task;
    const box = barRange(axis, plan);
    if (!box) continue;
    positions.set(row.task.id, {
      start: box.left - 2,
      end: box.left + box.width + 2,
      y: row.y + taskHeight / 2 - 3,
    });
  }
  const labels = new Map(graph.tasks.map((t) => [t.id, t.title]));
  return (
    <svg
      className="timeline-links"
      width={axis.width}
      height={height}
      role="group"
      aria-label={t('Task dependencies')}
    >
      <defs>
        <marker id={arrow} markerWidth="6" markerHeight="6" refX="5.5" refY="3" orient="auto">
          <path d="M0 0 L6 3 L0 6 Z" fill="currentColor" />
        </marker>
      </defs>
      {graph.dependencies.map((d) => {
        const from = positions.get(d.predecessorId),
          to = positions.get(d.successorId);
        if (!from || !to) return null;
        const path = connectorPath({ x: from.end, y: from.y }, { x: to.start, y: to.y });
        const name = t('Dependency from {from} to {to}', {
          from: labels.get(d.predecessorId) ?? d.predecessorId,
          to: labels.get(d.successorId) ?? d.successorId,
        });
        return (
          <g
            key={d.id}
            className="link-hit"
            role="button"
            aria-label={name}
            tabIndex={0}
            onClick={() => inspect(d)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                inspect(d);
              }
            }}
          >
            <title>{name}</title>
            <path
              d={path}
              stroke="transparent"
              strokeWidth={16}
              fill="none"
              pointerEvents="stroke"
            />
            <path
              d={path}
              stroke="currentColor"
              fill="none"
              strokeWidth={1.4}
              markerEnd={`url(#${arrow})`}
            />
          </g>
        );
      })}
    </svg>
  );
}
function beginning(tasks: Task[], today: string) {
  const planned = tasks
    .map((t) => t.plannedStartDate)
    .filter((s): s is string => isCalendarDate(s))
    .sort();
  return (
    planned[0] ??
    tasks
      .map((t) => t.dueDate)
      .filter((s): s is string => isCalendarDate(s))
      .sort()[0] ??
    today
  );
}
const noFolds = new Set<string>();
export function Timeline({
  graph,
  tasks,
  baseline,
  warnings,
  highlighted,
  focusId,
  destination,
  editable,
  busy,
  open,
  edit,
  commit,
}: TimelineProps) {
  const t = useT();
  const today = useToday();
  const [scale, setScale] = useState<Scale>('days');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [edge, setEdge] = useState<Dependency | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const projection = JSON.stringify(tasks.map((t) => t.id));
  const expanded = reveal === projection;
  const scope = useMemo(() => visibleGraphTasks(graph), [graph]);
  const groups = useMemo(() => {
    const byStory = new Map<string, Task[]>();
    for (const task of scope) {
      if (!byStory.has(task.storyId)) byStory.set(task.storyId, []);
      byStory.get(task.storyId)!.push(task);
    }
    return byStory;
  }, [scope]);
  const activeFolds = expanded ? noFolds : folded;
  const displayed = expanded ? scope : tasks;
  const [local, setLocal] = useState(() => ({
    anchor: tasks.find((t) => t.id === focusId)?.plannedStartDate ?? beginning(tasks, today),
    source: destination,
  }));
  const view = destination && local.source !== destination ? destination : local;
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const axis = useMemo(() => timeAxis(view.anchor, scale, t.lang), [view, scale, t.lang]);
  const { rows, height } = useMemo(
    () => chartRows(graph.stories, displayed, activeFolds),
    [graph.stories, displayed, activeFolds],
  );
  const { ghost, handlers, release } = usePlanDrag(
    graph,
    axis.unit,
    editable && !busy,
    open,
    commit,
  );
  const plans = new Map(ghost?.preview?.changes.map((c) => [c.task.id, c.after]));
  const original = new Map(baseline?.items.map((t) => [t.id, t]));
  const now = markerPosition(axis, today);
  const visible = new Set(rows.flatMap((row) => (row.type === 'task' ? [row.task.id] : [])));
  const active = new Map(scope.map((t) => [t.id, t]));
  const named = new Map(graph.tasks.map((t) => [t.id, t.title]));
  const incoming = new Map<string, string[]>();
  for (const d of graph.dependencies) {
    const name =
      (named.get(d.predecessorId) ?? t('Unavailable')) +
      (active.has(d.predecessorId) ? '' : t(' (paused)'));
    const parents = incoming.get(d.successorId) ?? [];
    parents.push(name);
    incoming.set(d.successorId, parents);
  }
  const epicSummary = summaryRange(axis, scope, plans, t);
  const hidden = graph.dependencies.filter(
    (d) =>
      active.has(d.predecessorId) &&
      active.has(d.successorId) &&
      visible.has(d.predecessorId) !== visible.has(d.successorId),
  );
  const changed = ghost?.preview?.changes ?? [];
  const hiddenChanges = changed.filter((c) => !visible.has(c.task.id)).length;
  const direct = changed.find((c) => c.task.id === ghost?.taskId);
  const [selection, setSelected] = useState(focusId);
  const selected = destination && local.source !== destination ? destination.taskId : selection;
  // Re-labeling the time axis must not reset a scrolled timeline.
  const target = useMemo(() => timePosition(axis, view.anchor), [axis, view.anchor]);
  useLayoutEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const space = container.clientWidth - (heading.current?.clientWidth ?? 0);
    const tick = axis.unit * axis.step;
    const padding = space >= 550 && axis.step === 1 ? 2 : 0;
    container.scrollLeft = Math.floor(target / tick) * tick - padding * tick;
  }, [axis.step, axis.unit, target, view]);
  useLayoutEffect(() => {
    const node = scroll.current?.querySelector('[data-focused=true]');
    if (node && scroll.current) {
      const rect = node.getBoundingClientRect(),
        area = scroll.current.getBoundingClientRect();
      if (rect.bottom > area.bottom || rect.top < area.top + 65)
        scroll.current.scrollTop += rect.top - area.top - 72;
    }
  }, [selected]);
  function jump(anchor: string) {
    release();
    setLocal({ anchor, source: destination });
  }
  function page(direction: -1 | 1) {
    const container = scroll.current;
    if (!container) return;
    const width = container.clientWidth - (heading.current?.clientWidth ?? 0);
    const current = shiftWindow(axis.start, Math.round(container.scrollLeft / axis.unit));
    jump(shiftWindow(current, Math.round((width / axis.unit) * (direction === -1 ? -0.65 : 0.9))));
  }
  function toggle(id: string) {
    const next = new Set(activeFolds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setReveal(null);
    setFolded(next);
  }
  function focus(task: Task) {
    if (!visible.has(task.id)) setReveal(projection);
    setSelected(task.id);
    const date = task.plannedStartDate ?? original.get(task.id)?.plannedStartDate ?? task.dueDate;
    if (date && isCalendarDate(date)) jump(date);
  }
  const controls = (
    <div className="timeline-controls">
      <div className="row">
        <Button
          size="icon"
          variant="ghost"
          type="button"
          aria-label={t('Previous dates')}
          onClick={() => page(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button size="sm" variant="outline" type="button" onClick={() => jump(today)}>
          {t('Today')}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          type="button"
          aria-label={t('Next dates')}
          onClick={() => page(1)}
        >
          <ChevronRight />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          onClick={() => jump(beginning(tasks, today))}
        >
          {t('First task')}
        </Button>
      </div>
      <div className="segmented" role="group" aria-label={t('Timeline scale')}>
        {(['days', 'weeks'] as const).map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={s === scale}
            onClick={() => {
              const offset = scroll.current?.scrollLeft ?? 0;
              jump(shiftWindow(axis.start, Math.round(offset / axis.unit) + 1));
              setScale(s);
            }}
          >
            {s === 'days' ? t('Days') : t('Weeks')}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="timeline">
      {controls}
      {expanded && (
        <div className="hidden-links">
          {t('Showing all tasks temporarily.')}{' '}
          <button type="button" className="text-link" onClick={() => setReveal(null)}>
            {t('Restore view')}
          </button>
        </div>
      )}
      {hidden.length > 0 && (
        <div className="hidden-links">
          <details>
            <summary>
              {t(
                hidden.length === 1 ? '{count} hidden dependency' : '{count} hidden dependencies',
                { count: hidden.length },
              )}
            </summary>
            <ul>
              {hidden.map((d) => (
                <li key={d.id}>
                  <button type="button" className="text-link" onClick={() => setEdge(d)}>
                    {named.get(d.predecessorId)} → {named.get(d.successorId)}
                  </button>
                </li>
              ))}
            </ul>
          </details>
          <button type="button" className="text-link" onClick={() => setReveal(projection)}>
            {t('Show all tasks')}
          </button>
        </div>
      )}
      {ghost && (
        <p role="status" className="drag-preview">
          {ghost.error
            ? t.message(ghost.error)
            : direct
              ? direct.task.title +
                ' · ' +
                planLabel(direct.after, t) +
                (direct.after.startNoEarlierThan
                  ? ' · ' + t('Earliest {date}', { date: direct.after.startNoEarlierThan })
                  : '')
              : t('Dates unchanged')}
          {changed.length > 0 &&
            ' · ' +
              t('{count} affected', { count: changed.length }) +
              (hiddenChanges ? ' (' + t('{count} hidden', { count: hiddenChanges }) + ')' : '')}
          {ghost.preview?.warnings.size
            ? ' · ' + t('{count} warnings', { count: ghost.preview.warnings.size })
            : ''}
          {ghost.error ? (
            <button type="button" className="text-link" onClick={release}>
              {t('Dismiss')}
            </button>
          ) : (
            t(' · Esc to cancel')
          )}
        </p>
      )}
      <div
        className="timeline-scroll"
        ref={scroll}
        tabIndex={0}
        role="region"
        aria-label={t('Gantt timeline')}
        style={
          {
            '--day': axis.unit + 'px',
            '--chart-width': axis.width + 'px',
            '--group-height': storyHeight + 'px',
            '--row-height': taskHeight + 'px',
          } as CSSProperties
        }
      >
        <div className="time-canvas">
          <div className="time-header">
            <div ref={heading} className="time-name">
              <span>{t('Task / Story')}</span>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setReveal(null);
                  setFolded(activeFolds.size ? new Set() : new Set(graph.stories.map((s) => s.id)));
                }}
              >
                {activeFolds.size ? t('Expand all') : t('Collapse all')}
              </button>
            </div>
            <Axis axis={axis} today={today} />
          </div>
          <div className="time-story time-epic">
            <div
              className="time-name"
              title={graph.epic.title + ' · ' + epicSummary.dates + ' · ' + epicSummary.label}
            >
              <span className="summary-name">
                <strong>
                  {t('Epic ·')} {graph.epic.title}
                </strong>
                <small>{epicSummary.label}</small>
              </span>
            </div>
            <div className="calendar-grid" aria-hidden="true">
              {now !== null && <span className="today-line" style={{ left: now }} />}
            </div>
            <div className="time-lane">
              {epicSummary.span && (
                <span
                  className="story-span"
                  title={epicSummary.dates}
                  style={{ left: epicSummary.span.left, width: epicSummary.span.width }}
                />
              )}
            </div>
          </div>
          <div className="timeline-content">
            <div className="calendar-grid" aria-hidden="true">
              {now !== null && <span className="today-line" style={{ left: now }} />}
            </div>
            <Dependencies
              axis={axis}
              graph={graph}
              rows={rows}
              height={height}
              plans={plans}
              inspect={setEdge}
            />
            {rows.map((row) => {
              if (row.type === 'story') {
                const { story } = row;
                const { span, label, dates } = summaryRange(
                  axis,
                  groups.get(story.id) ?? [],
                  plans,
                  t,
                );
                return (
                  <div className="time-story" key={'s' + story.id}>
                    <button
                      type="button"
                      className="time-name"
                      aria-expanded={!activeFolds.has(story.id)}
                      onClick={() => toggle(story.id)}
                    >
                      {activeFolds.has(story.id) ? (
                        <ChevronRight size={15} />
                      ) : (
                        <ChevronDown size={15} />
                      )}
                      <span
                        className="summary-name"
                        title={story.title + ' · ' + dates + ' · ' + label}
                      >
                        <strong>{story.title}</strong>
                        <small>{label}</small>
                      </span>
                    </button>
                    <div className="time-lane">
                      {span && (
                        <span
                          className="story-span"
                          title={dates}
                          style={{ left: span.left, width: span.width }}
                        />
                      )}
                    </div>
                  </div>
                );
              }
              const { task } = row;
              const plan = plans.get(task.id) ?? taskPlan(task);
              const range = barRange(axis, plan);
              const old = barRange(axis, original.get(task.id) ?? {});
              const due = markerPosition(axis, task.dueDate);
              const actual = markerPosition(axis, actualFinish(task));
              const issues = ghost?.preview?.warnings.get(task.id) ?? warnings.get(task.id) ?? [];
              const risk = issues.filter((w) => w !== 'Unscheduled').map(t.message);
              const movable = editable && !busy && !taskStarted(task);
              const resizable = editable && !busy && task.status !== 'done';
              const title = planLabel(plan, t);
              const predecessors = incoming.get(task.id);
              // Automatic scheduling is the default, so only the exception is named.
              const mode = [
                plan.scheduleMode === 'manual' && t('Manual'),
                predecessors &&
                  t('After {names}', { names: predecessors.join(t.lang === 'ja' ? '、' : ', ') }),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <div
                  key={task.id}
                  className="time-task"
                  data-status={task.status}
                  data-focused={selected === task.id}
                  data-changed={plans.has(task.id) || highlighted.has(task.id)}
                >
                  <div className="time-name">
                    <button
                      className="timeline-item"
                      type="button"
                      aria-label={t('Schedule {name}', { name: task.title })}
                      onClick={() => open(task)}
                      title={[task.title, title, mode].filter(Boolean).join(' · ')}
                    >
                      <span className="timeline-title">
                        <i className="task-state-dot" aria-hidden="true" />
                        <strong>{task.title}</strong>
                        {risk.length > 0 && (
                          <TriangleAlert
                            size={14}
                            className="risk-text"
                            aria-label={risk.join('. ')}
                          />
                        )}
                      </span>
                      <span className="timeline-caption">
                        {plan.plannedStartDate && plan.plannedFinishDate
                          ? monthDay(plan.plannedStartDate, t) +
                            ' – ' +
                            monthDay(plan.plannedFinishDate, t)
                          : t('Unscheduled')}
                        {plan.durationWorkdays &&
                          ' · ' + t('{days}d', { days: plan.durationWorkdays })}
                      </span>
                      <span className="timeline-caption">
                        <span>{t.label(statusLabels[task.status])}</span>
                        <Assignee uid={task.assigneeUid} />
                        {mode && <span className="timeline-mode">{mode}</span>}
                      </span>
                    </button>
                    <button
                      type="button"
                      title={t('Task details')}
                      aria-label={t('Task details {name}', { name: task.title })}
                      className="time-edit"
                      onClick={() => edit(task)}
                    >
                      <SquarePen size={15} />
                    </button>
                  </div>
                  <div className="time-lane">
                    {old && (
                      <span
                        className="baseline-bar"
                        style={{ left: old.left, width: old.width }}
                        title={t('Baseline · {name}', {
                          name: planLabel(original.get(task.id)!, t),
                        })}
                      />
                    )}
                    {range ? (
                      <div
                        className="plan-bar"
                        data-short={range.width < 60}
                        data-narrow={range.width < 98}
                        data-risk={!!risk.length}
                        data-manual={plan.scheduleMode === 'manual'}
                        style={{ left: range.left, width: range.width }}
                      >
                        <button
                          type="button"
                          className="bar-body"
                          data-movable={movable}
                          aria-label={t('Plan for {name}', { name: task.title }) + ' · ' + title}
                          title={
                            title +
                            ' · ' +
                            t.label(statusLabels[task.status]) +
                            (risk.length ? ' · ' + risk.join(' · ') : '')
                          }
                          {...handlers(task, 'move', movable)}
                        >
                          {range.width > 65 && (
                            <span>
                              {plan.durationWorkdays
                                ? t('{days}d', { days: plan.durationWorkdays })
                                : plan.scheduleMode === 'manual'
                                  ? t('Manual')
                                  : ''}
                            </span>
                          )}
                        </button>
                        {movable && !range.cutStart && (
                          <button
                            type="button"
                            className="bar-edge start-edge"
                            aria-label={t('Adjust start {name}', { name: task.title })}
                            {...handlers(task, 'start', true)}
                          />
                        )}
                        {resizable && !range.cutEnd && (
                          <button
                            type="button"
                            className="bar-edge finish-edge"
                            aria-label={t('Adjust finish {name}', { name: task.title })}
                            {...handlers(task, 'finish', true)}
                          />
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="jump-to-task"
                        onClick={() => (plan.plannedStartDate ? focus(task) : open(task))}
                      >
                        <Clock3 size={13} />
                        {plan.plannedStartDate
                          ? t('Go to {name}', { name: plan.plannedStartDate })
                          : t('Unscheduled')}
                      </button>
                    )}
                    {due !== null && (
                      <span
                        className="deadline-marker"
                        style={{ left: due }}
                        aria-label={t('Due {date}', { date: task.dueDate! })}
                        title={t('Due {date}', { date: task.dueDate! })}
                      />
                    )}
                    {actual !== null && (
                      <span
                        className="actual-marker"
                        style={{ left: actual }}
                        aria-label={t('Completed {date}', { date: actualFinish(task)! })}
                        title={t('Completed {date}', { date: actualFinish(task)! })}
                      >
                        <Check size={11} />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="timeline-legend">
        <span>
          <i className="key-plan" /> {t('Plan')}
        </span>
        {baseline && (
          <span>
            <i className="key-baseline" /> {baseline.header.name}
          </span>
        )}
        <span>
          <i className="key-deadline" /> {t('Deadline')}
        </span>
        <span>
          <i className="key-actual">
            <Check size={10} />
          </i>{' '}
          {t('Actual finish')}
        </span>
        <span>
          <i className="key-weekend" /> {t('Weekend')}
        </span>
        <span>{t('JST · Mon–Fri')}</span>
        {tasks.length < scope.length && (
          <span>{t('Epic and Story totals include all active tasks.')}</span>
        )}
      </div>
      {edge && (
        <DependencyInspector
          graph={graph}
          edge={edge}
          editable={editable && !busy}
          close={() => setEdge(null)}
          locate={focus}
          commit={commit}
        />
      )}
    </div>
  );
}
