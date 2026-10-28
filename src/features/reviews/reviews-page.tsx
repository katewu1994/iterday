import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, ChevronLeft, ChevronRight, FilePenLine, Save } from 'lucide-react';
import { useWorkspace } from '@/data/workspace-context';
import { useActivity } from '@/data/use-activity';
import { useReview } from '@/data/use-review';
import { reviewSchema, saveReview, type ReviewText } from '@/data/reviews';
import { displayDate, formatEventTime, period, shiftDate, todayKey } from '@/domain/dates';
import { eventMetrics, groupedEvents, logsInRange, type EventMetrics } from '@/domain/metrics';
import { visibleStories } from '@/domain/selectors';
import { errorMessage } from '@/domain/validation';
import type { ActivityLog, Review } from '@/domain/types';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { ActivityList } from '@/components/activity-list';
import { ErrorMessage, Loading } from '@/components/feedback';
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
  summary: EventMetrics;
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
  const fields: { name: keyof ReviewText; label: string; hint: string }[] =
    type === 'daily'
      ? [
          {
            name: 'achievements',
            label: 'Achievements',
            hint: 'What moved forward, however small?',
          },
          { name: 'blockers', label: 'Blockers', hint: 'What got in the way?' },
          { name: 'notes', label: 'Notes', hint: 'What did you notice or learn?' },
          { name: 'nextFocus', label: 'Tomorrow’s Focus', hint: 'One clear step for tomorrow.' },
        ]
      : [
          { name: 'achievements', label: 'Wins', hint: 'What are you glad you made progress on?' },
          {
            name: 'blockers',
            label: 'What Didn’t Work',
            hint: 'What would you approach differently?',
          },
          {
            name: 'nextFocus',
            label: 'Next Week’s Focus',
            hint: 'What deserves your attention next week?',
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
        <h2>Your reflection</h2>
        <span className="badge">
          {isDirty ? 'Unsaved changes' : baseline ? 'Saved review' : 'Not saved yet'}
        </span>
      </div>
      <p className="panel-subtitle">Your words, separate from the live activity summary.</p>
      {changedElsewhere && !isSubmitting && (
        <div className="review-conflict">
          <p>A newer saved version is available. Your text has been kept.</p>
          <Button
            variant="outline"
            size="sm"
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
        {fields.map(({ name, label, hint }) => (
          <div className="field" key={name}>
            <label htmlFor={`review-${name}`}>{label}</label>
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
                <Check size={14} />
                Review saved.
              </>
            ) : baseline ? (
              `Last saved ${formatEventTime(baseline.updatedAt.toDate())} JST`
            ) : (
              'Save when you’re ready. Empty fields are okay.'
            )}
          </p>
          <Button type="submit" disabled={isSubmitting || !enabled}>
            {isSubmitting ? (
              'Saving…'
            ) : (
              <>
                <Save />
                Save review
              </>
            )}
          </Button>
        </div>
      </form>
      {baseline?.summarySnapshot && (
        <p className="snapshot-note">
          Snapshot at last save: {String(baseline.summarySnapshot.completionEvents ?? 0)} completion
          events · {String(baseline.summarySnapshot.tasksCreated ?? 0)} tasks created. The live
          summary may change.
        </p>
      )}
    </section>
  );
}
function GroupedActivity({ logs }: { logs: ActivityLog[] }) {
  const { data } = useWorkspace();
  const epics = groupedEvents(logs, 'epicId');
  return (
    <div className="review-groups">
      {epics.map((group) => (
        <details key={group.id}>
          <summary>
            <span>{data.epics.find((e) => e.id === group.id)?.title ?? 'Unavailable Epic'}</span>
            <span className="muted">
              {group.events} events · {group.completionEvents} completions
            </span>
          </summary>
          <ul>
            {groupedEvents(
              logs.filter((l) => l.epicId === group.id),
              'storyId',
            ).map((story) => (
              <li key={story.id}>
                <span>
                  {data.stories.find((s) => s.id === story.id)?.title ?? 'Unavailable Story'}
                </span>
                <span>
                  {story.events} events · {story.completionEvents} completions ·{' '}
                  {story.reopenEvents} reopens
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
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
  const { data } = useWorkspace();
  const range = period(type, date);
  const previous = period('weekly', shiftDate(range.startKey, -7));
  const activity = useActivity(type === 'weekly' ? previous.start : range.start, range.end);
  const saved = useReview(range.id);
  const logs = logsInRange(activity.logs, range.start, range.end);
  const summary = eventMetrics(logs);
  const oldLogs = logsInRange(activity.logs, previous.start, previous.end);
  const priorSummary = eventMetrics(oldLogs);
  const quiet = visibleStories(data).filter(
    (s) =>
      s.status === 'active' &&
      !logs.some(
        (l) =>
          l.storyId === s.id &&
          (l.type === 'task_status_changed' || l.type === 'story_status_changed'),
      ),
  );
  return (
    <div className="review-layout">
      <div className="review-summary">
        <section className="panel">
          <div className="panel-title">
            <h2>Activity summary</h2>
            <span className="badge accent">Live</span>
          </div>
          <p className="panel-subtitle">
            From recorded events in this {type === 'daily' ? 'day' : 'week'} · JST.
          </p>
          {activity.error ? (
            <ErrorMessage>{activity.error}</ErrorMessage>
          ) : !activity.ready ? (
            <Loading label="Loading recorded activity…" />
          ) : (
            <>
              <div className="review-stat-grid">
                {(
                  [
                    { label: 'Tasks created', key: 'tasksCreated' },
                    { label: 'Moves to Doing', key: 'movesToDoing' },
                    { label: 'Completion events', key: 'completionEvents' },
                    { label: 'Reopen events', key: 'reopenEvents' },
                  ] as const
                ).map((metric) => (
                  <div key={metric.key}>
                    <strong>{summary[metric.key]}</strong>
                    <span>{metric.label}</span>
                  </div>
                ))}
              </div>
              {!logs.length ? (
                <div className="no-activity">
                  <FilePenLine size={22} />
                  <h3>No activity recorded</h3>
                  <p>
                    This is a record of app activity, not a measure of everything you learned or
                    did. You can still write a reflection.
                  </p>
                </div>
              ) : (
                <>
                  <p className="metric-note">
                    Completion events count each move into Done, including a task completed again
                    after reopening.
                  </p>
                  <GroupedActivity logs={logs} />
                </>
              )}
              {type === 'weekly' && (
                <div className="week-comparison">
                  <span>Completion events vs. previous week</span>
                  <strong>
                    {!oldLogs.length
                      ? 'N/A'
                      : `${summary.completionEvents - priorSummary.completionEvents >= 0 ? '+' : ''}${summary.completionEvents - priorSummary.completionEvents}`}
                  </strong>
                  <small>
                    {!oldLogs.length
                      ? 'No activity recorded in the previous week to compare.'
                      : `${priorSummary.completionEvents} previous · ${summary.completionEvents} this week`}
                  </small>
                </div>
              )}
            </>
          )}
        </section>
        {type === 'weekly' && activity.ready && quiet.length > 0 && (
          <section className="panel quiet-stories">
            <h3>No status changes recorded</h3>
            <p className="panel-subtitle">
              Current active Stories without a recorded status change this week.
            </p>
            {quiet.map((s) => (
              <p key={s.id}>{s.title}</p>
            ))}
          </section>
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
            enabled={activity.ready && !activity.error}
            onDirty={onDirty}
          />
        )}
      </div>
      <section className="panel review-history">
        <details>
          <summary>
            Recorded events <span className="muted">{activity.ready ? logs.length : '—'}</span>
          </summary>
          {activity.ready && <ActivityList logs={logs} />}
        </details>
      </section>
    </div>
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
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous period"
            onClick={() => choose(shiftDate(date, type === 'daily' ? -1 : -7))}
          >
            <ChevronLeft />
          </Button>
          <label className="date-picker">
            <span>{type === 'daily' ? 'Day' : 'Week containing'}</span>
            <Input
              aria-label={type === 'daily' ? 'Review date' : 'Week containing'}
              type="date"
              value={date}
              onChange={(e) => choose(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next period"
            onClick={() => choose(shiftDate(date, type === 'daily' ? 1 : 7))}
          >
            <ChevronRight />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => choose(todayKey())}>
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
