import { Ellipsis } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n/language';

/** Icons beside a row with a mouse; one labelled menu on phones and touch screens. */
export function RowActions({ name, children }: { name: string; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="item-actions"
      data-open={open}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <Button
        ref={toggle}
        type="button"
        variant="ghost"
        size="icon"
        className="row-more"
        aria-label={t('Actions for {name}', { name })}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis />
      </Button>
      {open && <div className="row-scrim" onClick={() => setOpen(false)} />}
      <div className="row-tools" onClick={() => setOpen(false)}>
        {children}
      </div>
    </div>
  );
}
