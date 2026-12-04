import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type CurrentUser } from '../auth/auth-context';
import { api } from '../lib/api';
import { StudentAssessmentsPage, StudentPracticePage } from './learning-pages';

vi.mock('../lib/api', () => ({
  api: vi.fn(),
  apiUrl: '/api',
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
}));

const student: CurrentUser = {
  id: 'student-1', organizationId: 'org-1', email: 'student@example.test', name: 'Student One', role: 'STUDENT',
  organization: { name: 'Academy', code: 'academy', isPlatformOwner: false },
};

function renderPracticePage(embeddedCourseId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ user: student, loading: false, logout: vi.fn() }}>
        <MemoryRouter initialEntries={['/student/practice']}>{embeddedCourseId ? <StudentPracticePage embeddedCourseId={embeddedCourseId} /> : <StudentPracticePage />}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.removeItem('jll-practice-active:student-1:all');
  window.sessionStorage.removeItem('jll-practice-active:student-1:course-1');
});

describe('StudentPracticePage', () => {
  it('starts an enrolled-course practice and only reveals the answer after submission', async () => {
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === '/student/courses/enrolled') return { enrollments: [{ course: { id: 'course-1', code: 'PY101', title: 'Python' } }] };
      if (path === '/student/courses/course-1') return { course: { topics: [{ id: 'topic-1', title: 'Basics' }] } };
      if (path === '/learning/student/practice/history') return { sessions: [] };
      if (path === '/learning/student/practice-sets') return { practiceSets: [] };
      if (path === '/learning/student/practice/start') {
        expect(init?.method).toBe('POST');
        return {
          session: { id: 'session-1', totalQuestions: 1, answeredCount: 0, score: 0, status: 'IN_PROGRESS', expiresAt: null },
          remainingSeconds: null,
          summary: {
            score: 0, maxScore: 1, accuracyPercent: 0, weakTopics: [], totalQuestions: 1,
            correctCount: 0, incorrectCount: 0, unansweredCount: 1, percentage: 0,
            performanceLevel: 'Needs practice', timeTakenSeconds: 0,
          },
          question: { id: 'question-1', type: 'MCQ_SINGLE', prompt: 'Choose A', options: ['A', 'B'], marks: 1, topic: 'Basics', difficulty: 'BEGINNER' },
        };
      }
      if (path === '/learning/student/practice-sessions/session-1/answers') {
        return {
          isCorrect: true, correctAnswer: 'A', explanation: 'A is correct.',
          next: {
            session: { id: 'session-1', totalQuestions: 1, answeredCount: 1, score: 1, status: 'COMPLETED', expiresAt: null },
            remainingSeconds: null, question: null,
            summary: {
              score: 1, maxScore: 1, accuracyPercent: 100, weakTopics: [], totalQuestions: 1,
              correctCount: 1, incorrectCount: 0, unansweredCount: 0, percentage: 100,
              performanceLevel: 'Excellent', timeTakenSeconds: 12,
              review: [{
                question: { id: 'question-1', type: 'MCQ_SINGLE', prompt: 'Choose A', options: ['A', 'B'], marks: 1, topic: 'Basics', difficulty: 'BEGINNER' },
                submittedAnswer: 'A', correctAnswer: 'A', explanation: 'A is correct.', isCorrect: true, score: 1,
              }],
            },
          },
        };
      }
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderPracticePage();
    expect(await screen.findByRole('heading', { name: 'Practice Q/A' })).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Enrolled course'), { target: { value: 'course-1' } });
    await screen.findByRole('option', { name: 'Basics' });
    fireEvent.click(screen.getByRole('button', { name: 'Start random practice' }));
    expect(await screen.findByText('Choose A')).toBeInTheDocument();
    expect(screen.queryByText('A is correct.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('A'));
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }));
    await waitFor(() => expect(screen.getByText(/Correct\. Answer: "A"/)).toBeInTheDocument());
    expect(screen.getAllByText(/A is correct\./)).toHaveLength(2);
    expect(screen.getByText('Practice results')).toBeInTheDocument();
    expect(screen.getByText((_, element) => element?.tagName === 'P' && element.textContent?.includes('Correct answer: A') === true)).toBeInTheDocument();
    expect(window.sessionStorage.getItem('jll-practice-active:student-1:all')).toBeNull();
  }, 10000);

  it('loads practice sets and history only for the course tab and locks its course selector', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/student/courses/enrolled') return { enrollments: [{ course: { id: 'course-1', code: 'PY101', title: 'Python' } }] };
      if (path === '/student/courses/course-1') return { course: { topics: [] } };
      if (path === '/learning/student/practice/history?courseId=course-1') return { sessions: [] };
      if (path === '/learning/student/practice-sets?courseId=course-1') return { practiceSets: [] };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderPracticePage('course-1');
    expect(await screen.findByText('No published sets are available for this course yet.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Enrolled course')).not.toBeInTheDocument();
    expect(vi.mocked(api)).toHaveBeenCalledWith('/learning/student/practice/history?courseId=course-1');
    expect(vi.mocked(api)).toHaveBeenCalledWith('/learning/student/practice-sets?courseId=course-1');
  });

  it('shows a warning from the server-provided timer when resuming timed practice', async () => {
    window.sessionStorage.setItem('jll-practice-active:student-1:course-1', 'session-timed');
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/student/courses/enrolled') return { enrollments: [{ course: { id: 'course-1', code: 'PY101', title: 'Python' } }] };
      if (path === '/student/courses/course-1') return { course: { topics: [] } };
      if (path === '/learning/student/practice/history?courseId=course-1') return { sessions: [] };
      if (path === '/learning/student/practice-sets?courseId=course-1') return { practiceSets: [] };
      if (path === '/learning/student/practice-sessions/session-timed') return {
        session: { id: 'session-timed', totalQuestions: 2, answeredCount: 0, score: 0, status: 'IN_PROGRESS', expiresAt: new Date(Date.now() + 120_000).toISOString() },
        remainingSeconds: 120,
        question: { id: 'question-timed', type: 'SHORT_ANSWER', prompt: 'Answer quickly', options: null, marks: 1, topic: 'Basics', difficulty: 'BEGINNER' },
        summary: {
          score: 0, maxScore: 2, accuracyPercent: 0, weakTopics: [], totalQuestions: 2,
          correctCount: 0, incorrectCount: 0, unansweredCount: 2, percentage: 0,
          performanceLevel: 'Needs practice', timeTakenSeconds: 0,
        },
      };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderPracticePage('course-1');
    expect(await screen.findByText(/Only 2 minute\(s\) remain/)).toBeInTheDocument();
    expect(screen.getByText('Answer quickly')).toBeInTheDocument();
  });

  it('resumes the saved active attempt after the page is mounted again', async () => {
    window.sessionStorage.setItem('jll-practice-active:student-1:course-1', 'session-resume');
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/student/courses/enrolled') return { enrollments: [{ course: { id: 'course-1', code: 'PY101', title: 'Python' } }] };
      if (path === '/student/courses/course-1') return { course: { topics: [] } };
      if (path === '/learning/student/practice/history?courseId=course-1') return { sessions: [] };
      if (path === '/learning/student/practice-sets?courseId=course-1') return { practiceSets: [] };
      if (path === '/learning/student/practice-sessions/session-resume') return {
        session: { id: 'session-resume', totalQuestions: 2, answeredCount: 1, score: 1, status: 'IN_PROGRESS', expiresAt: null },
        remainingSeconds: null, question: { id: 'question-next', type: 'SCENARIO', prompt: 'Apply the concept', options: null, marks: 1, topic: 'Basics', difficulty: 'INTERMEDIATE' },
        summary: {
          score: 1, maxScore: 2, accuracyPercent: 50, weakTopics: [], totalQuestions: 2,
          correctCount: 1, incorrectCount: 0, unansweredCount: 1, percentage: 50,
          performanceLevel: 'Needs practice', timeTakenSeconds: 5,
        },
      };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderPracticePage('course-1');
    expect(await screen.findByText('Apply the concept')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem('jll-practice-active:student-1:course-1')).toBe('session-resume');
    expect(vi.mocked(api)).toHaveBeenCalledWith('/learning/student/practice-sessions/session-resume');
  });
});

describe('StudentAssessmentsPage', () => {
  it('shows an expired assessment as missed in Completed with answer review available', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path !== '/student/courses/course-1/assessments?type=mock') throw new Error(`Unexpected API request: ${path}`);
      return {
        assessments: [{
          id: 'assessment-1',
          title: 'Published assessment past its close date',
          status: 'PUBLISHED',
          kind: 'MOCK_TEST',
          availability: 'CLOSED',
          attempts: [],
          maxAttempts: 1,
          totalMarks: 10,
          durationMinutes: 30,
          sequenceOrder: 1,
          progressionLocked: false,
          locked: false,
          course: { id: 'course-1', code: 'COURSE-1', title: 'Course One' },
        }],
      };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={{ user: student, loading: false, logout: vi.fn() }}>
          <MemoryRouter><StudentAssessmentsPage embeddedCourseId="course-1" /></MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Completed' }));
    expect(await screen.findByRole('heading', { name: 'Published assessment past its close date' })).toBeInTheDocument();
    expect(screen.getByText('Missed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View Answers' })).toBeEnabled();
  });

  it('shows a live scheduled lock and keeps start disabled until the IST opening time', async () => {
    const opensAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const closesAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    vi.mocked(api).mockImplementation(async (path) => {
      if (path !== '/student/courses/course-1/assessments?type=mock') throw new Error(`Unexpected API request: ${path}`);
      return {
        assessments: [{
          id: 'assessment-scheduled',
          title: 'Scheduled Mock Test',
          status: 'PUBLISHED',
          kind: 'MOCK_TEST',
          opensAt,
          closesAt,
          availability: 'UPCOMING',
          attempts: [],
          maxAttempts: 1,
          totalMarks: 10,
          durationMinutes: 30,
          sequenceOrder: 1,
          progressionLocked: false,
          locked: false,
          course: { id: 'course-1', code: 'COURSE-1', title: 'Course One' },
        }],
      };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={{ user: student, loading: false, logout: vi.fn() }}>
          <MemoryRouter><StudentAssessmentsPage embeddedCourseId="course-1" /></MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Upcoming' }));
    expect(await screen.findByRole('heading', { name: 'Scheduled Mock Test' })).toBeInTheDocument();
    expect(screen.getByText(/Locked · Opens on/)).toBeInTheDocument();
    expect(screen.getByText(/Opens in \d{2}:\d{2}:\d{2}/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Test' })).toBeDisabled();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('automatically enables a scheduled assessment at its opening time without refetching', async () => {
    const opensAt = new Date(Date.now() + 1_500).toISOString();
    const closesAt = new Date(Date.now() + 90_000).toISOString();
    vi.mocked(api).mockImplementation(async (path) => {
      if (path !== '/student/courses/course-1/assessments?type=mock') throw new Error(`Unexpected API request: ${path}`);
      return {
        assessments: [{
          id: 'assessment-auto-open',
          title: 'Automatic opening Mock Test',
          status: 'PUBLISHED',
          kind: 'MOCK_TEST',
          opensAt,
          closesAt,
          availability: 'UPCOMING',
          attempts: [],
          maxAttempts: 1,
          totalMarks: 10,
          durationMinutes: 30,
          sequenceOrder: 1,
          progressionLocked: false,
          locked: false,
          course: { id: 'course-1', code: 'COURSE-1', title: 'Course One' },
        }],
      };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={{ user: student, loading: false, logout: vi.fn() }}>
          <MemoryRouter><StudentAssessmentsPage embeddedCourseId="course-1" /></MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Automatic opening Mock Test' }, { timeout: 5_000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Automatic opening Mock Test' })).not.toBeInTheDocument(), { timeout: 5_000 });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('heading', { name: 'Automatic opening Mock Test' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Test' })).toBeEnabled();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('loads Final Review tests separately and shows the Open state', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/student/courses/course-1/assessments?type=mock') {
        return { serverNow: new Date().toISOString(), assessments: [] };
      }
      if (path === '/student/courses/course-1/assessments?type=final') {
        return {
          serverNow: new Date().toISOString(),
          assessments: [{
            id: 'final-review-1',
            title: 'Final Review Test',
            status: 'PUBLISHED',
            kind: 'FINAL_REVIEW',
            availability: 'OPEN',
            attempts: [],
            maxAttempts: 1,
            totalMarks: 20,
            durationMinutes: 45,
            sequenceOrder: 0,
            progressionLocked: false,
            locked: false,
            course: { id: 'course-1', code: 'COURSE-1', title: 'Course One' },
          }],
        };
      }
      throw new Error(`Unexpected API request: ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={{ user: student, loading: false, logout: vi.fn() }}>
          <MemoryRouter><StudentAssessmentsPage embeddedCourseId="course-1" /></MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Final Review Assessment' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/student/courses/course-1/assessments?type=final'));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('heading', { name: 'Final Review Test' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Test' })).toBeEnabled();
  });
});
