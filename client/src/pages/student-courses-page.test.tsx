import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentCourseCatalogPage } from './student-courses-page';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: apiMock,
}));
vi.mock('../auth/auth-context', () => ({ useAuth: () => ({ user: { role: 'STUDENT', name: 'Sample Student' } }) }));
vi.mock('../components/portal-sidebar', () => ({ PortalSidebar: () => null }));

afterEach(() => {
  apiMock.mockReset();
});

describe('StudentCourseCatalogPage', () => {
  it('uses the enrolled student catalog and immediately reflects a successful enrollment', async () => {
    let enrolled = false;
    apiMock.mockImplementation((path: string) => {
      if (path.startsWith('/student/courses/browse')) {
        return Promise.resolve({
          courses: [{
            id: 'course-full-stack',
            code: 'FSD-101',
            title: 'Full Stack Development',
            description: 'Build modern web applications.',
            thumbnailUrl: null,
            category: 'Web Development',
            eligibleLearnerCategories: ['COLLEGE', 'PROFESSIONAL'],
            plannedHours: 60,
            registrationMonthlyFee: 850,
            organization: { currency: 'INR' },
            instructors: [{ instructor: { name: 'Asha Tutor' } }],
            _count: { topics: 8 },
            enrollments: enrolled ? [{ id: 'enrollment-1', status: 'ACTIVE' }] : [],
          }],
        });
      }
      if (path.endsWith('/enroll')) {
        enrolled = true;
        return Promise.resolve({ enrollment: { status: 'ACTIVE' } });
      }
      return Promise.resolve({ enrollments: [] });
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student/enroll-courses']}>
          <Routes>
            <Route path="/student/enroll-courses" element={<StudentCourseCatalogPage />} />
            <Route path="/student/courses" element={<p>My courses</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Enroll New Courses' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Full Stack Development' })).toBeInTheDocument();
    expect(screen.getByText('College Student · Professional')).toBeInTheDocument();
    expect(screen.getByText(/First-month registration fee/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enroll Now' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enroll Now' }));

    expect(await screen.findByRole('status')).toHaveTextContent('You have successfully enrolled in this course!');
    await waitFor(() => expect(screen.getByText('Already Enrolled')).toBeInTheDocument());
    expect(apiMock).toHaveBeenCalledWith(
      '/student/courses/course-full-stack/enroll',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.getAllByRole('link', { name: 'View My Courses' }).every((link) => link.getAttribute('href') === '/student/courses')).toBe(true);
  });
});
