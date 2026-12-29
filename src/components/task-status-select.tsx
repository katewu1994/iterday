import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useSpace } from '@/data/space-context';
import { moveTask } from '@/data/task-mutations';
import { useWorkspace } from '@/data/workspace-context';
import { statusLabels, taskStatuses, type Task, type TaskStatus } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { useT } from '@/i18n/language';

/** Change a Task's status from any list, using the same transaction as the Board. */
export function TaskStatusSelect({
  task,
  onMoved,
  onError,
}: {
  task: Task;
  onMoved: (status: TaskStatus) => void;
  onError: (message: string | null) => void;
}) {
  const t = useT();
  const { repo } = useWorkspace();
  const { permissions } = useSpace();
  const [pending, setPending] = useState<TaskStatus | null>(null);
  const shown = pending ?? task.status;
  if (!permissions.edit)
    return (
      <span className="status-pill" data-status={task.status}>
        <span>{t.label(statusLabels[task.status])}</span>
      </span>
    );
  async function change(status: TaskStatus) {
    setPending(status);
    onError(null);
    try {
      await moveTask(repo, task, status);
      onMoved(status);
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setPending(null);
    }
  }
  return (
    <span className="status-pill" data-status={shown}>
      <select
        aria-label={t('Status of {name}', { name: task.title })}
        value={shown}
        disabled={pending !== null}
        onChange={(event) => void change(event.target.value as TaskStatus)}
      >
        {taskStatuses.map((status) => (
          <option key={status} value={status}>
            {t.label(statusLabels[status])}
          </option>
        ))}
      </select>
      <ChevronDown size={13} aria-hidden="true" />
    </span>
  );
}
