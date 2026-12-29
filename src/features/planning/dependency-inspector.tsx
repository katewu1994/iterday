import { useT } from '@/i18n/language';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ErrorMessage } from '@/components/feedback';
import {
  previewSchedule,
  visibleGraphTasks,
  type Dependency,
  type EpicGraph,
  type SchedulePreview,
} from '@/domain/scheduling';
import { errorMessage } from '@/domain/validation';
import type { Task } from '@/domain/types';
import { Assignee } from '@/features/workspaces/assignment';
import { Impact, planLabel } from './schedule-editor';

interface InspectorProps {
  graph: EpicGraph;
  edge: Dependency;
  editable: boolean;
  close: () => void;
  locate: (task: Task) => void;
  commit: (preview: SchedulePreview) => void;
}

export function DependencyInspector({
  graph,
  edge,
  editable,
  close,
  locate,
  commit,
}: InspectorProps) {
  const t = useT();
  const active = new Set(visibleGraphTasks(graph).map((t) => t.id));
  const from = graph.tasks.find((t) => t.id === edge.predecessorId);
  const to = graph.tasks.find((t) => t.id === edge.successorId);
  const available = graph.dependencies.some(
    (d) => d.id === edge.id && d.createdAt.isEqual(edge.createdAt),
  );
  const paused = !active.has(edge.predecessorId) || !active.has(edge.successorId);
  let preview: SchedulePreview | undefined;
  let error = '';
  if (available && editable && !paused) {
    try {
      preview = previewSchedule(graph, {
        taskId: edge.successorId,
        predecessors: graph.dependencies
          .filter((d) => d.successorId === edge.successorId && d.id !== edge.id)
          .map((d) => d.predecessorId),
      });
    } catch (e) {
      error = errorMessage(e);
    }
  }
  return (
    <Dialog
      open
      title={t('Finish-to-start dependency')}
      onOpenChange={(show) => {
        if (!show) close();
      }}
      description={t(
        'The successor can start on the next working day after the predecessor finishes.',
      )}
    >
      {!available ? (
        <ErrorMessage>
          {t('This dependency has changed. Close and review the current plan.')}
        </ErrorMessage>
      ) : (
        <>
          {(
            [
              [t('Predecessor'), from],
              [t('Successor'), to],
            ] as const
          ).map(([role, task]) => (
            <div className="endpoint" key={role}>
              <div>
                <small>
                  {role} · {graph.stories.find((s) => s.id === task?.storyId)?.title}
                </small>
                <h3>{task?.title ?? t('Task unavailable')}</h3>
                {task && (
                  <>
                    <p>{planLabel(task, t)}</p>
                    <Assignee uid={task.assigneeUid} />
                  </>
                )}
              </div>
              {task && active.has(task.id) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t('Locate {name}', { name: role.toLowerCase() })}
                  onClick={() => {
                    close();
                    locate(task);
                  }}
                >
                  {t('Locate')}
                </Button>
              )}
            </div>
          ))}
          {paused && (
            <p className="workspace-notice">
              {t('Paused while a task or its parent is archived.')}
            </p>
          )}
          {preview && <Impact preview={preview} />}
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </>
      )}
      <div className="form-actions">
        <Button variant="outline" type="button" onClick={close}>
          {t('Close')}
        </Button>
        {preview && (
          <Button
            type="button"
            onClick={() => {
              if (preview) {
                close();
                commit(preview);
              }
            }}
          >
            {t('Remove link')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
