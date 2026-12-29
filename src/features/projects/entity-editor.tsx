import { useT } from '@/i18n/language';
import { Link, useInRouterContext } from 'react-router-dom';
import { confirmDiscard, useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { useSpace } from '@/data/space-context';
import { ConfirmLinkMove, type LinkMove } from '@/data/dependency-moves';
import { AssigneeSelect } from '@/features/workspaces/assignment';
import { PlanFields } from '@/features/planning/plan-fields';
import { taskPlan, normalizePlan, samePlan } from '@/domain/scheduling';
import { DependencyList } from './dependency-list';
import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { TaskStatusTimes } from '@/components/task-status-times';
import { useWorkspace } from '@/data/workspace-context';
import { nextTaskOrder } from '@/data/global-task-order';
import { saveTask } from '@/data/task-mutations';
import type { DeletionTarget } from '@/data/entity-deletion';
import { DeleteDialog } from './delete-dialog';
import { editorSchema, errorMessage, type EditorValues } from '@/domain/validation';
import { visibleStories } from '@/domain/selectors';
import {
  storyStatuses,
  epicTagColors,
  epicTagColorLabels,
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
  /** Carries a title typed in quick add into the full form. */
  title?: string;
}
export function EntityEditor({
  target,
  onClose,
  onSchedule,
}: {
  target: EditorTarget;
  onClose: () => void;
  onSchedule?: (task: Task) => void;
}) {
  const t = useT();
  const { data, repo } = useWorkspace();
  const [baseline] = useState(target.entity);
  const { team, permissions } = useSpace();
  const router = useInRouterContext();
  const [assignee, setAssignee] = useState((baseline as Task | undefined)?.assigneeUid ?? null);
  const [schedule, setSchedule] = useState(() => taskPlan({}));
  const [linkMove, setLinkMove] = useState<LinkMove | null>(null);
  const [operation] = useState(() => repo.newId());
  const [error, setError] = useState<string | null>(null);
  const [deletion, setDeletion] = useState<DeletionTarget | null>(null);
  const { kind } = target;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<EditorValues>({
    resolver: zodResolver(editorSchema),
    defaultValues: {
      title: baseline?.title ?? target.title ?? '',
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
      tagColor:
        baseline && kind === 'epic' ? ((baseline as Epic).tagColor ?? 'neutral') : 'neutral',
    },
  });
  const task = kind === 'task' ? (baseline as Task | undefined) : undefined;
  const epicId = task && data.stories.find((s) => s.id === task.storyId)?.epicId;
  const scheduleAction =
    permissions.edit && repo.planningMode !== 'read-only'
      ? t('Edit schedule & dependencies')
      : t('View schedule');
  const hasPlan = !samePlan(schedule, taskPlan({}));
  const dirty = isDirty || !!target.title || assignee !== (task?.assigneeUid ?? null) || hasPlan;
  useUnsavedChanges(dirty || isSubmitting);
  const parents =
    kind === 'story' ? data.epics.filter((e) => e.status === 'active') : visibleStories(data);
  const submit = handleSubmit(async (values) => {
    if (!permissions.edit) return;
    setError(null);
    try {
      if (kind !== 'epic' && !values.parentId)
        throw new Error(kind === 'story' ? 'Choose an Epic first.' : 'Choose a Story first.');
      if (kind === 'epic') {
        if (baseline) await repo.editEpic(baseline as Epic, values, operation);
        else
          await repo.createEpic(
            values,
            Math.max(0, ...data.epics.map((e) => e.sortOrder)) + 1024,
            operation,
          );
      } else if (kind === 'story') {
        const input = { ...values, epicId: values.parentId };
        if (baseline)
          await repo.editStory(
            baseline as Story,
            {
              ...input,
              status: (baseline as Story).status as EditorValues['status'],
            },
            linkMove ?? undefined,
            operation,
          );
        else await repo.createStory(input, operation);
      } else {
        const input = {
          ...values,
          storyId: values.parentId,
          ...(team ? { assigneeUid: assignee } : {}),
        };
        if (task) {
          if (linkMove)
            await saveTask(repo, task, input, values.taskStatus, undefined, operation, linkMove);
          else await saveTask(repo, task, input, values.taskStatus, undefined, operation);
        } else {
          const plan = hasPlan ? normalizePlan(schedule) : undefined;
          await repo.createTask(
            { ...input, ...(plan ? { plan } : {}) },
            await nextTaskOrder(repo),
            operation,
          );
        }
      }
      onClose();
    } catch (e) {
      if (e instanceof ConfirmLinkMove) {
        setLinkMove(e.preview);
        return;
      }
      if (
        team &&
        kind === 'task' &&
        assignee &&
        assignee !== task?.assigneeUid &&
        e &&
        typeof e === 'object' &&
        'code' in e &&
        e.code === 'permission-denied'
      ) {
        setError(
          'Task not saved. Check that the assignee is still an active member and you have permission to edit this team.',
        );
      } else setError(errorMessage(e));
    }
  });
  const name = t(kind === 'story' ? 'Story' : kind === 'epic' ? 'Epic' : 'Task');
  if (linkMove) {
    const cancel = () => {
      setLinkMove(null);
      setError(null);
    };
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !isSubmitting) cancel();
        }}
        title={t('Move to another Epic?')}
        description={t(
          'Links inside the moved Story will follow it. Links across Epics must be removed.',
        )}
      >
        <p className="muted">
          {team?.name ?? t('Personal')} · {linkMove.source.title} →{' '}
          {data.epics.find((e) => e.id === linkMove.destinationId)?.title}
        </p>
        <DependencyList title={t('Keep')} links={linkMove.keep} />
        <DependencyList title={t('Disconnect')} links={linkMove.disconnect} />
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="form-actions flex-wrap">
          <Button
            type="button"
            data-safe-action
            variant="outline"
            disabled={isSubmitting}
            onClick={cancel}
          >
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            disabled={isSubmitting || !permissions.edit}
            onClick={() => void submit()}
          >
            {linkMove.disconnect.length ? t('Move and disconnect') : t('Move with links')}
          </Button>
        </div>
      </Dialog>
    );
  }
  if (deletion && permissions.delete) {
    return <DeleteDialog target={deletion} onClose={() => setDeletion(null)} onDeleted={onClose} />;
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Escape and a stray click beside the panel must not lose typed work.
        if (open || isSubmitting) return;
        if (!dirty || window.confirm(t('Discard your unsaved changes?'))) onClose();
      }}
      side
      title={t(baseline ? 'Edit {name}' : 'New {name}', { name })}
    >
      {(team || !permissions.edit) && (
        <p className="muted editor-context">
          {team?.name ?? t('Personal')}
          {!permissions.edit ? t(' · Read only') : ''}
        </p>
      )}
      <form
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || isSubmitting) return;
          event.preventDefault();
          void submit();
        }}
        noValidate
      >
        <fieldset disabled={!permissions.edit || isSubmitting}>
          <div className="field">
            <label htmlFor="entity-title">{t('Title')}</label>
            <Input
              id="entity-title"
              autoFocus
              maxLength={240}
              {...register('title')}
              aria-invalid={!!errors.title}
            />
            {errors.title && (
              <p className="field-error" role="alert">
                {t.message(errors.title.message)}
              </p>
            )}
          </div>
          {kind === 'epic' && (
            <fieldset className="field tag-color-field" disabled={isSubmitting}>
              <legend>{t('Tag color')}</legend>
              <div className="tag-color-options">
                {epicTagColors.map((color) => (
                  <label className="tag-color-option" key={color}>
                    <input type="radio" value={color} {...register('tagColor')} />
                    <span className="epic-tag tag-color-swatch" data-color={color}>
                      <span className="tag-color-dot" aria-hidden="true" />
                      <span>{t.label(epicTagColorLabels[color])}</span>
                      <Check size={13} className="tag-color-check" aria-hidden="true" />
                    </span>
                  </label>
                ))}
              </div>
              <p className="field-hint">{t('Used for this Epic on all task cards.')}</p>
              {errors.tagColor && (
                <p className="field-error">{t.message(errors.tagColor.message)}</p>
              )}
            </fieldset>
          )}
          {kind === 'task' && baseline && (
            <div className="field">
              <label htmlFor="entity-task-status">{t('Status')}</label>
              <select id="entity-task-status" className="field-input" {...register('taskStatus')}>
                {taskStatuses.map((status) => (
                  <option key={status} value={status}>
                    {t.label(statusLabels[status])}
                  </option>
                ))}
              </select>
            </div>
          )}
          {kind !== 'epic' && (
            <div className="field">
              <label htmlFor="entity-parent">{kind === 'story' ? t('Epic') : t('Story')}</label>
              <select
                id="entity-parent"
                disabled={!!baseline && repo.planningMode === 'read-only'}
                className="field-input"
                {...register('parentId')}
              >
                <option value="">
                  {t(kind === 'story' ? 'Choose an Epic' : 'Choose a Story')}
                </option>
                {parents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
              {!parents.length && (
                <p className="field-error">{t('Create or restore a parent first.')}</p>
              )}
            </div>
          )}
          {kind === 'story' && !baseline && (
            <div className="field">
              <label htmlFor="entity-status">{t('Status')}</label>
              <select id="entity-status" className="field-input" {...register('status')}>
                {storyStatuses.map((s) => (
                  <option key={s} value={s}>
                    {t.label(statusLabels[s])}
                  </option>
                ))}
              </select>
            </div>
          )}
          {kind === 'task' && <AssigneeSelect value={assignee} onChange={setAssignee} />}
          {kind === 'task' && (
            <div className="form-grid">
              <div className="field">
                <label htmlFor="entity-priority">{t('Priority')}</label>
                <select id="entity-priority" className="field-input" {...register('priority')}>
                  {['low', 'medium', 'high'].map((p) => (
                    <option key={p} value={p}>
                      {t.label(p[0].toUpperCase() + p.slice(1))}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="entity-due">
                  {t('Due date')} <span className="muted">{t('(optional)')}</span>
                </label>
                <Input id="entity-due" type="date" {...register('dueDate')} />
                {errors.dueDate && (
                  <p className="field-error">{t.message(errors.dueDate.message)}</p>
                )}
              </div>
            </div>
          )}
          <div className="field">
            <label htmlFor="entity-description">
              {t('Description')} <span className="muted">{t('(optional)')}</span>
            </label>
            <Textarea id="entity-description" maxLength={10000} {...register('description')} />
            {errors.description && (
              <p className="field-error">{t.message(errors.description.message)}</p>
            )}
          </div>
          {kind === 'task' && !task && repo.planningMode !== 'read-only' && (
            <details className="schedule-details">
              <summary>{t('Add a schedule (optional)')}</summary>
              <PlanFields value={schedule} onChange={setSchedule} />
            </details>
          )}
        </fieldset>
        {task && (
          <div className="task-schedule-link">
            <p>
              <span className="muted">{t('Plan')} · </span>
              {task.plannedStartDate
                ? task.plannedStartDate + ' – ' + task.plannedFinishDate
                : t('Unscheduled')}
            </p>
            {onSchedule ? (
              <button
                className="text-link"
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  if (confirmDiscard(t)) onSchedule(task);
                }}
              >
                {scheduleAction}
              </button>
            ) : (
              router &&
              epicId && (
                <Link
                  className="text-link"
                  to={
                    repo.base +
                    '/gantt/' +
                    encodeURIComponent(epicId) +
                    '?task=' +
                    encodeURIComponent(task.id) +
                    '&edit=1'
                  }
                >
                  {scheduleAction}
                </Link>
              )
            )}
          </div>
        )}
        {task && <TaskStatusTimes task={task} />}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="form-actions editor-actions">
          {baseline && permissions.delete && repo.planningMode !== 'read-only' && (
            <Button
              type="button"
              variant="ghost"
              className="editor-delete"
              disabled={isSubmitting}
              onClick={() => setDeletion({ kind, entity: baseline })}
            >
              <Trash2 aria-hidden="true" />
              {t('Delete')}
            </Button>
          )}
          <div className="editor-save-actions">
            <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onClose}>
              {permissions.edit ? t('Cancel') : t('Close')}
            </Button>
            {permissions.edit && (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? t('Saving…')
                  : baseline
                    ? t('Save changes')
                    : t('Create {name}', { name })}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Dialog>
  );
}
