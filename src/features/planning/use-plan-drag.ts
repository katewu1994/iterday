import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type MouseEvent,
} from 'react';
import type { Task } from '@/domain/types';
import {
  previewSchedule,
  shiftPlan,
  visibleGraphTasks,
  hasScheduleChanges,
  type SchedulePreview,
  type DragPart,
  type EpicGraph,
} from '@/domain/scheduling';
import { errorMessage } from '@/domain/validation';

interface Drag {
  task: Task;
  initialX: number;
  graph: EpicGraph;
  unit: number;
  part: DragPart;
  element: HTMLButtonElement;
  id: number;
  delta: number;
  moved: boolean;
}
interface Ghost {
  preview?: SchedulePreview;
  error?: string;
  taskId: string;
}
function inspect(drag: Drag): Ghost {
  const { task, graph, part, delta } = drag;
  try {
    const visible = new Set(visibleGraphTasks(graph).map((t) => t.id));
    const linked = graph.dependencies.some(
      (d) => d.successorId === task.id && visible.has(d.predecessorId),
    );
    const plan = shiftPlan(task, part, delta, linked);
    return { preview: previewSchedule(graph, { taskId: task.id, plan }), taskId: task.id };
  } catch (e) {
    return { error: errorMessage(e), taskId: task.id };
  }
}

export function usePlanDrag(
  graph: EpicGraph,
  unit: number,
  editable: boolean,
  open: (task: Task) => void,
  commit: (preview: SchedulePreview) => void,
) {
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const release = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    if (active?.element.hasPointerCapture(active.id))
      active.element.releasePointerCapture(active.id);
    setGhost(null);
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      ignoreClick.current = true;
      release();
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', release);
    };
  }, [release]);
  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const dx = event.clientX - active.initialX;
    if (Math.abs(dx) > 4) active.moved = true;
    const delta = Math.round(dx / active.unit);
    if (delta !== active.delta) {
      active.delta = delta;
      setGhost(delta ? inspect(active) : null);
    }
    return active;
  };
  function handlers(task: Task, part: DragPart, draggable: boolean) {
    return {
      onClick(event: MouseEvent<HTMLButtonElement>) {
        if (!event.detail || !ignoreClick.current) open(task);
        ignoreClick.current = false;
      },
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        ignoreClick.current = false;
        if (!editable || !draggable || !event.isPrimary || event.button !== 0 || drag.current)
          return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          task,
          initialX: event.clientX,
          unit,
          graph,
          part,
          id: event.pointerId,
          element: event.currentTarget,
          delta: 0,
          moved: false,
        };
      },
      onPointerMove: update,
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const active = update(event);
        if (!active) return;
        ignoreClick.current = active.moved;
        release();
        // Always use the graph from pointerdown. A concurrent edit must
        // conflict in the transaction instead of silently rebasing the drag.
        if (!active.moved || !active.delta || !editable) return;
        const result = inspect(active);
        if (result.error) {
          setGhost(result);
          return;
        }
        if (result.preview && hasScheduleChanges(result.preview)) commit(result.preview);
      },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
        if (drag.current?.id === event.pointerId) {
          ignoreClick.current = true;
          release();
        }
      },
      onPointerCancel(event: PointerEvent<HTMLButtonElement>) {
        if (drag.current?.id === event.pointerId) {
          ignoreClick.current = true;
          release();
        }
      },
    };
  }
  return { ghost, handlers, release };
}
