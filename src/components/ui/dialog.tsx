import { useEffect, useId, useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import IconButton from '@mui/material/IconButton';
import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { Icon } from '@/components/icon';

/**
 * Modal built on the native <dialog> element (modern-web-guidance: dialog).
 * `showModal()` supplies the top layer, focus containment, inert background,
 * Escape handling and focus return, so none of that is reimplemented here.
 * The parent stays in control: Escape and backdrop clicks ask `onOpenChange(false)`.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  // Re-sync when the browser closes the dialog but the parent keeps it open.
  const [, resync] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) dialog.close();
  });
  useLayoutEffect(() => {
    const dialog = ref.current;
    // Close before React detaches the node: closing a connected dialog is what
    // returns focus to the opener; removing an open one does not.
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClose={() => {
        // `close` is async: ignore a stale event if the dialog has been reopened since
        // (React StrictMode unmount/remount closes and reopens it in the same tick).
        if (open && !ref.current?.open) {
          onOpenChange(false);
          resync();
        }
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) onOpenChange(false);
        pressedBackdrop.current = false;
      }}
    >
      <div className="modal-body">
        <h2 id={titleId} className="modal-title">
          {title}
        </h2>
        {description && (
          <p id={descriptionId} className="modal-description">
            {description}
          </p>
        )}
        {children}
        <IconButton
          className="modal-close"
          size="small"
          aria-label="Close dialog"
          onClick={() => onOpenChange(false)}
        >
          <Icon icon={faXmark} />
        </IconButton>
      </div>
    </dialog>
  );
}
