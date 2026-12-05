import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExpertSessionsPage } from './student-portal-pages';

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({ user: { id: 'student-1', role: 'STUDENT', name: 'Student One' } }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ExpertSessionsPage for students', () => {
  it('renders the tutor-created upcoming session returned for the enrolled course', async () => {
    const course = { id: 'course-1', code: 'COURSE-1', title: 'Algebra' };
    const requestUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestUrls.push(url);
      const data = url.includes('/student/courses/enrolled')
        ? { enrollments: [{ course }] }
        : url.includes('/portal/student/sessions')
          ? {
            sessions: [{
              id: 'session-1',
              title: 'Tutor Algebra Session',
              description: 'Upcoming session',
              startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
              durationMinutes: 45,
              status: 'SCHEDULED',
              meetingPlatform: 'GOOGLE_MEET',
              meetingLink: 'https://meet.google.com/abc-defg-hij',
              joinAvailable: true,
              locked: false,
              freePreview: false,
              course,
              host: { id: 'tutor-1', name: 'G Venkatesan' },
              attendances: [],
            }],
          }
          : {};
      return { ok: true, status: 200, json: async () => ({ data }) } as Response;
    }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student/courses/course-1/sessions']}>
          <ExpertSessionsPage embeddedCourseId={course.id} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Tutor Algebra Session' })).toBeTruthy();
    expect(screen.getByText(/G Venkatesan/)).toBeTruthy();
    await waitFor(() => expect(requestUrls.some((url) => url.includes('tab=UPCOMING') && url.includes('courseId=course-1'))).toBe(true));
    const joinLink = screen.getByRole('link', { name: 'Join session' });
    expect(joinLink.getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(joinLink.getAttribute('target')).toBe('_blank');
    expect(joinLink.getAttribute('rel')).toContain('noopener');
  });
});
