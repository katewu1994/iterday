import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  TouchSensor,
  closestCorners,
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
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import {
  faArrowRight,
  faCircleCheck,
  faCircleHalfStroke,
  faPlus,
  faSliders,
} from '@fortawesome/free-solid-svg-icons';
import { faCalendar, faCircle } from '@fortawesome/free-regular-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { useWorkspace } from '@/data/workspace-context';
import { useTaskPages } from '@/data/use-task-queries';
import { QueryFeedback } from '@/components/query-feedback';
import type { PageState } from '@/data/paged-subscription';
import { moveTask } from '@/data/task-mutations';
import { Icon } from '@/components/icon';
import { Select } from '@/components/ui/input';
import { PriorityIcon } from '@/components/priority-icon';
import { EpicTag } from '@/components/epic-tag';
import { EmptyState, ErrorMessage } from '@/components/feedback';
import { visibleStories, taskParents } from '@/domain/selectors';
import { statusLabels, taskStatuses, type Epic, type Task, type TaskStatus } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { displayDate } from '@/domain/dates';
import { EntityEditor, type EditorTarget } from '@/features/projects/entity-editor';
import { Link } from 'react-router-dom';
import type { Placement } from '@/domain/ordering';

const statusIcons: Record<TaskStatus, IconDefinition> = {
  todo: faCircle,
  doing: faCircleHalfStroke,
  done: faCircleCheck,
};
interface CardProps {
  task: Task;
  busy: boolean;
  edit: () => void;
  editEpic: (epic: Epic) => void;
}
function TaskCard({ task, busy, edit, editEpic }: CardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: busy, data: { status: task.status } });
  return (
    <article
      ref={(node) => {
        setNodeRef(node);
        setActivatorNodeRef(node);
      }}
      {...attributes}
      role="article"
      tabIndex={busy ? -1 : 0}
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
        if (event.target === event.currentTarget) listeners?.onKeyDown?.(event);
      }}
    >
      <TaskCardContent task={task} busy={busy} edit={edit} editEpic={editEpic} />
    </article>
  );
}
function TaskCardContent({ task, busy, edit, editEpic }: CardProps) {
  const { data } = useWorkspace();
  const { story, epic } = taskParents(task, data);
  return (
    <>
      <div className="task-card-top">
        <span className="task-context" title={story?.title}>
          {story?.title}
        </span>
        <div className="task-card-details">
          {task.dueDate && (
            <span className="due-date" title={`Due ${task.dueDate}`}>
              <Icon icon={faCalendar} />
              {displayDate(task.dueDate, 'MM/dd')}
            </span>
          )}
          <PriorityIcon priority={task.priority} />
        </div>
      </div>
      <button className="card-title" onClick={edit}>
        {task.title}
      </button>
      {epic && (
        <div className="task-tags" role="group" aria-label="Tags">
          <EpicTag epic={epic} onEdit={busy ? undefined : () => editEpic(epic)} />
        </div>
      )}
    </>
  );
}
function Column({
  status,
  tasks,
  busy,
  selected,
  edit,
  editEpic,
  add,
  page,
}: {
  status: TaskStatus;
  tasks: Task[];
  busy: boolean;
  selected: boolean;
  edit: (task: Task) => void;
  editEpic: (epic: Epic) => void;
  add: () => void;
  page: PageState<Task> & { loadMore: () => void; refresh: () => void };
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `column:${status}`, disabled: busy });
  return (
    <section
      ref={setNodeRef}
      aria-label={`${statusLabels[status]} column`}
      data-status={status}
      className={`kanban-column ${selected ? 'mobile-selected' : ''} ${isOver ? 'drop-over' : ''}`}
    >
      <header className="column-header">
        <div className="row">
          <Icon icon={statusIcons[status]} className="status-dot" />
          <h2>{statusLabels[status]}</h2>
          <span className="column-count">
            {tasks.length}
            {page.hasMore ? '+' : ''}
          </span>
        </div>
        {status === 'todo' && (
          <IconButton
            size="small"
            aria-label="Add Task to To Do"
            title="Add Task"
            disabled={busy}
            onClick={add}
          >
            <Icon icon={faPlus} />
          </IconButton>
        )}
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="column-tasks">
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              busy={busy}
              edit={() => edit(task)}
              editEpic={editEpic}
            />
          ))}
          {page.ready && !page.error && !tasks.length && (
            <p className="column-empty">
              {status === 'todo'
                ? 'No tasks in To Do.'
                : status === 'doing'
                  ? 'No tasks in Doing.'
                  : 'No completed tasks.'}
            </p>
          )}
        </div>
        <QueryFeedback {...page} />
      </SortableContext>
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
      <Icon icon={statusIcons[status]} className="status-dot" />
      {statusLabels[status]} <span>{count}</span>
    </button>
  );
}
const visibleCollisions: CollisionDetection = (args) =>
  closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter(({ id }) => {
      const rect = args.droppableRects.get(id);
      const currentKeyboardColumn =
        !args.pointerCoordinates && id === `column:${args.active.data.current?.status}`;
      return rect && rect.width > 0 && rect.height > 0 && !currentKeyboardColumn;
    }),
  });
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
  const { data, repo } = useWorkspace();
  const [epicId, setEpicId] = useState('');
  const [storyId, setStoryId] = useState('');
  const [tab, setTab] = useState<TaskStatus>('todo');
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );
  const stories = visibleStories(data);
  const ids = stories
    .filter((s) => (!storyId || s.id === storyId) && (!epicId || s.epicId === epicId))
    .map((s) => s.id);
  const todo = useTaskPages(repo, ids, 'todo');
  const doing = useTaskPages(repo, ids, 'doing');
  const done = useTaskPages(repo, ids, 'done');
  const pages = { todo, doing, done };
  const all = [...todo.items, ...doing.items, ...done.items];
  const filtered = all;
  async function move(task: Task, status: TaskStatus, placement?: Placement) {
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await moveTask(repo, task, status, undefined, placement);
      setNotice(task.status === status ? 'Task order saved.' : `Moved to ${statusLabels[status]}.`);
      setTab(status);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function onDragEnd(event: DragEndEvent) {
    setDraggingTask(null);
    if (!event.over || event.active.id === event.over.id || busy) return;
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
  const add = () =>
    setEditor({
      kind: 'task',
      parentId:
        storyId ||
        (stories.filter((s) => !epicId || s.epicId === epicId).length === 1
          ? stories.filter((s) => !epicId || s.epicId === epicId)[0].id
          : undefined),
    });
  return (
    <div className="board-page">
      <header className="page-header">
        <div>
          <h1>Board</h1>
        </div>
        <Button disabled={!stories.length || busy} startIcon={<Icon icon={faPlus} />} onClick={add}>
          New Task
        </Button>
      </header>
      {!stories.length ? (
        <div className="panel">
          <EmptyState
            title="No Stories available"
            action={
              <Button component={Link} to="/projects" endIcon={<Icon icon={faArrowRight} />}>
                Go to Projects
              </Button>
            }
          >
            Create an Epic and a Story in Projects, then add your first task.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="board-toolbar">
            <div className="filter-row">
              <Icon icon={faSliders} className="muted filter-icon" />
              <Select
                aria-label="Filter by Epic"
                className="filter-select"
                size="small"
                value={epicId}
                onChange={(e) => {
                  setEpicId(e.target.value);
                  setStoryId('');
                }}
              >
                <option value="">All Epics</option>
                {data.epics
                  .filter((e) => e.status === 'active')
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
              </Select>
              <Select
                aria-label="Filter by Story"
                className="filter-select"
                size="small"
                value={storyId}
                onChange={(e) => setStoryId(e.target.value)}
              >
                <option value="">All Stories</option>
                {stories
                  .filter((s) => !epicId || s.epicId === epicId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
              </Select>
            </div>
            <span className="muted">{filtered.length} tasks loaded</span>
          </div>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <p className="board-notice muted" role="status">
            {busy ? 'Saving your change…' : notice}
          </p>
          <DndContext
            sensors={sensors}
            collisionDetection={visibleCollisions}
            onDragStart={({ active }) =>
              setDraggingTask(all.find((task) => task.id === active.id) ?? null)
            }
            onDragCancel={() => setDraggingTask(null)}
            onDragEnd={onDragEnd}
          >
            <div className="board-tabs" role="tablist" aria-label="Task columns">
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
                  tasks={pages[status].items}
                  page={pages[status]}
                  busy={busy}
                  selected={tab === status}
                  add={add}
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
