import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Timestamp } from 'firebase/firestore';
import { expect, it, vi } from 'vitest';
import DashboardPage from '@/features/dashboard/dashboard-page';
import { useWorkspace } from '@/data/workspace-context';
import type { Repository } from '@/data/repository';
import type { Workspace } from '@/domain/types';

vi.mock('@/data/workspace-context', () => ({ useWorkspace: vi.fn() }));
vi.mock('@/lib/use-today', () => ({ useToday: () => '2026-10-28' }));

vi.mock('@/data/use-task-queries', () => ({
  useDuePages: () => ({
    items: useWorkspace().data.tasks,
    ready: true,
    hasMore: false,
    loading: false,
    error: null,
  }),
  useTaskPages: () => ({
    items: useWorkspace().data.tasks,
    ready: true,
    hasMore: false,
    loading: false,
    error: null,
  }),
}));
vi.mock('@/data/dashboard-queries', () => ({
  useDashboardCounts: () => ({
    current: { doing: 3, todo: 0, done: 0, total: 3, ratio: 0 },
    weekly: { done: 0 },
    chart: [],
    chartReady: true,
    chartError: null,
    ready: true,
    loading: false,
    updatedAt: new Date(),
    error: null,
    refresh: vi.fn(),
  }),
}));
vi.mock('@/features/dashboard/project-progress', () => ({ ProjectProgress: () => null }));

it('keeps the dashboard usable with invalid stored due dates and lists each due Task once', () => {
  const clocks = { createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1) };
  const data: Workspace = {
    epics: [{ ...clocks, id: 'e', title: 'Epic', status: 'active', sortOrder: 1024 }],
    stories: [{ ...clocks, id: 's', epicId: 'e', title: 'Story', status: 'active' }],
    tasks: ['2026-10-32', '2026-02-30', '2026-10-29'].map((dueDate, index) => ({
      ...clocks,
      id: `t${index}`,
      storyId: 's',
      title: `Task ${index}`,
      status: 'doing',
      priority: 'medium',
      sortOrder: index * 1024,
      dueDate,
    })),
  };
  vi.mocked(useWorkspace).mockReturnValue({ data, repo: {} as Repository });
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  expect(screen.getAllByText('Invalid date')).toHaveLength(2);
  const upcoming = screen.getByRole('heading', { name: 'Coming up' }).closest('section')!;
  expect(within(upcoming).queryByText('Task 0')).not.toBeInTheDocument();
  expect(within(upcoming).queryByText('Task 1')).not.toBeInTheDocument();
  // A Task in focus shows its due date there and is not listed a second time.
  expect(within(upcoming).queryByText('Task 2')).not.toBeInTheDocument();
  expect(within(upcoming).getByText('Nothing else is due soon.')).toBeInTheDocument();
  const focus = screen.getByRole('heading', { name: 'In focus' }).closest('section')!;
  expect(within(focus).getByText('Task 2')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Activity history' })).not.toBeInTheDocument();
  expect(screen.queryByText('Overdue')).not.toBeInTheDocument();
});
