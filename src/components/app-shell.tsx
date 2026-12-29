import { LanguageError, useT } from '@/i18n/language';
import type { PlainMessage } from '@/i18n/translate';
import { NavLink, useMatch, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Columns3,
  Ellipsis,
  Layers3,
  NotebookPen,
  CalendarRange,
  LogOut,
  ChartGantt,
  GitCompareArrows,
  Users,
  ShieldCheck,
  BookLock,
  Settings,
} from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './ui/button';
import type { Repository } from '@/data/repository';
import { useSpace } from '@/data/space-context';
import { SpaceSwitcher } from '@/features/workspaces/switcher';
import { useAuth } from '@/features/auth/auth-context';
import { firebaseRuntime } from '@/lib/firebase';
import { confirmDiscard } from '@/lib/use-unsaved-changes';

type NavigationLink = { to: string; label: PlainMessage; icon: typeof LayoutDashboard };
const mainLinks: NavigationLink[] = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/board', label: 'Board', icon: Columns3 },
  { to: '/projects', label: 'Projects', icon: Layers3 },
  { to: '/gantt', label: 'Gantt', icon: ChartGantt },
];
const planLinks: NavigationLink[] = [
  { to: '/baselines', label: 'Baselines', icon: GitCompareArrows },
];
const reviewLinks: NavigationLink[] = [
  { to: '/reviews/daily', label: 'Daily review', icon: NotebookPen },
  { to: '/reviews/weekly', label: 'Weekly review', icon: CalendarRange },
];

export function AppShell({
  children,
  repo,
  username,
}: {
  children: ReactNode;
  repo: Repository;
  username: string | null;
}) {
  const t = useT();
  const { owner, logout, emulator, testLogin } = useAuth();
  const { team } = useSpace();
  const { accessMode } = firebaseRuntime.client!.config;
  const isBoard = useMatch(repo.base + '/board');
  const isSettings = useMatch('/settings');
  const settingsId = useId();
  const moreId = useId();
  const moreButton = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const moreOpen = moreAt === pathname;
  const management: NavigationLink[] = team
    ? [{ to: '/members', label: 'Members', icon: Users }]
    : owner && accessMode !== 'owner'
      ? [{ to: '/accounts', label: 'Accounts', icon: ShieldCheck }]
      : [];
  const links = [
    ...reviewLinks,
    ...(!team && accessMode === 'teams'
      ? [{ to: '/journals', label: 'Team history' as const, icon: BookLock }]
      : []),
  ];
  const inMore = [...planLinks, ...management, ...links].some(({ to }) =>
    pathname.startsWith(repo.base + to),
  );
  const navLink = ({ to, label, icon: Icon }: NavigationLink) => (
    <NavLink key={to} to={repo.base + to} onClick={() => setMoreAt(null)}>
      <Icon />
      <span>{t(label)}</span>
    </NavLink>
  );
  return (
    <div className={`app-shell${isBoard ? ' app-shell-board' : ''}`}>
      <a className="skip-link" href="#main-content">
        {t('Skip to content')}
      </a>
      <aside className="sidebar">
        <div className="space-brand">
          <div className="space-identity">
            <NavLink className="brand" to={repo.base + '/dashboard'} aria-label={t('Iterday home')}>
              iterday<span>.</span>
            </NavLink>
            {emulator && (
              <span className="badge accent">
                {t('Local')} <span>{t('emulator')}</span>
              </span>
            )}
            {!emulator && testLogin && <span className="badge accent">{t('Test account')}</span>}
          </div>
          <SpaceSwitcher repo={repo} username={username} />
        </div>
        <nav
          aria-label={t('Main navigation')}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && moreOpen) {
              setMoreAt(null);
              moreButton.current?.focus();
            }
          }}
        >
          <div className="nav-group nav-primary">{mainLinks.map(navLink)}</div>
          <button
            type="button"
            ref={moreButton}
            className="nav-more-toggle"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            data-current={moreOpen || inMore}
            onClick={() => setMoreAt(moreOpen ? null : pathname)}
          >
            <Ellipsis aria-hidden="true" />
            {t('More')}
          </button>
          {moreOpen && <div className="nav-scrim" onClick={() => setMoreAt(null)} />}
          <div className="nav-rest" id={moreId} data-open={moreOpen}>
            <div className="nav-group">{planLinks.map(navLink)}</div>
            <div className="nav-group" data-divided>
              {links.map(navLink)}
            </div>
            {management.length > 0 && (
              <div className="nav-group" data-divided>
                {management.map(navLink)}
              </div>
            )}
          </div>
        </nav>
        <div className="profile">
          <NavLink
            to="/settings"
            className="profile-link"
            aria-labelledby={settingsId}
            aria-describedby={username ? settingsId + '-username' : undefined}
            title={username ? t('Settings') + ' · ' + username : t('Settings')}
          >
            <Settings size={18} aria-hidden="true" />
            <span>
              <span id={settingsId}>{t('Settings')}</span>
              {username && <bdi id={settingsId + '-username'}>{username}</bdi>}
            </span>
          </NavLink>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => {
              if (confirmDiscard(t)) void logout();
            }}
            aria-label={t('Sign out')}
          >
            <LogOut />
          </Button>
        </div>
      </aside>
      <main className="main" id="main-content">
        {!isSettings && <LanguageError />}
        {children}
      </main>
    </div>
  );
}
