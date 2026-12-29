import { useT } from '@/i18n/language';
import type { PlainMessage } from '@/i18n/translate';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { lazy, useEffect, useState, type ComponentType } from 'react';
import { AuthProvider } from '@/features/auth/auth-context';
import { LoginPage, RequireAccount } from '@/features/auth/login';
import { WorkspaceLayout } from '@/features/workspaces/layout';

// Fetch only the requested route's code while the session, membership and
// parent catalog are checked. No workspace data or permissions are cached here.
const preloaders = new Map<string, () => void>();
function routePage<Props extends object>(
  path: string,
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  let ready: ComponentType<Props> | undefined;
  function fetchPage() {
    return load().then((module) => {
      ready = module.default;
      return module;
    });
  }
  const Pending = lazy(fetchPage);
  function RoutePage(props: Props) {
    // Keep the same component for the entire mount even if the import finishes
    // during navigation. Changing it could discard an in-progress edit.
    const [Page] = useState(() => ready ?? Pending);
    return <Page {...props} />;
  }
  preloaders.set(path, () => {
    // On failure let the normal route load retry and surface the error.
    if (!ready) void fetchPage().catch(() => {});
  });
  return RoutePage;
}

const ProjectsPage = routePage('projects', () => import('@/features/projects/projects-page'));
const BoardPage = routePage('board', () => import('@/features/board/board-page'));
const DashboardPage = routePage('dashboard', () => import('@/features/dashboard/dashboard-page'));
const ReviewsPage = routePage('reviews', () => import('@/features/reviews/reviews-page'));
const MembersPage = routePage('members', () => import('@/features/workspaces/members-page'));
const AccountsPage = routePage('accounts', () => import('@/features/workspaces/accounts-page'));
const SettingsPage = routePage('settings', () => import('@/features/workspaces/settings-page'));
const JournalsPage = routePage('journals', () => import('@/features/workspaces/journals-page'));
const GanttPage = routePage('gantt', () => import('@/features/planning/gantt-page'));
const BaselinesPage = routePage('baselines', () => import('@/features/planning/baselines-page'));

function workspacePages() {
  return (
    <>
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route path="dashboard" element={<DashboardPage />} />
      <Route path="board" element={<BoardPage />} />
      <Route path="projects" element={<ProjectsPage />} />
      <Route path="gantt/:epicId?" element={<GanttPage />} />
      <Route path="baselines/:epicId?" element={<BaselinesPage />} />
      <Route path="reviews/daily" element={<ReviewsPage key="daily" type="daily" />} />
      <Route path="reviews/weekly" element={<ReviewsPage key="weekly" type="weekly" />} />
    </>
  );
}
const pageTitles: Record<string, PlainMessage> = {
  login: 'Sign in',
  dashboard: 'Overview',
  projects: 'Projects',
  board: 'Board',
  gantt: 'Gantt',
  baselines: 'Baselines',
  accounts: 'Accounts',
  settings: 'Settings',
  journals: 'Team history',
  members: 'Members',
};

function RouteTitle({ page, weekly }: { page: string; weekly: boolean }) {
  const t = useT();
  const title =
    page === 'reviews'
      ? t(weekly ? 'Weekly review' : 'Daily review')
      : Object.hasOwn(pageTitles, page)
        ? t(pageTitles[page])
        : '';
  useEffect(() => {
    document.title = title ? title + ' · Iterday' : 'iterday.';
  }, [title]);
  return null;
}

export function App() {
  const { pathname, search, hash } = useLocation();
  const parts = pathname.toLowerCase().split('/');
  const pageIndex = parts[1] === 't' ? 3 : 1;
  const page = parts[pageIndex] || 'dashboard';
  useEffect(() => {
    preloaders.get(page)?.();
  }, [page]);
  return (
    <AuthProvider>
      <RouteTitle page={page} weekly={parts[pageIndex + 1] === 'weekly'} />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/my-space"
          element={<Navigate replace to={{ pathname: '/settings', search, hash }} />}
        />
        <Route element={<RequireAccount />}>
          <Route path="/" element={<WorkspaceLayout />}>
            {workspacePages()}
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="journals" element={<JournalsPage />} />
          </Route>
          <Route path="/t/:teamId" element={<WorkspaceLayout />}>
            {workspacePages()}
            <Route path="members" element={<MembersPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AuthProvider>
  );
}
