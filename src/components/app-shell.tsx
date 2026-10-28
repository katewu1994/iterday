import { NavLink, useMatch } from 'react-router-dom';
import {
  LayoutDashboard,
  Columns3,
  Layers3,
  NotebookPen,
  CalendarRange,
  LogOut,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './ui/button';

const mainLinks = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/board', label: 'Board', icon: Columns3 },
  { to: '/projects', label: 'Projects', icon: Layers3 },
];
const reviewLinks = [
  { to: '/reviews/daily', label: 'Daily review', icon: NotebookPen },
  { to: '/reviews/weekly', label: 'Weekly review', icon: CalendarRange },
];
export function AppShell({
  children,
  email,
  onSignOut,
  emulator = false,
}: {
  children: ReactNode;
  email?: string | null;
  onSignOut?: () => void;
  emulator?: boolean;
}) {
  const isBoard = useMatch('/board');
  return (
    <div className={`app-shell${isBoard ? ' app-shell-board' : ''}`}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <NavLink className="brand" to="/dashboard" aria-label="Iterday home">
          iterday<span>.</span>
        </NavLink>
        <nav aria-label="Main navigation">
          <p className="nav-label">WORKSPACE</p>
          {mainLinks.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to}>
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
          <p className="nav-label review-label">REFLECT</p>
          {reviewLinks.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to}>
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {emulator && <span className="badge accent">Local emulator</span>}
          {onSignOut && (
            <div className="profile">
              <span title={email ?? 'Owner'}>{email ?? 'Owner workspace'}</span>
              <Button size="icon" variant="ghost" onClick={onSignOut} aria-label="Sign out">
                <LogOut />
              </Button>
            </div>
          )}
        </div>
      </aside>
      <main className="main" id="main-content">
        {children}
      </main>
    </div>
  );
}
