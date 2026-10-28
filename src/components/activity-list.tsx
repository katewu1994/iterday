import { Archive, ArrowRight, CircleCheck, Plus, RotateCcw, Circle, Trash2 } from 'lucide-react';
import type { ActivityLog } from '@/domain/types';
import { statusLabels } from '@/domain/types';
import { formatEventTime } from '@/domain/dates';
export function ActivityList({ logs }: { logs: ActivityLog[] }) {
  if (!logs.length) return <p className="small-empty">No activity recorded in this period.</p>;
  return (
    <ol className="activity-list">
      {logs.map((log) => {
        const isDone = log.type === 'task_status_changed' && log.toStatus === 'done';
        const reopened = log.type === 'task_status_changed' && log.fromStatus === 'done';
        const deleted = log.type.endsWith('_deleted');
        const Icon = isDone
          ? CircleCheck
          : reopened
            ? RotateCcw
            : log.type.endsWith('created')
              ? Plus
              : log.type === 'task_archived'
                ? Archive
                : deleted
                  ? Trash2
                  : Circle;
        const label = isDone
          ? 'Completed'
          : reopened
            ? 'Reopened'
            : log.type === 'task_created'
              ? 'Task created'
              : log.type === 'story_created'
                ? 'Story created'
                : log.type === 'task_archived'
                  ? 'Task archived'
                  : log.type === 'epic_deleted'
                    ? 'Epic deleted'
                    : log.type === 'story_deleted'
                      ? 'Story deleted'
                      : log.type === 'task_deleted'
                        ? 'Task deleted'
                        : 'Status changed';
        return (
          <li key={log.id}>
            <div className={`activity-icon ${isDone ? 'success' : ''}`}>
              <Icon size={15} />
            </div>
            <div className="activity-detail">
              <p>
                <span className="muted">{label}</span> <strong>{log.titleSnapshot}</strong>
              </p>
              {log.fromStatus && log.toStatus && (
                <span className="activity-transition">
                  {statusLabels[log.fromStatus]}
                  <ArrowRight size={11} />
                  {statusLabels[log.toStatus]}
                </span>
              )}
            </div>
            <time dateTime={log.occurredAt.toDate().toISOString()}>
              {formatEventTime(log.occurredAt.toDate())}
              <span> JST</span>
            </time>
          </li>
        );
      })}
    </ol>
  );
}
