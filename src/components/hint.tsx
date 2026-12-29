import { CircleHelp } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '@/i18n/language';

/** Definitions stay one press away instead of filling the page. */
export function Hint({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <details
      className="hint"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}
    >
      <summary aria-label={t('More information')} title={t('More information')}>
        <CircleHelp size={15} aria-hidden="true" />
      </summary>
      <p tabIndex={-1}>{children}</p>
    </details>
  );
}
