import { useT } from '@/i18n/language';
import { formatInTimeZone } from 'date-fns-tz';
import { TIME_ZONE } from '@/domain/dates';
import { resolveTaskStatusTimes } from '@/domain/task-status-times';
import { statusLabels, taskStatuses, type Task } from '@/domain/types';

export function TaskStatusTimes({ task }: { task: Task }) {
  const t = useT();
  const times = resolveTaskStatusTimes(task);
  return (
    <section className="task-status-times" aria-label={t('Latest status times')}>
      <p className="field-hint">{t('Latest entry into each status · JST')}</p>
      <dl>
        {taskStatuses.map((status) => (
          <div key={status}>
            <dt>{t.label(statusLabels[status])}</dt>
            <dd>
              {times[status] ? (
                <time dateTime={times[status].toDate().toISOString()}>
                  {formatInTimeZone(times[status].toDate(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss')}
                </time>
              ) : (
                t('Not recorded')
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
