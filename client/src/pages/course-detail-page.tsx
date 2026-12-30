import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { CourseCurriculumEditor } from '../components/course-curriculum-editor';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api, apiUrl } from '../lib/api';
import { isPlatformRole, type  Role  } from '../types';
import { NotesPage } from './notes-page';
import { MediaPage } from './media-page';
import { PracticeQuestionBankPage, TeacherAssessmentsPage } from './learning-pages';
import { ExpertSessionsPage } from './student-portal-pages';

type Topic = { id: string; title: string; plannedHours: number; order: number; covered: boolean; coveredAt: string | null };
type Course = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string;
  plannedHours: number;
  startDate: string;
  endDate: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  minimumAttendancePercent: number;
  requiresAssessmentPass: boolean;
  instructors: Array<{ instructor: { id: string; name: string } }>;
  topics: Topic[];
  notes: Array<{ id: string; title: string; subject: string; published: boolean; updatedAt: string }>;
  _count: { enrollments: number; notes: number };
};
type Enrollment = {
  id: string;
  status: 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'DROPPED';
  enrolledAt: string;
  student: { name: string; studentProfile: { studentId: string } | null };
};
type CourseAssessmentReport = {
  rows: Array<{
    studentId: string; studentName: string; assessmentId: string; assessment: string;
    attempts: number; bestScore: number | null; totalMarks: number; percentage: number | null;
    status: 'COMPLETED' | 'IN_PROGRESS' | 'NOT_ATTEMPTED'; passed: boolean | null;
  }>;
  pagination: { total: number; totalPages: number };
};

const tutorCourseTabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'curriculum', label: 'Curriculum' },
  { key: 'syllabus', label: 'Syllabus' },
  { key: 'materials', label: 'Publish Study Material' },
  { key: 'youtube', label: 'YouTube Links' },
  { key: 'video', label: 'Video' },
  { key: 'audio', label: 'Audio' },
  { key: 'sessions', label: 'Expert Session' },
  { key: 'practice', label: 'Practice Q/A' },
  { key: 'assessment', label: 'Assessment' },
  { key: 'evaluation', label: 'Evaluation report' },
  { key: 'certificates', label: 'My certificates' },
] as const;

function CourseSyllabusEditor({ apiBase, courseId }: { apiBase: string; courseId: string }) {
  const queryClient = useQueryClient();
  const [content, setContent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const syllabus = useQuery({
    queryKey: ['course-syllabus', apiBase, courseId],
    queryFn: () => api<{ syllabus: { content: string; documentOriginalName: string | null; status: 'DRAFT' | 'PUBLISHED'; updatedAt: string } | null }>(`${apiBase}/${courseId}/syllabus`),
  });
  useEffect(() => {
    setContent(syllabus.data?.syllabus?.content ?? '');
  }, [syllabus.data]);
  const save = useMutation({
    mutationFn: (status: 'DRAFT' | 'PUBLISHED') => api<{ syllabus: { content: string; status: 'DRAFT' | 'PUBLISHED'; updatedAt: string } }>(
      `${apiBase}/${courseId}/syllabus`,
      { method: 'PUT', body: JSON.stringify({ content, status }) },
    ),
    onSuccess: async (result) => {
      setContent(result.syllabus.content);
      await queryClient.invalidateQueries({ queryKey: ['course-syllabus', apiBase, courseId] });
    },
  });
  const upload = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Choose a PDF syllabus file first.');
      const body = new FormData();
      body.append('file', file);
      return api<{ syllabus: { content: string; status: 'DRAFT' | 'PUBLISHED'; updatedAt: string } }>(
        `${apiBase}/${courseId}/syllabus/document`,
        { method: 'POST', body },
      );
    },
    onSuccess: async () => {
      setFile(null);
      await queryClient.invalidateQueries({ queryKey: ['course-syllabus', apiBase, courseId] });
    },
  });
  const removeDocument = useMutation({
    mutationFn: () => api(`${apiBase}/${courseId}/syllabus/document`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['course-syllabus', apiBase, courseId] }),
  });
  const hasDocument = Boolean(syllabus.data?.syllabus?.documentOriginalName);
  return <section className="card course-section course-syllabus-editor">
    <div className="list-heading"><div><h2>Syllabus</h2><p className="muted">Save a draft or publish it for active students enrolled in this course.</p></div>
      {syllabus.data?.syllabus && <span className={`status-pill status-${syllabus.data.syllabus.status.toLowerCase()}`}>{syllabus.data.syllabus.status}</span>}
    </div>
    {syllabus.isLoading && <p className="loading">Loading syllabus…</p>}
    {syllabus.isError && <p className="notice notice-error" role="alert">{syllabus.error instanceof ApiError ? syllabus.error.message : 'Syllabus could not be loaded.'}</p>}
    <label className="field"><span>Syllabus content</span><textarea
      className="input course-syllabus-input"
      value={content}
      onChange={(event) => setContent(event.target.value)}
      maxLength={50000}
      aria-label="Syllabus content"
    /></label>
    <label className="field">
      <span>Upload syllabus PDF (maximum 20 MB)</span>
      <input className="input" type="file" accept=".pdf,application/pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
    </label>
    {file && <p className="muted">Selected: {file.name}</p>}
    {syllabus.data?.syllabus?.documentOriginalName && <div className="course-syllabus-document">
      <div className="list-heading">
        <p><strong>Uploaded syllabus:</strong> {syllabus.data.syllabus.documentOriginalName}</p>
        <Button type="button" variant="secondary" disabled={removeDocument.isPending} onClick={() => removeDocument.mutate()}>Remove PDF</Button>
      </div>
      <iframe
        className="course-syllabus-document-frame"
        title="Uploaded course syllabus"
        src={`${apiUrl}${apiBase}/${encodeURIComponent(courseId)}/syllabus/document`}
      />
    </div>}
    <div className="button-row">
      <Button type="button" variant="secondary" disabled={save.isPending || (!content.trim() && !hasDocument)} onClick={() => save.mutate('DRAFT')}>Save as Draft</Button>
      <Button type="button" disabled={save.isPending || (!content.trim() && !hasDocument)} onClick={() => save.mutate('PUBLISHED')}>Publish</Button>
      {syllabus.data?.syllabus?.status === 'PUBLISHED' && <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate('DRAFT')}>Unpublish</Button>}
      <Button type="button" variant="secondary" disabled={!file || upload.isPending} onClick={() => upload.mutate()}>{upload.isPending ? 'Uploading…' : 'Upload PDF'}</Button>
    </div>
    {save.isError && <p className="notice notice-error" role="alert">{save.error instanceof ApiError ? save.error.message : 'Syllabus could not be saved.'}</p>}
    {save.isSuccess && <p className="notice notice-success" role="status">Syllabus {save.data.syllabus.status === 'PUBLISHED' ? 'published' : 'saved as draft'}.</p>}
    {upload.isError && <p className="notice notice-error" role="alert">{upload.error instanceof ApiError ? upload.error.message : 'Syllabus PDF could not be uploaded.'}</p>}
    {upload.isSuccess && <p className="notice notice-success" role="status">Syllabus PDF uploaded and saved as draft. Publish it to make it visible to enrolled students.</p>}
    {removeDocument.isError && <p className="notice notice-error" role="alert">{removeDocument.error instanceof ApiError ? removeDocument.error.message : 'Syllabus PDF could not be removed.'}</p>}
  </section>;
}

function courseListPath(role: Role, organizationId?: string) {
  return role === 'ORG_ADMIN' ? '/org-admin/courses' : isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}/courses`
    : '/tutor/courses';
}

function safeReturnTo(value: string | null, base: string) {
  if (base.startsWith('/super-admin/organizations/') && value
    && (value === '/super-admin/courses' || value.startsWith('/super-admin/courses?'))) return value;
  return value && !value.startsWith('//') && (value === base || value.startsWith(`${base}?`)) ? value : base;
}

function notesPath(role: Role, organizationId?: string) {
  return role === 'ORG_ADMIN' ? '/org-admin/materials' : isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}/materials`
    : '/tutor/materials';
}

export function CourseDetailPage() {
  const { user } = useAuth();
  const role: Role = isPlatformRole(user?.role) ? 'SUPER_ADMIN' : user?.role === 'ORG_ADMIN' ? 'ORG_ADMIN' : 'TUTOR';
  const { courseId = '', organizationId } = useParams();
  const base = courseListPath(role, organizationId);
  const organizationApiPrefix = isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`
    : '';
  const apiBase = isPlatformRole(role) ? `${organizationApiPrefix}/courses` : '/courses';
  const managerBase = `${organizationApiPrefix}/portal/manage`;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const requestedTab = searchParams.get('tab') ?? 'overview';
  const tabs = role === 'TUTOR' ? tutorCourseTabs : tutorCourseTabs.filter(({ key }) => key !== 'syllabus');
  const activeTab = tabs.some(({ key }) => key === requestedTab) ? requestedTab : 'overview';
  const returnTo = safeReturnTo(searchParams.get('returnTo'), base);
  const studentSearch = searchParams.get('studentSearch') ?? '';
  const [topicTitle, setTopicTitle] = useState('');
  const [topicHours, setTopicHours] = useState('');
  const [error, setError] = useState('');
  const [showAssessmentChoices, setShowAssessmentChoices] = useState(false);
  const courseQuery = useQuery({
    queryKey: ['course', organizationApiPrefix, courseId],
    queryFn: () => api<{ course: Course }>(`${apiBase}/${courseId}`),
    enabled: Boolean(courseId),
  });
  const enrollmentQuery = useQuery({
    queryKey: ['course-enrollments', organizationApiPrefix, courseId, studentSearch],
    queryFn: () => api<{ enrollments: Enrollment[] }>(`${apiBase}/${courseId}/enrollments?${new URLSearchParams(studentSearch ? { search: studentSearch } : {})}`),
    enabled: role === 'ORG_ADMIN' && Boolean(courseId),
  });
  const assessmentReports = useQuery({
    queryKey: ['learning', 'course-assessment-reports', organizationApiPrefix, courseId],
    queryFn: () => api<CourseAssessmentReport>(`/learning/reports?${new URLSearchParams({ courseId, page: '1', pageSize: '100' })}`),
    enabled: role === 'TUTOR' && activeTab === 'evaluation' && Boolean(courseId),
  });
  const courseCertificates = useQuery({
    queryKey: ['course-certificates', organizationApiPrefix, courseId],
    queryFn: () => api<{ certificates: Array<{
      id: string; certificateNo: string; issuedStudentName: string | null; issuedAt: string;
      student: { name: string; studentProfile: { studentId: string } | null };
    }> }>(`${apiBase}/${encodeURIComponent(courseId)}/certificates`),
    enabled: role === 'TUTOR' && activeTab === 'certificates' && Boolean(courseId),
  });
  const expertSessions = useQuery({
    queryKey: ['expert-sessions', 'course-overview', organizationApiPrefix, courseId],
    queryFn: () => api<{ sessions: Array<{ id: string; title: string; startsAt: string; durationMinutes: number; status: string }> }>(
      `${managerBase}/sessions?${new URLSearchParams({ courseId })}`,
    ),
    enabled: (role === 'TUTOR' || isPlatformRole(role)) && activeTab === 'overview' && Boolean(courseId),
  });
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['course', organizationApiPrefix, courseId] }),
      queryClient.invalidateQueries({ queryKey: ['courses'] }),
      queryClient.invalidateQueries({ queryKey: ['course-enrollments', organizationApiPrefix, courseId] }),
    ]);
  };
  const topicMutation = useMutation({
    mutationFn: () => api(`${apiBase}/${courseId}/topics`, {
      method: 'POST',
      body: JSON.stringify({ title: topicTitle, plannedHours: Number(topicHours) }),
    }),
    onSuccess: async () => { setTopicTitle(''); setTopicHours(''); setError(''); await invalidate(); },
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Topic could not be added.'),
  });
  const reorderMutation = useMutation({
    mutationFn: (topicIds: string[]) => api(`${apiBase}/${courseId}/topics/reorder`, { method: 'PATCH', body: JSON.stringify({ topicIds }) }),
    onSuccess: invalidate,
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Topic order could not be changed.'),
  });
  const coverMutation = useMutation({
    mutationFn: ({ topic, covered }: { topic: Topic; covered: boolean }) => api(`${apiBase}/${courseId}/topics/${topic.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ covered }),
    }),
    onSuccess: invalidate,
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Topic progress could not be updated.'),
  });
  const statusMutation = useMutation({
    mutationFn: (action: 'publish' | 'archive') => api(`${apiBase}/${courseId}/${action}`, { method: 'POST' }),
    onSuccess: async (_result, action) => {
      await invalidate();
      if (action === 'archive') navigate(returnTo, { replace: true });
    },
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Course status could not be changed.'),
  });
  const approvalMutation = useMutation({
    mutationFn: (enrollmentId: string) => api(`${apiBase}/${courseId}/enrollments/${enrollmentId}/approve`, { method: 'POST' }),
    onSuccess: invalidate,
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Enrollment could not be approved.'),
  });
  const course = courseQuery.data?.course;
  const topics = course?.topics ?? [];
  const coveredCount = topics.filter((topic) => topic.covered).length;
  const progress = topics.length ? Math.round((coveredCount / topics.length) * 100) : 0;
  const roleNotes = course ? `${notesPath(role, organizationId)}?courseId=${encodeURIComponent(course.id)}` : notesPath(role, organizationId);
  const assessmentGroups = new Map<string, CourseAssessmentReport['rows']>();
  for (const row of assessmentReports.data?.rows ?? []) {
    const group = assessmentGroups.get(row.assessmentId) ?? [];
    group.push(row);
    assessmentGroups.set(row.assessmentId, group);
  }

  const moveTopic = (index: number, direction: -1 | 1) => {
    const next = [...topics];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]];
    reorderMutation.mutate(next.map(({ id }) => id));
  };

  if (role === 'TUTOR' || isPlatformRole(role)) {
    const selectTab = (tab: string) => setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tab', tab);
      return next;
    });

    return (
      <div className="portal-layout">
        <PortalSidebar role={role} />
        <section className="portal-content">
          <PageHeader title={course?.title ?? (role === 'TUTOR' ? 'My Course' : 'Manage Course')} backTo={returnTo} breadcrumbs={role === 'TUTOR'
            ? ['Dashboard', 'Courses', course?.title ?? 'Course']
            : ['Courses', course?.code ?? 'Course']} />
          {courseQuery.isLoading && <p className="loading">Loading course…</p>}
          {courseQuery.error && <p className="notice notice-error" role="alert">{courseQuery.error instanceof ApiError ? courseQuery.error.message : 'Course could not be loaded.'}</p>}
          {course && <>
            <div className="card course-detail-summary">
              <div className="course-meta"><span className={`status-pill status-${course.status.toLowerCase()}`}>{course.status}</span><span>{course.code}</span></div>
              <p>{course.description || 'No description provided.'}</p>
              <div className="course-facts">
                <span><strong>Category / audience</strong>{course.category}</span>
                <span><strong>Duration</strong>{course.plannedHours} planned hours</span>
                <span><strong>Status</strong>{course.status}</span>
              </div>
            </div>
            <nav className="media-tabs tutor-course-tabs" role="tablist" aria-label="Course management sections">
              {tabs.map(({ key, label }) => <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                className={`tab-button${activeTab === key ? ' active' : ''}`}
                onClick={() => selectTab(key)}
              >{label}</button>)}
            </nav>
            {activeTab === 'syllabus' && role === 'TUTOR' && <CourseSyllabusEditor apiBase={apiBase} courseId={course.id} />}
            {activeTab === 'overview' && <section className="course-overview-content">
              <article className="card course-section">
                <h2>Course overview</h2>
                <p>{course.description || 'No description provided.'}</p>
                <div className="course-facts">
                  <span><strong>Duration</strong>{new Date(course.startDate).toLocaleDateString()} – {new Date(course.endDate).toLocaleDateString()}</span>
                  <span><strong>Planned learning</strong>{course.plannedHours} hours</span>
                  <span><strong>Number of sessions</strong>{expertSessions.data?.sessions.length ?? (expertSessions.isLoading ? 'Loading…' : 0)}</span>
                </div>
              </article>
              <article className="card course-section">
                <h2>Session timings</h2>
                {expertSessions.isLoading && <p className="loading">Loading session schedule…</p>}
                {expertSessions.isError && <p className="notice notice-error" role="alert">Session schedule could not be loaded.</p>}
                {expertSessions.data?.sessions.length === 0 && <p className="muted">No Expert Sessions are scheduled for this course yet.</p>}
                {expertSessions.data?.sessions.map((session) => <p key={session.id}>
                  <strong>{session.title}</strong> · {new Date(session.startsAt).toLocaleString()} · {session.durationMinutes} minutes · {session.status}
                </p>)}
              </article>
              <section className="card course-section">
                <div className="list-heading"><h2>Topic progress</h2><strong>{progress}% covered</strong></div>
                <progress className="course-progress" max={100} value={progress}>{progress}%</progress>
                {topics.length === 0 ? <p className="muted">Add course topics before publishing.</p> : <ol className="course-topics">
                  {topics.map((topic, index) => <li key={topic.id} className={topic.covered ? 'topic-covered' : ''}>
                    <span className="topic-index">{index + 1}</span>
                    <div className="topic-main"><strong>{topic.title}</strong><span className="muted">{topic.plannedHours} hours · {topic.covered ? 'Covered' : 'Not covered'}</span></div>
                    <div className="topic-actions">
                      {course.status !== 'ARCHIVED' && <Button variant="ghost" aria-label={`Move ${topic.title} up`} disabled={index === 0 || reorderMutation.isPending} onClick={() => moveTopic(index, -1)}>↑</Button>}
                      {course.status !== 'ARCHIVED' && <Button variant="ghost" aria-label={`Move ${topic.title} down`} disabled={index === topics.length - 1 || reorderMutation.isPending} onClick={() => moveTopic(index, 1)}>↓</Button>}
                      {course.status !== 'ARCHIVED' && <Button variant="secondary" disabled={coverMutation.isPending} onClick={() => coverMutation.mutate({ topic, covered: !topic.covered })}>{topic.covered ? 'Mark not covered' : 'Mark covered'}</Button>}
                    </div>
                  </li>)}
                </ol>}
                {course.status !== 'ARCHIVED' && <form className="course-topic-form" onSubmit={(event) => { event.preventDefault(); setError(''); topicMutation.mutate(); }}>
                  <Field label="Topic title" value={topicTitle} onChange={(event) => setTopicTitle(event.target.value)} required maxLength={160} />
                  <Field label="Planned hours" type="number" value={topicHours} onChange={(event) => setTopicHours(event.target.value)} required min={1} max={1000} />
                  <Button type="submit" disabled={topicMutation.isPending}>{topicMutation.isPending ? 'Adding…' : 'Add topic'}</Button>
                </form>}
              </section>
            </section>}
            {activeTab === 'curriculum' && <CourseCurriculumEditor courseId={course.id} />}
            {activeTab === 'materials' && <NotesPage embeddedCourseId={course.id} apiPrefix={organizationApiPrefix} />}
            {activeTab === 'youtube' && <MediaPage embeddedCourseId={course.id} embeddedSource="YOUTUBE" apiPrefix={organizationApiPrefix} />}
            {activeTab === 'video' && <MediaPage embeddedCourseId={course.id} embeddedType="VIDEO" apiPrefix={organizationApiPrefix} />}
            {activeTab === 'audio' && <MediaPage embeddedCourseId={course.id} embeddedType="AUDIO" apiPrefix={organizationApiPrefix} />}
            {activeTab === 'sessions' && <ExpertSessionsPage embeddedCourseId={course.id} apiPrefix={organizationApiPrefix} />}
            {activeTab === 'practice' && <PracticeQuestionBankPage embeddedCourseId={course.id} apiPrefix={isPlatformRole(role) ? organizationApiPrefix : ''} />}
            {activeTab === 'assessment' && <TeacherAssessmentsPage embeddedCourseId={course.id} apiPrefix={isPlatformRole(role) ? organizationApiPrefix : ''} />}
            {activeTab === 'evaluation' && role === 'TUTOR' && <section className="card course-section">
              <h2>Evaluation report</h2>
              {assessmentReports.isLoading && <p className="loading" role="status">Loading course evaluations…</p>}
              {assessmentReports.isError && <p className="notice notice-error" role="alert">{assessmentReports.error instanceof ApiError ? assessmentReports.error.message : 'Evaluation report could not be loaded.'}</p>}
              {assessmentReports.data?.rows.length === 0 && <p className="muted">No assessment results are available for this course yet.</p>}
              {assessmentReports.data && assessmentReports.data.rows.length > 0 && <div className="table-scroll">
                <table className="data-table"><thead><tr><th>Assessment</th><th>Student</th><th>Attempts</th><th>Best score</th><th>Result</th></tr></thead>
                  <tbody>{assessmentReports.data.rows.map((row) => <tr key={`${row.assessmentId}:${row.studentId}`}>
                    <td>{row.assessment}</td><td>{row.studentName} · {row.studentId || 'No Student ID'}</td>
                    <td>{row.attempts}</td><td>{row.bestScore === null ? '—' : `${row.bestScore} / ${row.totalMarks}`}</td>
                    <td>{row.status === 'COMPLETED' ? `${row.percentage?.toFixed(1) ?? '0.0'}% · ${row.passed ? 'Pass' : 'Fail'}` : row.status === 'IN_PROGRESS' ? 'In progress' : 'Not attempted'}</td>
                  </tr>)}</tbody>
                </table>
              </div>}
            </section>}
            {activeTab === 'certificates' && role === 'TUTOR' && <section className="card course-section">
              <h2>My certificates</h2>
              {courseCertificates.isLoading && <p className="loading" role="status">Loading course certificates…</p>}
              {courseCertificates.isError && <p className="notice notice-error" role="alert">{courseCertificates.error instanceof ApiError ? courseCertificates.error.message : 'Course certificates could not be loaded.'}</p>}
              {courseCertificates.data?.certificates.length === 0 && <p className="muted">No certificates have been issued to your students for this course.</p>}
              {courseCertificates.data?.certificates.map((certificate) => <article className="enrollment-row" key={certificate.id}>
                <div><strong>{certificate.issuedStudentName ?? certificate.student.name}</strong><span>{certificate.student.studentProfile?.studentId ?? 'No Student ID'}</span></div>
                <span>{certificate.certificateNo}</span><time dateTime={certificate.issuedAt}>{new Date(certificate.issuedAt).toLocaleDateString()}</time>
              </article>)}
            </section>}
            {error && <p className="notice notice-error" role="alert">{error}</p>}
          </>}
        </section>
      </div>
    );
  }

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content">
        <PageHeader title={course?.title ?? 'Course details'} backTo={returnTo} breadcrumbs={['Dashboard', 'Courses', course?.code ?? 'Details']} />
        {courseQuery.isLoading && <p className="loading">Loading course…</p>}
        {courseQuery.error && <p className="notice notice-error" role="alert">{courseQuery.error instanceof ApiError ? courseQuery.error.message : 'Course could not be loaded.'}</p>}
        {course && <>
          <div className="card course-detail-summary">
            <div className="course-meta"><span className={`status-pill status-${course.status.toLowerCase()}`}>{course.status}</span><span>{course.code}</span></div>
            <p>{course.description || 'No description provided.'}</p>
            <div className="course-facts">
              <span><strong>Category</strong>{course.category}</span>
              <span><strong>Planned learning</strong>{course.plannedHours} hours</span>
              <span><strong>Dates</strong>{new Date(course.startDate).toLocaleDateString()} – {new Date(course.endDate).toLocaleDateString()}</span>
              <span><strong>Minimum attendance</strong>{course.minimumAttendancePercent}%</span>
              <span><strong>Assessment pass required</strong>{course.requiresAssessmentPass ? 'Yes' : 'No'}</span>
              <span><strong>Faculty</strong>{course.instructors.map(({ instructor }) => instructor.name).join(', ')}</span>
            </div>
            <div className="course-actions">
              {course.status !== 'ARCHIVED' && <Link className="button button-secondary" to={`${base}/${course.id}/edit?returnTo=${encodeURIComponent(returnTo)}`}>Edit course</Link>}
              {user?.role === 'TUTOR' && <Link className="button button-secondary" to={roleNotes}>Publish Study Materials</Link>}
              {course.status === 'DRAFT' && <Button disabled={statusMutation.isPending || topics.length === 0} onClick={() => statusMutation.mutate('publish')}>Publish</Button>}
              {course.status !== 'ARCHIVED' && <Button variant="danger" disabled={statusMutation.isPending} onClick={() => {
                if (window.confirm(`Archive ${course.title}? Students will no longer be able to browse or enroll in it.`)) statusMutation.mutate('archive');
              }}>Archive</Button>}
            </div>
          </div>

          <CourseSyllabusEditor apiBase={apiBase} courseId={course.id} />

          <section className="card course-section">
            <div className="list-heading"><h2>Topic progress</h2><strong>{progress}% covered</strong></div>
            <progress className="course-progress" max={100} value={progress}>{progress}%</progress>
            {topics.length === 0 ? <p className="muted">Add course topics before publishing.</p> : <ol className="course-topics">
              {topics.map((topic, index) => <li key={topic.id} className={topic.covered ? 'topic-covered' : ''}>
                <span className="topic-index">{index + 1}</span>
                <div className="topic-main"><strong>{topic.title}</strong><span className="muted">{topic.plannedHours} hours · {topic.covered ? 'Covered' : 'Not covered'}</span></div>
                <div className="topic-actions">
                  {course.status !== 'ARCHIVED' && <Button variant="ghost" aria-label={`Move ${topic.title} up`} disabled={index === 0 || reorderMutation.isPending} onClick={() => moveTopic(index, -1)}>↑</Button>}
                  {course.status !== 'ARCHIVED' && <Button variant="ghost" aria-label={`Move ${topic.title} down`} disabled={index === topics.length - 1 || reorderMutation.isPending} onClick={() => moveTopic(index, 1)}>↓</Button>}
                  {course.status !== 'ARCHIVED' && <Button variant="secondary" disabled={coverMutation.isPending} onClick={() => coverMutation.mutate({ topic, covered: !topic.covered })}>{topic.covered ? 'Mark not covered' : 'Mark covered'}</Button>}
                </div>
              </li>)}
            </ol>}
            {course.status !== 'ARCHIVED' && <form className="course-topic-form" onSubmit={(event) => { event.preventDefault(); setError(''); topicMutation.mutate(); }}>
              <Field label="Topic title" value={topicTitle} onChange={(event) => setTopicTitle(event.target.value)} required maxLength={160} />
              <Field label="Planned hours" type="number" value={topicHours} onChange={(event) => setTopicHours(event.target.value)} required min={1} max={1000} />
              <Button type="submit" disabled={topicMutation.isPending}>{topicMutation.isPending ? 'Adding…' : 'Add topic'}</Button>
            </form>}
          </section>

          <section className="card course-section">
            <div className="list-heading"><h2>Enrolled students</h2><span>{course._count.enrollments} total</span></div>
            <label className="field search-field"><span>Search student ID or name</span><input className="input" value={studentSearch} onChange={(event) => setSearchParams((current) => {
              const next = new URLSearchParams(current);
              if (event.target.value) next.set('studentSearch', event.target.value);
              else next.delete('studentSearch');
              return next;
            }, { replace: true })} /></label>
            {enrollmentQuery.isLoading && <p className="loading">Loading enrolled students…</p>}
            {enrollmentQuery.error && <p className="notice notice-error" role="alert">Student enrollments could not be loaded.</p>}
            {enrollmentQuery.data?.enrollments.length === 0 && <p className="muted">No matching enrollments.</p>}
            {enrollmentQuery.data?.enrollments.map((enrollment) => <div className="enrollment-row" key={enrollment.id}>
              <div><strong>{enrollment.student.studentProfile?.studentId ?? 'Student'}</strong><span>{enrollment.student.name}</span></div>
              <span className={`status-pill status-${enrollment.status.toLowerCase()}`}>{enrollment.status}</span>
              {enrollment.status === 'PENDING' && <Button disabled={approvalMutation.isPending} onClick={() => approvalMutation.mutate(enrollment.id)}>Approve</Button>}
            </div>)}
          </section>

          <section className="card course-section">
            <div className="list-heading"><h2>Study Materials</h2><Link className="text-link" to={roleNotes}>Manage Study Materials</Link></div>
            {course.notes.length === 0 ? <p className="muted">No Study Materials are linked to this course.</p> : course.notes.map((note) => (
              <Link className="linked-course-note" key={note.id} to={`${notesPath(role)}?view=${encodeURIComponent(note.id)}`}>
                <span><strong>{note.title}</strong><small>{note.subject}</small></span>
                <span className={`status-pill ${note.published ? 'status-published' : 'status-draft'}`}>{note.published ? 'PUBLISHED' : 'DRAFT'}</span>
              </Link>
            ))}
          </section>
          {user?.role === 'TUTOR' && <section className="card course-section">
            <div className="list-heading"><div><h2>Assessment Reports</h2><p className="muted">Participation and progress for assessments in this course.</p></div>
              <Button onClick={() => setShowAssessmentChoices((current) => !current)}>{showAssessmentChoices ? 'Close options' : 'Generate New Assessment'}</Button>
            </div>
            {showAssessmentChoices && <div className="assessment-generation-options" role="group" aria-label="Assessment creation method">
              <p>How would you like to create the assessment?</p>
              <div className="button-row">
                <Link className="button" to={`/tutor/courses/${encodeURIComponent(course.id)}/assessments/new?mode=manual`}>Create My Own</Link>
                <Link className="button button-secondary" to={`/tutor/courses/${encodeURIComponent(course.id)}/assessments/new?mode=ai`}>Generate by AI</Link>
              </div>
            </div>}
            {assessmentReports.isPending && <p className="loading" role="status">Loading assessment progress…</p>}
            {assessmentReports.isError && <p className="notice notice-error" role="alert">{assessmentReports.error instanceof ApiError ? assessmentReports.error.message : 'Assessment reports could not be loaded.'}</p>}
            {assessmentReports.data && assessmentGroups.size === 0 && <p className="muted">Published assessments will appear here with student progress.</p>}
            {[...assessmentGroups.entries()].map(([assessmentId, rows]) => {
              const completed = rows.filter(({ status }) => status === 'COMPLETED');
              const inProgress = rows.filter(({ status }) => status === 'IN_PROGRESS');
              const attempted = completed.length + inProgress.length;
              return <article className="card course-assessment-report" key={assessmentId}>
                <div className="list-heading"><h3>{rows[0]?.assessment}</h3><span>{attempted} of {rows.length} students started</span></div>
                <p className="muted">{completed.length} completed · {inProgress.length} in progress · {rows.length - attempted} not started</p>
                <div className="table-scroll"><table className="data-table"><thead><tr><th>Student</th><th>Attempts</th><th>Best score</th><th>Progress</th></tr></thead><tbody>
                  {rows.map((row) => <tr key={`${assessmentId}:${row.studentId}`}><td>{row.studentName} · {row.studentId || 'No Student ID'}</td><td>{row.attempts}</td><td>{row.bestScore === null ? '—' : `${row.bestScore} / ${row.totalMarks}`}</td><td>{row.status === 'COMPLETED' ? `${row.percentage?.toFixed(1) ?? '0.0'}% · ${row.passed ? 'Pass' : 'Fail'}` : row.status === 'IN_PROGRESS' ? 'In progress' : 'Not started'}</td></tr>)}
                </tbody></table></div>
              </article>;
            })}
            {assessmentReports.data && assessmentReports.data.pagination.totalPages > 1 && <p className="muted">Showing the first 100 student results. Use the full Assessment Reports page to browse additional records.</p>}
          </section>}
          {error && <p className="notice notice-error" role="alert">{error}</p>}
        </>}
      </section>
    </div>
  );
}
