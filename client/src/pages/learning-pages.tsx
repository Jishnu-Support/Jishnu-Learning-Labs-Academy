import { isPlatformRole } from '../types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { PracticeAnswerInput } from '../components/practice-answer-input';
import { DurationFields } from '../components/duration-fields';
import { AssessmentQuestionDocumentField, type AssessmentQuestionDocument } from '../components/assessment-question-document';
import { ProtectedDocumentViewer } from '../components/protected-document-viewer';
import { Toast } from '../components/feedback';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type QuestionType = 'MCQ_SINGLE' | 'MCQ_MULTIPLE' | 'TRUE_FALSE' | 'MATCH' | 'FILL_BLANK' | 'FILL_IN_BLANK' | 'SHORT_ANSWER' | 'ONE_WORD' | 'TWO_WORD' | 'DESCRIPTIVE' | 'SCENARIO' | 'PRACTICAL_APPLICATION';
type Course = { id: string; code: string; title: string };
type Question = {
  id: string; courseId: string; topicId: string | null; type: QuestionType; prompt: string; topic: string; difficulty: string; marks: number;
  options: unknown; correctAnswer: unknown; explanation?: string | null; published?: boolean;
  course: Course;
};
type Assessment = {
  id: string; title: string; instructions: string; totalMarks: number; passMark: number; durationMinutes: number;
  status: string; opensAt: string | null; closesAt: string | null; publishedAt?: string | null; maxAttempts: number;
  _count?: { questions: number; attempts: number };
  kind?: 'MOCK_TEST' | 'FINAL_REVIEW';
  sequenceOrder?: number;
  sequentialUnlock?: boolean;
  unlockMode?: 'SUBMIT' | 'PASS';
  passingPercentage?: number;
  manuallyLocked?: boolean;
  finalUnlockMode?: 'ALL_MOCKS_COMPLETED' | 'ALL_MOCKS_PASSED' | 'MANUAL_APPROVAL';
  progressionLocked?: boolean;
  resultReleaseMode: 'IMMEDIATE' | 'MANUAL'; answerReviewAllowed: boolean; course: Course;
  shuffleQuestions: boolean; shuffleOptions: boolean; weight: number | null;
  locked?: boolean;
  attempts?: Array<{ id: string; status: string; startedAt?: string; score: number | null; percentage?: number | null; submittedAt: string | null; passed?: boolean | null }>;
  availability?: 'UPCOMING' | 'OPEN' | 'CLOSED';
  questionDocument?: { id: string; originalName: string; mimeType?: string | null; questionOnlyConfirmed: boolean } | null;
};
type AssessmentDetail = Assessment & { questions: Array<Record<string, unknown> & { id: string }> };
type AssessmentReview = {
  serverNow: string;
  assessment: { id: string; title: string; kind: 'MOCK_TEST' | 'FINAL_REVIEW'; totalMarks: number; opensAt: string | null; closesAt: string | null };
  attempt: { id: string; status: string; score: number; percentage: number; startedAt: string; submittedAt: string | null; passed: boolean | null } | null;
  missed: boolean;
  questions: Array<{
    id: string; type: string; prompt: string; options: unknown; marks: number; topic: string; difficulty: string;
    studentAnswer: unknown; correctAnswer: unknown; explanation: string | null; score: number; isCorrect: boolean | null;
  }>;
};

function istDateTimeInputToUtc(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error('Enter a valid date and time in IST.');
  const [, year, month, day, hour, minute] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)) - 330 * 60_000).toISOString();
}

function utcDateTimeToIstInput(value: string | null) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

function formatAssessmentTime(value: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function availabilityAt(assessment: Assessment, now: number): 'UPCOMING' | 'OPEN' | 'CLOSED' {
  if (!assessment.opensAt && !assessment.closesAt) return assessment.availability ?? 'OPEN';
  if (assessment.closesAt && new Date(assessment.closesAt).getTime() < now) return 'CLOSED';
  if (assessment.opensAt && new Date(assessment.opensAt).getTime() > now) return 'UPCOMING';
  return 'OPEN';
}

function tutorAssessmentStatusAt(assessment: Assessment, now: number): 'DRAFT' | 'SCHEDULED' | 'OPEN' | 'CLOSED' {
  if (assessment.status === 'DRAFT') return 'DRAFT';
  if (assessment.status === 'CLOSED') return 'CLOSED';
  const availability = availabilityAt(assessment, now);
  return availability === 'UPCOMING' ? 'SCHEDULED' : availability;
}

function assessmentCountdown(value: string, now: number) {
  const totalSeconds = Math.max(0, Math.ceil((new Date(value).getTime() - now) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatReviewAnswer(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Not answered';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return formatReviewAnswer(JSON.parse(trimmed));
      } catch {
        return value;
      }
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.length ? value.map((item) => formatReviewAnswer(item)).join(', ') : 'Not answered';
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('left' in obj && 'right' in obj) return `${String(obj.left)} → ${String(obj.right)}`;
    const entries = Object.entries(obj);
    return entries.length ? entries.map(([k, v]) => `${k} → ${formatReviewAnswer(v)}`).join(' · ') : 'Not answered';
  }
  return String(value);
}
type LearningQuestion = {
  id: string; type: QuestionType | 'FILL_IN_BLANK'; prompt: string; options: unknown; answer?: unknown; correctAnswer?: unknown;
  explanation?: string | null; marks: number; topic: string; difficulty: string;
};
type PracticeSession = {
  session: { id: string; totalQuestions: number; answeredCount: number; score: number; status: string; expiresAt: string | null; practiceSet?: { title: string } | null };
  remainingSeconds: number | null;
  question: LearningQuestion | null;
  summary: {
    score: number; maxScore: number; accuracyPercent: number; weakTopics: string[];
    totalQuestions: number; correctCount: number; incorrectCount: number; unansweredCount: number;
    percentage: number; performanceLevel: string; timeTakenSeconds: number;
    review?: Array<{
      question: LearningQuestion; submittedAnswer: unknown; correctAnswer: unknown;
      explanation: string | null; isCorrect: boolean; score: number;
    }>;
  };
};
type PracticeSetSummary = {
  id: string; title: string; courseId: string; topic: string; difficulty: string; published: boolean; questionCount: number;
  timeLimitMinutes: number | null;
  course: Course; locked?: boolean;
};
type PracticeSetDetail = PracticeSetSummary & { questions: Array<Question & { courseTopic: { id: string; title: string } | null }> };
type ImportedQuestionDraft = {
  type: QuestionType; prompt: string; options?: unknown; correctAnswer?: unknown; topic: string;
  difficulty: string; marks: number; explanation?: string | null;
};
type QuestionImport = {
  id: string; courseId: string; originalName: string; questions: ImportedQuestionDraft[];
  publishedQuestionIds: string[] | null; status: string; course: Course; createdAt: string;
};
type EditableImportedQuestion = {
  type: QuestionType; prompt: string; optionsText: string; correctAnswerText: string; topic: string;
  difficulty: string; marks: string; explanation: string;
};
type Attempt = {
  id: string; status: string; remainingSeconds: number; timeTakenSeconds: number | null;
  score: number | null; percentage: number | null; passed: boolean | null;
  history: Array<{ id: string; status: string; startedAt: string; submittedAt: string | null; score: number | null; percentage: number | null; passed: boolean | null }>;
  assessment: { title: string; totalMarks: number; passMark: number; questionDocument?: { id: string; originalName: string } | null };
  questions: LearningQuestion[];
};

const questionTypes: QuestionType[] = ['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE', 'MATCH', 'FILL_BLANK', 'FILL_IN_BLANK', 'SHORT_ANSWER', 'ONE_WORD', 'TWO_WORD', 'DESCRIPTIVE', 'SCENARIO', 'PRACTICAL_APPLICATION'];
const initialQuestion = {
  courseId: '', topicId: '', type: 'MCQ_SINGLE' as QuestionType, prompt: '', options: '["Option A","Option B"]',
  correctAnswer: '"Option A"', topic: 'General', difficulty: 'BEGINNER', marks: '1', explanation: '', published: 'true',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function practiceAnswerLabel(value: unknown) {
  if (value === null || value === undefined || value === '') return 'Not answered';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function dashboardPath(role?: string) {
  return role === 'ORG_ADMIN' ? '/org-admin' : isPlatformRole(role) ? '/super-admin/organizations' : role === 'TUTOR' ? '/tutor' : '/student';
}

function assessmentReturnTo(state: unknown) {
  if (state && typeof state === 'object' && 'returnTo' in state) {
    const value = (state as { returnTo?: unknown }).returnTo;
    if (typeof value === 'string' && value.startsWith('/student/courses/') && !value.startsWith('//')) return value;
  }
  return '/student/courses';
}

function parseJsonOrText(input: string): unknown {
  try { return JSON.parse(input) as unknown; } catch { return input; }
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function hasAnswer(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some((item) => hasAnswer(item));
  if (value && typeof value === 'object') return Object.values(value).some((item) => hasAnswer(item));
  return value !== null && value !== undefined;
}

function practiceAnswerMatches(question: LearningQuestion, answer: unknown) {
  const normalize = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();
  const expected = question.correctAnswer ?? question.answer;
  if (question.type === 'MATCH' && expected && typeof expected === 'object' && !Array.isArray(expected) && answer && typeof answer === 'object' && !Array.isArray(answer)) {
    const expectedPairs = Object.entries(expected);
    return expectedPairs.length > 0 && expectedPairs.every(([key, value]) => normalize((answer as Record<string, unknown>)[key]) === normalize(value));
  }
  if (question.type === 'FILL_BLANK' || question.type === 'FILL_IN_BLANK') {
    const expectedBlanks = Array.isArray(expected) ? expected : [expected];
    const actualBlanks = Array.isArray(answer) ? answer : [answer];
    return expectedBlanks.length > 0 && expectedBlanks.every((expectedBlank, index) => {
      const accepted = Array.isArray(expectedBlank) ? expectedBlank : [expectedBlank];
      return accepted.some((item) => normalize(item) === normalize(actualBlanks[index]));
    });
  }
  if (question.type === 'MCQ_MULTIPLE') {
    const expectedValues = Array.isArray(expected) ? expected.map(normalize).sort() : [];
    const actualValues = Array.isArray(answer) ? answer.map(normalize).sort() : [];
    return expectedValues.length === actualValues.length && expectedValues.every((value, index) => value === actualValues[index]);
  }
  const acceptedValues = Array.isArray(expected) ? expected : [expected];
  return acceptedValues.some((item) => normalize(item) === normalize(answer));
}

function formatError(error: unknown) {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'The request could not be completed.';
}

function useTeacherCourses(courseBase = '/courses') {
  return useQuery({
    queryKey: ['courses', 'learning-teacher', courseBase],
    queryFn: () => api<{ courses: Course[] }>(courseBase),
  });
}

function useStudentCourses() {
  return useQuery({
    queryKey: ['student', 'courses', 'learning'],
    queryFn: async () => {
      const response = await api<{ enrollments: Array<{ course: Course }> }>('/student/courses/enrolled');
      return response.enrollments.map(({ course }) => course);
    },
  });
}

export function PracticeQuestionBankPage({ embeddedCourseId, apiPrefix = '' }: { embeddedCourseId?: string; apiPrefix?: string } = {}) {
  const { user } = useAuth();
  const role = user?.role ?? 'TUTOR';
  const base = `${dashboardPath(role)}/learning/questions`;
  const teacherBase = `${apiPrefix}/learning/teacher`;
  const courseBase = `${apiPrefix}/courses`;
  const courses = useTeacherCourses(courseBase);
  const client = useQueryClient();
  const [form, setForm] = useState(() => ({ ...initialQuestion, courseId: embeddedCourseId ?? '' }));
  const [editingId, setEditingId] = useState('');
  const [showQuestionForm, setShowQuestionForm] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [previewQuestion, setPreviewQuestion] = useState<Question | null>(null);
  const [search, setSearch] = useState('');
  const [filterCourseId, setFilterCourseId] = useState(embeddedCourseId ?? '');
  const [filterTopicId, setFilterTopicId] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterDifficulty, setFilterDifficulty] = useState('');
  const [csv, setCsv] = useState('');
  const [importCourseId, setImportCourseId] = useState(embeddedCourseId ?? '');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [editingImportId, setEditingImportId] = useState('');
  const [editingImportQuestions, setEditingImportQuestions] = useState<EditableImportedQuestion[]>([]);
  const [editingSetDurationId, setEditingSetDurationId] = useState('');
  const [editingSetDuration, setEditingSetDuration] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [practiceSetForm, setPracticeSetForm] = useState({ courseId: embeddedCourseId ?? '', title: '', topic: '', difficulty: 'BEGINNER', questionIds: [] as string[], timeLimitMinutes: '' });
  const [previewSetId, setPreviewSetId] = useState('');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});
  const [previewChecked, setPreviewChecked] = useState(false);
  const questions = useQuery({
    queryKey: ['learning', 'questions', apiPrefix, search, filterCourseId, filterTopicId, filterType, filterDifficulty],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (filterCourseId) params.set('courseId', filterCourseId);
      if (filterTopicId) params.set('topicId', filterTopicId);
      if (filterType) params.set('type', filterType);
      if (filterDifficulty) params.set('difficulty', filterDifficulty);
      return api<{ questions: Question[] }>(`${teacherBase}/questions${params.size ? `?${params}` : ''}`);
    },
  });
  const filterCourseDetail = useQuery({
    queryKey: ['courses', 'learning-filter', apiPrefix, filterCourseId],
    queryFn: () => api<{ course: { topics: Array<{ id: string; title: string }> } }>(`${courseBase}/${filterCourseId}`),
    enabled: Boolean(filterCourseId),
  });
  const formCourseDetail = useQuery({
    queryKey: ['courses', 'learning-form', apiPrefix, form.courseId],
    queryFn: () => api<{ course: { topics: Array<{ id: string; title: string }> } }>(`${courseBase}/${form.courseId}`),
    enabled: Boolean(form.courseId),
  });
  const practiceSets = useQuery({
    queryKey: ['learning', 'practice-sets', apiPrefix],
    queryFn: () => api<{ practiceSets: PracticeSetSummary[] }>(`${teacherBase}/practice-sets`),
  });
  const questionImports = useQuery({
    queryKey: ['learning', 'question-imports', apiPrefix],
    queryFn: () => api<{ imports: QuestionImport[] }>(`${teacherBase}/questions/imports`),
  });
  const setQuestions = useQuery({
    queryKey: ['learning', 'practice-set-questions', apiPrefix, practiceSetForm.courseId, practiceSetForm.difficulty],
    queryFn: () => api<{ questions: Question[] }>(`${teacherBase}/questions?courseId=${encodeURIComponent(practiceSetForm.courseId)}&difficulty=${encodeURIComponent(practiceSetForm.difficulty)}`),
    enabled: Boolean(practiceSetForm.courseId),
  });
  const setQuestionOptions = (setQuestions.data?.questions ?? []).filter((question) => question.topic === practiceSetForm.topic);
  const previewSet = useQuery({
    queryKey: ['learning', 'practice-set-preview', apiPrefix, previewSetId],
    queryFn: () => api<{ practiceSet: PracticeSetDetail }>(`${teacherBase}/practice-sets/${previewSetId}`),
    enabled: Boolean(previewSetId),
  });
  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        courseId: form.courseId, topicId: form.topicId || null, type: form.type, prompt: form.prompt,
        options: parseJsonOrText(form.options), correctAnswer: parseJsonOrText(form.correctAnswer), topic: form.topic,
        difficulty: form.difficulty, marks: Number(form.marks), explanation: form.explanation || null,
        published: form.published === 'true',
      };
      return editingId
        ? api(`${teacherBase}/questions/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : api(`${teacherBase}/questions`, { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: async () => {
      setForm({ ...initialQuestion, courseId: embeddedCourseId ?? '' });
      setEditingId('');
      setShowQuestionForm(false);
      setMessage(editingId ? 'Question updated.' : 'Question added.');
      setError('');
      await client.invalidateQueries({ queryKey: ['learning', 'questions', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${teacherBase}/questions/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['learning', 'questions', apiPrefix] }),
    onError: (reason) => setError(formatError(reason)),
  });
  const importCsv = useMutation({
    mutationFn: () => api<{ imported: number; errors: number; results: Array<{ row: number; status: string; message?: string }> }>(`${teacherBase}/questions/import`, { method: 'POST', body: JSON.stringify({ csv }) }),
    onSuccess: async (result) => {
      setMessage(`${result.imported} row(s) imported; ${result.errors} row(s) need attention.`);
      setError(result.results.filter((row) => row.status === 'error').map((row) => `Row ${row.row}: ${row.message}`).join('\n'));
      await client.invalidateQueries({ queryKey: ['learning', 'questions', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const uploadQuestions = useMutation({
    mutationFn: () => {
      if (!importFile || !importCourseId) throw new Error('Choose a course and document first.');
      const body = new FormData();
      body.append('courseId', importCourseId);
      body.append('file', importFile);
      return api<{ import: QuestionImport }>(`${teacherBase}/questions/imports`, { method: 'POST', body });
    },
    onSuccess: async ({ import: saved }) => {
      setImportFile(null);
      setMessage(`Extracted ${saved.questions.length} question(s) from ${saved.originalName}. Review them before publishing.`);
      setError('');
      await client.invalidateQueries({ queryKey: ['learning', 'question-imports', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const saveImportedQuestions = useMutation({
    mutationFn: () => api<{ import: QuestionImport }>(`${teacherBase}/questions/imports/${editingImportId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        questions: editingImportQuestions.map((question) => ({
          type: question.type,
          prompt: question.prompt,
          options: question.optionsText.trim() ? parseJsonOrText(question.optionsText) : null,
          correctAnswer: question.correctAnswerText.trim() ? parseJsonOrText(question.correctAnswerText) : undefined,
          topic: question.topic,
          difficulty: question.difficulty,
          marks: Number(question.marks),
          explanation: question.explanation || null,
        })),
      }),
    }),
    onSuccess: async () => {
      setEditingImportId('');
      setEditingImportQuestions([]);
      setMessage('Imported question draft saved.');
      setError('');
      await client.invalidateQueries({ queryKey: ['learning', 'question-imports', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const publishImportedQuestions = useMutation({
    mutationFn: (id: string) => api(`${teacherBase}/questions/imports/${id}/publish`, { method: 'POST' }),
    onSuccess: async () => {
      setMessage('Imported questions published to the question bank.');
      setError('');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['learning', 'question-imports', apiPrefix] }),
        client.invalidateQueries({ queryKey: ['learning', 'questions', apiPrefix] }),
      ]);
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const removeQuestionImport = useMutation({
    mutationFn: (id: string) => api(`${teacherBase}/questions/imports/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setEditingImportId('');
      setEditingImportQuestions([]);
      await client.invalidateQueries({ queryKey: ['learning', 'question-imports', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const createSet = useMutation({
    mutationFn: () => api<{ practiceSet: PracticeSetSummary }>(`${teacherBase}/practice-sets`, {
      method: 'POST',
      body: JSON.stringify({
        ...practiceSetForm,
        timeLimitMinutes: practiceSetForm.timeLimitMinutes ? Number(practiceSetForm.timeLimitMinutes) : null,
        published: false,
      }),
    }),
    onSuccess: async () => {
      setPracticeSetForm({ courseId: embeddedCourseId ?? '', title: '', topic: '', difficulty: 'BEGINNER', questionIds: [], timeLimitMinutes: '' });
      setMessage('Practice set saved as a draft.');
      setError('');
      await client.invalidateQueries({ queryKey: ['learning', 'practice-sets', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const updateSetDuration = useMutation({
    mutationFn: (setId: string) => api(`${teacherBase}/practice-sets/${setId}`, {
      method: 'PATCH',
      body: JSON.stringify({ timeLimitMinutes: editingSetDuration ? Number(editingSetDuration) : null }),
    }),
    onSuccess: async () => {
      setEditingSetDurationId('');
      setEditingSetDuration('');
      await client.invalidateQueries({ queryKey: ['learning', 'practice-sets', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const setPublication = useMutation({
    mutationFn: ({ id, published }: { id: string; published: boolean }) => api(`${teacherBase}/practice-sets/${id}`, {
      method: 'PATCH', body: JSON.stringify({ published }),
    }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['learning', 'practice-sets', apiPrefix] }); },
    onError: (reason) => setError(formatError(reason)),
  });
  const removeSet = useMutation({
    mutationFn: (id: string) => api(`${teacherBase}/practice-sets/${id}`, { method: 'DELETE' }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['learning', 'practice-sets', apiPrefix] }); },
    onError: (reason) => setError(formatError(reason)),
  });
  const startEdit = (question: Question) => {
    setEditingId(question.id);
    setShowQuestionForm(true);
    setForm({
      courseId: embeddedCourseId ?? question.courseId, topicId: question.topicId ?? '', type: question.type, prompt: question.prompt,
      options: JSON.stringify(question.options), correctAnswer: JSON.stringify(question.correctAnswer),
      topic: question.topic, difficulty: question.difficulty, marks: String(question.marks), explanation: question.explanation ?? '',
      published: question.published === false ? 'false' : 'true',
    });
  };
  const update = (key: keyof typeof initialQuestion, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const reviewImport = (questionImport: QuestionImport) => {
    setEditingImportId(questionImport.id);
    setEditingImportQuestions(questionImport.questions.map((question) => ({
      type: question.type,
      prompt: question.prompt,
      optionsText: question.options == null ? '' : JSON.stringify(question.options),
      correctAnswerText: question.correctAnswer == null ? '' : JSON.stringify(question.correctAnswer),
      topic: question.topic,
      difficulty: question.difficulty,
      marks: String(question.marks),
      explanation: question.explanation ?? '',
    })));
  };
  const updateImportedQuestion = (index: number, key: keyof EditableImportedQuestion, value: string) => {
    setEditingImportQuestions((current) => current.map((question, itemIndex) =>
      itemIndex === index ? { ...question, [key]: value } : question));
  };

  const visiblePracticeSets = (practiceSets.data?.practiceSets ?? []).filter((set) => !embeddedCourseId || set.course.id === embeddedCourseId);
  const visibleImports = (questionImports.data?.imports ?? []).filter((item) => !embeddedCourseId || item.courseId === embeddedCourseId);
  return <div className={embeddedCourseId ? 'course-embedded-content' : 'portal-layout'}>{!embeddedCourseId && <PortalSidebar role={role} />}<section className="portal-content">
    {!embeddedCourseId && <PageHeader title="Practice Q/A" backTo={dashboardPath(role)} breadcrumbs={['Learning', 'Question bank']} />}
    {!embeddedCourseId && <p className="muted">Build and maintain a tenant-scoped practice question bank.</p>}
    {error && <p className="notice notice-error" role="alert">{error}</p>}{message && <p className="notice">{message}</p>}
    <div className="practice-toolbar">
      <Field label="Search questions"><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} /></Field>
      {!embeddedCourseId && <Field label="Course"><select className="input" value={filterCourseId} onChange={(event) => { setFilterCourseId(event.target.value); setFilterTopicId(''); }}><option value="">All courses</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code}</option>)}</select></Field>}
      <Field label="Topic"><select className="input" value={filterTopicId} onChange={(event) => setFilterTopicId(event.target.value)}><option value="">All topics</option>{filterCourseDetail.data?.course.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></Field>
      <Field label="Difficulty"><select className="input" value={filterDifficulty} onChange={(event) => setFilterDifficulty(event.target.value)}><option value="">All</option>{['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((value) => <option key={value}>{value}</option>)}</select></Field>
      <Field label="Type"><select className="input" value={filterType} onChange={(event) => setFilterType(event.target.value)}><option value="">All</option>{questionTypes.map((value) => <option key={value}>{value}</option>)}</select></Field>
      <div className="practice-toolbar-actions">
        <Button type="button" onClick={() => { setEditingId(''); setForm({ ...initialQuestion, courseId: embeddedCourseId ?? '' }); setShowQuestionForm((current) => !current); }}>{showQuestionForm ? 'Close form' : 'Add Practice Q/A'}</Button>
        <Button type="button" variant="secondary" onClick={() => setShowCsvImport((current) => !current)}>{showCsvImport ? 'Close import' : 'Import CSV'}</Button>
      </div>
    </div>
    {showQuestionForm && <div className="card practice-question-form">
      <h2>{editingId ? 'Edit question' : 'Add Practice Q/A'}</h2>
      <div className="form-grid">
        {!embeddedCourseId && <Field label="Course"><select className="input" value={form.courseId} onChange={(event) => setForm((current) => ({ ...current, courseId: event.target.value, topicId: '' }))}><option value="">Select a course</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></Field>}
        <Field label="Course topic"><select className="input" value={form.topicId} onChange={(event) => update('topicId', event.target.value)}><option value="">General / no topic</option>{formCourseDetail.data?.course.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></Field>
        <Field label="Question type"><select className="input" value={form.type} onChange={(event) => update('type', event.target.value)}>{questionTypes.map((type) => <option key={type}>{type}</option>)}</select></Field>
        <Field label="Topic"><input className="input" value={form.topic} onChange={(event) => update('topic', event.target.value)} /></Field>
        <Field label="Difficulty"><select className="input" value={form.difficulty} onChange={(event) => update('difficulty', event.target.value)}>{['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((value) => <option key={value}>{value}</option>)}</select></Field>
        <Field label="Marks"><input className="input" type="number" min="1" value={form.marks} onChange={(event) => update('marks', event.target.value)} /></Field>
        <Field label="Status"><select className="input" value={form.published} onChange={(event) => update('published', event.target.value)}><option value="false">Save as draft</option><option value="true">Publish immediately</option></select></Field>
      </div>
      <Field label="Question"><textarea className="input" value={form.prompt} onChange={(event) => update('prompt', event.target.value)} /></Field>
      <Field label="Options (JSON; use an array of pairs for Match)"><textarea className="input" value={form.options} onChange={(event) => update('options', event.target.value)} /></Field>
      <Field label="Accepted answer (JSON; arrays support multiple accepted answers/blanks)"><textarea className="input" value={form.correctAnswer} onChange={(event) => update('correctAnswer', event.target.value)} /></Field>
      <Field label="Explanation"><textarea className="input" value={form.explanation} onChange={(event) => update('explanation', event.target.value)} /></Field>
      <div className="card"><strong>Preview</strong><p>{form.prompt || 'Your question preview appears here.'}</p><pre>{form.options}</pre></div>
      <div className="button-row"><Button type="button" onClick={() => save.mutate()} disabled={save.isPending || !form.courseId || !form.prompt}>{save.isPending ? 'Saving…' : editingId ? 'Save question' : 'Add question'}</Button>{editingId && <Button type="button" variant="secondary" onClick={() => { setEditingId(''); setForm({ ...initialQuestion, courseId: embeddedCourseId ?? '' }); }}>Cancel edit</Button>}</div>
    </div>
    }
    {showCsvImport && <div className="card practice-csv-import">
      <h2>CSV bulk import</h2><p className="muted">CSV supports every question type except MATCH. Encode array/object cells as JSON inside quoted CSV cells.</p>
      <a className="button button-secondary" href="/api/learning/teacher/questions/template.csv">Download template</a>
      <Field label="CSV content"><textarea className="input" value={csv} onChange={(event) => setCsv(event.target.value)} /></Field>
      <Button variant="secondary" disabled={!csv || importCsv.isPending} onClick={() => importCsv.mutate()}>Import CSV</Button>
    </div>}
    <section className="card practice-question-import">
      <h2>Upload Practice Questions</h2>
      <p className="muted">Upload PDF, JPEG/JPG, DOC, or DOCX files. Questions are extracted locally, then saved as private drafts for review.</p>
      <div className="form-grid">
        {!embeddedCourseId && <Field label="Course"><select className="input" value={importCourseId} onChange={(event) => setImportCourseId(event.target.value)}><option value="">Select a course</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></Field>}
        <Field label="Question document"><input className="input" type="file" accept=".pdf,.jpg,.jpeg,.doc,.docx,application/pdf,image/jpeg,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => setImportFile(event.target.files?.[0] ?? null)} /></Field>
      </div>
      {importFile && <p className="muted">Selected file: {importFile.name}</p>}
      <Button type="button" disabled={!importCourseId || !importFile || uploadQuestions.isPending} onClick={() => uploadQuestions.mutate()}>
        {uploadQuestions.isPending ? 'Uploading and extracting…' : 'Upload and extract questions'}
      </Button>
      {uploadQuestions.isPending && <div className="practice-import-progress" role="status"><progress aria-label="Uploading and extracting questions" /><span>Uploading securely and processing locally. Large or scanned files may take a little longer.</span></div>}
      {questionImports.isError && <p className="notice notice-error" role="alert">{formatError(questionImports.error)}</p>}
      <div className="practice-import-list">
        {visibleImports.map((item) => <article className="practice-import-card" key={item.id}>
          <div className="practice-import-heading">
            <div><p className="eyebrow">{item.course.code} · {item.status === 'PUBLISHED' ? 'Published' : 'Draft'}</p><h3>{item.originalName}</h3><p className="muted">{item.questions.length} question(s)</p></div>
            {item.status === 'DRAFT' && <div className="practice-set-actions">
              <Button type="button" variant="secondary" onClick={() => reviewImport(item)}>{editingImportId === item.id ? 'Reviewing' : 'Review and edit'}</Button>
              <Button type="button" disabled={publishImportedQuestions.isPending} onClick={() => publishImportedQuestions.mutate(item.id)}>Publish</Button>
              <Button type="button" variant="secondary" disabled={removeQuestionImport.isPending} onClick={() => { if (window.confirm(`Delete the imported draft "${item.originalName}"?`)) removeQuestionImport.mutate(item.id); }}>Delete</Button>
            </div>}
          </div>
          {item.status === 'PUBLISHED' && <p className="notice">Published to the question bank; eligible students can now use these questions in practice.</p>}
          {editingImportId === item.id && item.status === 'DRAFT' && <div className="practice-import-editor">
            {editingImportQuestions.map((question, index) => <article className="card" key={`${item.id}-${index}`}>
              <p className="eyebrow">Question {index + 1}</p>
              <div className="form-grid">
                <Field label="Question type"><select className="input" value={question.type} onChange={(event) => updateImportedQuestion(index, 'type', event.target.value)}>{questionTypes.map((type) => <option key={type}>{type}</option>)}</select></Field>
                <Field label="Topic"><input className="input" value={question.topic} onChange={(event) => updateImportedQuestion(index, 'topic', event.target.value)} /></Field>
                <Field label="Difficulty"><select className="input" value={question.difficulty} onChange={(event) => updateImportedQuestion(index, 'difficulty', event.target.value)}>{['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((value) => <option key={value}>{value}</option>)}</select></Field>
                <Field label="Marks"><input className="input" type="number" min="1" max="100" value={question.marks} onChange={(event) => updateImportedQuestion(index, 'marks', event.target.value)} /></Field>
              </div>
              <Field label="Question"><textarea className="input" value={question.prompt} onChange={(event) => updateImportedQuestion(index, 'prompt', event.target.value)} /></Field>
              <Field label="Options (JSON)"><textarea className="input" value={question.optionsText} onChange={(event) => updateImportedQuestion(index, 'optionsText', event.target.value)} /></Field>
              <Field label="Correct answer (JSON or text)"><textarea className="input" value={question.correctAnswerText} onChange={(event) => updateImportedQuestion(index, 'correctAnswerText', event.target.value)} /></Field>
              <Field label="Explanation"><textarea className="input" value={question.explanation} onChange={(event) => updateImportedQuestion(index, 'explanation', event.target.value)} /></Field>
            </article>)}
            <div className="button-row"><Button type="button" disabled={saveImportedQuestions.isPending} onClick={() => saveImportedQuestions.mutate()}>{saveImportedQuestions.isPending ? 'Saving…' : 'Save draft'}</Button><Button type="button" variant="secondary" onClick={() => { setEditingImportId(''); setEditingImportQuestions([]); }}>Close review</Button></div>
          </div>}
        </article>)}
      </div>
      {!visibleImports.length && !questionImports.isPending && <p className="empty-state">No uploaded question documents yet.</p>}
    </section>
    {questions.error && <p className="notice notice-error" role="alert">{formatError(questions.error)}</p>}
    <div className="course-list practice-question-list">{questions.data?.questions.map((question) => <article className="card practice-question-card" key={question.id}>
    <div className="practice-question-content"><p className="eyebrow">{question.course.code} · {question.topic} · {question.type} · {question.difficulty} · {question.published === false ? 'Draft' : 'Published'}</p><h3>{question.prompt}</h3></div>
      <div className="practice-question-actions"><Button type="button" variant="secondary" onClick={() => setPreviewQuestion(question)}>View</Button><Button type="button" variant="secondary" onClick={() => startEdit(question)}>Edit</Button><Button type="button" variant="secondary" onClick={() => { if (window.confirm('Delete this Practice Q/A?')) remove.mutate(question.id); }}>Delete</Button></div>
    </article>)}</div>
    <section className="practice-sets-section">
      <h2>Practice Sets</h2>
      <p className="muted">Build sets from your question bank, then publish them to enrolled students.</p>
      <div className="card practice-set-builder">
        <h3>Create a practice set</h3>
        <div className="form-grid">
          {!embeddedCourseId && <Field label="Course"><select className="input" value={practiceSetForm.courseId} onChange={(event) => setPracticeSetForm((current) => ({ ...current, courseId: event.target.value, topic: '', questionIds: [] }))}><option value="">Select a course</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></Field>}
          <Field label="Title"><input className="input" value={practiceSetForm.title} onChange={(event) => setPracticeSetForm((current) => ({ ...current, title: event.target.value }))} /></Field>
          <Field label="Difficulty"><select className="input" value={practiceSetForm.difficulty} onChange={(event) => setPracticeSetForm((current) => ({ ...current, difficulty: event.target.value, topic: '', questionIds: [] }))}>{['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((value) => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Topic"><select className="input" value={practiceSetForm.topic} onChange={(event) => setPracticeSetForm((current) => ({ ...current, topic: event.target.value, questionIds: [] }))}><option value="">Select a topic</option>{[...new Set((setQuestions.data?.questions ?? []).map((question) => question.topic))].map((topic) => <option key={topic}>{topic}</option>)}</select></Field>
          <DurationFields
            label="Practice time limit"
            optional
            value={practiceSetForm.timeLimitMinutes}
            onChange={(timeLimitMinutes) => setPracticeSetForm((current) => ({ ...current, timeLimitMinutes }))}
          />
        </div>
        <fieldset className="practice-set-question-picker"><legend>Questions ({setQuestionOptions.length})</legend>{setQuestions.isPending ? <p className="muted">Loading questions…</p> : setQuestionOptions.length ? setQuestionOptions.map((question) => <label key={question.id}><input type="checkbox" checked={practiceSetForm.questionIds.includes(question.id)} onChange={(event) => setPracticeSetForm((current) => ({ ...current, questionIds: event.target.checked ? [...current.questionIds, question.id] : current.questionIds.filter((id) => id !== question.id) }))} /><span>{question.prompt}</span></label>) : <p className="muted">Choose a course, difficulty, and topic with active questions.</p>}</fieldset>
        <Button type="button" disabled={createSet.isPending || !practiceSetForm.courseId || practiceSetForm.title.trim().length < 2 || !practiceSetForm.topic || !practiceSetForm.questionIds.length || (practiceSetForm.timeLimitMinutes !== '' && (!Number.isInteger(Number(practiceSetForm.timeLimitMinutes)) || Number(practiceSetForm.timeLimitMinutes) < 1 || Number(practiceSetForm.timeLimitMinutes) > 1440))} onClick={() => createSet.mutate()}>{createSet.isPending ? 'Saving…' : 'Save as draft'}</Button>
      </div>
      {practiceSets.isError && <p className="notice notice-error" role="alert">{formatError(practiceSets.error)}</p>}
      <div className="practice-set-list">{visiblePracticeSets.map((set) => <article className="card practice-set-card" key={set.id}>
        <div><p className="eyebrow">{set.course.code} · {set.topic} · {set.difficulty}</p><h3>{set.title}</h3><p className="muted">{set.questionCount} questions · {set.published ? 'Published' : 'Draft'} · {set.timeLimitMinutes ? `${formatDuration(set.timeLimitMinutes)} limit` : 'No time limit'}</p>
          {editingSetDurationId === set.id && <div className="practice-set-duration-editor"><DurationFields label="Practice time limit" optional value={editingSetDuration} onChange={setEditingSetDuration} /><Button type="button" disabled={updateSetDuration.isPending || (editingSetDuration !== '' && (Number(editingSetDuration) < 1 || Number(editingSetDuration) > 1440))} onClick={() => updateSetDuration.mutate(set.id)}>{updateSetDuration.isPending ? 'Saving…' : 'Save time limit'}</Button><Button type="button" variant="secondary" onClick={() => setEditingSetDurationId('')}>Cancel</Button></div>}
        </div>
        <div className="practice-set-actions"><Button type="button" variant="secondary" onClick={() => { setPreviewSetId(set.id); setPreviewChecked(false); setPreviewAnswers({}); }}>View</Button>{!set.published && <Button type="button" variant="secondary" onClick={() => { setEditingSetDurationId(set.id); setEditingSetDuration(set.timeLimitMinutes === null ? '' : String(set.timeLimitMinutes)); }}>Edit time limit</Button>}<Button type="button" variant="secondary" disabled={setPublication.isPending} onClick={() => setPublication.mutate({ id: set.id, published: !set.published })}>{set.published ? 'Unpublish' : 'Publish'}</Button><Button type="button" variant="secondary" onClick={() => { if (window.confirm(`Delete practice set "${set.title}"?`)) removeSet.mutate(set.id); }}>Delete</Button></div>
      </article>)}</div>
    </section>
    {!embeddedCourseId && <Link to={`${base}/assessments`}>Manage assessments</Link>}
    {previewQuestion && <div className="viewer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewQuestion(null); }}><section className="card practice-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="question-preview-title"><PageHeader title="Practice Q/A preview" backTo={`${base}`} breadcrumbs={['Practice Q/A', 'Preview']} onBack={() => setPreviewQuestion(null)} /><p className="eyebrow">{previewQuestion.course.code} · {previewQuestion.topic} · {previewQuestion.difficulty}</p><h2 id="question-preview-title">{previewQuestion.prompt}</h2><pre>{JSON.stringify(previewQuestion.options, null, 2)}</pre><p><strong>Correct answer:</strong> {JSON.stringify(previewQuestion.correctAnswer)}</p><p><strong>Explanation:</strong> {previewQuestion.explanation || 'No explanation provided.'}</p><Button type="button" variant="secondary" onClick={() => setPreviewQuestion(null)}>Close</Button></section></div>}
    {previewSetId && <div className="viewer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewSetId(''); }}><section className="card practice-preview-dialog practice-set-preview" role="dialog" aria-modal="true" aria-labelledby="practice-set-preview-title"><PageHeader title={previewSet.data?.practiceSet.title ?? 'Practice set preview'} backTo={`${base}`} breadcrumbs={['Practice Sets', 'Preview']} onBack={() => setPreviewSetId('')} /><p className="muted">Preview how this set appears to students. No student attempt is created.</p>{previewSet.isPending && <p className="loading">Loading practice set…</p>}{previewSet.isError && <p className="notice notice-error" role="alert">{formatError(previewSet.error)}</p>}{previewSet.data?.practiceSet.questions.map((question, index) => <article className="practice-preview-question" key={question.id}><p className="eyebrow">Question {index + 1} · {question.type}</p><h3>{question.prompt}</h3><PracticeAnswerInput question={question} value={previewAnswers[question.id]} onChange={(value) => setPreviewAnswers((current) => ({ ...current, [question.id]: value }))} />{previewChecked && <div className={practiceAnswerMatches(question, previewAnswers[question.id]) ? 'notice practice-feedback-correct' : 'notice practice-feedback-incorrect'}><strong>{practiceAnswerMatches(question, previewAnswers[question.id]) ? 'Correct' : 'Review this answer'}</strong><p>Correct answer: {JSON.stringify(question.correctAnswer)}</p><p>{question.explanation || 'No explanation provided.'}</p></div>}</article>)}{previewSet.data?.practiceSet.questions.length ? <Button type="button" disabled={previewChecked && previewSet.data.practiceSet.questions.every((question) => hasAnswer(previewAnswers[question.id]))} onClick={() => setPreviewChecked(true)}>Check answers</Button> : null}<Button type="button" variant="secondary" onClick={() => setPreviewSetId('')}>Close preview</Button></section></div>}
  </section></div>;
}

export function TeacherAssessmentsPage({ embeddedCourseId, apiPrefix = '' }: { embeddedCourseId?: string; apiPrefix?: string } = {}) {
  const { user } = useAuth();
  const role = user?.role ?? 'TUTOR';
  const teacherBase = `${apiPrefix}/learning/teacher`;
  const courseBase = `${apiPrefix}/courses`;
  const courses = useTeacherCourses(courseBase);
  const client = useQueryClient();
  const [courseId, setCourseId] = useState(embeddedCourseId ?? '');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [totalMarks, setTotalMarks] = useState('10');
  const [passMark, setPassMark] = useState('5');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [maxAttempts, setMaxAttempts] = useState('1');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [resultReleaseMode, setResultReleaseMode] = useState<'IMMEDIATE' | 'MANUAL'>('IMMEDIATE');
  const [answerReviewAllowed, setAnswerReviewAllowed] = useState(true);
  const [questionsJson, setQuestionsJson] = useState('[{"type":"MCQ_SINGLE","prompt":"Example question?","options":["A","B"],"correctAnswer":"A","topic":"General","difficulty":"BEGINNER","marks":10}]');
  const [questionDocument, setQuestionDocument] = useState<AssessmentQuestionDocument | null>(null);
  const [selectedBankQuestions, setSelectedBankQuestions] = useState<string[]>([]);
  const [editingAssessmentId, setEditingAssessmentId] = useState('');
  const [editingScheduleId, setEditingScheduleId] = useState('');
  const [scheduleOpensAt, setScheduleOpensAt] = useState('');
  const [scheduleClosesAt, setScheduleClosesAt] = useState('');
  const [scheduleDuration, setScheduleDuration] = useState('30');
  const [publishDraftId, setPublishDraftId] = useState('');
  const [publishDialogId, setPublishDialogId] = useState('');
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDuration, setPublishDuration] = useState('30');
  const [publishOpensAt, setPublishOpensAt] = useState('');
  const [publishClosesAt, setPublishClosesAt] = useState('');
  const [clockNow, setClockNow] = useState(Date.now());
  const [originalQuestionIds, setOriginalQuestionIds] = useState<string[]>([]);
  const [previewAssessmentId, setPreviewAssessmentId] = useState('');
  const [printPaperId, setPrintPaperId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [regradeQuestionId, setRegradeQuestionId] = useState('');
  const [regradeAnswer, setRegradeAnswer] = useState('');
  const [error, setError] = useState('');
  const [assessmentTab, setAssessmentTab] = useState<'MOCK_TEST' | 'FINAL_REVIEW'>('MOCK_TEST');
  const [kind, setKind] = useState<'MOCK_TEST' | 'FINAL_REVIEW'>('MOCK_TEST');
  const [sequenceOrder, setSequenceOrder] = useState('0');
  const [sequentialUnlock, setSequentialUnlock] = useState(true);
  const [unlockMode, setUnlockMode] = useState<'SUBMIT' | 'PASS'>('SUBMIT');
  const [passingPercentage, setPassingPercentage] = useState('60');
  const [manuallyLocked, setManuallyLocked] = useState(false);
  const [finalUnlockMode, setFinalUnlockMode] = useState<'ALL_MOCKS_COMPLETED' | 'ALL_MOCKS_PASSED' | 'MANUAL_APPROVAL'>('ALL_MOCKS_COMPLETED');
  const [progressStudentId, setProgressStudentId] = useState('');
  const [progressReason, setProgressReason] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const assessments = useQuery({ queryKey: ['learning', 'assessments', apiPrefix], queryFn: () => api<{ assessments: Assessment[] }>(`${teacherBase}/assessments`) });
  const draftAssessmentsQuery = useQuery({
    queryKey: ['learning', 'assessment-drafts', apiPrefix, courseId, assessmentTab],
    queryFn: () => api<{ assessments: Assessment[] }>(`${teacherBase}/assessments?${new URLSearchParams({
      courseId,
      kind: assessmentTab,
      status: 'DRAFT',
    })}`),
    enabled: Boolean(courseId),
  });
  const bankQuestions = useQuery({
    queryKey: ['learning', 'assessment-bank', apiPrefix, courseId],
    queryFn: () => api<{ questions: Question[] }>(`${teacherBase}/questions?courseId=${encodeURIComponent(courseId)}`),
    enabled: Boolean(courseId),
  });
  const results = useQuery({
    queryKey: ['learning', 'assessment-results', apiPrefix, selectedId],
    queryFn: () => api<{ assessment: Assessment; summary: Record<string, number>; attempts: Array<{ id: string; student: { name: string; studentProfile: { studentId: string } | null }; score: number | null; passed: boolean | null; flaggedEvents: unknown[] }>; questionAnalysis: Array<{ questionId: string; prompt: string; averagePercent: number }> }>(`${teacherBase}/assessments/${selectedId}/results`),
    enabled: Boolean(selectedId),
  });
  const preview = useQuery({
    queryKey: ['learning', 'assessment-preview', apiPrefix, previewAssessmentId || printPaperId],
    queryFn: () => api<{ assessment: AssessmentDetail }>(`${teacherBase}/assessments/${previewAssessmentId || printPaperId}`),
    enabled: Boolean(previewAssessmentId || printPaperId),
  });
  const progress = useQuery({
    queryKey: ['learning', 'assessment-progress', apiPrefix, courseId, progressStudentId],
    queryFn: () => api<{ assessments: Assessment[]; progress: Array<{ assessmentId: string; studentId: string; unlocked: boolean; completed: boolean; passed: boolean; bestPercentage: number | null; attemptCount: number; student: { id: string; name: string; studentProfile: { studentId: string } | null } }> }>(`${teacherBase}/assessment-progress?${new URLSearchParams({
      ...(courseId ? { courseId } : {}),
      ...(progressStudentId ? { studentId: progressStudentId } : {}),
    })}`),
  });
  const create = useMutation({
    mutationFn: async () => {
      const questions = JSON.parse(questionsJson) as Array<Record<string, unknown> & { id?: string }>;
      const config = {
        courseId, title, instructions, totalMarks: Number(totalMarks), passMark: Number(passMark), durationMinutes: Number(durationMinutes),
        questionImportId: questionDocument?.id ?? null,
        opensAt: opensAt ? istDateTimeInputToUtc(opensAt) : null, closesAt: closesAt ? istDateTimeInputToUtc(closesAt) : null,
        maxAttempts: Number(maxAttempts), shuffleQuestions, shuffleOptions, resultReleaseMode, answerReviewAllowed,
        kind,
        sequenceOrder: Number(sequenceOrder),
        sequentialUnlock,
        unlockMode,
        passingPercentage: Number(passingPercentage),
        manuallyLocked,
        finalUnlockMode,
      };
      if (!editingAssessmentId) {
        return api(`${teacherBase}/assessments`, {
          method: 'POST',
          body: JSON.stringify({
            ...config,
            questions: [
              ...questions,
              ...(bankQuestions.data?.questions.filter((question) => selectedBankQuestions.includes(question.id)).map((question) => ({
                sourceQuestionId: question.id, type: question.type, prompt: question.prompt, options: question.options,
                correctAnswer: question.correctAnswer, topic: question.topic, topicId: question.topicId,
                difficulty: question.difficulty, marks: question.marks, explanation: question.explanation,
              })) ?? []),
            ],
          }),
        });
      }
      await api(`${teacherBase}/assessments/${editingAssessmentId}`, { method: 'PATCH', body: JSON.stringify({ ...config, courseId: undefined }) });
      const existingIds = new Set(questions.filter((question) => question.id).map((question) => question.id!));
      const desiredOrder: string[] = [];
      for (const question of questions) {
        const { id, ...fields } = question;
        if (id) {
          await api(`${teacherBase}/assessments/${editingAssessmentId}/questions/${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
          desiredOrder.push(id);
        } else {
          const created = await api<{ question: { id: string } }>(`${teacherBase}/assessments/${editingAssessmentId}/questions`, { method: 'POST', body: JSON.stringify(fields) });
          desiredOrder.push(created.question.id);
        }
      }
      for (const id of originalQuestionIds) {
        if (!existingIds.has(id)) await api(`${teacherBase}/assessments/${editingAssessmentId}/questions/${id}`, { method: 'DELETE' });
      }
      if (desiredOrder.length) await api(`${teacherBase}/assessments/${editingAssessmentId}/questions/reorder`, { method: 'PATCH', body: JSON.stringify({ questionIds: desiredOrder }) });
      return undefined;
    },
    onSuccess: async () => {
      setTitle(''); setEditingAssessmentId(''); setOriginalQuestionIds([]); setQuestionDocument(null); setOpensAt(''); setClosesAt(''); setError('');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] }),
        client.invalidateQueries({ queryKey: ['learning', 'assessment-drafts', apiPrefix] }),
      ]);
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const editDraft = async (id: string) => {
    try {
      const { assessment } = await api<{ assessment: AssessmentDetail }>(`${teacherBase}/assessments/${id}`);
      setEditingAssessmentId(id);
      setOriginalQuestionIds(assessment.questions.map(({ id: questionId }) => questionId));
      setCourseId(assessment.course.id); setTitle(assessment.title); setInstructions(assessment.instructions);
      setTotalMarks(String(assessment.totalMarks)); setPassMark(String(assessment.passMark)); setDurationMinutes(String(assessment.durationMinutes));
      setMaxAttempts(String(assessment.maxAttempts)); setOpensAt(utcDateTimeToIstInput(assessment.opensAt)); setClosesAt(utcDateTimeToIstInput(assessment.closesAt));
      setResultReleaseMode(assessment.resultReleaseMode); setShuffleQuestions(assessment.shuffleQuestions); setShuffleOptions(assessment.shuffleOptions);
      setAnswerReviewAllowed(assessment.answerReviewAllowed); setQuestionsJson(JSON.stringify(assessment.questions, null, 2));
      setKind(assessment.kind ?? 'MOCK_TEST');
      setQuestionDocument(assessment.questionDocument?.questionOnlyConfirmed ? assessment.questionDocument : null);
      setSequenceOrder(String(assessment.sequenceOrder ?? 0));
      setSequentialUnlock(assessment.sequentialUnlock ?? true);
      setUnlockMode(assessment.unlockMode ?? 'SUBMIT');
      setPassingPercentage(String(assessment.passingPercentage ?? 60));
      setManuallyLocked(assessment.manuallyLocked ?? false);
      setFinalUnlockMode(assessment.finalUnlockMode ?? 'ALL_MOCKS_COMPLETED');
    } catch (reason) {
      setError(formatError(reason));
    }
  };
  function appendImportedAssessmentQuestions(imported: ImportedQuestionDraft[]) {
    try {
      const current: unknown = JSON.parse(questionsJson);
      if (!Array.isArray(current)) throw new Error('Question data must be an array.');
      const appended = imported.map((question) => ({
        type: question.type,
        prompt: question.prompt,
        options: question.options ?? null,
        correctAnswer: question.correctAnswer ?? '',
        topic: question.topic,
        difficulty: question.difficulty,
        marks: question.marks,
        explanation: question.explanation ?? null,
      }));
      setQuestionsJson(JSON.stringify([...current, ...appended], null, 2));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Fix the question JSON before appending extracted questions.');
    }
  }
  const action = useMutation({
    mutationFn: ({ id, operation }: { id: string; operation: 'unpublish' | 'duplicate' | 'release' | 'close' | 'reopen' }) => api(
      operation === 'unpublish'
        ? `/tutor/assessments/${id}/unpublish`
        : `${teacherBase}/assessments/${id}/${operation === 'release' ? 'results/release' : operation}`,
      { method: 'POST' },
    ),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] }),
        client.invalidateQueries({ queryKey: ['learning', 'assessment-drafts', apiPrefix] }),
      ]);
      if (selectedId) await client.invalidateQueries({ queryKey: ['learning', 'assessment-results', apiPrefix, selectedId] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const publishSchedule = useMutation({
    mutationFn: ({ id, title: testTitle, opensAt: nextOpensAt, closesAt: nextClosesAt, durationMinutes: minutes }: {
      id: string; title: string; opensAt: string; closesAt: string; durationMinutes: number;
    }) => api(`/tutor/assessments/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({
        title: testTitle,
        opensAt: istDateTimeInputToUtc(nextOpensAt),
        closesAt: istDateTimeInputToUtc(nextClosesAt),
        durationMinutes: minutes,
      }),
    }),
    onSuccess: async () => {
      setPublishDialogId('');
      setError('');
      setSuccessMessage('Test published successfully.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] }),
        client.invalidateQueries({ queryKey: ['learning', 'assessment-drafts', apiPrefix] }),
      ]);
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const scheduleUpdate = useMutation({
    mutationFn: ({ id, opensAt: nextOpensAt, closesAt: nextClosesAt, durationMinutes: minutes }: { id: string; opensAt?: string | null; closesAt?: string | null; durationMinutes?: number }) => api(`/tutor/assessments/${id}/schedule`, {
      method: 'PUT',
      body: JSON.stringify({
        ...(nextOpensAt !== undefined ? { opensAt: nextOpensAt ? istDateTimeInputToUtc(nextOpensAt) : null } : {}),
        ...(nextClosesAt !== undefined ? { closesAt: nextClosesAt ? istDateTimeInputToUtc(nextClosesAt) : null } : {}),
        ...(minutes !== undefined ? { durationMinutes: minutes } : {}),
      }),
    }),
    onSuccess: async () => {
      setEditingScheduleId('');
      setError('');
      await client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] });
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const overrideProgress = useMutation({
    mutationFn: ({ assessmentId, unlocked, restoreSequence }: { assessmentId: string; unlocked: boolean; restoreSequence?: boolean }) => api(`${teacherBase}/assessments/${assessmentId}/progress/override`, {
      method: 'POST',
      body: JSON.stringify({
        studentId: progressStudentId,
        unlocked,
        restoreSequence: Boolean(restoreSequence),
        reason: progressReason.trim() || (restoreSequence ? 'Tutor restored sequential progression' : unlocked ? 'Tutor manually unlocked assessment' : 'Tutor manually locked assessment'),
      }),
    }),
    onSuccess: async () => {
      setError('');
      await progress.refetch();
    },
    onError: (reason) => setError(formatError(reason)),
  });
  const visibleAssessments = (assessments.data?.assessments ?? []).filter((assessment) => !embeddedCourseId || assessment.course.id === embeddedCourseId);
  const visibleByTab = visibleAssessments.filter((assessment) => (assessment.kind ?? 'MOCK_TEST') === assessmentTab);
  const draftAssessmentRecords = draftAssessmentsQuery.data?.assessments ?? [];
  const draftAssessments = draftAssessmentRecords.map((assessment) => ({
    id: assessment.id,
    title: assessment.title,
    questionCount: assessment._count?.questions ?? 0,
  }));
  const topPublishDraft = draftAssessmentRecords.find((assessment) => assessment.id === publishDraftId) ?? draftAssessmentRecords[0];
  const createDraftFromImport = async (testTitle: string, document: AssessmentQuestionDocument) => {
    const result = await api<{ assessment: AssessmentDetail }>(`${teacherBase}/assessments/from-import`, {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title: testTitle,
        kind: assessmentTab,
        questionImportId: document.id,
      }),
    });
    await Promise.all([
      client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] }),
      client.invalidateQueries({ queryKey: ['learning', 'assessment-drafts', apiPrefix, courseId, assessmentTab] }),
    ]);
    return result.assessment.questions.length;
  };
  const addImportToDraft = async (assessmentId: string, document: AssessmentQuestionDocument) => {
    const result = await api<{ assessment: AssessmentDetail }>(`${teacherBase}/assessments/${encodeURIComponent(assessmentId)}/questions/import`, {
      method: 'POST',
      body: JSON.stringify({ questionImportId: document.id }),
    });
    await Promise.all([
      client.invalidateQueries({ queryKey: ['learning', 'assessments', apiPrefix] }),
      client.invalidateQueries({ queryKey: ['learning', 'assessment-drafts', apiPrefix, courseId, assessmentTab] }),
    ]);
    return result.assessment.questions.length;
  };
  const openPublishDialog = (assessment: Assessment) => {
    if (!assessment._count?.questions) {
      setError('Add at least one question before publishing this test.');
      return;
    }
    setError('');
    setPublishDialogId(assessment.id);
    setPublishTitle(assessment.title);
    setPublishDuration(String(assessment.durationMinutes));
    setPublishOpensAt(utcDateTimeToIstInput(assessment.opensAt));
    setPublishClosesAt(utcDateTimeToIstInput(assessment.closesAt));
  };
  const publishDialogAssessment = visibleAssessments.find((assessment) => assessment.id === publishDialogId);
  const submitPublishSchedule = () => {
    try {
      const duration = Number(publishDuration);
      if (!publishDialogAssessment?._count?.questions) throw new Error('Add at least one question before publishing this test.');
      if (!publishTitle.trim()) throw new Error('Test title is required.');
      if (!publishOpensAt || !publishClosesAt) throw new Error('Enter both the opening and closing times.');
      if (!Number.isInteger(duration) || duration < 1 || duration > 1440) throw new Error('Duration must be between 1 and 1440 minutes.');
      const nextOpensAt = istDateTimeInputToUtc(publishOpensAt);
      const nextClosesAt = istDateTimeInputToUtc(publishClosesAt);
      const openTime = new Date(nextOpensAt).getTime();
      const closeTime = new Date(nextClosesAt).getTime();
      if (openTime <= clockNow) throw new Error('Opens at must be in the future.');
      if (closeTime <= openTime) throw new Error('Closes at must be after Opens at.');
      if (duration * 60_000 > closeTime - openTime) throw new Error('Duration cannot exceed the opening window.');
      publishSchedule.mutate({
        id: publishDialogAssessment.id,
        title: publishTitle.trim(),
        opensAt: publishOpensAt,
        closesAt: publishClosesAt,
        durationMinutes: duration,
      });
    } catch (reason) {
      setError(formatError(reason));
    }
  };
  return <div className={embeddedCourseId ? 'course-embedded-content' : 'portal-layout'}>{!embeddedCourseId && <PortalSidebar role={role} />}<section className="portal-content">
    {!embeddedCourseId && <PageHeader title="Assessments" backTo={dashboardPath(role)} breadcrumbs={['Learning', 'Assessments']} />}
    {!embeddedCourseId && <p className="muted">Create draft assessments, publish an immutable question snapshot, and review student results.</p>}
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    <div className="assessment-progression-tabs" role="tablist" aria-label="Assessment type">
      <Button type="button" variant={assessmentTab === 'MOCK_TEST' ? 'primary' : 'secondary'} onClick={() => { setAssessmentTab('MOCK_TEST'); setKind('MOCK_TEST'); }}>Mock Tests</Button>
      <Button type="button" variant={assessmentTab === 'FINAL_REVIEW' ? 'primary' : 'secondary'} onClick={() => { setAssessmentTab('FINAL_REVIEW'); setKind('FINAL_REVIEW'); }}>Final Review Assessment</Button>
    </div>
    <div className="card assessment-publish-toolbar">
      <Field label={`Draft ${assessmentTab === 'MOCK_TEST' ? 'Mock Test' : 'Final Review'} to publish`}>
        <select className="input" value={topPublishDraft?.id ?? ''} onChange={(event) => setPublishDraftId(event.target.value)} disabled={!courseId || !draftAssessments.length}>
          {!courseId && <option value="">Select a course first</option>}
          {courseId && !draftAssessments.length && <option value="">{draftAssessmentsQuery.isPending ? 'Loading draft tests…' : 'No draft tests available'}</option>}
          {draftAssessments.map((assessment) => <option key={assessment.id} value={assessment.id}>{assessment.title} · {assessment.questionCount} questions</option>)}
        </select>
      </Field>
      <Button type="button" disabled={!topPublishDraft} onClick={() => topPublishDraft && openPublishDialog(topPublishDraft)}>Publish Test</Button>
      {draftAssessmentsQuery.isError && <p className="notice notice-error" role="alert">{formatError(draftAssessmentsQuery.error)}</p>}
    </div>
    <div className="assessment-progress-monitor card">
      <div className="assessment-progress-monitor-heading"><div><p className="eyebrow">Student progression</p><h2>Lock / unlock monitoring</h2></div></div>
      <div className="form-grid">
        <Field label="Student ID / user ID"><input className="input" value={progressStudentId} onChange={(event) => setProgressStudentId(event.target.value)} placeholder="Enter Student user ID or profile ID" /></Field>
        <Field label="Override reason"><input className="input" value={progressReason} onChange={(event) => setProgressReason(event.target.value)} placeholder="Reason for Tutor audit record" /></Field>
      </div>
      {progressStudentId && progress.data && <div className="assessment-progress-list">
        {progress.data.progress.map((record) => {
          const assessment = progress.data.assessments.find((item) => item.id === record.assessmentId);
          return <article key={record.assessmentId}><div><strong>{assessment?.title ?? 'Assessment'}</strong><small>{assessment?.kind === 'FINAL_REVIEW' ? 'Final Review' : `Mock Test ${(assessment?.sequenceOrder ?? 0) + 1}`}</small></div><span className={record.completed ? 'assessment-state completed' : record.unlocked ? 'assessment-state unlocked' : 'assessment-state locked'}>{record.completed ? 'Completed' : record.unlocked ? 'Unlocked' : 'Locked'}</span><small>{record.attemptCount} attempt(s) · {record.bestPercentage == null ? 'No score' : `${record.bestPercentage}%`}</small></article>;
        })}
      </div>}
    </div>
    <div className="card"><h2>{editingAssessmentId ? 'Edit draft assessment' : 'Create Your Own Assessment'}</h2><div className="form-grid">
      {!embeddedCourseId && <Field label="Course"><select className="input" value={courseId} onChange={(event) => { setCourseId(event.target.value); setSelectedBankQuestions([]); }}><option value="">Select a course</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></Field>}
      <Field label="Title"><input className="input" value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label="Total marks"><input className="input" type="number" value={totalMarks} onChange={(event) => setTotalMarks(event.target.value)} /></Field>
      <Field label="Pass mark"><input className="input" type="number" value={passMark} onChange={(event) => setPassMark(event.target.value)} /></Field>
      <DurationFields value={durationMinutes} onChange={setDurationMinutes} label="Assessment duration" />
      <Field label="Maximum attempts"><input className="input" type="number" min="1" max="20" value={maxAttempts} onChange={(event) => setMaxAttempts(event.target.value)} /></Field>
      <Field label="Opens at (IST)"><input className="input" type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} /></Field>
      <Field label="Closes at (IST)"><input className="input" type="datetime-local" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} /></Field>
      <Field label="Result release"><select className="input" value={resultReleaseMode} onChange={(event) => setResultReleaseMode(event.target.value as 'IMMEDIATE' | 'MANUAL')}><option value="IMMEDIATE">Immediate</option><option value="MANUAL">Manual</option></select></Field>
      <Field label="Assessment type"><select className="input" value={kind} onChange={(event) => setKind(event.target.value as 'MOCK_TEST' | 'FINAL_REVIEW')}><option value="MOCK_TEST">Mock Test</option><option value="FINAL_REVIEW">Final Review Assessment</option></select></Field>
      {kind === 'MOCK_TEST' && <><Field label="Mock sequence number"><input className="input" type="number" min="0" value={sequenceOrder} onChange={(event) => setSequenceOrder(event.target.value)} /></Field><Field label="Unlock after previous test"><select className="input" value={unlockMode} onChange={(event) => setUnlockMode(event.target.value as 'SUBMIT' | 'PASS')}><option value="SUBMIT">Submitted — unlock immediately</option><option value="PASS">Passed minimum percentage</option></select></Field><Field label="Required passing percentage"><input className="input" type="number" min="0" max="100" value={passingPercentage} onChange={(event) => setPassingPercentage(event.target.value)} /></Field><label className="checkbox-field"><input type="checkbox" checked={sequentialUnlock} onChange={(event) => setSequentialUnlock(event.target.checked)} /> Enable sequential unlocking</label></>}
      {kind === 'FINAL_REVIEW' && <><Field label="Final unlock condition"><select className="input" value={finalUnlockMode} onChange={(event) => setFinalUnlockMode(event.target.value as 'ALL_MOCKS_COMPLETED' | 'ALL_MOCKS_PASSED' | 'MANUAL_APPROVAL')}><option value="ALL_MOCKS_COMPLETED">Completion of all mock tests</option><option value="ALL_MOCKS_PASSED">Passing all mock tests</option><option value="MANUAL_APPROVAL">Manual Tutor approval</option></select></Field></>}
    </div>
      <AssessmentQuestionDocumentField
        teacherBase={teacherBase}
        courseId={courseId}
        testKind={assessmentTab}
        draftAssessments={draftAssessments}
        onCreateDraft={createDraftFromImport}
        onAddToDraft={addImportToDraft}
        assessmentId={editingAssessmentId || undefined}
        document={questionDocument}
        onChange={setQuestionDocument}
        onAppendQuestions={appendImportedAssessmentQuestions}
      />
      <Field label="Write your questions (JSON array; all question types are supported, and the question bank is optional)"><textarea className="input" value={questionsJson} onChange={(event) => setQuestionsJson(event.target.value)} /></Field>
      <Field label="Instructions"><textarea className="input" value={instructions} onChange={(event) => setInstructions(event.target.value)} /></Field>
      <label className="checkbox-field"><input type="checkbox" checked={shuffleQuestions} onChange={(event) => setShuffleQuestions(event.target.checked)} /> Shuffle questions per attempt</label>
      <label className="checkbox-field"><input type="checkbox" checked={shuffleOptions} onChange={(event) => setShuffleOptions(event.target.checked)} /> Shuffle options per attempt</label>
      <label className="checkbox-field"><input type="checkbox" checked={answerReviewAllowed} onChange={(event) => setAnswerReviewAllowed(event.target.checked)} /> Allow answer review after results release</label>
      {bankQuestions.data?.questions.length ? <div><h3>Pick questions from the bank</h3>{bankQuestions.data.questions.map((question) => <label className="checkbox-field" key={question.id}><input type="checkbox" checked={selectedBankQuestions.includes(question.id)} onChange={(event) => setSelectedBankQuestions((current) => event.target.checked ? [...current, question.id] : current.filter((id) => id !== question.id))} />{question.prompt} · {question.marks} mark(s)</label>)}</div> : null}
      <Button disabled={!title || !courseId || create.isPending || !Number.isInteger(Number(durationMinutes)) || Number(durationMinutes) < 1 || Number(durationMinutes) > 1440} onClick={() => create.mutate()}>{create.isPending ? 'Saving…' : editingAssessmentId ? 'Save draft changes' : 'Create Your Own Assessment'}</Button>
      {editingAssessmentId && <Button variant="secondary" onClick={() => { setEditingAssessmentId(''); setOriginalQuestionIds([]); setQuestionDocument(null); }}>Cancel edit</Button>}
    </div>
    {visibleByTab.map((assessment) => {
      const publishStatus = tutorAssessmentStatusAt(assessment, clockNow);
      return <article className="card assessment-progression-card" key={assessment.id}>
      <p className="eyebrow">{assessment.course.code} · {(assessment.kind ?? 'MOCK_TEST') === 'MOCK_TEST' ? 'Mock Test' : 'Final Review'}</p><h2>{assessment.title}</h2>
      <p>{assessment.totalMarks} marks · {assessment.durationMinutes} minutes · {assessment._count?.questions ?? 0} question(s)</p>
      <span className={`assessment-state ${publishStatus === 'DRAFT' ? 'locked' : publishStatus === 'CLOSED' ? 'completed' : 'unlocked'}`}>{publishStatus}</span>
      {assessment.opensAt && <p className="muted">Opens on {formatAssessmentTime(assessment.opensAt)} IST{assessment.closesAt ? ` · Closes on ${formatAssessmentTime(assessment.closesAt)} IST` : ''}</p>}
      <div className="assessment-progression-meta">
        <span className="status-pill">{(assessment.kind ?? 'MOCK_TEST') === 'MOCK_TEST' ? `Mock Test ${String((assessment.sequenceOrder ?? 0) + 1).padStart(2, '0')}` : 'Final Review'}</span>
        {(assessment.kind ?? 'MOCK_TEST') === 'MOCK_TEST' && <span className="muted">{assessment.sequentialUnlock === false ? 'Sequential unlocking disabled' : assessment.unlockMode === 'PASS' ? `Unlock on ${assessment.passingPercentage ?? 60}% pass` : 'Unlock on submission'}</span>}
        {(assessment.kind ?? 'MOCK_TEST') === 'FINAL_REVIEW' && <span className="muted">{assessment.finalUnlockMode === 'ALL_MOCKS_PASSED' ? 'Requires passing all mock tests' : assessment.finalUnlockMode === 'MANUAL_APPROVAL' ? 'Requires manual Tutor approval' : 'Requires completing all mock tests'}</span>}
        {assessment.manuallyLocked && <span className="notice notice-error">Manually locked</span>}
      </div>
      <div className="button-row">{assessment.status === 'DRAFT' && <Button onClick={() => openPublishDialog(assessment)}>Publish Test</Button>}
        {assessment.status === 'DRAFT' && <Button variant="secondary" onClick={() => void editDraft(assessment.id)}>Edit draft</Button>}
        {assessment.status === 'PUBLISHED' && availabilityAt(assessment, clockNow) === 'UPCOMING' && <>
          <Button type="button" variant="secondary" onClick={() => {
            setEditingScheduleId(assessment.id);
            setScheduleOpensAt(utcDateTimeToIstInput(assessment.opensAt));
            setScheduleClosesAt(utcDateTimeToIstInput(assessment.closesAt));
            setScheduleDuration(String(assessment.durationMinutes));
          }}>Edit schedule</Button>
          <Button type="button" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ id: assessment.id, operation: 'unpublish' })}>Unpublish</Button>
        </>}
        {assessment.status === 'PUBLISHED' && availabilityAt(assessment, clockNow) === 'OPEN' && assessment.closesAt && <Button type="button" variant="secondary" onClick={() => {
          setEditingScheduleId(assessment.id);
          setScheduleOpensAt(utcDateTimeToIstInput(assessment.opensAt));
          setScheduleClosesAt(utcDateTimeToIstInput(assessment.closesAt));
          setScheduleDuration(String(assessment.durationMinutes));
        }}>Extend close time</Button>}
        {assessment.status === 'PUBLISHED' && <Button variant="secondary" onClick={() => action.mutate({ id: assessment.id, operation: 'close' })}>Close assessment</Button>}
        {assessment.status === 'CLOSED' && <Button variant="secondary" onClick={() => action.mutate({ id: assessment.id, operation: 'reopen' })}>Reopen assessment</Button>}
        <Button variant="secondary" onClick={() => action.mutate({ id: assessment.id, operation: 'duplicate' })}>Duplicate as new draft</Button>
        <Button variant="secondary" onClick={() => setPreviewAssessmentId(assessment.id)}>Preview as student</Button>
        <Button variant="secondary" onClick={() => setPrintPaperId(assessment.id)}>Print / Manual Paper</Button>
        <Button variant="secondary" onClick={() => setSelectedId(assessment.id)}>View results</Button>
        {assessment.resultReleaseMode === 'MANUAL' && <Button variant="secondary" onClick={() => action.mutate({ id: assessment.id, operation: 'release' })}>Release results</Button>}
      </div>
      {editingScheduleId === assessment.id && <div className="card assessment-schedule-editor">
        <h3>{availabilityAt(assessment, clockNow) === 'UPCOMING' ? 'Edit test schedule' : 'Extend test close time'}</h3>
        <p className="muted">All schedule times are entered and displayed in IST (Asia/Kolkata).</p>
        {availabilityAt(assessment, clockNow) === 'UPCOMING' && <Field label="Opens at (IST)"><input className="input" type="datetime-local" value={scheduleOpensAt} onChange={(event) => setScheduleOpensAt(event.target.value)} /></Field>}
        {availabilityAt(assessment, clockNow) === 'UPCOMING' && <Field label="Duration (minutes)"><input className="input" type="number" min="1" max="1440" value={scheduleDuration} onChange={(event) => setScheduleDuration(event.target.value)} /></Field>}
        <Field label="Closes at (IST)"><input className="input" type="datetime-local" value={scheduleClosesAt} onChange={(event) => setScheduleClosesAt(event.target.value)} /></Field>
        <div className="button-row">
          <Button type="button" disabled={scheduleUpdate.isPending} onClick={() => {
            try {
              const nextClose = istDateTimeInputToUtc(scheduleClosesAt);
              if (availabilityAt(assessment, clockNow) === 'UPCOMING') {
                if (!scheduleOpensAt) throw new Error('Enter the new Opens at time.');
                const nextOpen = istDateTimeInputToUtc(scheduleOpensAt);
                if (new Date(nextOpen).getTime() <= clockNow) throw new Error('Opens at must be in the future.');
                if (new Date(nextClose) <= new Date(nextOpen)) throw new Error('Closes at must be after Opens at.');
                const minutes = Number(scheduleDuration);
                if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Duration must be between 1 and 1440 minutes.');
                if (minutes * 60_000 > new Date(nextClose).getTime() - new Date(nextOpen).getTime()) throw new Error('Duration cannot exceed the opening window.');
                scheduleUpdate.mutate({ id: assessment.id, opensAt: scheduleOpensAt, closesAt: scheduleClosesAt, durationMinutes: minutes });
              } else {
                if (!assessment.closesAt || new Date(nextClose) <= new Date(assessment.closesAt)) {
                  throw new Error('The close time must be later than the current close time.');
                }
                scheduleUpdate.mutate({ id: assessment.id, closesAt: scheduleClosesAt });
              }
            } catch (reason) {
              setError(formatError(reason));
            }
          }}>{scheduleUpdate.isPending ? 'Saving…' : 'Save schedule'}</Button>
          <Button type="button" variant="secondary" onClick={() => setEditingScheduleId('')}>Cancel</Button>
        </div>
      </div>}
      {progressStudentId && <div className="assessment-progression-actions">
        <Button type="button" variant="secondary" disabled={overrideProgress.isPending} onClick={() => overrideProgress.mutate({ assessmentId: assessment.id, unlocked: true })}>Unlock for student</Button>
        <Button type="button" variant="secondary" disabled={overrideProgress.isPending} onClick={() => overrideProgress.mutate({ assessmentId: assessment.id, unlocked: false })}>Lock for student</Button>
        {(assessment.kind ?? 'MOCK_TEST') === 'MOCK_TEST' && <Button type="button" variant="secondary" disabled={overrideProgress.isPending} onClick={() => overrideProgress.mutate({ assessmentId: assessment.id, unlocked: true, restoreSequence: true })}>Restore sequence</Button>}
      </div>}
    </article>;
    })}
    {publishDialogAssessment && <div className="viewer-backdrop" role="presentation"><section className="card assessment-publish-dialog" role="dialog" aria-modal="true" aria-labelledby="publish-test-title">
      <div className="assessment-publish-dialog-heading"><h2 id="publish-test-title">Publish Test</h2><p>Choose the schedule; all times use IST (Asia/Kolkata).</p></div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <div className="form-grid">
        <Field label="Test title"><input className="input" value={publishTitle} onChange={(event) => setPublishTitle(event.target.value)} /></Field>
        <Field label="Course"><input className="input" value={`${publishDialogAssessment.course.code} — ${publishDialogAssessment.course.title}`} readOnly /></Field>
        <Field label="Test type"><input className="input" value={publishDialogAssessment.kind === 'FINAL_REVIEW' ? 'Final Review' : 'Mock Test'} readOnly /></Field>
        <Field label="Duration (minutes)"><input className="input" type="number" min="1" max="1440" value={publishDuration} onChange={(event) => setPublishDuration(event.target.value)} /></Field>
        <Field label="Opens at (IST)"><input className="input" type="datetime-local" value={publishOpensAt} onChange={(event) => setPublishOpensAt(event.target.value)} /></Field>
        <Field label="Closes at (IST)"><input className="input" type="datetime-local" value={publishClosesAt} onChange={(event) => setPublishClosesAt(event.target.value)} /></Field>
      </div>
      <div className="button-row">
        <Button type="button" disabled={publishSchedule.isPending} onClick={submitPublishSchedule}>{publishSchedule.isPending ? 'Publishing…' : 'Publish'}</Button>
        <Button type="button" variant="secondary" disabled={publishSchedule.isPending} onClick={() => setPublishDialogId('')}>Cancel</Button>
      </div>
    </section></div>}
    {successMessage && <Toast message={successMessage} onDismiss={() => setSuccessMessage('')} />}
    {preview.data && <div className="card"><h2>Preview mode: {preview.data.assessment.title}</h2><p>This is a read-only student preview. No attempt is created or saved.</p>
      {preview.data.assessment.questions.map((question, index) => <article className="card" key={question.id}><h3>{index + 1}. {String(question.prompt)}</h3><p>{String(question.type)} · {String(question.marks)} marks</p>
        {Array.isArray(question.options) && <ul>{question.options.map((option, optionIndex) => <li key={optionIndex}>{typeof option === 'string' ? option : JSON.stringify(option)}</li>)}</ul>}
      </article>)}
      <Button variant="secondary" onClick={() => setPreviewAssessmentId('')}>Close preview</Button>
    </div>}
    {printPaperId && preview.data && (
      <div className="dialog-backdrop">
        <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="print-paper-title">
          <div className="viewer-header">
            <div>
              <p className="eyebrow">PRINT &amp; MANUAL EXAM PAPER</p>
              <h2 id="print-paper-title">{preview.data.assessment.title}</h2>
              <p className="muted">
                Total Marks: {preview.data.assessment.totalMarks} · Duration: {preview.data.assessment.durationMinutes} minutes
              </p>
            </div>
            <div className="row-actions">
              <Button type="button" onClick={() => window.print()}>Print Paper</Button>
              <Button type="button" variant="secondary" onClick={() => setPrintPaperId('')}>Close</Button>
            </div>
          </div>
          {preview.data.assessment.instructions && <p>{preview.data.assessment.instructions}</p>}
          <ol className="approval-list">
            {preview.data.assessment.questions.map((q) => {
              const qType = String(q.type ?? '');
              return (
              <li key={q.id} className="card" style={{ padding: '14px' }}>
                <p><strong>{String(q.prompt ?? '')}</strong> <span className="muted">({qType.replace('_', ' ')} · {String(q.marks ?? 0)} marks)</span></p>
                {Array.isArray(q.options) && q.options.length > 0 && (
                  <ul>
                    {q.options.map((opt, idx) => {
                      const label = typeof opt === 'object' && opt !== null
                        ? Object.values(opt as Record<string, unknown>).map((v) => String(v ?? '')).join(' → ')
                        : String(opt);
                      return <li key={idx}>{String.fromCharCode(65 + idx)}. {label}</li>;
                    })}
                  </ul>
                )}
                {(qType === 'DESCRIPTIVE' || qType === 'SHORT_ANSWER' || qType === 'ONE_WORD' || qType === 'TWO_WORD') && (
                  <p className="muted" style={{ borderBottom: '1px dashed var(--border-subtle)', paddingBottom: '22px' }}>Answer space:</p>
                )}
              </li>
              );
            })}
          </ol>
        </section>
      </div>
    )}
    {results.data && <div className="card"><h2>Results: {results.data.assessment.title}</h2><p>Attempts {results.data.summary.attempts} · Average {Number(results.data.summary.average ?? 0).toFixed(1)} · Pass rate {Number(results.data.summary.passRate ?? 0).toFixed(1)}%</p>
      <a className="button button-secondary" href={`/api/learning/teacher/assessments/${selectedId}/results.csv`}>Export results CSV</a>
      <div className="course-list">{results.data.attempts.map((attempt) => <p key={attempt.id}>{attempt.student.name} ({attempt.student.studentProfile?.studentId ?? '—'}) · {attempt.score ?? '—'} · {attempt.passed ? 'Pass' : 'Not passed'} · {attempt.flaggedEvents.length ? 'Flagged' : ''}</p>)}</div>
      <h3>Question analysis and regrade</h3>{results.data.questionAnalysis.map((item) => <div key={item.questionId}><p>{item.prompt}: {item.averagePercent.toFixed(1)}% average</p>
        <div className="button-row"><Button variant="secondary" onClick={() => setRegradeQuestionId(item.questionId)}>Regrade this question</Button>
          {regradeQuestionId === item.questionId && <><input className="input" aria-label="New correct answer (JSON)" value={regradeAnswer} onChange={(event) => setRegradeAnswer(event.target.value)} /><Button onClick={() => {
            void api(`${teacherBase}/assessments/${selectedId}/results/regrade`, { method: 'POST', body: JSON.stringify({ questionId: item.questionId, correctAnswer: parseJsonOrText(regradeAnswer) }) })
              .then(() => results.refetch()).catch((reason: unknown) => setError(formatError(reason)));
          }}>Apply audited regrade</Button></>}
        </div></div>)}
    </div>}
  </section></div>;
}

export function StudentPracticePage({ embeddedCourseId }: { embeddedCourseId?: string } = {}) {
  const { user } = useAuth();
  const courses = useStudentCourses();
  const sessionStorageKey = `jll-practice-active:${user?.id ?? 'anonymous'}:${embeddedCourseId ?? 'all'}`;
  const [courseId, setCourseId] = useState(embeddedCourseId ?? '');
  const [topicId, setTopicId] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [count, setCount] = useState('10');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState('');
  const [answer, setAnswer] = useState<unknown>('');
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [practiceSeconds, setPracticeSeconds] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const courseDetails = useQuery({
    queryKey: ['student', 'course', 'practice-topics', courseId],
    queryFn: () => api<{ course: { topics: Array<{ id: string; title: string }> } }>(`/student/courses/${courseId}`),
    enabled: Boolean(courseId),
  });
  const history = useQuery({ queryKey: ['learning', 'practice-history', embeddedCourseId], queryFn: () => api<{ sessions: Array<{
    id: string; course: Course; practiceSet: { title: string } | null; score: number; maxScore: number;
    percentage: number; totalQuestions: number; answeredCount: number; createdAt: string; completedAt: string | null;
    status: string; timeTakenSeconds: number | null; topic: string; difficulty: string;
  }> }>(`/learning/student/practice/history${embeddedCourseId ? `?courseId=${encodeURIComponent(embeddedCourseId)}` : ''}`) });
  const practiceSets = useQuery({
    queryKey: ['learning', 'student-practice-sets', embeddedCourseId],
    queryFn: () => api<{ practiceSets: PracticeSetSummary[] }>(`/learning/student/practice-sets${embeddedCourseId ? `?courseId=${encodeURIComponent(embeddedCourseId)}` : ''}`),
  });
  const removeActiveSession = () => {
    try {
      window.sessionStorage.removeItem(sessionStorageKey);
    } catch (reason) {
      setError(formatError(reason));
    }
  };
  const handleStart = (next: PracticeSession) => {
    setSession(next);
    setPracticeSeconds(next.remainingSeconds);
    setAnswer('');
    setFeedback('');
    setError('');
    if (next.session.status === 'IN_PROGRESS') {
      try {
        window.sessionStorage.setItem(sessionStorageKey, next.session.id);
      } catch (reason) {
        setError(formatError(reason));
      }
    } else {
      removeActiveSession();
    }
  };
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    let savedSessionId: string | null;
    try {
      savedSessionId = window.sessionStorage.getItem(sessionStorageKey);
    } catch (reason) {
      setError(formatError(reason));
      return;
    }
    if (!savedSessionId) return;
    void api<PracticeSession>(`/learning/student/practice-sessions/${savedSessionId}`)
      .then((saved) => {
        if (!active) return;
        if (saved.session.status !== 'IN_PROGRESS') {
          try {
            window.sessionStorage.removeItem(sessionStorageKey);
          } catch (reason) {
            setError(formatError(reason));
          }
        }
        setSession(saved);
        setPracticeSeconds(saved.remainingSeconds);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 404) {
          try {
            window.sessionStorage.removeItem(sessionStorageKey);
          } catch (storageError) {
            setError(formatError(storageError));
          }
          return;
        }
        setError(formatError(reason));
      });
    return () => { active = false; };
  }, [sessionStorageKey, user?.id]);
  const start = useMutation({
    mutationFn: () => api<PracticeSession>('/learning/student/practice/start', { method: 'POST', body: JSON.stringify({
      courseId, count: Number(count), ...(topicId ? { topicId } : {}), ...(difficulty ? { difficulty } : {}),
      ...(timeLimitMinutes ? { timeLimitSeconds: Number(timeLimitMinutes) * 60 } : {}),
    }) }),
    onSuccess: handleStart,
    onError: (reason) => setError(formatError(reason)),
  });
  const startSet = useMutation({
    mutationFn: (id: string) => api<PracticeSession>(`/learning/student/practice-sets/${id}/start`, { method: 'POST' }),
    onSuccess: handleStart,
    onError: (reason) => setError(formatError(reason)),
  });
  const submit = useMutation({
    mutationFn: () => api<{ isCorrect: boolean; correctAnswer: unknown; explanation: string | null; next: PracticeSession }>(`/learning/student/practice-sessions/${session!.session.id}/answers`, {
      method: 'POST', body: JSON.stringify({ questionId: session!.question!.id, answer }),
    }),
    onSuccess: async (result) => {
      setFeedback(`${result.isCorrect ? 'Correct.' : 'Not quite.'} Answer: ${JSON.stringify(result.correctAnswer)}${result.explanation ? ` — ${result.explanation}` : ''}`);
      setSession(result.next); setPracticeSeconds(result.next.remainingSeconds); setAnswer('');
      if (result.next.session.status !== 'IN_PROGRESS') removeActiveSession();
      await history.refetch();
    },
    onError: (reason) => setError(formatError(reason)),
  });
  useEffect(() => {
    if (practiceSeconds === null || practiceSeconds <= 0 || !session || session.session.status !== 'IN_PROGRESS') return;
    const timer = window.setInterval(() => setPracticeSeconds((value) => value === null ? null : Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [practiceSeconds, session, session?.session.id, session?.session.status]);
  useEffect(() => {
    if (practiceSeconds !== 0 || !session || session.session.status !== 'IN_PROGRESS') return;
    void api<PracticeSession>(`/learning/student/practice-sessions/${session.session.id}`)
      .then((next) => { setSession(next); setPracticeSeconds(next.remainingSeconds); })
      .catch((reason: unknown) => setError(formatError(reason)));
  }, [practiceSeconds, session, session?.session.id, session?.session.status]);
  useEffect(() => {
    if (!session || session.session.status !== 'IN_PROGRESS') return;
    const refreshFromServer = () => {
      void api<PracticeSession>(`/learning/student/practice-sessions/${session.session.id}`)
        .then((next) => { setSession(next); setPracticeSeconds(next.remainingSeconds); })
        .catch((reason: unknown) => setError(formatError(reason)));
    };
    window.addEventListener('online', refreshFromServer);
    return () => window.removeEventListener('online', refreshFromServer);
  }, [session]);
  const openHistorySession = async (id: string) => {
    setLoadingHistoryId(id);
    setError('');
    try {
      const saved = await api<PracticeSession>(`/learning/student/practice-sessions/${id}`);
      setSession(saved);
      setPracticeSeconds(saved.remainingSeconds);
      setAnswer('');
      setFeedback('');
      if (saved.session.status === 'IN_PROGRESS') {
        try {
          window.sessionStorage.setItem(sessionStorageKey, saved.session.id);
        } catch (reason) {
          setError(formatError(reason));
        }
      } else {
        removeActiveSession();
      }
    } catch (reason) {
      setError(formatError(reason));
    } finally {
      setLoadingHistoryId('');
    }
  };
  const content = <section className="portal-content">
    {!embeddedCourseId && <PageHeader title="Practice Q/A" backTo="/student/courses" breadcrumbs={['My Course', 'Practice Q/A']} />}
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    {!session && <>
      <section className="practice-sets-section"><h2>Published Practice Sets</h2>{practiceSets.isError && <p className="notice notice-error" role="alert">{formatError(practiceSets.error)}</p>}<div className="practice-set-list">{practiceSets.data?.practiceSets.map((set) => <article className="card practice-set-card" key={set.id}><div><p className="eyebrow">{set.course.code} · {set.topic} · {set.difficulty}</p><h3>{set.title}</h3><p className="muted">{set.questionCount} questions · {set.timeLimitMinutes ? `${set.timeLimitMinutes} minute time limit` : 'No time limit'}</p></div>{set.locked ? <Link className="button" to={courseId ? `/student/payments?courseId=${encodeURIComponent(courseId)}` : '/student/payments'}>Pay My Fee</Link> : <Button type="button" disabled={startSet.isPending} onClick={() => startSet.mutate(set.id)}>{startSet.isPending ? 'Starting…' : 'Start set'}</Button>}</article>)}</div>{practiceSets.data && !practiceSets.data.practiceSets.length && <p className="empty-state card">No published sets are available for this course yet.</p>}</section>
      <div className="card"><h2>Random practice</h2><div className="form-grid">
      {!embeddedCourseId && <Field label="Enrolled course"><select className="input" value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">Select a course</option>{courses.data?.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></Field>}
      <Field label="Topic"><select className="input" value={topicId} onChange={(event) => setTopicId(event.target.value)}><option value="">All topics</option>{courseDetails.data?.course.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></Field>
      <Field label="Difficulty"><select className="input" value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="">Mixed difficulty</option>{['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((value) => <option key={value}>{value}</option>)}</select></Field>
      <Field label="Number of questions"><input className="input" type="number" min="1" max="50" value={count} onChange={(event) => setCount(event.target.value)} /></Field>
      <Field label="Optional timer (minutes)"><input className="input" type="number" min="1" max="120" value={timeLimitMinutes} onChange={(event) => setTimeLimitMinutes(event.target.value)} placeholder="No limit" /></Field>
    </div><Button disabled={!courseId || start.isPending} onClick={() => start.mutate()}>Start random practice</Button></div>
    </>}
    {session && <div className="card practice-session-card"><p className="eyebrow">{session.session.practiceSet?.title ?? 'Practice session'} · {session.session.status === 'IN_PROGRESS' ? `Question ${session.session.answeredCount + (session.question ? 1 : 0)} of ${session.session.totalQuestions}${practiceSeconds !== null ? ` · ${Math.floor(practiceSeconds / 60)}:${String(practiceSeconds % 60).padStart(2, '0')} remaining` : ''}` : 'Completed'}</p>
      {practiceSeconds !== null && practiceSeconds > 0 && practiceSeconds <= 300 && <p className="notice notice-warning" role="status">Only {Math.ceil(practiceSeconds / 60)} minute(s) remain. Your saved answers will be submitted when time expires.</p>}
      {practiceSeconds === 0 && session.session.status === 'IN_PROGRESS' && <p className="notice notice-warning" role="status">Time has expired. Saving your results…</p>}
      {session.question ? <><h2>{session.question.prompt}</h2>
        <PracticeAnswerInput question={session.question} value={answer} onChange={setAnswer} />
        {feedback && <p className="notice">{feedback}</p>}<Button disabled={!hasAnswer(answer) || submit.isPending || practiceSeconds === 0} onClick={() => submit.mutate()}>{submit.isPending ? 'Checking…' : 'Check answer'}</Button>
      </> : <><h2>Practice results</h2>{feedback && <p className="notice">{feedback}</p>}
        <div className="practice-result-grid">
          <p><strong>{session.summary.totalQuestions}</strong><span>Total questions</span></p>
          <p><strong>{session.summary.correctCount}</strong><span>Correct</span></p>
          <p><strong>{session.summary.incorrectCount}</strong><span>Incorrect</span></p>
          <p><strong>{session.summary.unansweredCount}</strong><span>Unanswered</span></p>
          <p><strong>{session.summary.score}/{session.summary.maxScore}</strong><span>Total marks</span></p>
          <p><strong>{session.summary.percentage}%</strong><span>{session.summary.performanceLevel}</span></p>
          <p><strong>{Math.floor(session.summary.timeTakenSeconds / 60)}:{String(session.summary.timeTakenSeconds % 60).padStart(2, '0')}</strong><span>Time taken</span></p>
        </div>
        <p>Topics to review: {session.summary.weakTopics.length ? session.summary.weakTopics.join(', ') : 'None identified yet.'}</p>
        {session.summary.review?.length ? <section className="practice-review"><h3>Question review</h3>{session.summary.review.map((item, index) => <details className="practice-review-item" key={item.question.id}>
          <summary>{index + 1}. {item.question.prompt} · {item.isCorrect ? 'Correct' : item.submittedAnswer === null ? 'Unanswered' : 'Incorrect'} · {item.score}/{item.question.marks} marks</summary>
          <p><strong>Your answer:</strong> {practiceAnswerLabel(item.submittedAnswer)}</p>
          <p><strong>Correct answer:</strong> {practiceAnswerLabel(item.correctAnswer)}</p>
          {item.explanation && <p><strong>Explanation:</strong> {item.explanation}</p>}
        </details>)}</section> : null}
        <Button onClick={() => { setSession(null); setFeedback(''); setError(''); }}>Start another practice</Button>
      </>}
    </div>}
    <div className="card practice-history"><h2>Practice history</h2>
      {history.error && <p className="notice notice-error" role="alert">{formatError(history.error)}</p>}
      {history.data?.sessions.map((item) => <article className="practice-history-item" key={item.id}>
        <div><h3>{item.practiceSet?.title ?? 'Random practice'} · {item.course.code}</h3>
          <p>{item.topic || 'Mixed topics'} · {item.difficulty || 'Legacy attempt'} · {item.answeredCount}/{item.totalQuestions} answered · {item.score}/{item.maxScore} marks · {item.percentage}%{item.timeTakenSeconds !== null ? ` · ${Math.floor(item.timeTakenSeconds / 60)}m ${item.timeTakenSeconds % 60}s` : ''}</p>
          <p className="muted">{new Date(item.createdAt).toLocaleString()} · {item.status === 'COMPLETED' ? 'Completed' : 'In progress'}</p>
        </div>
        <Button variant="secondary" disabled={loadingHistoryId === item.id} onClick={() => void openHistorySession(item.id)}>{loadingHistoryId === item.id ? 'Loading…' : item.status === 'COMPLETED' ? 'Review attempt' : 'Resume attempt'}</Button>
      </article>)}
      {history.data && history.data.sessions.length === 0 && <p className="empty-state">No practice attempts yet.</p>}
    </div>
  </section>;
  return embeddedCourseId ? content : <div className="portal-layout"><PortalSidebar role={user?.role ?? 'STUDENT'} />{content}</div>;
}

export function StudentAssessmentsPage({ embeddedCourseId }: { embeddedCourseId?: string } = {}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'UPCOMING' | 'OPEN' | 'COMPLETED'>('UPCOMING');
  const [assessmentKindTab, setAssessmentKindTab] = useState<'MOCK_TEST' | 'FINAL_REVIEW'>('MOCK_TEST');
  const [clockNow, setClockNow] = useState(Date.now());
  const [reviewAssessmentId, setReviewAssessmentId] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const query = useQuery({
    queryKey: ['learning', 'student-assessments', embeddedCourseId, assessmentKindTab],
    queryFn: async () => {
      const queryString = new URLSearchParams({ type: assessmentKindTab === 'MOCK_TEST' ? 'mock' : 'final' });
      const result = await api<{ assessments: Assessment[]; serverNow: string }>(
        embeddedCourseId
          ? `/student/courses/${embeddedCourseId}/assessments?${queryString}`
          : '/learning/student/assessments',
      );
      return { ...result, clientReceivedAt: Date.now() };
    },
  });
  const review = useQuery({
    queryKey: ['learning', 'student-assessment-review', reviewAssessmentId],
    queryFn: () => api<AssessmentReview>(`/student/assessments/${reviewAssessmentId}/review`),
    enabled: Boolean(reviewAssessmentId),
  });
  const start = useMutation({
    mutationFn: (id: string) => api<{ attempt: Attempt }>(`/learning/student/assessments/${id}/attempts`, { method: 'POST' }),
    onSuccess: ({ attempt }) => navigate(`/student/assessment/${attempt.id}`, {
      state: { returnTo: embeddedCourseId ? `/student/courses/${embeddedCourseId}/assessments` : '/student/courses' },
    }),
  });
  const parsedServerTime = query.data ? Date.parse(query.data.serverNow) : Number.NaN;
  const serverNow = query.data && Number.isFinite(parsedServerTime)
    ? clockNow + (parsedServerTime - query.data.clientReceivedAt)
    : clockNow;
  const assessments = query.data?.assessments.map((item) => ({
    ...item,
    availability: availabilityAt(item, serverNow),
  })).filter((item) => {
    if ((item.kind ?? 'MOCK_TEST') !== assessmentKindTab) return false;
    const hasSubmittedAttempt = item.attempts?.some((attempt) => attempt.status !== 'IN_PROGRESS') ?? false;
    const state = hasSubmittedAttempt || item.availability === 'CLOSED'
      ? 'COMPLETED'
      : item.availability === 'UPCOMING'
        ? 'UPCOMING'
        : 'OPEN';
    return state === tab;
  }) ?? [];
  const content = <section className="portal-content">
    {!embeddedCourseId && <PageHeader title="My Assessment" backTo="/student/courses" breadcrumbs={['My Course', 'Assessments']} />}
    <div className="assessment-kind-tabs" role="tablist" aria-label="Assessment type">
      <Button type="button" variant={assessmentKindTab === 'MOCK_TEST' ? 'primary' : 'secondary'} onClick={() => setAssessmentKindTab('MOCK_TEST')}>Mock Tests</Button>
      <Button type="button" variant={assessmentKindTab === 'FINAL_REVIEW' ? 'primary' : 'secondary'} onClick={() => setAssessmentKindTab('FINAL_REVIEW')}>Final Review Assessment</Button>
    </div>
    <div className="button-row">{(['UPCOMING', 'OPEN', 'COMPLETED'] as const).map((value) => <Button key={value} variant={tab === value ? 'primary' : 'secondary'} onClick={() => setTab(value)}>{value[0] + value.slice(1).toLowerCase()}</Button>)}</div>
    {query.error && <p className="notice notice-error" role="alert">{formatError(query.error)}</p>}
    {assessments.length > 0 && <div className={assessmentKindTab === 'MOCK_TEST' ? 'mock-progress-map' : 'assessment-student-list'}>
      {[...assessments].sort((a, b) => (a.sequenceOrder ?? 0) - (b.sequenceOrder ?? 0)).map((assessment, index) => {
        const completedAttempts = assessment.attempts?.filter((attempt) => attempt.status !== 'IN_PROGRESS') ?? [];
        const activeAttempt = assessment.attempts?.some((attempt) => attempt.status === 'IN_PROGRESS') ?? false;
        const completed = completedAttempts.length > 0;
        const missed = !completed && !activeAttempt && assessment.availability === 'CLOSED';
        const scheduleLocked = assessment.availability === 'UPCOMING';
        const progressionLocked = assessment.progressionLocked === true;
        const locked = progressionLocked || scheduleLocked || assessment.locked === true;
        const canStart = assessment.availability === 'OPEN' && !locked && completedAttempts.length < assessment.maxAttempts;
        const badge = missed ? 'Missed' : completed ? 'Completed' : scheduleLocked ? 'Locked' : assessment.availability === 'CLOSED' ? 'Closed' : 'Open';
        return <article key={assessment.id} className={`mock-level-card ${completed ? 'completed' : locked ? 'locked' : 'unlocked'} ${scheduleLocked ? 'scheduled-locked' : ''}`}>
          <span className="mock-level-index">{assessmentKindTab === 'MOCK_TEST' ? `Mock Test ${String((assessment.sequenceOrder ?? index) + 1).padStart(2, '0')}` : 'Final Review'}</span>
          <div className={`mock-level-lock ${completed ? 'is-completed' : locked ? 'is-locked' : 'is-unlocked'}`} aria-label={badge}>{completed ? '✓' : locked ? '🔒' : '◆'}</div>
          <h2>{assessment.title}</h2>
          <p>{assessment.course.code} · {assessment.totalMarks} marks · {assessment.durationMinutes} minutes · {assessment.attempts?.length ?? 0}/{assessment.maxAttempts} attempts</p>
          {assessment.opensAt && scheduleLocked && <p className="assessment-countdown">🔒 Locked · Opens on {formatAssessmentTime(assessment.opensAt)} IST · <span>Opens in {assessmentCountdown(assessment.opensAt, serverNow)}</span></p>}
          {assessment.closesAt && assessment.availability === 'OPEN' && <p className="muted">Closes on {formatAssessmentTime(assessment.closesAt)} IST</p>}
          <span className={`mock-level-state ${missed ? 'is-missed' : ''}`}>{badge}</span>
          {assessment.locked && <Link className="button" to={embeddedCourseId ? `/student/payments?courseId=${encodeURIComponent(embeddedCourseId)}` : '/student/payments'}>Pay My Fee</Link>}
          {!completed && !missed && <Button disabled={start.isPending || !canStart} onClick={() => start.mutate(assessment.id)}>{activeAttempt ? 'Resume Test' : 'Start Test'}</Button>}
          {missed && <p className="muted">This test closed before you started an attempt.</p>}
          {completedAttempts.map((attempt) => <div className="assessment-attempt-summary" key={attempt.id}>
            <p><strong>{attempt.score ?? '—'}/{assessment.totalMarks}</strong> · {attempt.percentage == null ? 'Score pending' : `${attempt.percentage}%`} · Attempted {formatAssessmentTime(attempt.submittedAt ?? attempt.startedAt ?? '')} IST</p>
            <div className="button-row">
              <Button type="button" variant="secondary" onClick={() => setReviewAssessmentId(assessment.id)}>View Answers</Button>
              {attempt.submittedAt && <Link className="button button-secondary" to={`/student/assessment/${attempt.id}/result`} state={{ returnTo: embeddedCourseId ? `/student/courses/${embeddedCourseId}/assessments` : '/student/courses' }}>View result</Link>}
              {attempt.passed && assessmentKindTab === 'FINAL_REVIEW' && <Link className="button button-secondary" to="/student/certificates">Collect certificate</Link>}
            </div>
          </div>)}
          {missed && <Button type="button" variant="secondary" onClick={() => setReviewAssessmentId(assessment.id)}>View Answers</Button>}
          {completed && canStart && <Button disabled={start.isPending} onClick={() => start.mutate(assessment.id)}>Reattempt Test</Button>}
        </article>;
      })}
    </div>}
    {assessments.length === 0 && query.data && <div className="card empty-state"><h2>{tab === 'UPCOMING' ? 'No upcoming tests' : tab === 'OPEN' ? 'No open tests' : 'No completed tests yet'}</h2><p>Published tests for this course will appear here when they match this status.</p></div>}
    {reviewAssessmentId && <div className="viewer-backdrop" role="presentation"><section className="card assessment-review-dialog" role="dialog" aria-modal="true" aria-labelledby="assessment-review-title">
      <PageHeader title="View Answers" backTo={embeddedCourseId ? `/student/courses/${embeddedCourseId}/assessments` : '/student/courses'} breadcrumbs={['My Assessment', 'Review']} onBack={() => setReviewAssessmentId('')} />
      {review.isPending && <p className="loading" role="status">Loading answer review…</p>}
      {review.isError && <p className="notice notice-error" role="alert">{formatError(review.error)}</p>}
      {review.data && <div>
        <h2 id="assessment-review-title">{review.data.assessment.title}</h2>
        {review.data.missed ? <p className="notice notice-info">Missed test — answers are available because the test has closed.</p> : <p>{review.data.attempt?.score}/{review.data.assessment.totalMarks} · {review.data.attempt?.percentage}% · Attempted {formatAssessmentTime(review.data.attempt?.submittedAt ?? review.data.attempt?.startedAt ?? '')} IST</p>}
        {review.data.questions.map((question, index) => <article className="card assessment-review-question" key={question.id}>
          <h3>{index + 1}. {question.prompt}</h3>
          <p>Your answer: {formatReviewAnswer(question.studentAnswer)}</p>
          <p>Correct answer: {formatReviewAnswer(question.correctAnswer)}</p>
          <p className={question.isCorrect === true ? 'assessment-answer-correct' : question.isCorrect === false ? 'assessment-answer-incorrect' : 'muted'}>{question.isCorrect === null ? 'Not answered' : question.isCorrect ? '✓ Correct' : '✗ Incorrect'} · {question.score}/{question.marks} marks</p>
          <p>{question.explanation || 'No explanation provided.'}</p>
        </article>)}
      </div>}
      <Button type="button" variant="secondary" onClick={() => setReviewAssessmentId('')}>Back to assessments</Button>
    </section></div>}
  </section>;
  return embeddedCourseId ? content : <div className="portal-layout"><PortalSidebar role={user?.role ?? 'STUDENT'} />{content}</div>;
}

export function StudentAssessmentAttemptPage() {
  const { attemptId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = assessmentReturnTo(location.state);
  const queryClient = useQueryClient();
  const expiresAt = useRef<number | null>(null);
  const autoSubmittedAttemptId = useRef('');
  const [seconds, setSeconds] = useState(0);
  const [unlockCelebration, setUnlockCelebration] = useState<{ score: number | null; percentage: number | null; passed: boolean; nextTestUnlocked: boolean } | null>(null);
  const query = useQuery({
    queryKey: ['learning', 'attempt', attemptId],
    queryFn: () => api<{ attempt: Attempt }>(`/learning/student/attempts/${attemptId}`),
    enabled: Boolean(attemptId),
    refetchInterval: (current) => current.state.data?.attempt.status === 'IN_PROGRESS' ? 15_000 : false,
  });
  const attempt = query.data?.attempt;
  const attemptStatus = attempt?.status;
  const attemptRemainingSeconds = attempt?.remainingSeconds;
  const questionDocumentViewer = useQuery({
    queryKey: ['learning', 'attempt-question-document', attemptId, attempt?.assessment.questionDocument?.id],
    queryFn: () => api<{ viewer: { pageCount: number } }>(`/learning/student/attempts/${encodeURIComponent(attemptId)}/question-document/viewer`),
    enabled: Boolean(attempt?.status === 'IN_PROGRESS' && attempt.assessment.questionDocument?.id),
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: ({ questionId, answer }: { questionId: string; answer: string }) => api(`/learning/student/attempts/${attemptId}/answers`, { method: 'PUT', body: JSON.stringify({ questionId, answer: parseJsonOrText(answer) }) }),
  });
  const submit = useMutation({
    mutationFn: () => api(`/learning/student/attempts/${attemptId}/submit`, { method: 'POST' }),
    onSuccess: async (response: unknown) => {
      await queryClient.invalidateQueries({ queryKey: ['learning', 'attempt', attemptId] });
      await queryClient.invalidateQueries({ queryKey: ['learning', 'student', 'assessments'] });
      const body = response as { attempt?: { score?: number | null; percentage?: number | null; passed?: boolean | null; nextTestUnlocked?: boolean } } | undefined;
      setUnlockCelebration({
        score: body?.attempt?.score ?? null,
        percentage: body?.attempt?.percentage ?? null,
        passed: body?.attempt?.passed === true,
        nextTestUnlocked: body?.attempt?.nextTestUnlocked === true,
      });
    },
    onError: () => { autoSubmittedAttemptId.current = ''; },
  });
  useEffect(() => {
    if (attemptRemainingSeconds === undefined) return;
    setSeconds(attemptRemainingSeconds);
    expiresAt.current = Date.now() + attemptRemainingSeconds * 1000;
  }, [attempt?.id, attemptRemainingSeconds]);
  const submitAttemptMutation = submit.mutate;
  useEffect(() => {
    if (attemptStatus !== 'IN_PROGRESS') return;
    const timer = window.setInterval(() => {
      setSeconds(expiresAt.current === null ? 0 : Math.max(0, Math.ceil((expiresAt.current - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [attemptStatus, attemptId, submitAttemptMutation]);
  useEffect(() => {
    if (attemptStatus === 'IN_PROGRESS' && seconds === 0 && expiresAt.current !== null &&
      Date.now() >= expiresAt.current && autoSubmittedAttemptId.current !== attemptId) {
      autoSubmittedAttemptId.current = attemptId;
      submitAttemptMutation();
    }
  }, [attemptStatus, seconds, attemptId, submitAttemptMutation]);
  const refetchAttempt = query.refetch;
  useEffect(() => {
    const refreshFromServer = () => { void refetchAttempt(); };
    window.addEventListener('online', refreshFromServer);
    return () => window.removeEventListener('online', refreshFromServer);
  }, [refetchAttempt]);
  useEffect(() => {
    const events = ['copy', 'paste', 'contextmenu'] as const;
    const logEvent = (event: Event) => {
      const eventType = event.type === 'contextmenu' ? 'CONTEXT_MENU' : event.type.toUpperCase();
      void api(`/learning/student/attempts/${attemptId}/events`, { method: 'POST', body: JSON.stringify({ eventType }) });
    };
    const logVisibility = () => { if (document.hidden) void api(`/learning/student/attempts/${attemptId}/events`, { method: 'POST', body: JSON.stringify({ eventType: 'TAB_SWITCH' }) }); };
    events.forEach((name) => document.addEventListener(name, logEvent));
    document.addEventListener('visibilitychange', logVisibility);
    return () => { events.forEach((name) => document.removeEventListener(name, logEvent)); document.removeEventListener('visibilitychange', logVisibility); };
  }, [attemptId]);
  const formattedTime = `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  if (query.error) return <section className="portal-content"><PageHeader title="Assessment unavailable" backTo={returnTo} /><p className="notice notice-error">{formatError(query.error)}</p></section>;
  return <div className="portal-layout"><PortalSidebar role="STUDENT" /><section className="portal-content">
    {unlockCelebration && <div className="assessment-celebration-backdrop" role="presentation"><section className="assessment-celebration-popup" role="dialog" aria-modal="true" aria-label={unlockCelebration.nextTestUnlocked ? 'Mock test unlocked' : 'Assessment completed'}>
      <div className="assessment-celebration-stars" aria-hidden="true"><span>★</span><span>★</span><span>★</span></div>
      <p className="eyebrow">Assessment completed</p>
      <h2>{unlockCelebration.passed ? 'Congratulations!' : 'Assessment Submitted'}</h2>
      <p>
        {unlockCelebration.nextTestUnlocked
          ? 'You have unlocked your next Mock Test!'
          : unlockCelebration.passed
            ? 'You passed this assessment!'
            : 'You did not reach the passing score yet. Reattempt this test and pass to unlock the next test.'}
      </p>
      <div className="assessment-celebration-score"><strong>{unlockCelebration.score ?? '—'}</strong><span>{unlockCelebration.percentage == null ? 'Score' : `${unlockCelebration.percentage}%`}</span></div>
      <Button onClick={() => navigate(`/student/assessment/${attemptId}/result`, { replace: true, state: { returnTo } })}>Continue</Button>
    </section></div>}
    <PageHeader title={attempt?.assessment.title ?? 'Assessment'} backTo={returnTo} hasUnsavedChanges={attempt?.status === 'IN_PROGRESS'} breadcrumbs={['My Course', 'Assessments', 'In progress']} />
    {attempt && <><p className="eyebrow">Server timer · {formattedTime} remaining · {attempt.assessment.totalMarks} marks</p>
      {attempt.assessment.questionDocument && attempt.status === 'IN_PROGRESS' && <section className="card">
        <h2>Uploaded question document</h2>
        <p className="muted">{attempt.assessment.questionDocument.originalName} · watermarked, view-only pages. Browser controls cannot prevent operating-system screenshots or external recording.</p>
        {questionDocumentViewer.isError && <p className="notice notice-error" role="alert">{formatError(questionDocumentViewer.error)}</p>}
        {questionDocumentViewer.isPending && <p className="loading" role="status">Preparing the protected document…</p>}
        {questionDocumentViewer.data && <ProtectedDocumentViewer
          pageCount={questionDocumentViewer.data.viewer.pageCount}
          pageUrlBase={`/learning/student/attempts/${encodeURIComponent(attemptId)}/question-document/pages`}
        />}
      </section>}
      {attempt.status === 'IN_PROGRESS' && seconds > 0 && seconds <= 300 && <p className="notice notice-warning" role="status">Only {Math.ceil(seconds / 60)} minute(s) remain. Your answers are saved as you go.</p>}
      {submit.isError && <p className="notice notice-error" role="alert">{formatError(submit.error)}. Reconnect and retry submission; the server will retain the original expiry time.</p>}
      {save.isError && <p className="notice notice-error" role="alert">{formatError(save.error)}. Reconnect to save your latest answer.</p>}
      {attempt.status === 'IN_PROGRESS' ? attempt.questions.map((question, index) => {
        const rawAnswer = answers[question.id] ?? question.answer;
        const matchPairs = Array.isArray(question.options)
          ? question.options
              .map((opt) => {
                if (opt && typeof opt === 'object' && 'left' in opt) return opt as { left?: string; right?: string };
                if (typeof opt === 'string' && opt.trim().startsWith('{')) {
                  try {
                    const parsed = JSON.parse(opt) as { left?: string; right?: string };
                    if (parsed && typeof parsed === 'object' && 'left' in parsed) return parsed;
                  } catch {
                    return null;
                  }
                }
                return null;
              })
              .filter((o): o is { left?: string; right?: string } => Boolean(o))
          : [];
        const stringOptions = Array.isArray(question.options) && matchPairs.length === 0
          ? question.options.map((o) => String(o))
          : [];

        return (
          <article className="card" key={question.id}>
            <p className="eyebrow">Question {index + 1} · {question.marks} mark{question.marks === 1 ? '' : 's'}</p>
            <h2>{question.prompt}</h2>
            {matchPairs.length > 0 ? (() => {
              const currentMap: Record<string, string> = (() => {
                if (rawAnswer && typeof rawAnswer === 'object' && !Array.isArray(rawAnswer)) return rawAnswer as Record<string, string>;
                if (typeof rawAnswer === 'string') {
                  try { return JSON.parse(rawAnswer) as Record<string, string>; } catch { return {}; }
                }
                return {};
              })();
              const rightChoices = [...new Set(matchPairs.map((p) => String(p.right ?? '')))].sort();
              return (
                <div className="match-following-grid">
                  {matchPairs.map((pair, pIdx) => {
                    const leftKey = String(pair.left ?? '');
                    return (
                      <div key={pIdx} className="match-following-row">
                        <strong>{leftKey}</strong>
                        <select
                          className="input"
                          aria-label={`Match for ${leftKey}`}
                          value={currentMap[leftKey] ?? ''}
                          onChange={(event) => {
                            const updated = JSON.stringify({ ...currentMap, [leftKey]: event.target.value });
                            setAnswers((current) => ({ ...current, [question.id]: updated }));
                            save.mutate({ questionId: question.id, answer: updated });
                          }}
                        >
                          <option value="">Select match…</option>
                          {rightChoices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                        </select>
                      </div>
                    );
                  })}
                </div>
              );
            })() : stringOptions.length > 0 && question.type === 'MCQ_MULTIPLE' ? (() => {
              const selectedList: string[] = Array.isArray(rawAnswer)
                ? rawAnswer.map(String)
                : typeof rawAnswer === 'string' && rawAnswer
                  ? (() => { try { const p = JSON.parse(rawAnswer); return Array.isArray(p) ? p.map(String) : [rawAnswer]; } catch { return [rawAnswer]; } })()
                  : [];
              return (
                <div className="approval-list">
                  {stringOptions.map((opt, oIdx) => {
                    const checked = selectedList.includes(opt);
                    return (
                      <label key={oIdx} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = JSON.stringify(checked ? selectedList.filter((item) => item !== opt) : [...selectedList, opt]);
                            setAnswers((current) => ({ ...current, [question.id]: next }));
                            save.mutate({ questionId: question.id, answer: next });
                          }}
                        />
                        <span>{opt}</span>
                      </label>
                    );
                  })}
                </div>
              );
            })() : stringOptions.length > 0 ? (
              <div className="approval-list">
                {stringOptions.map((opt, oIdx) => (
                  <label key={oIdx} className="checkbox-row">
                    <input
                      type="radio"
                      name={`question-${question.id}`}
                      checked={String(rawAnswer ?? '') === opt}
                      onChange={() => {
                        setAnswers((current) => ({ ...current, [question.id]: opt }));
                        save.mutate({ questionId: question.id, answer: opt });
                      }}
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <Field label="Your answer">
                <textarea
                  className="input"
                  value={typeof rawAnswer === 'string' ? rawAnswer : rawAnswer == null ? '' : formatReviewAnswer(rawAnswer)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setAnswers((current) => ({ ...current, [question.id]: value }));
                    save.mutate({ questionId: question.id, answer: value });
                  }}
                />
              </Field>
            )}
          </article>
        );
      }) : <p>This attempt has been submitted.</p>}
      {attempt.status === 'IN_PROGRESS' && <Button disabled={submit.isPending} onClick={() => { if (seconds === 0 || window.confirm('Submit this assessment now?')) submit.mutate(); }}>{submit.isPending ? 'Submitting…' : seconds === 0 ? 'Retry automatic submission' : 'Submit assessment'}</Button>}
    </>}
  </section></div>;
}

export function StudentAssessmentResultPage() {
  const { attemptId = '' } = useParams();
  const location = useLocation();
  const returnTo = assessmentReturnTo(location.state);
  const query = useQuery({ queryKey: ['learning', 'result', attemptId], queryFn: () => api<{ result: Attempt }>(`/learning/student/attempts/${attemptId}/result`) });
  const result = query.data?.result;
  return <div className="portal-layout"><PortalSidebar role="STUDENT" /><section className="portal-content">
    <PageHeader title="Assessment result" backTo={returnTo} breadcrumbs={['My Course', 'Assessments', 'Result']} />
    {query.error && <p className="notice notice-error" role="alert">{formatError(query.error)}</p>}
    {result && (
      <div className="approval-list">
        <section className="card">
          <div className="row-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <p className="eyebrow">ASSESSMENT SUMMARY</p>
              <h2>{result.assessment.title}</h2>
            </div>
            <span className={`status-pill ${result.passed ? 'status-approved' : 'status-suspended'}`}>
              {result.passed ? 'Passed' : 'Not passed'}
            </span>
          </div>
          <div className="stats-grid" style={{ marginTop: '12px' }}>
            <div className="card" style={{ padding: '14px' }}>
              <p className="eyebrow">SCORE</p>
              <h3>{result.score ?? 0} / {result.assessment.totalMarks}</h3>
            </div>
            <div className="card" style={{ padding: '14px' }}>
              <p className="eyebrow">PERCENTAGE</p>
              <h3>{result.percentage != null ? `${result.percentage.toFixed(1)}%` : '—'}</h3>
            </div>
            <div className="card" style={{ padding: '14px' }}>
              <p className="eyebrow">TIME TAKEN</p>
              <h3>
                {result.timeTakenSeconds != null
                  ? `${Math.floor(result.timeTakenSeconds / 60)}m ${result.timeTakenSeconds % 60}s`
                  : '—'}
              </h3>
            </div>
          </div>
          {result.history.length > 0 && (
            <div style={{ marginTop: '16px' }}>
              <p className="eyebrow">ATTEMPT HISTORY</p>
              <div className="approval-list">
                {result.history.map((item) => (
                  <p className="muted" key={item.id}>
                    {new Date(item.startedAt).toLocaleString()} · {item.status} · {item.score != null ? `${item.score} marks` : 'Results pending'}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>

        {result.questions.map((question, index) => (
          <article className="card" key={question.id}>
            <p className="eyebrow">QUESTION {index + 1}</p>
            <h3>{question.prompt}</h3>
            <p><strong>Your answer:</strong> {formatReviewAnswer(question.answer)}</p>
            {question.correctAnswer !== undefined && (
              <p><strong>Correct answer:</strong> {formatReviewAnswer(question.correctAnswer)}</p>
            )}
            {question.explanation && (
              <p className="muted" style={{ marginTop: '6px' }}><strong>Explanation:</strong> {question.explanation}</p>
            )}
          </article>
        ))}
      </div>
    )}
  </section></div>;
}
