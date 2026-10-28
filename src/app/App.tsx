import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { AppShell } from '@/components/app-shell';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { LoginPage, RequireOwner } from '@/features/auth/login';
import { WorkspaceProvider } from '@/data/workspace-context';
import { ErrorMessage, Loading } from '@/components/feedback';
import { OfflineNotice } from '@/components/offline-notice';
const ProjectsPage = lazy(() => import('@/features/projects/projects-page'));
const BoardPage = lazy(() => import('@/features/board/board-page'));
const DashboardPage = lazy(() => import('@/features/dashboard/dashboard-page'));
const ReviewsPage = lazy(() => import('@/features/reviews/reviews-page'));
function WorkspaceLayout() {
  const { user, logout, error, emulator } = useAuth();
  return (
    <AppShell email={user?.email} onSignOut={() => void logout()} emulator={emulator}>
      <OfflineNotice />
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <WorkspaceProvider>
        <Suspense fallback={<Loading label="Opening your workspace…" />}>
          <Outlet />
        </Suspense>
      </WorkspaceProvider>
    </AppShell>
  );
}
export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireOwner />}>
          <Route element={<WorkspaceLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/board" element={<BoardPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/reviews/daily" element={<ReviewsPage key="daily" type="daily" />} />
            <Route path="/reviews/weekly" element={<ReviewsPage key="weekly" type="weekly" />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AuthProvider>
  );
}
