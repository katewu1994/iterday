import { displayDate } from '@/domain/dates';
import type { Task } from '@/domain/types';
import { isCalendarDate } from '@/domain/validation';
import { useT } from '@/i18n/language';

/** Finished work is never overdue. */
export function isOverdue(task: Task, today: string) {
  return (
    !!task.dueDate && task.status !== 'done' && isCalendarDate(task.dueDate) && task.dueDate < today
  );
}
export function DueBadge({ task, today }: { task: Task; today: string }) {
  const t = useT();
  if (!task.dueDate) return null;
  const overdue = isOverdue(task, today);
  return (
    <span
      className={overdue ? 'badge danger' : 'badge'}
      title={t('Due {date}', { date: task.dueDate })}
    >
      {!isCalendarDate(task.dueDate)
        ? t('Invalid date')
        : overdue
          ? t('Overdue')
          : task.dueDate === today
            ? t('Today')
            : displayDate(task.dueDate, 'MMM d', t.lang)}
    </span>
  );
}
