import { useT } from '@/i18n/language';
import { AlertCircle, LoaderCircle, Sprout } from 'lucide-react';
import type { ReactNode } from 'react';
export function Loading({ label }: { label?: string }) {
  const t = useT();
  return (
    <div className="loading" role="status">
      <LoaderCircle className="animate-spin" size={20} />
      {label ?? t('Loading your workspace…')}
    </div>
  );
}
export function ErrorMessage({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div className="error-message" role="alert">
      <AlertCircle size={18} />
      <span>{typeof children === 'string' ? t.message(children) : children}</span>
    </div>
  );
}
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Sprout size={28} />
      </div>
      <h2>{title}</h2>
      <p className="muted">{children}</p>
      {action}
    </div>
  );
}
