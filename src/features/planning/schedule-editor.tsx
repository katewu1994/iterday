import type { Translate } from '@/i18n/translate';
import { useT } from '@/i18n/language';
import { useMemo, useState } from 'react';
import { Link2, Link2Off } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ErrorMessage } from '@/components/feedback';
import { useSpace } from '@/data/space-context';
import { useWorkspace } from '@/data/workspace-context';
import { errorMessage } from '@/domain/validation';
import { todayKey } from '@/domain/dates';
import { statusLabels, type Task } from '@/domain/types';
import {
  actualFinish,
  previewSchedule,
  samePlan,
  taskPlan,
  taskStarted,
  visibleGraphTasks,
  hasScheduleChanges,
  type EpicGraph,
  type TaskPlan,
  type SchedulePreview,
} from '@/domain/scheduling';
import { Assignee } from '@/features/workspaces/assignment';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { PlanFields, checkPlan } from './plan-fields';

export const planLabel = (plan: Partial<TaskPlan>, t: Translate) =>
  plan.plannedStartDate
    ? plan.plannedStartDate + ' – ' + plan.plannedFinishDate
    : plan.durationWorkdays
      ? t('Unscheduled · {days} workdays', { days: plan.durationWorkdays })
      : t('Unscheduled');

export function Impact({
  preview,
  expanded = false,
}: {
  preview: SchedulePreview;
  expanded?: boolean;
}) {
  const t = useT();
  const { changes, added, removed, warnings, graph } = preview;
  const taskMap = new Map(graph.tasks.map((t) => [t.id, t]));
  const issues = [...warnings].filter(([id]) => !changes.some((c) => c.task.id === id));
  const linkCount = added.length + removed.length;
  if (!changes.length && !linkCount && !issues.length) return null;
  return (
    <details className="impact" open={expanded || undefined}>
      <summary>
        {t(changes.length === 1 ? '{count} plan change' : '{count} plan changes', {
          count: changes.length,
        })}
        {linkCount > 0 &&
          ' · ' +
            t(linkCount === 1 ? '{count} link change' : '{count} link changes', {
              count: linkCount,
            })}
        {warnings.size > 0 && ' · ' + t('{count} requiring attention', { count: warnings.size })}
      </summary>
      <ul>
        {changes.map(({ task, before, after, reason }) => (
          <li key={task.id}>
            <h3>
              {task.title} <Assignee uid={task.assigneeUid} />
            </h3>
            <p>
              {planLabel(before, t)} → {planLabel(after, t)}
            </p>
            <small>
              {t.message(reason)}
              {after.startNoEarlierThan
                ? ' · ' + t('Start no earlier than {date}', { date: after.startNoEarlierThan })
                : ''}
            </small>
            {warnings.has(task.id) && (
              <p className="risk-text">{warnings.get(task.id)?.map(t.message).join(' · ')}</p>
            )}
          </li>
        ))}
        {(
          [
            [added, t('Link')],
            [removed, t('Disconnect')],
          ] as const
        ).map(([links, label]) =>
          links.map((d) => (
            <li key={d.id}>
              {label} · {taskMap.get(d.predecessorId)?.title} → {taskMap.get(d.successorId)?.title}
            </li>
          )),
        )}
        {issues.map(([id, messages]) => (
          <li key={id}>
            {taskMap.get(id)?.title}{' '}
            <span className="risk-text">{messages.map(t.message).join(' · ')}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export interface ScheduleTarget {
  graph: EpicGraph;
  task: Task;
}
interface EditorProps extends ScheduleTarget {
  latest: EpicGraph | null;
  close: () => void;
  apply: (preview: SchedulePreview, id: string) => Promise<void>;
  editable: boolean;
  busy: boolean;
}
export function ScheduleEditor({
  graph: initialGraph,
  task: initialTask,
  latest,
  close,
  apply,
  editable,
  busy,
}: EditorProps) {
  const t = useT();
  const [{ graph, task }, setTarget] = useState({ graph: initialGraph, task: initialTask });
  const { repo } = useWorkspace();
  const { team } = useSpace();
  const [request, setRequest] = useState(() => repo.newId());
  const [refreshed, setRefreshed] = useState(false);
  const latestTask = latest && visibleGraphTasks(latest).find((t) => t.id === task.id);
  const [plan, setPlan] = useState(() => taskPlan(task));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [incoming, setIncoming] = useState(() =>
    graph.dependencies.filter((d) => d.successorId === task.id).map((d) => d.predecessorId),
  );
  const successors = graph.dependencies.filter((d) => d.predecessorId === task.id);
  const choices = visibleGraphTasks(graph);
  const active = new Set(choices.map((t) => t.id));
  const started = taskStarted(task);
  const end = actualFinish(task);
  const locked = task.status === 'done' || !editable;
  useUnsavedChanges(dirty || busy);
  function name(id: string) {
    const item = graph.tasks.find((t) => t.id === id);
    const story = graph.stories.find((s) => s.id === item?.storyId);
    return (
      (story ? story.title + ' / ' : '') +
      (item?.title ?? id) +
      (active.has(id) ? '' : t(' · Paused link'))
    );
  }
  const result = useMemo(() => {
    try {
      return {
        preview: previewSchedule(graph, { taskId: task.id, plan, predecessors: incoming }),
        error: null,
      };
    } catch (e) {
      return { preview: null, error: errorMessage(e) };
    }
  }, [graph, task, plan, incoming]);
  const { preview } = result;
  const computed = preview?.changes.find((c) => c.task.id === task.id)?.after ?? taskPlan(task);
  const changed = !!preview && hasScheduleChanges(preview);
  function reviewLatest() {
    if (!latestTask || !latest) return;
    const before = graph.dependencies
      .filter((d) => d.successorId === task.id)
      .map((d) => d.predecessorId);
    const current = latest.dependencies
      .filter((d) => d.successorId === task.id)
      .map((d) => d.predecessorId);
    // Replay only explicit link additions/removals on the new incoming set.
    const kept = current.filter((id) => !before.includes(id) || incoming.includes(id));
    const additions = incoming.filter((id) => !before.includes(id) && !current.includes(id));
    setIncoming([...kept, ...additions]);
    if (samePlan(plan, taskPlan(task))) setPlan(taskPlan(latestTask));
    setTarget({ graph: latest, task: latestTask });
    setRequest(repo.newId());
    setRefreshed(true);
    setError('');
  }
  function updateLinks(ids: string[]) {
    setDirty(true);
    setIncoming(ids);
    setError('');
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={t('Task schedule')}
      description={(team?.name ?? t('Personal')) + ' · ' + graph.epic.title}
    >
      <form
        className="schedule-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!preview || !changed || busy || !editable || !latestTask) return;
          setError('');
          try {
            await apply(preview, request);
            close();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      >
        <div className="schedule-heading">
          <h2>{task.title}</h2>
          <div className="row flex-wrap">
            <span className="badge">{t.label(statusLabels[task.status])}</span>
            <Assignee uid={task.assigneeUid} />
            {task.dueDate && (
              <span>
                {t('Due')} {task.dueDate}
              </span>
            )}
          </div>
          <p>
            {t('First start ·')}{' '}
            {task.firstStartedAt ? todayKey(task.firstStartedAt.toDate()) : t('Unknown')}{' '}
            {t('· Actual finish ·')} {end ?? '—'}
          </p>
          {started && (
            <p>
              {task.status === 'done'
                ? t('Completed tasks keep their plan. Reopen to change dates.')
                : t('Previously started work stays in place. You can adjust the expected finish.')}
            </p>
          )}
        </div>
        {refreshed && (
          <p className="workspace-notice" role="status">
            {t(
              'Latest saved plan · {plan}. Check your edits and the updated impact before saving.',
              { plan: planLabel(task, t) },
            )}
          </p>
        )}
        <PlanFields
          value={plan}
          onChange={(p) => {
            setPlan(p);
            setDirty(true);
            setError('');
          }}
          disabled={busy || locked}
          linked={incoming.some((id) => active.has(id))}
          lockedStart={started && !!task.plannedStartDate}
        />
        {!locked && !started && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setDirty(true);
              setError('');
              setPlan(taskPlan({ scheduleMode: plan.scheduleMode }));
            }}
          >
            {t('Clear schedule')}
          </Button>
        )}
        <div className="field">
          <label htmlFor="add-predecessor">{t('Predecessors')}</label>
          <p className="field-hint">
            {t('Finish-to-start · Auto tasks follow the latest predecessor on the next workday.')}
          </p>
          {editable && (
            <select
              id="add-predecessor"
              className="field-input"
              value=""
              disabled={busy}
              onChange={(e) => {
                if (e.target.value) updateLinks([...incoming, e.target.value]);
              }}
            >
              <option value="">{t('Add a predecessor…')}</option>
              {choices
                .filter((t) => t.id !== task.id && !incoming.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {name(t.id)}
                  </option>
                ))}
            </select>
          )}
          <ul className="link-rows">
            {incoming.map((id) => (
              <li key={id}>
                <Link2 size={15} />
                <span>{name(id)}</span>
                {editable && active.has(id) && (
                  <Button
                    variant="ghost"
                    type="button"
                    size="icon"
                    disabled={busy}
                    aria-label={t('Remove predecessor {name}', { name: name(id) })}
                    onClick={() => updateLinks(incoming.filter((i) => i !== id))}
                  >
                    <Link2Off />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {!incoming.length && <small className="muted">{t('No predecessors')}</small>}
          {successors.length > 0 && (
            <p className="field-hint">
              {t('Successors ·')} {successors.map((d) => name(d.successorId)).join(', ')}
            </p>
          )}
        </div>
        {result.error && result.error !== checkPlan(plan).error && (
          <ErrorMessage>{result.error}</ErrorMessage>
        )}
        {preview && (
          <>
            <p className="schedule-result" role="status">
              {t('Plan')} · {planLabel(computed, t)}
            </p>
            <Impact preview={preview} expanded />
          </>
        )}
        {!latest && <p role="status">{t('Waiting for a complete schedule…')}</p>}
        {latest && !latestTask && (
          <ErrorMessage>{t('This task is no longer active in this Epic.')}</ErrorMessage>
        )}
        {error && (
          <ErrorMessage>
            {t.message(error)}
            {latestTask && latest !== graph && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={reviewLatest}
                disabled={busy}
              >
                {t('Review latest')}
              </Button>
            )}
          </ErrorMessage>
        )}
        <div className="form-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            {editable ? t('Cancel') : t('Close')}
          </Button>
          {editable && (
            <Button type="submit" disabled={busy || !changed || !latestTask}>
              {busy ? t('Saving…') : t('Save')}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
