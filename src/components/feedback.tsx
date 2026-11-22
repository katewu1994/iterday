import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import { faCircleExclamation, faSeedling } from '@fortawesome/free-solid-svg-icons';
import type { ReactNode } from 'react';
import { Icon } from './icon';
export function Loading({ label = 'Loading your workspace…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <CircularProgress aria-hidden="true" />
      {label}
    </div>
  );
}
export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <Alert severity="error" icon={<Icon icon={faCircleExclamation} />}>
      {children}
    </Alert>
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
        <Icon icon={faSeedling} />
      </div>
      <h2>{title}</h2>
      <p className="muted">{children}</p>
      {action}
    </div>
  );
}
