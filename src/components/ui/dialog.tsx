import { useT } from '@/i18n/language';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  side = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Open beside the page instead of over it, for editing in context. */
  side?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" data-side={side} />
        <DialogPrimitive.Content
          onOpenAutoFocus={(event) => {
            // Assignment lists and retry controls may precede the actions.
            // Do not let an asynchronous list decide initial focus.
            const safe =
              event.currentTarget instanceof HTMLElement
                ? event.currentTarget.querySelector<HTMLButtonElement>(
                    'button[data-safe-action="true"]',
                  )
                : null;
            if (safe && !safe.disabled) {
              event.preventDefault();
              safe.focus();
            }
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className="dialog-content"
          data-side={side}
        >
          <DialogPrimitive.Title
            className={`text-xl font-semibold pr-8 ${description || side ? '' : 'mb-6'}`}
          >
            {title}
          </DialogPrimitive.Title>
          {description && (
            <DialogPrimitive.Description className="mt-1 mb-6 text-sm text-muted-foreground">
              {description}
            </DialogPrimitive.Description>
          )}
          {children}
          <DialogPrimitive.Close asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-3"
              aria-label={t('Close dialog')}
            >
              <X />
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
