import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import {
  faBullseye,
  faCalendarDay,
  faChartSimple,
  faCheck,
  faChevronLeft,
  faChevronRight,
  faCircleCheck,
  faCircleHalfStroke,
  faFilePen,
  faFloppyDisk,
  faHourglassHalf,
  faPlus,
  faRotateRight,
  faTrophy,
} from '@fortawesome/free-solid-svg-icons';
import { faCircle, faLightbulb, faNoteSticky } from '@fortawesome/free-regular-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { usePeriodTasks, useRelatedWorkspace } from '@/data/use-task-queries';
import { WorkspaceScope, useWorkspace } from '@/data/workspace-context';
import { useReview } from '@/data/use-review';
import { reviewSchema, saveReview, type ReviewText } from '@/data/reviews';
import { displayDate, formatEventTime, period, shiftDate, todayKey } from '@/domain/dates';
import { taskPeriodMetrics, tasksInPeriod, type TaskPeriodMetrics } from '@/domain/metrics';
import { visibleStories } from '@/domain/selectors';
import { errorMessage } from '@/domain/validation';
import type { Review, Task } from '@/domain/types';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { ErrorMessage, Loading } from '@/components/feedback';
import { Icon } from '@/components/icon';
import { Input, Textarea } from '@/components/ui/input';

function defaults(review: Review | null): ReviewText {
  return {
    achievements: review?.achievements ?? '',
    blockers: review?.blockers ?? '',
    notes: review?.notes ?? '',
    nextFocus: review?.nextFocus ?? '',
  };
}
function ReviewForm({
  type,
  date,
  incoming,
  summary,
  enabled,
  onDirty,
}: {
  type: Review['type'];
  date: string;
  incoming: Review | null;
  summary: TaskPeriodMetrics;
  enabled: boolean;
  onDirty: (dirty: boolean) => void;
}) {
  const { repo } = useWorkspace();
  const [baseline, setBaseline] = useState(incoming);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<ReviewText>({
    resolver: zodResolver(reviewSchema),
    defaultValues: defaults(incoming),
  });
  const { isDirty, isSubmitting, errors } = form.formState;
  useUnsavedChanges(isDirty);
  const changedElsewhere =
    incoming && (!baseline || incoming.updatedAt.valueOf() > baseline.updatedAt.valueOf());
  const fields: { name: keyof ReviewText; label: string; hint: string; icon: IconDefinition }[] =
    type === 'daily'
      ? [
          {
            name: 'achievements',
            label: 'Achievements',
            hint: 'What moved forward, however small?',
            icon: faTrophy,
          },
          {
            name: 'notes',
            label: 'Notes',
            hint: 'What did you notice or learn?',
            icon: faNoteSticky,
          },
        ]
      : [
          {
            name: 'achievements',
            label: 'Wins',
            hint: 'What are you glad you made progress on?',
            icon: faTrophy,
          },
          {
            name: 'blockers',
            label: 'What Didn’t Work',
            hint: 'What would you approach differently?',
            icon: faLightbulb,
          },
          {
            name: 'nextFocus',
            label: 'Next Week’s Focus',
            hint: 'What deserves your attention next week?',
            icon: faBullseye,
          },
        ];
  async function submit(values: ReviewText) {
    setError(null);
    setSaved(false);
    try {
      const review = await saveReview(repo, type, date, values, summary, baseline);
      setBaseline(review);
      form.reset(defaults(review));
      setSaved(true);
      onDirty(false);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Paper component="section" variant="outlined" className="panel review-editor">
      <div className="panel-title">
        <h2>
          <Icon icon={faFilePen} className="panel-icon" />
          Your reflection
        </h2>
        <Chip
          color={isDirty ? 'secondary' : baseline ? 'success' : 'default'}
          label={isDirty ? 'Unsaved changes' : baseline ? 'Saved review' : 'Not saved yet'}
        />
      </div>
      <p className="panel-subtitle">Your words, separate from the live task summary.</p>
      {changedElsewhere && !isSubmitting && (
        <div className="review-conflict">
          <p>A newer saved version is available. Your text has been kept.</p>
          <Button
            variant="outlined"
            size="small"
            startIcon={<Icon icon={faRotateRight} />}
            onClick={() => {
              if (!isDirty || window.confirm('Replace your unsaved text with the saved version?')) {
                setBaseline(incoming);
                form.reset(defaults(incoming));
                onDirty(false);
                setError(null);
              }
            }}
          >
            Load saved review
          </Button>
        </div>
      )}
      <form
        onSubmit={form.handleSubmit(submit)}
        onChange={() => {
          onDirty(true);
          setSaved(false);
        }}
        noValidate
      >
        {fields.map(({ name, label, hint, icon }) => (
          <div className="field" key={name}>
            <label htmlFor={`review-${name}`}>
              <Icon icon={icon} className="field-icon" />
              {label}
            </label>
            <Textarea
              id={`review-${name}`}
              rows={4}
              maxLength={20000}
              placeholder={hint}
              {...form.register(name)}
            />
            {errors[name] && (
              <p className="field-error" role="alert">
                {errors[name]?.message}
              </p>
            )}
          </div>
        ))}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="review-save">
          <p role="status" className="muted">
            {saved ? (
              <>
                <Icon icon={faCheck} />
                Review saved.
              </>
            ) : baseline ? (
              `Last saved ${formatEventTime(baseline.updatedAt.toDate())} JST`
            ) : (
              'Save when you’re ready. Empty fields are okay.'
            )}
          </p>
          <Button
            type="submit"
            disabled={isSubmitting || !enabled}
            startIcon={<Icon icon={faFloppyDisk} />}
          >
            {isSubmitting ? 'Saving…' : 'Save review'}
          </Button>
        </div>
      </form>
      {baseline?.summarySnapshot && (
        <p className="snapshot-note">
          {baseline.summarySnapshot.basis === 'latest-status'
            ? `Snapshot at last save: ${String(baseline.summarySnapshot.done ?? 0)} latest Done · ${String(baseline.summarySnapshot.tasksCreated ?? 0)} tasks created.`
            : `Earlier event-based snapshot: ${String(baseline.summarySnapshot.completionEvents ?? 0)} completion events · ${String(baseline.summarySnapshot.tasksCreated ?? 0)} tasks created.`}{' '}
          The live summary may change.
        </p>
      )}
    </Paper>
  );
}
const metricIcons = {
  tasksCreated: faPlus,
  todo: faCircle,
  doing: faCircleHalfStroke,
  done: faCircleCheck,
} as const;
function GroupedTasks({ tasks, start, end }: { tasks: Task[]; start: Date; end: Date }) {
  const { data } = useWorkspace();
  return (
    <div className="review-groups">
      {data.epics.map((epic) => {
        const stories = data.stories.filter((story) => story.epicId === epic.id);
        const items = tasks.filter((task) => stories.some((story) => story.id === task.storyId));
        if (!items.length) return null;
        return (
          <details key={epic.id}>
            <summary>
              <span>{epic.title}</span>
              <span className="muted">
                {items.length} Tasks · {taskPeriodMetrics(items, start, end).done} latest Done
              </span>
            </summary>
            <ul>
              {stories.map((story) => {
                const children = items.filter((task) => task.storyId === story.id);
                if (!children.length) return null;
                return (
                  <li key={story.id}>
                    <span>{story.title}</span>
                    <span>
                      {children.length} Tasks · {taskPeriodMetrics(children, start, end).done}{' '}
                      latest Done
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
function ReviewSession({
  type,
  date,
  onDirty,
}: {
  type: Review['type'];
  date: string;
  onDirty: (dirty: boolean) => void;
}) {
  const { data: catalog, repo } = useWorkspace();
  const range = period(type, date);
  const previous = period('weekly', shiftDate(range.startKey, -7));
  const saved = useReview(range.id);
  const current = usePeriodTasks(repo, range.start, range.end);
  const prior = usePeriodTasks(repo, previous.start, previous.end, type === 'weekly');
  const related = useRelatedWorkspace(repo, catalog, current.items);
  const { data } = related;
  const queryError = current.error ?? prior.error ?? related.error;
  const ready = current.ready && prior.ready && related.ready && !queryError;
  const tasks = tasksInPeriod(data.tasks, range.start, range.end);
  const summary = taskPeriodMetrics(data.tasks, range.start, range.end);
  const previousTasks = tasksInPeriod(prior.items, previous.start, previous.end);
  const priorSummary = taskPeriodMetrics(prior.items, previous.start, previous.end);
  const quiet = visibleStories(data).filter(
    (story) => story.status === 'active' && !tasks.some((task) => task.storyId === story.id),
  );
  return (
    <WorkspaceScope data={data}>
      <div className="review-layout">
        <div className="review-summary">
          {queryError ? (
            <ErrorMessage>{queryError} Reload to reconnect.</ErrorMessage>
          ) : !ready ? (
            <Loading label="Loading task summary…" />
          ) : (
            <Paper component="section" variant="outlined" className="panel">
              <div className="panel-title">
                <h2>
                  <Icon icon={faChartSimple} className="panel-icon" />
                  Task summary
                </h2>
                <Chip color="secondary" label="Live" />
              </div>
              <p className="panel-subtitle">
                Latest status times in this {type === 'daily' ? 'day' : 'week'} · JST.
              </p>
              <div className="review-stat-grid">
                {(
                  [
                    { label: 'Tasks created', key: 'tasksCreated' },
                    { label: 'Latest To Do', key: 'todo' },
                    { label: 'Latest Doing', key: 'doing' },
                    { label: 'Latest Done', key: 'done' },
                  ] as const
                ).map((metric) => (
                  <div key={metric.key} data-metric={metric.key}>
                    <Icon icon={metricIcons[metric.key]} className="stat-icon" />
                    <strong>{summary[metric.key]}</strong>
                    <span>{metric.label}</span>
                  </div>
                ))}
              </div>
              <p className="metric-note">
                Each Task counts once per status at its latest time. Re-entering a status replaces
                its earlier time. Includes archived Tasks; deleted Tasks are excluded.
              </p>
              {!tasks.length ? (
                <div className="no-activity">
                  <Icon icon={faFilePen} className="no-activity-icon" />
                  <h3>No task records in this period</h3>
                  <p>You can still write a reflection.</p>
                </div>
              ) : (
                <GroupedTasks tasks={tasks} start={range.start} end={range.end} />
              )}
              {type === 'weekly' && (
                <div className="week-comparison">
                  <span>Latest Done vs. previous week</span>
                  <strong>
                    {!previousTasks.length
                      ? 'N/A'
                      : `${summary.done - priorSummary.done >= 0 ? '+' : ''}${summary.done - priorSummary.done}`}
                  </strong>
                  <small>
                    {!previousTasks.length
                      ? 'No task records in the previous week to compare.'
                      : `${priorSummary.done} previous · ${summary.done} this week`}
                  </small>
                </div>
              )}
            </Paper>
          )}
          {ready && type === 'weekly' && quiet.length > 0 && (
            <Paper component="section" variant="outlined" className="panel quiet-stories">
              <h3>
                <Icon icon={faHourglassHalf} className="panel-icon" />
                No task records this week
              </h3>
              <p className="panel-subtitle">
                Current active Stories without a latest Task status time in this week.
              </p>
              {quiet.map((story) => (
                <p key={story.id}>{story.title}</p>
              ))}
            </Paper>
          )}
        </div>
        <div>
          {saved.error ? (
            <ErrorMessage>{saved.error}</ErrorMessage>
          ) : !saved.ready ? (
            <Loading label="Loading your saved reflection…" />
          ) : (
            <ReviewForm
              type={type}
              date={date}
              incoming={saved.data}
              summary={summary}
              enabled={!!ready}
              onDirty={onDirty}
            />
          )}
        </div>
      </div>
    </WorkspaceScope>
  );
}
export default function ReviewsPage({ type }: { type: Review['type'] }) {
  const [date, setDate] = useState(todayKey);
  const [dirty, setDirty] = useState(false);
  const range = period(type, date);
  function choose(next: string) {
    if (!next) return;
    try {
      if (period(type, next).id === range.id) {
        setDate(next);
        return;
      }
    } catch {
      return;
    }
    if (dirty && !window.confirm('Discard unsaved review text and change the period?')) return;
    setDirty(false);
    setDate(next);
  }
  return (
    <>
      <header className="page-header">
        <div>
          <h1>{type === 'daily' ? 'Daily review' : 'Weekly review'}</h1>
        </div>
        <span className="review-period-label">
          {type === 'weekly' ? range.periodKey : displayDate(date, 'EEE, MMM d')}
        </span>
      </header>
      <div className="review-date-bar">
        <div className="row">
          <IconButton
            className="period-step"
            aria-label="Previous period"
            title="Previous period"
            onClick={() => choose(shiftDate(date, type === 'daily' ? -1 : -7))}
          >
            <Icon icon={faChevronLeft} />
          </IconButton>
          <label className="date-picker">
            <span>{type === 'daily' ? 'Day' : 'Week containing'}</span>
            <Input
              aria-label={type === 'daily' ? 'Review date' : 'Week containing'}
              type="date"
              value={date}
              onChange={(e) => choose(e.target.value)}
            />
          </label>
          <IconButton
            className="period-step"
            aria-label="Next period"
            title="Next period"
            onClick={() => choose(shiftDate(date, type === 'daily' ? 1 : 7))}
          >
            <Icon icon={faChevronRight} />
          </IconButton>
          <Button
            variant="text"
            size="small"
            startIcon={<Icon icon={faCalendarDay} />}
            onClick={() => choose(todayKey())}
          >
            {type === 'daily' ? 'Today' : 'This week'}
          </Button>
        </div>
        <p className="muted">
          {type === 'weekly'
            ? `${displayDate(range.startKey, 'MMM d')} – ${displayDate(range.endKey, 'MMM d, yyyy')}`
            : displayDate(date, 'EEEE, MMMM d, yyyy')}{' '}
          · JST
        </p>
      </div>
      <ReviewSession key={`${type}-${range.id}`} type={type} date={date} onDirty={setDirty} />
    </>
  );
}
