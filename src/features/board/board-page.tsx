import { useT } from '@/i18n/language';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  TouchSensor,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CalendarDays, Plus } from 'lucide-react';
import { useSpace } from '@/data/space-context';
import { Assignee, AssigneePicker } from '@/features/workspaces/assignment';
import type { AssigneeFilter } from '@/domain/workspaces';
import { useWorkspace } from '@/data/workspace-context';
import { useTaskPages } from '@/data/use-task-queries';
import { QueryFeedback } from '@/components/query-feedback';
import type { PageState } from '@/data/paged-subscription';
import { moveTask } from '@/data/task-mutations';
import { Button } from '@/components/ui/button';
import { PriorityIcon } from '@/components/priority-icon';
import { EpicTag } from '@/components/epic-tag';
import { EmptyState, ErrorMessage } from '@/components/feedback';
import { visibleStories, taskParents } from '@/domain/selectors';
import { statusLabels, taskStatuses, type Epic, type Task, type TaskStatus } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { displayDate } from '@/domain/dates';
import { useToast } from '@/components/toast';
import { isOverdue } from '@/components/due-badge';
import { useToday } from '@/lib/use-today';
import { QuickAdd } from './quick-add';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import { Link, useSearchParams } from 'react-router-dom';
import type { Placement } from '@/domain/ordering';

interface CardProps {
  task: Task;
  today: string;
  busy: boolean;
  edit: () => void;
  editEpic: (epic: Epic) => void;
}
function TaskCard({ task, today, busy, edit, editEpic }: CardProps) {
  const t = useT();
  const { permissions } = useSpace();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    disabled: busy || !permissions.edit,
    data: { status: task.status },
  });
  return (
    <article
      ref={(node) => {
        setNodeRef(node);
        setActivatorNodeRef(node);
      }}
      {...attributes}
      role="article"
      aria-roledescription={permissions.edit ? t('sortable task') : undefined}
      tabIndex={busy || !permissions.edit ? -1 : 0}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.45 : 1,
      }}
      className={`task-card ${task.status === 'done' ? 'completed-card' : ''}`}
      aria-label={task.title}
      data-dragging={isDragging}
      onPointerDown={(event) => {
        // Touch uses the delayed sensor so a normal swipe can still scroll the board.
        if (event.pointerType !== 'touch') listeners?.onPointerDown?.(event);
      }}
      onTouchStart={(event) => {
        listeners?.onTouchStart?.(event);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' && !isDragging) {
          event.preventDefault();
          edit();
        } else listeners?.onKeyDown?.(event);
      }}
      onClick={(event) => {
        // The whole card opens its Task. Its own buttons keep their action, and
        // dnd-kit swallows the click that ends a drag.
        if (!(event.target as Element).closest('button')) edit();
      }}
    >
      <TaskCardContent task={task} today={today} busy={busy} edit={edit} editEpic={editEpic} />
    </article>
  );
}
function TaskCardContent({ task, today, busy, edit, editEpic }: CardProps) {
  const t = useT();
  const { data } = useWorkspace();
  const { permissions } = useSpace();
  const { story, epic } = taskParents(task, data);
  return (
    <>
      <div className="task-card-top">
        <button className="card-title" onClick={edit}>
          {task.title}
        </button>
        <PriorityIcon priority={task.priority} />
      </div>
      <div className="task-card-meta">
        {task.dueDate && (
          <span
            className="due-date"
            data-overdue={isOverdue(task, today)}
            title={t('Due {date}', { date: task.dueDate })}
          >
            <CalendarDays size={13} />
            {displayDate(task.dueDate, 'MM/dd', t.lang)}
          </span>
        )}
        <Assignee uid={task.assigneeUid} />
        <span className="task-context" title={story?.title}>
          {story?.title}
        </span>
      </div>
      {epic && (
        <div className="task-tags" role="group" aria-label={t('Tags')}>
          <EpicTag
            epic={epic}
            onEdit={busy || !permissions.edit ? undefined : () => editEpic(epic)}
          />
        </div>
      )}
    </>
  );
}
function Column({
  status,
  today,
  tasks,
  busy,
  selected,
  edit,
  editEpic,
  footer,
  page,
}: {
  status: TaskStatus;
  today: string;
  tasks: Task[];
  busy: boolean;
  selected: boolean;
  edit: (task: Task) => void;
  editEpic: (epic: Epic) => void;
  footer?: ReactNode;
  page: PageState<Task> & { loadMore: () => void; refresh: () => void };
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: `column:${status}`, disabled: busy });
  return (
    <section
      ref={setNodeRef}
      aria-label={t('{status} column', { status: t.label(statusLabels[status]) })}
      data-status={status}
      className={`kanban-column ${selected ? 'mobile-selected' : ''} ${isOver ? 'drop-over' : ''}`}
    >
      <header className="column-header">
        <div className="row">
          <span className="status-dot" aria-hidden="true" />
          <h2>{t.label(statusLabels[status])}</h2>
        </div>
        <span className="column-count">
          {tasks.length}
          {page.hasMore ? '+' : ''}
        </span>
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="column-tasks">
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              today={today}
              busy={busy}
              edit={() => edit(task)}
              editEpic={editEpic}
            />
          ))}
          {page.ready && !page.error && !tasks.length && (
            <p className="column-empty">
              {status === 'todo'
                ? t('No tasks in To Do.')
                : status === 'doing'
                  ? t('No tasks in Doing.')
                  : t('No completed tasks.')}
            </p>
          )}
        </div>
        <QueryFeedback {...page} />
      </SortableContext>
      {footer}
    </section>
  );
}
function StatusTab({
  status,
  count,
  selected,
  busy,
  select,
}: {
  status: TaskStatus;
  count: string;
  selected: boolean;
  busy: boolean;
  select: () => void;
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: `tab:${status}`, disabled: busy });
  return (
    <button
      ref={setNodeRef}
      role="tab"
      aria-selected={selected}
      data-status={status}
      className={isOver ? 'drop-over' : undefined}
      onClick={select}
    >
      {t.label(statusLabels[status])} <span>{count}</span>
    </button>
  );
}
const visibleCollisions: CollisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter(({ id }) => {
    const rect = args.droppableRects.get(id);
    const currentKeyboardColumn =
      !args.pointerCoordinates && id === `column:${args.active.data.current?.status}`;
    return rect && rect.width > 0 && rect.height > 0 && !currentKeyboardColumn;
  });
  const visible = { ...args, droppableContainers };
  const pointer = args.pointerCoordinates;
  if (pointer) {
    // The tab or column under the pointer decides the status. Distance alone can
    // prefer a card in the next column over a tall, nearly empty one.
    const under = pointerWithin(visible);
    const tab = under.find(({ id }) => String(id).startsWith('tab:'));
    if (tab) return [tab];
    const column = under.find(({ id }) => String(id).startsWith('column:'));
    if (column) {
      const status = String(column.id).slice(7);
      const cards = droppableContainers.filter(
        ({ id, data }) => id !== column.id && data.current?.status === status,
      );
      const end = Math.max(...cards.map(({ id }) => args.droppableRects.get(id)!.bottom));
      if (pointer.y > end) return [column];
      return closestCorners({ ...visible, droppableContainers: cards });
    }
  }
  return closestCorners(visible);
};
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const droppableRects = new Map(args.context.droppableRects);
  // A short scrollable column can be closer than its cards. Keyboard sorting
  // should target a neighbouring card, not the container the task is already in.
  droppableRects.delete(`column:${args.context.active?.data.current?.status}`);
  for (const [id, rect] of droppableRects) {
    if (!rect.width || !rect.height) droppableRects.delete(id);
  }
  return sortableKeyboardCoordinates(event, {
    ...args,
    context: { ...args.context, droppableRects },
  });
};
export default function BoardPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const [params] = useSearchParams();
  const today = useToday();
  const [epicId, setEpicId] = useState('');
  const { permissions } = useSpace();
  const [assignee, setAssignee] = useState<AssigneeFilter>('all');
  const [storyId, setStoryId] = useState('');
  const [tab, setTab] = useState<TaskStatus>(
    () => taskStatuses.find((status) => status === params.get('status')) ?? 'todo',
  );
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: boardKeyboardCoordinates,
      // Enter opens a focused card, so only Space picks it up.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] },
    }),
  );
  const stories = visibleStories(data);
  const ids = stories
    .filter((s) => (!storyId || s.id === storyId) && (!epicId || s.epicId === epicId))
    .map((s) => s.id);
  const todo = useTaskPages(repo, ids, 'todo', assignee, !epicId && !storyId);
  const doing = useTaskPages(repo, ids, 'doing', assignee, !epicId && !storyId);
  const done = useTaskPages(repo, ids, 'done', assignee, !epicId && !storyId);
  const pages = { todo, doing, done };
  const all = [...todo.items, ...doing.items, ...done.items];
  const filtering = !!(epicId || storyId || assignee !== 'all');
  const emptyFilter =
    filtering &&
    all.length === 0 &&
    Object.values(pages).every((p) => p.ready && !p.error && !p.loading);
  async function move(task: Task, status: TaskStatus, placement?: Placement) {
    setBusy(true);
    setError(null);
    toast.show(t('Saving your change…'), true);
    try {
      await moveTask(repo, task, status, undefined, placement);
      toast.show(
        task.status === status
          ? t('Task order saved.')
          : t('Moved to {status}.', { status: t.label(statusLabels[status]) }),
      );
      setTab(status);
    } catch (e) {
      toast.show('');
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function onDragEnd(event: DragEndEvent) {
    setDraggingTask(null);
    if (!permissions.edit || !event.over || event.active.id === event.over.id || busy) return;
    const task = all.find((t) => t.id === event.active.id);
    if (!task) return;
    const overId = String(event.over.id);
    if (overId.startsWith('tab:')) {
      const status = overId.slice(4) as TaskStatus;
      if (task.status !== status) void move(task, status);
      return;
    }
    if (overId.startsWith('column:')) {
      const status = overId.slice(7) as TaskStatus;
      if (task.status === status) {
        void move(task, status, { end: true });
      } else void move(task, status);
      return;
    }
    const over = all.find((t) => t.id === overId);
    if (!over) return;
    const side =
      task.status === over.status && all.indexOf(task) < all.indexOf(over) ? 'after' : 'before';
    void move(task, over.status, { anchorId: over.id, anchorUpdatedAt: over.updatedAt, side });
  }
  function dragLabel(id: string | number) {
    const status = taskStatuses.find((s) => id === 'column:' + s || id === 'tab:' + s);
    if (status) return t.label(statusLabels[status]);
    const task = all.find((item) => item.id === id);
    return task ? task.title + ' · ' + t.label(statusLabels[task.status]) : t('Task');
  }
  const pickedUp = (id: string | number) => t('Picked up {name}.', { name: dragLabel(id) });
  const choices = stories.filter((s) => !epicId || s.epicId === epicId);
  const onlyStory = storyId || (choices.length === 1 ? choices[0].id : '');
  const add = () => setEditor({ kind: 'task', parentId: onlyStory || undefined });
  return (
    <div className="board-page">
      <header className="page-header">
        <h1>{t('Board')}</h1>
        {stories.length > 0 && (
          <div className="filter-row">
            <select
              aria-label={t('Filter by Epic')}
              className="filter-select"
              value={epicId}
              onChange={(e) => {
                setEpicId(e.target.value);
                setStoryId('');
              }}
            >
              <option value="">{t('All Epics')}</option>
              {data.epics
                .filter((e) => e.status === 'active')
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
            </select>
            <select
              aria-label={t('Filter by Story')}
              className="filter-select"
              value={storyId}
              onChange={(e) => setStoryId(e.target.value)}
            >
              <option value="">{t('All Stories')}</option>
              {stories
                .filter((s) => !epicId || s.epicId === epicId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
            </select>
            <AssigneePicker value={assignee} onChange={setAssignee} />
            {filtering && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAssignee('all');
                  setEpicId('');
                  setStoryId('');
                }}
              >
                {t('Clear filters')}
              </Button>
            )}
          </div>
        )}
        {permissions.edit && (
          <Button disabled={!stories.length || busy} onClick={add}>
            <Plus />
            {t('New Task')}
          </Button>
        )}
      </header>
      {!stories.length ? (
        <div className="panel">
          <EmptyState
            title={t('No Stories available')}
            action={
              <Button asChild>
                <Link to={(repo.base ?? '') + '/projects'}>{t('Go to Projects')}</Link>
              </Button>
            }
          >
            {permissions.edit
              ? t('Create an Epic and a Story in Projects, then add your first task.')
              : t('This team has no active Stories.')}
          </EmptyState>
        </div>
      ) : (
        <>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          {emptyFilter && (
            <p className="board-notice muted" role="status">
              {t('No matching tasks. Try clearing filters.')}
            </p>
          )}
          {toast.element}
          <DndContext
            accessibility={
              t.lang === 'ja'
                ? {
                    screenReaderInstructions: {
                      draggable: t(
                        'Press Space to pick up a task. Use the arrow keys to move it, Space to drop it, or Escape to cancel.',
                      ),
                    },
                    announcements: {
                      onDragStart: ({ active }) => pickedUp(active.id),
                      onDragOver: ({ active, over }) =>
                        active.id === over?.id
                          ? pickedUp(active.id)
                          : over
                            ? t('Over {name}.', { name: dragLabel(over.id) })
                            : t('Outside a drop target.'),
                      onDragEnd: ({ active, over }) =>
                        over && active.id !== over.id
                          ? t('Dropped {name}.', { name: dragLabel(active.id) })
                          : t('Move cancelled.'),
                      onDragCancel: () => t('Move cancelled.'),
                    },
                  }
                : undefined
            }
            sensors={sensors}
            collisionDetection={visibleCollisions}
            onDragStart={({ active }) =>
              setDraggingTask(all.find((task) => task.id === active.id) ?? null)
            }
            onDragCancel={() => setDraggingTask(null)}
            onDragEnd={onDragEnd}
          >
            <div className="board-tabs" role="tablist" aria-label={t('Task columns')}>
              {taskStatuses.map((status) => (
                <StatusTab
                  key={status}
                  status={status}
                  count={`${pages[status].items.length}${pages[status].hasMore ? '+' : ''}`}
                  selected={tab === status}
                  busy={busy}
                  select={() => setTab(status)}
                />
              ))}
            </div>
            <div className="kanban">
              {taskStatuses.map((status) => (
                <Column
                  key={status}
                  status={status}
                  today={today}
                  tasks={pages[status].items}
                  page={pages[status]}
                  busy={busy}
                  selected={tab === status}
                  footer={
                    status === 'todo' &&
                    permissions.edit && (
                      <QuickAdd
                        stories={choices}
                        storyId={onlyStory}
                        disabled={busy}
                        onAdded={() => toast.show(t('Task added.'))}
                        onExpand={(draft) => setEditor({ kind: 'task', ...draft })}
                      />
                    )
                  }
                  edit={(task) => setEditor({ kind: 'task', entity: task })}
                  editEpic={(epic) => setEditor({ kind: 'epic', entity: epic })}
                />
              ))}
            </div>
            {createPortal(
              <DragOverlay dropAnimation={null}>
                {draggingTask && (
                  <div
                    className={`task-card task-card-preview ${draggingTask.status === 'done' ? 'completed-card' : ''}`}
                    data-status={draggingTask.status}
                    aria-hidden="true"
                    inert
                  >
                    <TaskCardContent
                      task={draggingTask}
                      today={today}
                      busy={false}
                      edit={() => setEditor({ kind: 'task', entity: draggingTask })}
                      editEpic={(epic) => setEditor({ kind: 'epic', entity: epic })}
                    />
                  </div>
                )}
              </DragOverlay>,
              document.body,
            )}
          </DndContext>
        </>
      )}
      {editor && <EntityEditor target={editor} onClose={() => setEditor(null)} />}
    </div>
  );
}
