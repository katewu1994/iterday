import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import { saveTask } from '@/data/task-mutations';
import { editorSchema, errorMessage, type EditorValues } from '@/domain/validation';
import { visibleStories, visibleTasks } from '@/domain/selectors';
import {
  storyStatuses,
  taskStatuses,
  statusLabels,
  type AnyEntity,
  type EntityKind,
  type Epic,
  type Story,
  type Task,
} from '@/domain/types';

export interface EditorTarget {
  kind: EntityKind;
  entity?: AnyEntity;
  parentId?: string;
}
export function EntityEditor({ target, onClose }: { target: EditorTarget; onClose: () => void }) {
  const { data, repo } = useWorkspace();
  const [baseline] = useState(target.entity);
  const [operation] = useState(() => repo.newId());
  const [error, setError] = useState<string | null>(null);
  const { kind } = target;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EditorValues>({
    resolver: zodResolver(editorSchema),
    defaultValues: {
      title: baseline?.title ?? '',
      description: baseline?.description ?? '',
      parentId:
        baseline && 'epicId' in baseline
          ? baseline.epicId
          : baseline && 'storyId' in baseline
            ? baseline.storyId
            : (target.parentId ?? ''),
      status:
        baseline && kind === 'story' && baseline.status !== 'archived'
          ? ((baseline as Story).status as EditorValues['status'])
          : 'backlog',
      taskStatus: baseline && kind === 'task' ? (baseline as Task).status : 'todo',
      priority: baseline && 'priority' in baseline ? baseline.priority : 'medium',
      dueDate: baseline && 'dueDate' in baseline ? (baseline.dueDate ?? '') : '',
    },
  });
  const parents =
    kind === 'story' ? data.epics.filter((e) => e.status === 'active') : visibleStories(data);
  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      if (kind !== 'epic' && !values.parentId)
        throw new Error(`Choose a ${kind === 'story' ? 'Epic' : 'Story'} first.`);
      if (kind === 'epic') {
        if (baseline) await repo.editEpic(baseline as Epic, values);
        else
          await repo.createEpic(
            values,
            Math.max(0, ...data.epics.map((e) => e.sortOrder)) + 1024,
            operation,
          );
      } else if (kind === 'story') {
        const input = { ...values, epicId: values.parentId };
        if (baseline)
          await repo.editStory(baseline as Story, {
            ...input,
            status: (baseline as Story).status as EditorValues['status'],
          });
        else await repo.createStory(input, operation);
      } else {
        const input = { ...values, storyId: values.parentId };
        if (baseline)
          await saveTask(
            repo,
            baseline as Task,
            input,
            values.taskStatus,
            visibleTasks(data).filter((task) => task.status === values.taskStatus),
            operation,
          );
        else
          await repo.createTask(
            input,
            Math.max(
              0,
              ...visibleTasks(data)
                .filter((t) => t.status === 'todo')
                .map((t) => t.sortOrder),
            ) + 1024,
            operation,
          );
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  const name = kind[0].toUpperCase() + kind.slice(1);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
      title={`${baseline ? 'Edit' : 'New'} ${name}`}
    >
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="entity-title">Title</label>
          <Input
            id="entity-title"
            autoFocus
            maxLength={240}
            {...register('title')}
            aria-invalid={!!errors.title}
          />
          {errors.title && (
            <p className="field-error" role="alert">
              {errors.title.message}
            </p>
          )}
        </div>
        {kind !== 'epic' && (
          <div className="field">
            <label htmlFor="entity-parent">{kind === 'story' ? 'Epic' : 'Story'}</label>
            <select id="entity-parent" className="field-input" {...register('parentId')}>
              <option value="">Choose {kind === 'story' ? 'an Epic' : 'a Story'}</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            {!parents.length && <p className="field-error">Create or restore a parent first.</p>}
          </div>
        )}
        <div className="field">
          <label htmlFor="entity-description">
            Description <span className="muted">(optional)</span>
          </label>
          <Textarea id="entity-description" maxLength={10000} {...register('description')} />
          {errors.description && <p className="field-error">{errors.description.message}</p>}
        </div>
        {kind === 'story' && !baseline && (
          <div className="field">
            <label htmlFor="entity-status">Status</label>
            <select id="entity-status" className="field-input" {...register('status')}>
              {storyStatuses.map((s) => (
                <option key={s} value={s}>
                  {statusLabels[s]}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === 'task' && baseline && (
          <div className="field">
            <label htmlFor="entity-task-status">Status</label>
            <select id="entity-task-status" className="field-input" {...register('taskStatus')}>
              {taskStatuses.map((status) => (
                <option key={status} value={status}>
                  {statusLabels[status]}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === 'task' && (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="entity-priority">Priority</label>
              <select id="entity-priority" className="field-input" {...register('priority')}>
                {['low', 'medium', 'high'].map((p) => (
                  <option key={p} value={p}>
                    {p[0].toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="entity-due">
                Due date <span className="muted">(optional)</span>
              </label>
              <Input id="entity-due" type="date" {...register('dueDate')} />
              {errors.dueDate && <p className="field-error">{errors.dueDate.message}</p>}
            </div>
          </div>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="form-actions">
          <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : baseline ? 'Save changes' : `Create ${name}`}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
