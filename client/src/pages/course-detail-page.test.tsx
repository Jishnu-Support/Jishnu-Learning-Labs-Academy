import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourseDetailPage } from './course-detail-page';

vi.mock('../auth/auth-context', () => ({ useAuth: () => ({ user: { role: 'TUTOR' } }) }));
vi.mock('../components/portal-sidebar', () => ({ PortalSidebar: () => null }));
vi.mock('./notes-page', () => ({ NotesPage: () => null }));
vi.mock('./media-page', () => ({ MediaPage: () => null }));
vi.mock('./learning-pages', () => ({
  PracticeQuestionBankPage: () => null,
  TeacherAssessmentsPage: () => null,
}));
vi.mock('./student-portal-pages', () => ({ ExpertSessionsPage: () => null }));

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

describe('CourseDetailPage', () => {
  it('renders the Tutor course tabs including assessments, evaluation and certificates', async () => {
    const course = {
      id: 'course-1',
      code: 'COURSE-1',
      title: 'Sample course',
      description: 'A sample course.',
      category: 'Sample',
      plannedHours: 8,
      startDate: '2026-01-01T00:00:00.000Z',
      endDate: '2026-12-31T00:00:00.000Z',
      status: 'PUBLISHED',
      minimumAttendancePercent: 75,
      requiresAssessmentPass: false,
      instructors: [],
      topics: [],
      notes: [],
      _count: { enrollments: 0, notes: 0 },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      const data = path.endsWith('/courses/course-1')
        ? { course }
        : path.includes('/portal/manage/sessions')
          ? { sessions: [] }
          : { rows: [] };
      return { ok: true, status: 200, json: async () => ({ data }) } as Response;
    }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tutor/courses/course-1']}>
          <RouterHistory />
          <Routes>
            <Route path="/tutor/courses/:courseId" element={<CourseDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(12));
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual([
      'Overview',
      'Curriculum',
      'Syllabus',
      'Publish Study Material',
      'YouTube Links',
      'Video',
      'Audio',
      'Expert Session',
      'Practice Q/A',
      'Assessment',
      'Evaluation report',
      'My certificates',
    ]);
    expect(tabs).toEqual(expect.arrayContaining([
      'Assessment', 'Practice Q/A', 'Evaluation report', 'My certificates', 'Audio', 'Video', 'Expert Session',
    ]));
    fireEvent.click(screen.getByRole('tab', { name: 'Assessment' }));
    await waitFor(() => expect(screen.getByTestId('route-search').textContent).toBe('?tab=assessment'));
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true'));
  });

  it('lets the assigned Tutor save and publish the course syllabus', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const data = path.endsWith('/courses/course-1/syllabus')
        ? init?.method === 'PUT'
          ? { syllabus: { ...JSON.parse(String(init.body)), updatedAt: '2026-01-01T00:00:00.000Z' } }
          : { syllabus: { content: 'Week 1: Introduction', status: 'DRAFT', updatedAt: '2026-01-01T00:00:00.000Z' } }
        : path.endsWith('/courses/course-1')
          ? {
            course: {
              id: 'course-1', code: 'COURSE-1', title: 'Sample course', description: null, category: 'Sample',
              plannedHours: 8, startDate: '2026-01-01T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z',
              status: 'PUBLISHED', minimumAttendancePercent: 75, requiresAssessmentPass: false, instructors: [],
              topics: [], notes: [], _count: { enrollments: 0, notes: 0 },
            },
          }
          : path.includes('/enrollments')
            ? { enrollments: [] }
            : { sessions: [] };
      return { ok: true, status: 200, json: async () => ({ data }) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tutor/courses/course-1?tab=syllabus']}>
          <Routes>
            <Route path="/tutor/courses/:courseId" element={<CourseDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByRole('textbox', { name: 'Syllabus content' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save as Draft' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/courses/course-1/syllabus'),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ content: 'Week 1: Introduction', status: 'DRAFT' }) }),
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/courses/course-1/syllabus'),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ content: 'Week 1: Introduction', status: 'PUBLISHED' }) }),
    ));
  });

  it('uploads a syllabus PDF and shows the protected preview to the Tutor', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith('/courses/course-1/syllabus/document') && init?.method === 'POST') {
        return { ok: true, status: 200, json: async () => ({ data: { syllabus: { content: '', status: 'DRAFT', documentOriginalName: 'course.pdf' } } }) } as Response;
      }
      const data = path.endsWith('/courses/course-1/syllabus')
        ? { syllabus: { content: '', status: 'DRAFT', documentOriginalName: 'course.pdf', updatedAt: '2026-01-01T00:00:00.000Z' } }
        : path.endsWith('/courses/course-1')
          ? {
            course: {
              id: 'course-1', code: 'COURSE-1', title: 'Sample course', description: null, category: 'Sample',
              plannedHours: 8, startDate: '2026-01-01', endDate: '2026-12-31', status: 'PUBLISHED',
              minimumAttendancePercent: 75, requiresAssessmentPass: false, instructors: [], topics: [], notes: [],
              _count: { enrollments: 0, notes: 0 },
            },
          }
          : path.includes('/enrollments') ? { enrollments: [] } : { sessions: [] };
      return { ok: true, status: 200, json: async () => ({ data }) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/tutor/courses/course-1?tab=syllabus']}>
          <Routes><Route path="/tutor/courses/:courseId" element={<CourseDetailPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const picker = await screen.findByLabelText('Upload syllabus PDF (maximum 20 MB)');
    fireEvent.change(picker, { target: { files: [new File(['%PDF-1.4'], 'course.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload PDF' }));
    expect(await screen.findByText(/Syllabus PDF uploaded and saved as draft/)).toBeInTheDocument();
    expect(screen.getByTitle('Uploaded course syllabus')).toHaveAttribute('src', expect.stringContaining('/courses/course-1/syllabus/document'));
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/courses/course-1/syllabus/document'),
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
    );
  });
});
