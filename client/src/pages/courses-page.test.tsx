import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoursesPage } from './courses-page';

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({ user: { id: 'tutor-1', role: 'TUTOR' } }),
}));
vi.mock('../components/portal-sidebar', () => ({ PortalSidebar: () => null }));

function CourseRoute() {
  const { courseId } = useParams();
  return <h1>Course detail {courseId}</h1>;
}

function RouterHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="route-search">{location.search}</output>
    <button type="button" onClick={() => navigate(-1)}>Browser back</button>
  </>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Tutor Courses page', () => {
  it('shows View course for each assigned row and navigates to that course', async () => {
    const courses = ['course-1', 'course-2', 'course-3'].map((id, index) => ({
      id,
      organization: { id: 'org-1', currency: 'USD' },
      code: `COURSE-${index + 1}`,
      title: `Course ${index + 1}`,
      description: 'Description',
      thumbnailUrl: null,
      category: 'Programming',
      learnerCategory: 'PROFESSIONAL',
      eligibleLearnerCategories: ['PROFESSIONAL'],
      plannedHours: 8,
      registrationMonthlyFee: null,
      startDate: '2026-01-01T00:00:00.000Z',
      endDate: '2026-12-31T00:00:00.000Z',
      status: 'PUBLISHED',
      minimumAttendancePercent: 75,
      requiresAssessmentPass: false,
      instructors: [{ instructor: { id: index < 2 ? 'tutor-1' : 'other-tutor', name: 'G Venkatesan' } }],
      topics: [],
      _count: { enrollments: 0, notes: 0 },
      createdById: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { courses } }),
    }) as Response));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tutor/courses']}>
          <RouterHistory />
          <Routes>
            <Route path="/tutor/courses" element={<CoursesPage />} />
            <Route path="/tutor/courses/:courseId" element={<CourseRoute />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const viewLinks = await screen.findAllByRole('link', { name: 'View course' });
    expect(viewLinks).toHaveLength(2);
    expect(screen.getByText('Course 3')).toBeTruthy();
    fireEvent.click(viewLinks[0]!);
    expect(await screen.findByRole('heading', { name: 'Course detail course-1' })).toBeTruthy();
    expect(screen.getByTestId('route-search').textContent).toContain('returnTo');
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findAllByRole('link', { name: 'View course' })).toHaveLength(2);
  }, 10_000);
});
