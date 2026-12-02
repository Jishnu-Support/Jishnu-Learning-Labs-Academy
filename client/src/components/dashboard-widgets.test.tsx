import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import { StreakCard, StudentAchievementsCard, StudentProgressCard } from './dashboard-widgets';

vi.mock('../lib/api', () => ({ api: vi.fn() }));

const apiMock = vi.mocked(api);

function renderWidgets() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudentProgressCard />
        <StreakCard />
        <StudentAchievementsCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Dashboard widgets', () => {
  beforeEach(() => {
    apiMock.mockReset();
    window.localStorage.clear();
    apiMock.mockImplementation(async (path) => {
      if (path.startsWith('/student/progress')) {
        return {
          lesson: { completed: 2, total: 4, percentage: 50 },
          check: { completed: 1, total: 3, percentage: 33 },
          lab: { completed: 0, total: 4, percentage: 0 },
          course: { completed: 0, total: 1, percentage: 0 },
          path: { completed: 0, total: 1, percentage: 0 },
        };
      }
      if (path === '/streak/me') return { streak: { current: 2, longest: 4, increasedToday: false, week: [] } };
      return { certificateCount: 1, completedCourses: 1, passedAssessments: 2, certificates: [{ id: 'certificate-1', course: { title: 'HTML Foundations' }, issuedAt: '2026-06-01T00:00:00Z', isSample: false }] };
    });
  });

  it('loads progress, streak, achievements, and refetches progress when the range changes', async () => {
    renderWidgets();
    expect(await screen.findByTitle('2 of 4 lessons · 50%')).toBeInTheDocument();
    expect(await screen.findByText('Longest streak:')).toBeInTheDocument();
    expect(await screen.findByText('HTML Foundations')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Time period'), { target: { value: 'week' } });
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/student/progress?range=week'));
  });

  it('does not present a non-issued sample as an earned dashboard achievement', async () => {
    apiMock.mockImplementation(async (path) => {
      if (path.startsWith('/student/progress')) {
        return {
          lesson: { completed: 0, total: 0, percentage: 0 },
          check: { completed: 0, total: 0, percentage: 0 },
          lab: { completed: 0, total: 0, percentage: 0 },
          course: { completed: 0, total: 0, percentage: 0 },
          path: { completed: 0, total: 0, percentage: 0 },
        };
      }
      if (path === '/streak/me') return { streak: { current: 0, longest: 0, increasedToday: false, week: [] } };
      return { certificateCount: 0, completedCourses: 1, passedAssessments: 0, certificates: [{ id: 'sample-1', course: { title: 'Sample course' }, issuedAt: '2026-06-01T00:00:00Z', isSample: true }] };
    });

    renderWidgets();

    expect(await screen.findByText('Complete a course to earn your first certificate.')).toBeInTheDocument();
    expect(screen.queryByText('Sample course')).not.toBeInTheDocument();
  });
});
