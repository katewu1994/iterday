import { NavLink, useMatch } from 'react-router-dom';
import type { ReactNode } from 'react';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import ListItemButton from '@mui/material/ListItemButton';
import {
  faArrowRightFromBracket,
  faCalendarWeek,
  faFlask,
  faGauge,
  faLayerGroup,
  faPenToSquare,
  faTableColumns,
} from '@fortawesome/free-solid-svg-icons';
import { Icon } from './icon';

const mainLinks = [
  { to: '/dashboard', label: 'Overview', icon: faGauge },
  { to: '/board', label: 'Board', icon: faTableColumns },
  { to: '/projects', label: 'Projects', icon: faLayerGroup },
];
const reviewLinks = [
  { to: '/reviews/daily', label: 'Daily review', icon: faPenToSquare },
  { to: '/reviews/weekly', label: 'Weekly review', icon: faCalendarWeek },
];
function NavItem({ to, label, icon }: (typeof mainLinks)[number]) {
  return (
    <ListItemButton component={NavLink} to={to} className="nav-item">
      <Icon icon={icon} className="nav-icon" />
      <span>{label}</span>
    </ListItemButton>
  );
}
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
          {mainLinks.map((link) => (
            <NavItem key={link.to} {...link} />
          ))}
          <p className="nav-label review-label">REFLECT</p>
          {reviewLinks.map((link) => (
            <NavItem key={link.to} {...link} />
          ))}
        </nav>
        <div className="sidebar-bottom">
          {emulator && (
            <Chip color="secondary" icon={<Icon icon={faFlask} />} label="Local emulator" />
          )}
          {onSignOut && (
            <div className="profile">
              <span title={email ?? 'Owner'}>{email ?? 'Owner workspace'}</span>
              <IconButton size="small" onClick={onSignOut} aria-label="Sign out" title="Sign out">
                <Icon icon={faArrowRightFromBracket} />
              </IconButton>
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
