import { useT } from '@/i18n/language';
import { Button } from '@/components/ui/button';
import { Assignee } from '@/features/workspaces/assignment';
import type { SavedBaseline } from '@/domain/baselines';
import { todayKey } from '@/domain/dates';
import { actualFinish, type EpicGraph } from '@/domain/scheduling';
import { statusLabels, type Task } from '@/domain/types';
import { planLabel } from './schedule-editor';

export function TaskTable({
  graph,
  tasks,
  warnings,
  baseline,
  open,
  edit,
}: {
  graph: EpicGraph;
  tasks: Task[];
  warnings: Map<string, string[]>;
  baseline: SavedBaseline | null;
  open: (task: Task) => void;
  edit: (task: Task) => void;
}) {
  const t = useT();
  const original = new Map(baseline?.items.map((t) => [t.id, t]));
  const stories = new Map(graph.stories.map((s) => [s.id, s]));
  const all = new Map(graph.tasks.map((t) => [t.id, t]));
  const visible = new Set(tasks.map((t) => t.id));
  const incoming = new Map<string, string[]>();
  for (const edge of graph.dependencies) {
    const previous = all.get(edge.predecessorId);
    const paused =
      !!previous?.archivedAt || stories.get(previous?.storyId ?? '')?.status === 'archived';
    const label =
      (previous?.title ?? t('Unavailable')) +
      (paused ? t(' (paused)') : visible.has(edge.predecessorId) ? '' : t(' (hidden)'));
    incoming.set(edge.successorId, [...(incoming.get(edge.successorId) ?? []), label]);
  }
  return (
    <div tabIndex={0} className="table-scroll" role="region" aria-label={t('Gantt task table')}>
      <table className="variance-table schedule-table">
        <caption className="sr-only">{t('Task dates, status, predecessors and deadlines')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('Task / Story')}</th>
            <th scope="col">{t('Schedule')}</th>
            {baseline && <th scope="col">{t('Baseline')}</th>}
            <th scope="col">{t('Predecessors')}</th>
            <th scope="col">{t('Deadline / Actual')}</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const version = original.get(task.id);
            const recorded = [
              [t('Due ·'), task.dueDate],
              [t('Started ·'), task.firstStartedAt && todayKey(task.firstStartedAt.toDate())],
              [t('Finished ·'), actualFinish(task)],
            ].filter(([, date]) => date);
            return (
              <tr key={task.id}>
                <th scope="row">
                  <button type="button" className="text-link" onClick={() => edit(task)}>
                    {task.title}
                  </button>
                  <small>
                    {stories.get(task.storyId)?.title} · {t.label(statusLabels[task.status])}
                  </small>
                  <Assignee uid={task.assigneeUid} />
                </th>
                <td data-heading={t('Schedule')}>
                  <p>{planLabel(task, t)}</p>
                  <small>
                    {task.scheduleMode === 'manual' ? t('Manual') : t('Auto')}
                    {task.durationWorkdays
                      ? ' · ' + t('{days} workdays', { days: task.durationWorkdays })
                      : ''}
                  </small>
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t('Schedule {name}', { name: task.title })}
                      onClick={() => open(task)}
                    >
                      {t('Schedule')}
                    </Button>
                  </div>
                  {warnings
                    .get(task.id)
                    ?.filter((w) => w !== 'Unscheduled')
                    .map((w) => (
                      <p key={w} className="risk-text">
                        {t.message(w)}
                      </p>
                    ))}
                </td>
                {baseline && (
                  <td data-heading={t('Baseline')}>
                    {version ? planLabel(version, t) : t('Outside baseline')}
                  </td>
                )}
                <td data-heading={t('Predecessors')}>
                  {incoming.get(task.id)?.join(', ') || t('None')}
                </td>
                <td data-heading={t('Deadline / Actual')}>
                  {recorded.map(([label, date]) => (
                    <p key={label}>
                      {label} {date}
                    </p>
                  ))}
                  {!recorded.length && '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
