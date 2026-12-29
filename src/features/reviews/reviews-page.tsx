import { useT } from '@/i18n/language';
import { BaselineProgress } from '@/features/planning/comparison';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { usePeriodTasks, useRelatedWorkspace } from '@/data/use-task-queries';
import { WorkspaceScope, useWorkspace } from '@/data/workspace-context';
import { useSpace } from '@/data/space-context';
import { useReview } from '@/data/use-review';
import { reviewSchema, saveReview, type ReviewText } from '@/data/reviews';
import {
  displayDate,
  displayWeekRange,
  formatEventTime,
  period,
  shiftDate,
  todayKey,
} from '@/domain/dates';
import { taskPeriodMetrics, tasksInPeriod, type TaskPeriodMetrics } from '@/domain/metrics';
import { visibleStories } from '@/domain/selectors';
import { errorMessage } from '@/domain/validation';
import type { Review, Task } from '@/domain/types';
import { useToday } from '@/lib/use-today';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { ErrorMessage, Loading } from '@/components/feedback';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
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
  const t = useT();
  const { repo } = useWorkspace();
  const { team, permissions } = useSpace();
  const [baseline, setBaseline] = useState(incoming);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<ReviewText>({
    resolver: zodResolver(reviewSchema),
    defaultValues: defaults(incoming),
  });
  const { isDirty, isSubmitting, errors } = form.formState;
  useUnsavedChanges(isDirty || isSubmitting);
  const changedElsewhere =
    incoming && (!baseline || incoming.updatedAt.valueOf() > baseline.updatedAt.valueOf());
  const fields: { name: keyof ReviewText; label: string; hint: string }[] =
    type === 'daily'
      ? [
          {
            name: 'achievements',
            label: t('Achievements'),
            hint: t('What moved forward, however small?'),
          },
          { name: 'notes', label: t('Notes'), hint: t('What did you notice or learn?') },
        ]
      : [
          {
            name: 'achievements',
            label: t('Wins'),
            hint: t('What are you glad you made progress on?'),
          },
          {
            name: 'blockers',
            label: t('What Didn’t Work'),
            hint: t('What would you approach differently?'),
          },
          {
            name: 'nextFocus',
            label: t('Next Week’s Focus'),
            hint: t('What deserves your attention next week?'),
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
    <section className="panel review-editor">
      <div className="panel-title">
        <h2>{team ? t('Your private reflection') : t('Your reflection')}</h2>
        <span className="badge">
          {isDirty ? t('Unsaved changes') : baseline ? t('Saved review') : t('Not saved yet')}
        </span>
      </div>
      {team && (
        <p className="panel-subtitle">
          {t('Only you can read this text and your saved snapshot.')}
        </p>
      )}
      {changedElsewhere && !isSubmitting && (
        <div className="review-conflict">
          <p>{t('A newer saved version is available. Your text has been kept.')}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (
                !isDirty ||
                window.confirm(t('Replace your unsaved text with the saved version?'))
              ) {
                setBaseline(incoming);
                form.reset(defaults(incoming));
                onDirty(false);
                setError(null);
              }
            }}
          >
            {t('Load saved review')}
          </Button>
        </div>
      )}
      <form
        onSubmit={form.handleSubmit(submit)}
        onChange={() => {
          onDirty(true);
          setSaved(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          if (enabled && permissions.edit && !isSubmitting) event.currentTarget.requestSubmit();
        }}
        noValidate
      >
        {fields.map(({ name, label, hint }) => (
          <div className="field" key={name}>
            <label htmlFor={`review-${name}`}>{label}</label>
            <Textarea
              readOnly={!permissions.edit}
              id={`review-${name}`}
              rows={4}
              maxLength={20000}
              placeholder={hint}
              {...form.register(name)}
            />
            {errors[name] && (
              <p className="field-error" role="alert">
                {t.message(errors[name]?.message)}
              </p>
            )}
          </div>
        ))}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="review-save">
          <p role="status" className="muted">
            {!permissions.edit ? (
              t('Archived team · Read only')
            ) : saved ? (
              <>
                <Check size={14} />
                {t('Review saved.')}
              </>
            ) : (
              baseline &&
              t('Last saved {time} JST', {
                time: formatEventTime(baseline.updatedAt.toDate(), t.lang),
              })
            )}
          </p>
          <Button type="submit" disabled={isSubmitting || !enabled || !permissions.edit}>
            {isSubmitting ? (
              t('Saving…')
            ) : (
              <>
                <Save />
                {t('Save review')}
              </>
            )}
          </Button>
        </div>
      </form>
      {baseline?.summarySnapshot && (
        <p className="snapshot-note">
          {baseline.summarySnapshot.basis === 'latest-status'
            ? t('Snapshot at last save: {done} latest Done · {created} tasks created.', {
                done: String(baseline.summarySnapshot.done ?? 0),
                created: String(baseline.summarySnapshot.tasksCreated ?? 0),
              })
            : t(
                'Earlier event-based snapshot: {done} completion events · {created} tasks created.',
                {
                  done: String(baseline.summarySnapshot.completionEvents ?? 0),
                  created: String(baseline.summarySnapshot.tasksCreated ?? 0),
                },
              )}
        </p>
      )}
    </section>
  );
}
function GroupedTasks({ tasks, start, end }: { tasks: Task[]; start: Date; end: Date }) {
  const t = useT();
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
                {t('{count} Tasks · {done} latest Done', {
                  count: items.length,
                  done: taskPeriodMetrics(items, start, end).done,
                })}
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
                      {t('{count} Tasks · {done} latest Done', {
                        count: children.length,
                        done: taskPeriodMetrics(children, start, end).done,
                      })}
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
  const t = useT();
  const { data: catalog, repo } = useWorkspace();
  const { team } = useSpace();
  const range = period(type, date);
  const previous = period('weekly', shiftDate(range.startKey, -7));
  const saved = useReview(range.id);
  const current = usePeriodTasks(repo, range.start, range.end);
  const prior = usePeriodTasks(
    repo,
    previous.start,
    previous.end,
    type === 'weekly' ? 'previous' : 'skip',
  );
  const related = useRelatedWorkspace(repo, catalog, current.items);
  const { data } = related;
  const queryError = current.error ?? prior.error ?? related.error;
  const ready = current.ready && prior.ready && related.ready && !queryError;
  const tasks = tasksInPeriod(data.tasks, range.start, range.end);
  const summary = taskPeriodMetrics(data.tasks, range.start, range.end);
  const previousTasks = tasksInPeriod(prior.items, previous.start, previous.end);
  const priorSummary = taskPeriodMetrics(prior.items, previous.start, previous.end);
  const touched = new Set(tasks.map((task) => task.storyId));
  const quiet = visibleStories(data).filter(
    (story) => story.status === 'active' && !touched.has(story.id),
  );
  return (
    <WorkspaceScope data={data}>
      <div className="review-layout">
        <div>
          {saved.error ? (
            <ErrorMessage>{saved.error}</ErrorMessage>
          ) : !saved.ready ? (
            <Loading label={t('Loading your saved reflection…')} />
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
        <div className="review-summary">
          {queryError ? (
            <ErrorMessage>
              {t.message(queryError)} {t('Reload to reconnect.')}
            </ErrorMessage>
          ) : !ready ? (
            <Loading label={t('Loading task summary…')} />
          ) : (
            <section className="panel">
              <div className="panel-title">
                <h2>{team ? t('Team statistics') : t('Task summary')}</h2>
                <Hint>
                  {t(
                    type === 'daily'
                      ? 'Latest status times in this day · JST.'
                      : 'Latest status times in this week · JST.',
                  )}{' '}
                  {t(
                    'Each Task counts once per status at its latest time. Re-entering a status replaces its earlier time. Includes archived Tasks; deleted Tasks are excluded.',
                  )}
                </Hint>
              </div>
              <div className="review-stat-grid">
                {(
                  [
                    { label: t('Tasks created'), key: 'tasksCreated' },
                    { label: t('Latest To Do'), key: 'todo' },
                    { label: t('Latest Doing'), key: 'doing' },
                    { label: t('Latest Done'), key: 'done' },
                  ] as const
                ).map((metric) => (
                  <div key={metric.key} data-status={metric.key}>
                    <strong>{summary[metric.key]}</strong>
                    <span>{metric.label}</span>
                  </div>
                ))}
              </div>
              {!tasks.length ? (
                <div className="no-activity">
                  <h3>{t('No task records in this period')}</h3>
                </div>
              ) : (
                <GroupedTasks tasks={tasks} start={range.start} end={range.end} />
              )}
              {type === 'weekly' && (
                <div className="week-comparison">
                  <span>{t('Latest Done vs. previous week')}</span>
                  <strong>
                    {!previousTasks.length
                      ? t('N/A')
                      : `${summary.done - priorSummary.done >= 0 ? '+' : ''}${summary.done - priorSummary.done}`}
                  </strong>
                  <small>
                    {!previousTasks.length
                      ? t('No task records in the previous week to compare.')
                      : t('{previous} previous · {current} this week', {
                          previous: priorSummary.done,
                          current: summary.done,
                        })}
                  </small>
                </div>
              )}
            </section>
          )}
          {type === 'weekly' && <BaselineProgress through={range.endKey} from={range.startKey} />}
          {ready && type === 'weekly' && quiet.length > 0 && (
            <section className="panel quiet-stories">
              <h3>{t('No task records this week')}</h3>
              {quiet.map((story) => (
                <p key={story.id}>{story.title}</p>
              ))}
            </section>
          )}
        </div>
      </div>
    </WorkspaceScope>
  );
}
export default function ReviewsPage({ type }: { type: Review['type'] }) {
  const t = useT();
  const today = useToday();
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
    if (dirty && !window.confirm(t('Discard unsaved review text and change the period?'))) return;
    setDirty(false);
    setDate(next);
  }
  return (
    <>
      <header className="page-header review-header">
        <div>
          <p className="eyebrow">
            {type === 'weekly' ? (
              <>
                {displayWeekRange(range.startKey, range.endKey, t.lang)} ·{' '}
                <span>
                  {t('{year}-W{week}', {
                    year: range.periodKey.slice(0, 4),
                    week: range.periodKey.slice(6),
                  })}
                </span>
              </>
            ) : (
              displayDate(date, 'EEEE, MMMM d, yyyy', t.lang)
            )}
          </p>
          <h1>{type === 'daily' ? t('Daily review') : t('Weekly review')}</h1>
        </div>
        <div className="review-date-bar">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Previous period')}
            onClick={() => choose(shiftDate(date, type === 'daily' ? -1 : -7))}
          >
            <ChevronLeft />
          </Button>
          <Input
            aria-label={type === 'daily' ? t('Review date') : t('Week containing')}
            type="date"
            value={date}
            onChange={(e) => choose(e.target.value)}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Next period')}
            onClick={() => choose(shiftDate(date, type === 'daily' ? 1 : 7))}
          >
            <ChevronRight />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={period(type, today).id === range.id}
            onClick={() => choose(today)}
          >
            {type === 'daily' ? t('Today') : t('This week')}
          </Button>
        </div>
      </header>
      {type === 'daily' && (
        <div className="week-strip" role="group" aria-label={t('Days in this week')}>
          {Array.from({ length: 7 }, (_, i) => shiftDate(period('weekly', date).startKey, i)).map(
            (day) => (
              <button
                type="button"
                key={day}
                aria-label={displayDate(day, 'EEEE, MMMM d, yyyy', t.lang)}
                aria-current={day === date ? 'date' : undefined}
                data-today={day === today}
                onClick={() => choose(day)}
              >
                {displayDate(day, 'EEE', t.lang)}
                <strong>{Number(day.slice(8))}</strong>
              </button>
            ),
          )}
        </div>
      )}
      <ReviewSession key={`${type}-${range.id}`} type={type} date={date} onDirty={setDirty} />
    </>
  );
}
