import { isPlatformRole } from '../types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Headphones, Video } from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { ProtectedDocumentViewer } from '../components/protected-document-viewer';
import { JitsiRoom } from '../components/jitsi-room';
import { StudentMediaEmbed, type StudentPlayableMedia } from '../components/student-media-embed';
import { LearningGamesPanel } from '../components/learning-games-panel';
import { DailyWisdomCards } from '../components/daily-wisdom-cards';
import { AnimatedNumber } from '../components/dashboard-widgets';
import { Button } from '../components/ui/button';
import { ApiError, api, apiBlob, apiUrl, downloadBlob } from '../lib/api';
import { downloadCertificatePdf } from './certificate-pdf';
import { timeUntilSession } from '../lib/expert-sessions';
import {
  CertificateArtwork, CertificatePreviewDialog,
} from './certificate-artwork-preview';
import { certificateArtworkData, type CertificateArtworkData } from './certificate-artwork';

type Course = { id: string; code: string; title: string };
type ExpertSession = {
  id: string; title: string; description: string; startsAt: string; durationMinutes: number;
  status: 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'CANCELLED' | 'COMPLETED'; joinAvailable: boolean;
  meetingPlatform: 'GOOGLE_MEET' | 'ZOOM' | 'MICROSOFT_TEAMS' | 'OTHER' | 'PLATFORM_ROOM';
  meetingLink?: string | null; meetingUrl?: string | null; meetingId?: string | null; passcode?: string | null;
  recordingUrl?: string | null;
  audienceType?: 'ALL' | 'SELECTED_TUTOR';
  locked?: boolean;
  freePreview?: boolean;
  course: Course | null; host: { id: string; name: string };
  attendances: Array<{ status: string; joinedAt: string | null }>;
};
type SessionRoom = {
  sessionId: string; platform: ExpertSession['meetingPlatform']; meetingLink?: string | null;
  meetingId?: string | null; passcode?: string | null; roomName?: string; jitsiDomain?: string;
  displayName?: string; moderator?: boolean;
};

function SessionCountdown({ startsAt }: { startsAt: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span aria-label="Time until session starts">Starts in {timeUntilSession(startsAt, now)}</span>;
}
type LibraryItem = {
  id: string; kind: 'BOOK' | 'DOCUMENT' | 'NOTE' | 'LINK'; category: string; title: string;
  description: string; published: boolean; conversionStatus: 'PENDING' | 'READY' | 'FAILED'; saved: boolean; locked?: boolean; freePreview?: boolean; contentText?: string | null; createdAt: string; canManage?: boolean;
  subject?: string | null;
  hasCover?: boolean;
  externalUrl?: string | null; course: Course | null; hasDocument?: boolean; documentName?: string | null;
  scope?: 'ORGANIZATION' | 'PLATFORM'; assignedCourses?: Course[];
  assignedTutors?: Array<{ id: string; name: string; tutorId: string | null }>;
  assignedBatches?: Array<{ id: string; name: string }>;
  assignedOrganizations?: Array<{ id: string; name: string }>;
  assignments?: {
    courses: Array<{ organization: { id: string; name: string }; course: Course }>;
    tutors: Array<{ organization: { id: string; name: string }; tutor: { id: string; name: string; tutorId: string | null } }>;
    batches: Array<{ organization: { id: string; name: string }; batch: { id: string; name: string } }>;
  };
};
type LibraryMedia = StudentPlayableMedia & {
  course: Course;
  topic: { id: string; title: string } | null;
  progressPercent: number;
  completed: boolean;
  locked?: boolean;
  createdAt: string;
  publishedAt: string | null;
};
type AttendanceSummary = {
  courses: Array<Course & { minimumAttendancePercent: number; total: number; present: number; percentage: number; low: boolean }>;
  sessions: Array<ExpertSession & { status: string; joinedAt: string | null }>;
};
type Certificate = {
  id: string; certificateNo: string; verificationCode: string; issuedAt: string; isSample: boolean;
  student: { name: string; studentProfile: { studentId: string } | null };
  course: Course; organization: { name: string }; score?: number | null;
};
const sampleCertificateArtwork: CertificateArtworkData = {
  studentName: 'Sample Student',
  courseName: 'Web Development Fundamentals',
  completionDate: 'June 15, 2026',
  certificateId: 'SAMPLE ONLY',
  organizationName: 'Jishnu Learning Labs',
  sample: true,
};
type Knowledge = {
  attempts: Array<{ id: string; score: number | null; percentage: number | null; passed: boolean | null; submittedAt: string | null; assessment: { title: string; course: Course } }>;
  practice: Array<{ id: string; score: number; totalQuestions: number; answeredCount: number; createdAt: string; course: Course }>;
  ratings: Array<{ gameKey: string; rating: number }>;
  media: { completed: number; total: number };
};

const sessionTabs = ['LIVE', 'UPCOMING', 'PAST'] as const;
const games = [
  { key: 'flashcards', title: 'Topic flashcards', description: 'Review key ideas from your course topics.' },
  { key: 'quick-quiz', title: 'Quick quiz', description: 'Practice questions and get instant feedback.' },
  { key: 'word-match', title: 'Concept match', description: 'Reinforce concepts by matching related ideas.' },
] as const;

function PortalPage({ children, embedded = false }: { children: React.ReactNode; embedded?: boolean }) {
  const { user } = useAuth();
  if (embedded) return <section className="portal-content">{children}</section>;
  return <div className="portal-layout"><PortalSidebar role={user?.role ?? 'STUDENT'} /><section className="portal-content">{children}</section></div>;
}

function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

function formatWhen(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function dateTimeInput(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function ReferenceBookCover({ item, base }: { item: LibraryItem; base: string }) {
  const cover = useQuery({
    queryKey: ['reference-book-cover', item.id, base],
    queryFn: () => apiBlob(`${base}/${item.id}/cover`),
    enabled: Boolean(item.hasCover),
  });
  const source = useMemo(() => cover.data ? URL.createObjectURL(cover.data) : null, [cover.data]);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);
  return <div className="library-content-thumbnail">
    {source
      ? <img src={source} alt={`${item.title} cover`} />
      : <BookOpen aria-hidden="true" />}
  </div>;
}

export function ExpertSessionsPage({ embeddedCourseId, apiPrefix = '' }: { embeddedCourseId?: string; apiPrefix?: string } = {}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const client = useQueryClient();
  const manager = user?.role === 'ORG_ADMIN' || user?.role === 'TUTOR' || isPlatformRole(user?.role);
  const managerBase = `${apiPrefix}/portal/manage`;
  const courseBase = `${apiPrefix}/courses`;
  const courseFilter = embeddedCourseId ?? searchParams.get('courseId') ?? '';
  const [tab, setTab] = useState<(typeof sessionTabs)[number]>('UPCOMING');
  const [editingId, setEditingId] = useState('');
  const [courseFilterId, setCourseFilterId] = useState('');
  const [tutorFilterId, setTutorFilterId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [recordingDrafts, setRecordingDrafts] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    courseId: embeddedCourseId ?? '', title: '', description: '', startsAt: '', durationMinutes: '60',
    freePreview: false, meetingPlatform: 'PLATFORM_ROOM' as ExpertSession['meetingPlatform'], meetingLink: '',
    deliveryMode: 'ONLINE' as 'ONLINE' | 'OFFLINE' | 'HYBRID', venue: '',
    meetingId: '', passcode: '', status: 'SCHEDULED' as 'DRAFT' | 'SCHEDULED',
    audienceType: user?.role === 'TUTOR' ? 'SELECTED_TUTOR' : 'ALL' as 'ALL' | 'SELECTED_TUTOR',
  });
  const resetForm = () => setForm({
    courseId: embeddedCourseId ?? '', title: '', description: '', startsAt: '', durationMinutes: '60',
    freePreview: false, meetingPlatform: 'PLATFORM_ROOM', meetingLink: '',
    deliveryMode: 'ONLINE', venue: '', meetingId: '', passcode: '',
    status: 'SCHEDULED', audienceType: user?.role === 'TUTOR' ? 'SELECTED_TUTOR' : 'ALL',
  });
  const courses = useQuery({
    queryKey: ['portal-session-courses', user?.role, apiPrefix],
    queryFn: async () => {
      if (user?.role === 'STUDENT') {
        const result = await api<{ enrollments: Array<{ course: Course }> }>('/student/courses/enrolled');
        return result.enrollments.map(({ course }) => course);
      }
      const result = await api<{ courses: Course[] }>(courseBase);
      return result.courses;
    },
  });
  const sessions = useQuery({
    queryKey: ['expert-sessions', tab, user?.role, apiPrefix, courseFilter, courseFilterId, tutorFilterId, statusFilter],
    queryFn: () => api<{ sessions: ExpertSession[] }>(`${manager ? managerBase : '/portal/student'}/sessions?${new URLSearchParams({
      tab,
      ...(manager ? (courseFilterId ? { courseId: courseFilterId } : {}) : (courseFilter ? { courseId: courseFilter } : {})),
      ...(manager && tutorFilterId ? { tutorId: tutorFilterId } : {}),
      ...(manager && statusFilter ? { status: statusFilter } : {}),
    })}`),
  });
  const schedule = useMutation({
    mutationFn: () => api(`${managerBase}/sessions${editingId ? `/${editingId}` : ''}`, {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify({
        ...form,
        meetingLink: form.meetingPlatform === 'PLATFORM_ROOM' ? null : form.meetingLink.trim() || null,
        meetingId: form.meetingId.trim() || null,
        passcode: form.passcode.trim() || null,
        courseId: embeddedCourseId ?? form.courseId,
        startsAt: new Date(form.startsAt).toISOString(),
        durationMinutes: Number(form.durationMinutes),
      }),
    }),
    onSuccess: async () => {
      setEditingId('');
      resetForm();
      await client.invalidateQueries({ queryKey: ['expert-sessions'] });
    },
  });
  const editSession = (session: ExpertSession) => {
    setEditingId(session.id);
    setForm({
      courseId: session.course?.id ?? '',
      title: session.title,
      description: session.description,
      startsAt: dateTimeInput(session.startsAt),
      durationMinutes: String(session.durationMinutes),
      freePreview: Boolean(session.freePreview),
      deliveryMode: ((session as { deliveryMode?: 'ONLINE' | 'OFFLINE' | 'HYBRID' }).deliveryMode ?? 'ONLINE'),
      venue: (session as { venue?: string | null }).venue ?? '',
      meetingPlatform: session.meetingPlatform,
      meetingLink: session.meetingLink ?? session.meetingUrl ?? '',
      meetingId: session.meetingId ?? '',
      passcode: session.passcode ?? '',
      status: session.status === 'DRAFT' ? 'DRAFT' : 'SCHEDULED',
      audienceType: session.audienceType ?? (user?.role === 'TUTOR' ? 'SELECTED_TUTOR' : 'ALL'),
    });
  };
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'start' | 'cancel' | 'complete' }) =>
      api(`${managerBase}/sessions/${id}/${kind}`, { method: 'POST' }),
    onSuccess: async (_result, variables) => {
      setTab(variables.kind === 'start' ? 'LIVE' : 'PAST');
      const selected = sessions.data?.sessions.find(({ id }) => id === variables.id);
      if (variables.kind === 'start' && selected?.meetingPlatform === 'PLATFORM_ROOM' && !isPlatformRole(user?.role)) {
        navigate(`${user?.role === 'TUTOR' ? '/tutor' : '/org-admin'}/sessions/${encodeURIComponent(variables.id)}/host`);
      }
      await client.invalidateQueries({ queryKey: ['expert-sessions'] });
    },
  });
  const attendance = useMutation({
    mutationFn: (id: string) => api(`/portal/student/sessions/${id}/join`, { method: 'POST' }),
  });
  const saveRecording = useMutation({
    mutationFn: ({ id, url }: { id: string; url: string }) =>
      api(`${managerBase}/sessions/${id}`, { method: 'PATCH', body: JSON.stringify({ recordingUrl: url.trim() || null }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['expert-sessions'] }); },
  });
  const [copyError, setCopyError] = useState('');
  const copySessionValue = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyError('');
    } catch {
      setCopyError('Could not copy the session details. Select and copy them manually.');
    }
  };
  const platformName: Record<ExpertSession['meetingPlatform'], string> = {
    GOOGLE_MEET: 'Google Meet',
    ZOOM: 'Zoom',
    MICROSOFT_TEAMS: 'Microsoft Teams',
    OTHER: 'Other link',
    PLATFORM_ROOM: 'Platform video room',
  };
  return <PortalPage embedded={Boolean(embeddedCourseId)}>
    {!embeddedCourseId && <PageHeader title="Experts Session" backTo={manager ? (isPlatformRole(user?.role) ? `${apiPrefix}/courses` : user?.role === 'TUTOR' ? '/tutor' : '/org-admin') : '/student/courses'} breadcrumbs={['My Course', 'Experts Session']} />}
    {manager && <form className="card form-grid" onSubmit={(event) => { event.preventDefault(); schedule.mutate(); }}>
      <h2 className="form-grid-span">{editingId ? 'Edit Expert Session' : 'Schedule an Expert Session'}</h2>
      {!embeddedCourseId && <label className="field"><span>Course</span><select className="input" required value={form.courseId} onChange={(event) => setForm({ ...form, courseId: event.target.value })}><option value="">Select a course</option>{courses.data?.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></label>}
      <label className="field"><span>Title</span><input className="input" required minLength={3} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <label className="field"><span>Start time</span><input className="input" type="datetime-local" required value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} /></label>
      <label className="field"><span>Duration (minutes)</span><input className="input" type="number" min={5} max={240} required value={form.durationMinutes} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value })} /></label>
      <label className="field form-grid-span"><span>Description</span><textarea className="input" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      <label className="field"><span>Session Mode</span><select className="input" value={form.deliveryMode} onChange={(event) => setForm({ ...form, deliveryMode: event.target.value as 'ONLINE' | 'OFFLINE' | 'HYBRID' })}>
        <option value="ONLINE">Online</option><option value="OFFLINE">Offline (In-person)</option><option value="HYBRID">Hybrid (Online + Offline)</option>
      </select></label>
      {(form.deliveryMode === 'OFFLINE' || form.deliveryMode === 'HYBRID') && (
        <label className="field"><span>Venue / Classroom Address</span><input className="input" required placeholder="e.g. Room 204, Main Campus" value={form.venue} onChange={(event) => setForm({ ...form, venue: event.target.value })} /></label>
      )}
      {form.deliveryMode !== 'OFFLINE' && <label className="field"><span>Meeting platform</span><select className="input" value={form.meetingPlatform} onChange={(event) => setForm({ ...form, meetingPlatform: event.target.value as ExpertSession['meetingPlatform'] })}>
        <option value="GOOGLE_MEET">Google Meet</option><option value="ZOOM">Zoom</option><option value="MICROSOFT_TEAMS">Microsoft Teams</option><option value="OTHER">Other link</option><option value="PLATFORM_ROOM">Platform video room</option>
      </select></label>}
      {form.meetingPlatform !== 'PLATFORM_ROOM' && <label className="field"><span>Meeting link</span><input className="input" type="url" required placeholder="https://…" value={form.meetingLink} onChange={(event) => setForm({ ...form, meetingLink: event.target.value })} /></label>}
      {form.meetingPlatform !== 'PLATFORM_ROOM' && <label className="field"><span>Meeting ID (optional)</span><input className="input" value={form.meetingId} onChange={(event) => setForm({ ...form, meetingId: event.target.value })} /></label>}
      {form.meetingPlatform !== 'PLATFORM_ROOM' && <label className="field"><span>Passcode (optional)</span><input className="input" value={form.passcode} onChange={(event) => setForm({ ...form, passcode: event.target.value })} /></label>}
      <label className="field"><span>Audience</span><select className="input" value={form.audienceType} onChange={(event) => setForm({ ...form, audienceType: event.target.value as 'ALL' | 'SELECTED_TUTOR' })}>
        <option value="ALL">All students enrolled in the course</option><option value="SELECTED_TUTOR">Students assigned to this tutor</option>
      </select></label>
      <label className="field"><span>Status</span><select className="input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as 'DRAFT' | 'SCHEDULED' })}>
        <option value="DRAFT">Draft</option><option value="SCHEDULED">Scheduled / Published</option>
      </select></label>
      <label className="field checkbox-field form-grid-span"><input type="checkbox" checked={form.freePreview} onChange={(event) => setForm({ ...form, freePreview: event.target.checked })} /><span>Free preview (accessible without a subscription)</span></label>
      <div className="form-grid-span button-row"><Button disabled={schedule.isPending || !courses.data?.length}>{schedule.isPending ? 'Saving…' : editingId ? 'Save changes' : form.status === 'DRAFT' ? 'Save draft' : 'Publish / schedule'}</Button>
        {editingId && <Button type="button" variant="secondary" onClick={() => { setEditingId(''); resetForm(); }}>Cancel edit</Button>}</div>
      {schedule.isError && <p className="notice notice-error form-grid-span" role="alert">{errorText(schedule.error)}</p>}
      {schedule.isSuccess && <p className="notice notice-success form-grid-span">{form.status === 'DRAFT' ? 'Session saved as a draft.' : 'Session scheduled and enrolled students notified.'}</p>}
    </form>}
    {manager && user?.role !== 'TUTOR' && <div className="card form-grid session-list-filters">
      <label className="field"><span>Filter by course</span><select className="input" value={courseFilterId} onChange={(event) => setCourseFilterId(event.target.value)}><option value="">All courses</option>{courses.data?.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></label>
      <label className="field"><span>Filter by tutor ID</span><input className="input" value={tutorFilterId} onChange={(event) => setTutorFilterId(event.target.value)} placeholder="Tutor user ID" /></label>
      <label className="field"><span>Filter by status</span><select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{['DRAFT', 'SCHEDULED', 'LIVE', 'CANCELLED', 'COMPLETED'].map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>}
    <div className="expert-session-tabs" role="tablist" aria-label="Expert Session time filter">
      {sessionTabs.map((value) => <button key={value} type="button" className={`tab-button${tab === value ? ' active' : ''}`} role="tab" aria-selected={tab === value} onClick={() => setTab(value)}>{value === 'LIVE' ? 'Live now' : value === 'UPCOMING' ? 'Upcoming' : 'Past'}</button>)}
    </div>
    {sessions.isError && <p className="notice notice-error" role="alert">{errorText(sessions.error)}</p>}
    {sessions.isLoading && <div className="card">Loading Expert Sessions…</div>}
    {!sessions.isLoading && !sessions.isError && !sessions.data?.sessions.length && <div className="card empty-state"><h2>No sessions here yet</h2><p>{manager ? 'Sessions matching these filters will appear here.' : 'Published sessions for your selected tutor and enrolled courses will appear here.'}</p></div>}
    <div className="course-list">{sessions.data?.sessions.map((session) => <article className="card" key={session.id}>
      <div className="portal-page-heading"><div>
        <div className="session-card-badges">
          <span className="eyebrow">{session.course?.code ?? 'Class'}</span>
          <span className={`status-pill status-${session.status.toLowerCase()}`}>{session.status}</span>
          {session.freePreview && <span className="status-pill status-free-preview">FREE PREVIEW</span>}
        </div>
        <h2>{session.title}</h2><p>{session.description}</p>
        <p className="muted">{formatWhen(session.startsAt)} · {session.durationMinutes} minutes · {manager ? 'Host' : 'Tutor'}: {session.host.name}</p>
        <p className="muted">{platformName[session.meetingPlatform]}{session.status !== 'CANCELLED' && session.status !== 'COMPLETED' ? <> · <SessionCountdown startsAt={session.startsAt} /></> : null}</p>
        {session.meetingId && <p>Meeting ID: <code>{session.meetingId}</code> <Button type="button" variant="secondary" onClick={() => void copySessionValue(session.meetingId!)}>Copy</Button></p>}
        {session.passcode && <p>Passcode: <code>{session.passcode}</code> <Button type="button" variant="secondary" onClick={() => void copySessionValue(session.passcode!)}>Copy</Button></p>}
        {tab === 'PAST' && session.recordingUrl && <p><a href={session.recordingUrl} target="_blank" rel="noopener noreferrer">Watch session recording</a></p>}
        {manager && session.status === 'COMPLETED' && <form className="button-row" onSubmit={(event) => { event.preventDefault(); saveRecording.mutate({ id: session.id, url: recordingDrafts[session.id] ?? session.recordingUrl ?? '' }); }}>
          <label className="field"><span>Recording link</span><input className="input" type="url" value={recordingDrafts[session.id] ?? session.recordingUrl ?? ''} onChange={(event) => setRecordingDrafts((current) => ({ ...current, [session.id]: event.target.value }))} /></label>
          <Button type="submit" disabled={saveRecording.isPending}>Save recording</Button>
        </form>}
      </div>
        {manager ? <div className="button-row">
          {['DRAFT', 'SCHEDULED'].includes(session.status) && <Button variant="secondary" onClick={() => editSession(session)}>Edit</Button>}
          {session.status === 'SCHEDULED' && !isPlatformRole(user?.role) && <Button disabled={action.isPending} onClick={() => action.mutate({ id: session.id, kind: 'start' })}>Start session</Button>}
          {session.status === 'LIVE' && session.meetingPlatform === 'PLATFORM_ROOM' && !isPlatformRole(user?.role) && <Link className="button" to={`${user?.role === 'TUTOR' ? '/tutor' : '/org-admin'}/sessions/${session.id}/host`}>Open room</Link>}
          {session.status === 'LIVE' && session.meetingPlatform !== 'PLATFORM_ROOM' && session.meetingLink && <a className="button" href={session.meetingLink} target="_blank" rel="noopener noreferrer">Open meeting</a>}
          {session.status === 'LIVE' && !isPlatformRole(user?.role) && <Button variant="secondary" onClick={() => action.mutate({ id: session.id, kind: 'complete' })}>Mark completed</Button>}
          {['DRAFT', 'SCHEDULED'].includes(session.status) && <Button variant="secondary" onClick={() => { if (window.confirm('Cancel this session? Enrolled students will no longer be able to join.')) action.mutate({ id: session.id, kind: 'cancel' }); }}>Cancel</Button>}
          {session.status !== 'CANCELLED' && <Link className="button button-secondary" to={isPlatformRole(user?.role) ? `${apiPrefix}/sessions/${session.id}/attendees` : `${user?.role === 'TUTOR' ? '/tutor' : '/org-admin'}/sessions/${session.id}/attendees`}>Attendees</Link>}
        </div> : session.locked
          ? <div className="session-card-actions"><Button type="button" disabled>Join class</Button><Link className="button button-secondary" to="/student/payments">Pay My Fee</Link></div>
          : session.joinAvailable && session.meetingPlatform !== 'PLATFORM_ROOM' && session.meetingLink
            ? <a className="button" href={session.meetingLink} target="_blank" rel="noopener noreferrer" onClick={() => attendance.mutate(session.id)}>Join session</a>
            : session.joinAvailable
              ? <Link className="button" to={`/student/sessions/${session.id}/prepare${courseFilter ? `?courseId=${encodeURIComponent(courseFilter)}` : ''}`}>Join session</Link>
              : <Button type="button" disabled>Join session</Button>}
      </div>
      {!manager && session.locked && <p className="muted">A course subscription or free preview is required to join this session.</p>}
      {!session.joinAvailable && !session.locked && !manager && <p className="muted">{session.meetingPlatform === 'PLATFORM_ROOM' && session.status === 'SCHEDULED' && new Date() >= new Date(new Date(session.startsAt).getTime() - 10 * 60_000) ? 'Waiting for the tutor to open the room.' : 'Join opens 10 minutes before start and closes when the session ends.'}</p>}
      {action.isError && <p role="alert" className="notice notice-error">{errorText(action.error)}</p>}
      {attendance.isError && <p role="alert" className="notice notice-error">{errorText(attendance.error)}</p>}
      {saveRecording.isError && <p role="alert" className="notice notice-error">{errorText(saveRecording.error)}</p>}
      {copyError && <p role="alert" className="notice notice-error">{copyError}</p>}
    </article>)}</div>
  </PortalPage>;
}

export function SessionAttendeesPage({ apiPrefix = '' }: { apiPrefix?: string } = {}) {
  const { sessionId } = useParams();
  const { user } = useAuth();
  const sessionsPath = isPlatformRole(user?.role) ? `${apiPrefix}/courses` : user?.role === 'TUTOR' ? '/tutor/sessions' : '/org-admin/sessions';
  const managerBase = `${apiPrefix}/portal/manage`;
  const client = useQueryClient();
  const attendees = useQuery({
    queryKey: ['expert-session-attendees', apiPrefix, sessionId],
    queryFn: () => api<{ attendees: Array<{ student: { id: string; name: string; studentProfile: { studentId: string }; attendanceRecords: Array<{ status: string; joinedAt: string | null }> } }> }>(`${managerBase}/sessions/${sessionId}/attendees`),
  });
  const mark = useMutation({
    mutationFn: ({ studentId, status }: { studentId: string; status: string }) =>
      api(`${managerBase}/sessions/${sessionId}/attendance/${studentId}`, { method: 'PUT', body: JSON.stringify({ status }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['expert-session-attendees', apiPrefix, sessionId] }); },
  });
  const bulkMark = useMutation({
    mutationFn: (status: 'PRESENT' | 'ABSENT') =>
      api(`${managerBase}/sessions/${sessionId}/attendance/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          studentIds: (attendees.data?.attendees ?? []).map((a) => a.student.id),
          status,
        }),
      }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['expert-session-attendees', apiPrefix, sessionId] }); },
  });
  return <PortalPage><PageHeader title="Session attendance" backTo={sessionsPath} breadcrumbs={['Experts Session', 'Attendance']} />
    {attendees.isError && <p className="notice notice-error" role="alert">{errorText(attendees.error)}</p>}
    <div className="card">
      <div className="row-actions" style={{ justifyContent: 'space-between', marginBottom: '12px' }}>
        <h2>Attendees</h2>
        {(attendees.data?.attendees.length ?? 0) > 0 && (
          <div className="button-row">
            <Button type="button" variant="secondary" disabled={bulkMark.isPending} onClick={() => bulkMark.mutate('PRESENT')}>Mark All Present</Button>
            <Button type="button" variant="secondary" disabled={bulkMark.isPending} onClick={() => bulkMark.mutate('ABSENT')}>Mark All Absent</Button>
          </div>
        )}
      </div>
      <div className="course-list">{attendees.data?.attendees.map(({ student }) => <div className="attendance-row" key={student.id}>
      <span>{student.name} · {student.studentProfile.studentId}{student.attendanceRecords[0]?.joinedAt && <small> · Joined {formatWhen(student.attendanceRecords[0].joinedAt)}</small>}</span><span>{student.attendanceRecords[0]?.status ?? 'Not marked'}</span>
      <div className="button-row">{['PRESENT', 'LATE', 'ABSENT'].map((status) => <Button key={status} variant="secondary" onClick={() => mark.mutate({ studentId: student.id, status })}>{status}</Button>)}</div>
    </div>)}</div>{mark.isError && <p className="notice notice-error" role="alert">{errorText(mark.error)}</p>}</div>
  </PortalPage>;
}

export function SessionHostPage({ apiPrefix = '' }: { apiPrefix?: string } = {}) {
  const { sessionId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const sessionsPath = isPlatformRole(user?.role) ? `${apiPrefix}/courses` : user?.role === 'TUTOR' ? '/tutor/sessions' : '/org-admin/sessions';
  const managerBase = `${apiPrefix}/portal/manage`;
  const [room, setRoom] = useState<SessionRoom | null>(null);
  const host = useMutation({
    mutationFn: () => api<{ room: SessionRoom }>(`${managerBase}/sessions/${sessionId}/host`, { method: 'POST' }),
    onSuccess: ({ room: value }) => setRoom(value),
  });
  const hostJoined = useMutation({
    mutationFn: () => api(`${managerBase}/sessions/${sessionId}/host-joined`, { method: 'POST' }),
  });
  const leaveHostRoom = useCallback(() => navigate(sessionsPath), [navigate, sessionsPath]);
  return <PortalPage><PageHeader title="Host Expert Session" backTo={sessionsPath} breadcrumbs={['Experts Session', 'Host']} />
    {!room && <div className="card"><p>Open the session room or meeting link. For a platform room, the tutor should open it first to receive moderator privileges.</p>
      <Button disabled={host.isPending} onClick={() => host.mutate()}>{host.isPending ? 'Opening room…' : 'Open host room'}</Button>
      {host.isError && <p role="alert" className="notice notice-error">{errorText(host.error)}</p>}
    </div>}
    {room?.platform === 'PLATFORM_ROOM' && room.roomName && room.jitsiDomain &&
      <><JitsiRoom domain={room.jitsiDomain} roomName={room.roomName} displayName={room.displayName ?? user?.name ?? 'Tutor'} onJoined={() => hostJoined.mutate()} onLeave={leaveHostRoom} />
        {hostJoined.isError && <p role="alert" className="notice notice-error">{errorText(hostJoined.error)}</p>}</>}
    {room && room.platform !== 'PLATFORM_ROOM' && room.meetingLink && <section className="card">
      <h2>{room.platform.replaceAll('_', ' ')}</h2><p>Open the meeting in a new tab.</p>
      <a className="button" href={room.meetingLink} target="_blank" rel="noopener noreferrer">Open meeting</a>
    </section>}
  </PortalPage>;
}

export function StudentSessionPreparePage() {
  const { sessionId } = useParams();
  const [searchParams] = useSearchParams();
  const courseId = searchParams.get('courseId');
  const returnTo = courseId ? `/student/courses/${encodeURIComponent(courseId)}/sessions` : '/student/courses';
  const [room, setRoom] = useState<SessionRoom | null>(null);
  const sessionQuery = useQuery({
    queryKey: ['expert-sessions', 'UPCOMING', 'STUDENT', courseId],
    queryFn: () => api<{ sessions: ExpertSession[] }>(`/portal/student/sessions${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ''}`),
  });
  const session = sessionQuery.data?.sessions.find((item) => item.id === sessionId);
  const join = useMutation({
    mutationFn: () => api<{ room: SessionRoom }>(`/portal/student/sessions/${sessionId}/join`, { method: 'POST' }),
    onSuccess: ({ room: value }) => setRoom(value),
  });
  return <PortalPage><PageHeader title={room ? 'Live Expert Session' : 'Join Expert Session'} backTo={returnTo} breadcrumbs={['My Course', 'Experts Session', 'Join']} />
    {!sessionQuery.isLoading && !session && <div className="card"><p className="notice notice-error">This session is unavailable or you are not enrolled in its course.</p></div>}
    {sessionQuery.isError && <p role="alert" className="notice notice-error">{errorText(sessionQuery.error)}</p>}
    {session && !room && <div className="card device-check-card"><p className="eyebrow">{session.course?.code}</p><h2>{session.title}</h2><p>{formatWhen(session.startsAt)} · {session.meetingPlatform}</p>
      <p>Join the platform room after the tutor has opened it.</p>
      <Button type="button" disabled={!session.joinAvailable || join.isPending} onClick={() => join.mutate()}>{join.isPending ? 'Joining…' : 'Open platform room'}</Button>
      {join.isError && <p role="alert" className="notice notice-error">{errorText(join.error)}</p>}
      {!session.joinAvailable && <p className="muted">The room opens 10 minutes before the start, after the tutor starts it, and closes when the session ends.</p>}
    </div>}
    {room?.platform === 'PLATFORM_ROOM' && room.roomName && room.jitsiDomain &&
      <JitsiRoom domain={room.jitsiDomain} roomName={room.roomName} displayName={room.displayName ?? 'Student'} />}
  </PortalPage>;
}

export function LibraryPage({
  embeddedCourseId,
  apiPrefix = '',
  kind = 'BOOK',
  platformScope = false,
}: {
  embeddedCourseId?: string;
  apiPrefix?: string;
  kind?: 'BOOK' | 'DOCUMENT';
  platformScope?: boolean;
} = {}) {
  const { user } = useAuth();
  const { itemId } = useParams();
  const [searchParams] = useSearchParams();
  const client = useQueryClient();
  const manager = user?.role === 'ORG_ADMIN' || user?.role === 'TUTOR' || isPlatformRole(user?.role);
  const base = platformScope ? apiPrefix : manager ? `${apiPrefix}/portal/manage/library` : '/portal/student/library';
  const courseBase = `${apiPrefix}/courses`;
  const courseFilter = manager ? '' : embeddedCourseId ?? searchParams.get('courseId') ?? '';
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [saved, setSaved] = useState(false);
  const [listView, setListView] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [form, setForm] = useState({ title: '', authorName: '', materialSubType: '', description: '', category: '', subject: '', courseId: '', freePreview: false });
  const [editingId, setEditingId] = useState('');
  const [assignmentItem, setAssignmentItem] = useState<LibraryItem | null>(null);
  const [assignmentOrganizationId, setAssignmentOrganizationId] = useState('');
  const [assignmentValues, setAssignmentValues] = useState({ courseIds: [] as string[], tutorIds: [] as string[], batchIds: [] as string[] });
  const [usageItemId, setUsageItemId] = useState('');
  const items = useQuery({
    queryKey: ['library', user?.role, apiPrefix, kind, platformScope, search, category, saved, courseFilter],
    queryFn: () => api<{ items: LibraryItem[] }>(`${base}?${new URLSearchParams({ ...(search ? { search } : {}), ...(category ? { category } : {}), kind, ...(saved && !manager ? { saved: 'true' } : {}), ...(courseFilter ? { courseId: courseFilter } : {}) })}`),
    enabled: !itemId,
  });
  const media = useQuery({
    queryKey: ['student-library-media', courseFilter],
    queryFn: () => api<{ items: LibraryMedia[] }>(`/student/media${courseFilter ? `?courseId=${encodeURIComponent(courseFilter)}` : ''}`),
    enabled: user?.role === 'STUDENT' && !itemId,
  });
  const detail = useQuery({
    queryKey: ['library-item', itemId, user?.role, apiPrefix],
    queryFn: () => api<{ item: LibraryItem }>(`${base}/${itemId}`),
    enabled: Boolean(itemId),
    refetchInterval: (query) => query.state.data?.item.conversionStatus === 'PENDING' ? 2_000 : false,
  });
  const viewer = useQuery({
    queryKey: ['library-viewer', itemId, user?.role, apiPrefix],
    queryFn: () => api<{ itemId: string; pageCount: number; pageMimeType: string }>(`${base}/${itemId}/viewer`),
    enabled: Boolean(itemId && detail.data?.item.hasDocument && detail.data.item.conversionStatus === 'READY'),
  });
  const courses = useQuery({
    queryKey: ['library-courses', user?.role, apiPrefix],
    queryFn: async () => {
      if (user?.role === 'STUDENT') return (await api<{ enrollments: Array<{ course: Course }> }>('/student/courses/enrolled')).enrollments.map(({ course }) => course);
      return (await api<{ courses: Course[] }>(courseBase)).courses;
    },
    enabled: manager && !platformScope,
  });
  const organizations = useQuery({
    queryKey: ['platform-library-organizations'],
    queryFn: () => api<{ organizations: Array<{ id: string; name: string; status: string }> }>('/super-admin/organizations'),
    enabled: platformScope,
  });
  const assignmentTargets = useQuery({
    queryKey: ['library-assignment-targets', base, assignmentOrganizationId],
    queryFn: () => api<{
      courses: Course[];
      tutors: Array<{ id: string; name: string; tutorId?: string | null }>;
      batches: Array<{ id: string; name: string }>;
    }>(platformScope
      ? `${base}/organizations/${encodeURIComponent(assignmentOrganizationId)}/targets`
      : `${base}/targets`),
    enabled: Boolean(assignmentItem && (!platformScope || assignmentOrganizationId)),
  });
  useEffect(() => {
    if (!platformScope || assignmentOrganizationId || !organizations.data?.organizations.length) return;
    const activeOrganization = organizations.data.organizations.find(({ status }) => status === 'ACTIVE' || status === 'APPROVED');
    if (activeOrganization) setAssignmentOrganizationId(activeOrganization.id);
  }, [assignmentOrganizationId, organizations.data?.organizations, platformScope]);
  const usage = useQuery({
    queryKey: ['library-usage', base, usageItemId],
    queryFn: () => api<{ totalViews: number; organizations: Array<{ organizationId: string | null; views: number }> }>(`${base}/${usageItemId}/usage`),
    enabled: Boolean(usageItemId),
  });
  const create = useMutation({
    mutationFn: (published: boolean) => {
      const body = new FormData();
      body.append('title', form.title);
      if (form.authorName.trim()) body.append('authorName', form.authorName.trim());
      if (form.materialSubType) body.append('materialSubType', form.materialSubType);
      body.append('description', form.description);
      body.append('category', form.category);
      body.append('subject', form.subject);
      body.append('kind', kind);
      body.append('freePreview', String(form.freePreview));
      body.append('published', String(published));
      if (form.courseId) body.append('courseId', form.courseId);
      if (file) body.append('file', file);
      if (coverFile) body.append('cover', coverFile);
      return api(`${base}`, { method: 'POST', body });
    },
    onSuccess: async () => {
      setForm({ title: '', authorName: '', materialSubType: '', description: '', category: '', subject: '', courseId: '', freePreview: false });
      setFile(null);
      setCoverFile(null);
      await client.invalidateQueries({ queryKey: ['library'] });
    },
  });
  const update = useMutation({
    mutationFn: () => api(`${base}/${editingId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: form.title,
        description: form.description,
        category: form.category,
        subject: form.subject || null,
        freePreview: form.freePreview,
        ...(platformScope ? {} : { courseId: form.courseId || null }),
      }),
    }),
    onSuccess: async () => {
      setEditingId('');
      setForm({ title: '', authorName: '', materialSubType: '', description: '', category: '', subject: '', courseId: '', freePreview: false });
      await client.invalidateQueries({ queryKey: ['library'] });
      await client.invalidateQueries({ queryKey: ['library-item'] });
    },
  });
  const save = useMutation({
    mutationFn: (savedValue: boolean) => api(`/portal/student/library/${itemId}/saved`, { method: savedValue ? 'PUT' : 'DELETE' }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['library-item', itemId] }); await client.invalidateQueries({ queryKey: ['library'] }); },
  });
  const downloadOriginal = useMutation({
    mutationFn: async () => {
      const blob = await apiBlob(`${base}/${itemId}/content`);
      downloadBlob(blob, detail.data?.item.documentName ?? 'teaching-material');
    },
  });
  const publish = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: { published?: boolean; freePreview?: boolean } }) => api(`${base}/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['library'] }); await client.invalidateQueries({ queryKey: ['library-item'] }); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${base}/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['library'] });
      await client.invalidateQueries({ queryKey: ['library-item'] });
    },
  });
  const saveAssignments = useMutation({
    mutationFn: () => api(`${base}/${assignmentItem?.id}/assignments`, {
      method: 'PUT',
      body: JSON.stringify(platformScope
        ? { organizationId: assignmentOrganizationId, ...assignmentValues }
        : {
          courseId: assignmentValues.courseIds[0] ?? null,
          tutorIds: assignmentValues.tutorIds,
          batchIds: assignmentValues.batchIds,
        }),
    }),
    onSuccess: async () => {
      setAssignmentItem(null);
      await client.invalidateQueries({ queryKey: ['library'] });
      await client.invalidateQueries({ queryKey: ['library-item'] });
    },
  });
  const beginEdit = (item: LibraryItem) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      authorName: (item as { authorName?: string | null }).authorName ?? '',
      materialSubType: (item as { materialSubType?: string | null }).materialSubType ?? '',
      description: item.description,
      category: item.category,
      subject: item.subject ?? '',
      courseId: item.course?.id ?? '',
      freePreview: Boolean(item.freePreview),
    });
  };
  const beginAssignment = (item: LibraryItem) => {
    const assignedOrganization = item.assignedOrganizations?.[0]?.id ??
      organizations.data?.organizations.find(({ status }) => status === 'ACTIVE' || status === 'APPROVED')?.id ??
      assignmentOrganizationId;
    if (platformScope && assignedOrganization) setAssignmentOrganizationId(assignedOrganization);
    setAssignmentItem(item);
    setAssignmentValues({
      courseIds: platformScope
        ? item.assignments?.courses.filter(({ organization }) => organization.id === assignedOrganization).map(({ course }) => course.id) ?? []
        : item.course ? [item.course.id] : [],
      tutorIds: platformScope
        ? item.assignments?.tutors.filter(({ organization }) => organization.id === assignedOrganization).map(({ tutor }) => tutor.id) ?? []
        : item.assignedTutors?.map(({ id }) => id) ?? [],
      batchIds: platformScope
        ? item.assignments?.batches.filter(({ organization }) => organization.id === assignedOrganization).map(({ batch }) => batch.id) ?? []
        : item.assignedBatches?.map(({ id }) => id) ?? [],
    });
  };
  const changeAssignmentOrganization = (organizationId: string) => {
    setAssignmentOrganizationId(organizationId);
    const currentItem = assignmentItem;
    setAssignmentValues({
      courseIds: currentItem?.assignments?.courses.filter(({ organization }) => organization.id === organizationId).map(({ course }) => course.id) ?? [],
      tutorIds: currentItem?.assignments?.tutors.filter(({ organization }) => organization.id === organizationId).map(({ tutor }) => tutor.id) ?? [],
      batchIds: currentItem?.assignments?.batches.filter(({ organization }) => organization.id === organizationId).map(({ batch }) => batch.id) ?? [],
    });
  };
  const libraryTitle = kind === 'BOOK' ? 'Reference Books' : 'Teaching Library';
  const libraryPath = kind === 'BOOK' ? 'library' : 'teaching-library';
  if (itemId) return <PortalPage><PageHeader title={detail.data?.item.title ?? (kind === 'BOOK' ? 'Reference Book' : 'Teaching Material')} backTo={manager ? (platformScope ? '/super-admin/platform-library' : isPlatformRole(user?.role) ? `${apiPrefix}/${libraryPath}` : user?.role === 'TUTOR' ? `/tutor/${libraryPath}` : `/org-admin/${libraryPath}`) : `/${user?.role === 'STUDENT' ? 'student' : 'tutor'}/${libraryPath}${courseFilter ? `?courseId=${encodeURIComponent(courseFilter)}` : ''}`} breadcrumbs={[libraryTitle, 'Viewer']} />
    {!embeddedCourseId && <DailyWisdomCards />}
    {detail.isError && <p role="alert" className="notice notice-error">{errorText(detail.error)}</p>}
    {detail.data && <article className="card library-reader"><div className="button-row"><span className="eyebrow">{detail.data.item.category} · {detail.data.item.kind}</span>{!manager && <Button variant="secondary" onClick={() => save.mutate(!detail.data?.item.saved)}>{detail.data.item.saved ? 'Remove from My List' : 'Save to My List'}</Button>}</div>
      <ReferenceBookCover item={detail.data.item} base={base} />
      <h2>{detail.data.item.title}</h2><p>{detail.data.item.description}</p>{detail.data.item.course && <p className="muted">{detail.data.item.course.code} — {detail.data.item.course.title}</p>}
      {detail.data.item.conversionStatus === 'PENDING' && <p className="notice notice-info" role="status">Preparing the document preview…</p>}
      {detail.data.item.conversionStatus === 'FAILED' && <div className="notice notice-warning"><p>Preview not available.</p><Button variant="secondary" disabled={downloadOriginal.isPending} onClick={() => downloadOriginal.mutate()}>{downloadOriginal.isPending ? 'Preparing download…' : 'Download file'}</Button>{downloadOriginal.isError && <p role="alert">{errorText(downloadOriginal.error)}</p>}</div>}
      {detail.data.item.externalUrl
        ? <a href={detail.data.item.externalUrl} target="_blank" rel="noopener noreferrer">Open secure resource</a>
        : detail.data.item.contentText && <div className="library-reader-pages"><div className="library-watermark" aria-hidden="true">{user?.name} · {user?.studentId ?? user?.email}</div>{detail.data.item.contentText.split(/\n{2,}/).map((page, index) => <section key={index}><p className="eyebrow">Page {index + 1}</p><p>{page}</p></section>)}</div>}
      {viewer.isLoading && <p className="loading">Preparing secure document viewer…</p>}
      {viewer.isError && <p role="alert" className="notice notice-error">{errorText(viewer.error)}</p>}
      {viewer.data && detail.data.item.conversionStatus === 'READY' && <ProtectedDocumentViewer pageCount={viewer.data.pageCount} pageUrlBase={`${base}/${itemId}/pages`} />}
    </article>}
  </PortalPage>;

  const listedItems = items.data?.items.filter((item) => item.kind === kind) ?? [];
  const categories = [...new Set(listedItems.map((item) => item.category))];
  const isUnassigned = (item: LibraryItem) => platformScope
    ? !item.assignedOrganizations?.length
    : !item.course && !item.assignedCourses?.length && !item.assignedTutors?.length && !item.assignedBatches?.length;
  const unassignedItems = manager ? listedItems.filter(isUnassigned) : [];
  const assignedItems = manager ? listedItems.filter((item) => !isUnassigned(item)) : listedItems;
  const itemListPath = platformScope
    ? '/super-admin/platform-library'
    : manager
      ? isPlatformRole(user?.role) ? `${apiPrefix}/${libraryPath}` : `/${user?.role === 'TUTOR' ? 'tutor' : 'org-admin'}/${libraryPath}`
      : `/student/${libraryPath}`;
  const renderLibraryItem = (item: LibraryItem) => <article className="card library-content-card" key={item.id}>
    <ReferenceBookCover item={item} base={base} />
    <p className="eyebrow">
      {item.category} · {kind === 'BOOK' ? 'REFERENCE BOOK' : 'TEACHING MATERIAL'}
      {item.course && ` · ${item.course.code}`}
      {item.freePreview && ' · FREE PREVIEW'}
      {item.scope === 'PLATFORM' && ' · PLATFORM'}
    </p>
    <h2>{item.title}</h2><p>{item.description}</p>
    <div className="button-row">
      <span className={`status-pill ${item.published ? 'status-published' : 'status-pending'}`}>{item.published ? 'Published' : 'Draft'}</span>
      {isUnassigned(item) && <span className="status-pill status-pending">Unassigned</span>}
    </div>
    <time className="library-content-date" dateTime={item.createdAt}>Added {new Date(item.createdAt).toLocaleDateString()}</time>
    <div className="button-row">
      {!manager && item.locked
        ? <Link className="button" to={embeddedCourseId ? `/student/payments?courseId=${encodeURIComponent(embeddedCourseId)}` : '/student/payments'}>Pay My Fee</Link>
        : <Link className="button button-secondary" to={`${itemListPath}/${item.id}${embeddedCourseId ? `?courseId=${encodeURIComponent(embeddedCourseId)}` : ''}`}>View</Link>}
      {item.canManage && <Button variant="secondary" onClick={() => beginEdit(item)}>Edit</Button>}
      {item.canManage && <Button variant="secondary" disabled={item.kind === 'BOOK' && !item.course && item.scope !== 'PLATFORM'} onClick={() => publish.mutate({ id: item.id, changes: { published: !item.published } })}>{item.published ? 'Unpublish' : 'Publish'}</Button>}
      {item.canManage && <Button variant="secondary" onClick={() => beginAssignment(item)}>Assignments</Button>}
      {item.canManage && (user?.role === 'ORG_ADMIN' || isPlatformRole(user?.role)) && <Button variant="secondary" onClick={() => setUsageItemId(usageItemId === item.id ? '' : item.id)}>Usage</Button>}
      {item.canManage && <Button variant="danger" onClick={() => {
        if (window.confirm(`Delete "${item.title}"? It will be archived, not permanently removed.`)) remove.mutate(item.id);
      }}>Delete</Button>}
      {!manager && item.saved && <span className="muted">Saved to My List</span>}
    </div>
    {item.scope === 'PLATFORM' && !item.canManage && <p className="muted">Platform material · view only</p>}
    {assignmentItem?.id === item.id && <form className="card library-assignment-form" onSubmit={(event) => { event.preventDefault(); saveAssignments.mutate(); }}>
      <h3>Assign {item.title}</h3>
      {platformScope && <label className="field"><span>Organization</span><select className="input" value={assignmentOrganizationId} onChange={(event) => changeAssignmentOrganization(event.target.value)} required>
        <option value="">Select an organization</option>
        {organizations.data?.organizations.filter(({ status }) => status === 'ACTIVE' || status === 'APPROVED').map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </select></label>}
      {organizations.isError && platformScope && <p className="notice notice-error" role="alert">{errorText(organizations.error)}</p>}
      {assignmentTargets.isError && <p className="notice notice-error" role="alert">{errorText(assignmentTargets.error)}</p>}
      {assignmentTargets.isLoading && <p className="loading">Loading assignment targets…</p>}
      {assignmentTargets.data && <>
        <label className="field"><span>{platformScope ? 'Courses (select one or more)' : 'Course'}</span><select className="input" multiple={platformScope} size={platformScope ? 4 : undefined} value={platformScope ? assignmentValues.courseIds : assignmentValues.courseIds[0] ?? ''} onChange={(event) => setAssignmentValues((current) => ({
          ...current,
          courseIds: platformScope
            ? Array.from(event.currentTarget.selectedOptions, (option) => option.value)
            : event.currentTarget.value ? [event.currentTarget.value] : [],
        }))}>
          {!platformScope && <option value="">No specific course</option>}
          {assignmentTargets.data.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}
        </select></label>
        <label className="field"><span>Tutors</span><select className="input" multiple size={4} value={assignmentValues.tutorIds} onChange={(event) => setAssignmentValues((current) => ({ ...current, tutorIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) }))}>
          {assignmentTargets.data.tutors.map((tutor) => <option key={tutor.id} value={tutor.id}>{tutor.name}{tutor.tutorId ? ` · ${tutor.tutorId}` : ''}</option>)}
        </select></label>
        <label className="field"><span>Student groups</span><select className="input" multiple size={4} value={assignmentValues.batchIds} onChange={(event) => setAssignmentValues((current) => ({ ...current, batchIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) }))}>
          {assignmentTargets.data.batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
        </select></label>
      </>}
      <div className="button-row"><Button disabled={saveAssignments.isPending || assignmentTargets.isLoading}>{saveAssignments.isPending ? 'Saving…' : 'Save assignments'}</Button><Button type="button" variant="secondary" onClick={() => setAssignmentItem(null)}>Cancel</Button></div>
      {saveAssignments.isError && <p className="notice notice-error" role="alert">{errorText(saveAssignments.error)}</p>}
      {saveAssignments.isSuccess && <p className="notice notice-success">Assignments saved.</p>}
    </form>}
    {usageItemId === item.id && <div className="library-usage-summary" aria-live="polite">
      {usage.isLoading && <p className="loading">Loading usage…</p>}
      {usage.isError && <p className="notice notice-error" role="alert">{errorText(usage.error)}</p>}
      {usage.data && <p>{usage.data.totalViews} secure viewer access{usage.data.totalViews === 1 ? '' : 'es'} recorded.</p>}
    </div>}
    {publish.isError && <p role="alert" className="notice notice-error">{errorText(publish.error)}</p>}
    {remove.isError && <p role="alert" className="notice notice-error">{errorText(remove.error)}</p>}
  </article>;
  return <PortalPage embedded={Boolean(embeddedCourseId)}>{!embeddedCourseId && <>
    <PageHeader title={courseFilter ? `Course ${libraryTitle}` : libraryTitle} backTo={manager ? (platformScope ? '/super-admin' : isPlatformRole(user?.role) ? `${apiPrefix}/courses` : user?.role === 'TUTOR' ? '/tutor' : '/org-admin') : courseFilter ? `/student/courses/${encodeURIComponent(courseFilter)}` : '/student'} breadcrumbs={['Learn', courseFilter ? `Course ${libraryTitle}` : libraryTitle]} />
    {kind === 'BOOK' && <DailyWisdomCards />}
  </>}
    {manager && <form className="card form-grid library-create-form" onSubmit={(event) => { event.preventDefault(); if (editingId) update.mutate(); else create.mutate(false); }}>
      <h2 className="form-grid-span">{editingId ? `Edit ${kind === 'BOOK' ? 'Reference Book' : 'Teaching Material'}` : `Add ${kind === 'BOOK' ? 'Reference Book' : 'Teaching Material'}`}</h2>
      <label className="field"><span>Title</span><input required className="input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <label className="field"><span>{kind === 'BOOK' ? 'Author name' : 'Author / Source (optional)'}</span><input className="input" placeholder="e.g. Dr. A. P. J. Kalam" value={form.authorName} onChange={(event) => setForm({ ...form, authorName: event.target.value })} /></label>
      <label className="field"><span>Material type</span><select className="input" value={form.materialSubType} onChange={(event) => setForm({ ...form, materialSubType: event.target.value })}>
        <option value="">Standard</option>
        <option value="SYLLABUS">Syllabus</option>
        <option value="TEXTBOOK">Student Textbook</option>
        <option value="PRESENTATION">Presentation (PPT/Slides)</option>
        <option value="WORKBOOK">Workbook / Practical</option>
        <option value="PRACTICAL">Practical Guide</option>
        <option value="REFERENCE_BOOK">Reference Book</option>
      </select></label>
      <label className="field"><span>Category</span><input required className="input" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
      <label className="field"><span>Subject (optional)</span><input className="input" value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label>
      {!platformScope && <label className="field"><span>{kind === 'BOOK' ? 'Course (required to publish)' : 'Course (optional)'}</span><select className="input" value={form.courseId} onChange={(event) => setForm({ ...form, courseId: event.target.value })}><option value="">Unassigned</option>{courses.data?.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></label>}
      {kind === 'BOOK' && !platformScope && !form.courseId && <p className="muted form-grid-span">Select a course before publishing this Reference Book.</p>}
      <label className="field form-grid-span"><span>Description</span><textarea className="input" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      {!editingId && <label className="field form-grid-span"><span>{kind === 'BOOK' ? 'PDF document' : 'PDF, DOC, DOCX, PPTX, JPG, JPEG, or PNG material'} (up to 20 MB)</span><input className="input file-input" type="file" accept={kind === 'BOOK' ? '.pdf,application/pdf' : '.pdf,.doc,.docx,.pptx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,image/jpeg,image/png'} required onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>}
      {kind === 'BOOK' && !editingId && <label className="field form-grid-span"><span>Cover image (JPG, PNG, or WEBP; up to 5 MB)</span><input className="input file-input" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={(event) => setCoverFile(event.target.files?.[0] ?? null)} /></label>}
      <label className="field checkbox-field form-grid-span"><input type="checkbox" checked={form.freePreview} onChange={(event) => setForm({ ...form, freePreview: event.target.checked })} /><span>Free preview (accessible without a subscription)</span></label>
      <div className="form-grid-span button-row"><Button type={editingId ? 'submit' : 'button'} disabled={create.isPending || update.isPending} onClick={editingId ? undefined : () => create.mutate(false)}>{create.isPending || update.isPending ? 'Saving…' : editingId ? 'Save changes' : `Save ${libraryTitle} as draft`}</Button>
        {!editingId && <Button type="button" disabled={create.isPending || update.isPending} onClick={() => create.mutate(true)}>{create.isPending ? 'Publishing…' : `Publish ${libraryTitle}`}</Button>}
        {editingId && <Button type="button" variant="secondary" onClick={() => { setEditingId(''); setForm({ title: '', authorName: '', materialSubType: '', description: '', category: '', subject: '', courseId: '', freePreview: false }); }}>Cancel edit</Button>}</div>
      {create.isError && <p role="alert" className="notice notice-error form-grid-span">{errorText(create.error)}</p>}
      {update.isError && <p role="alert" className="notice notice-error form-grid-span">{errorText(update.error)}</p>}
      {create.isSuccess && <p className="notice notice-success form-grid-span">{libraryTitle} item {create.variables ? 'published' : 'saved as a draft'}.</p>}
      {update.isSuccess && <p className="notice notice-success form-grid-span">Changes saved.</p>}
    </form>}
    <div className="card library-toolbar"><input className="input" aria-label={`Search ${libraryTitle}`} placeholder="Search title and description" value={search} onChange={(event) => setSearch(event.target.value)} />
      <select className="input" aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select>
      {!manager && <button type="button" className={`tab-button${saved ? ' active' : ''}`} aria-pressed={saved} onClick={() => setSaved((value) => !value)}>My List</button>}
      <button type="button" className="button button-secondary" onClick={() => setListView((value) => !value)}>{listView ? 'Card view' : 'List view'}</button>
    </div>
    {items.isError && <p role="alert" className="notice notice-error">{errorText(items.error)}</p>}
    {items.isLoading && <div className="card">Loading {libraryTitle.toLowerCase()}…</div>}
    {!items.isLoading && !listedItems?.length && <div className="card empty-state">
      <h2>{embeddedCourseId ? `No ${libraryTitle.toLowerCase()} in this course` : `No ${libraryTitle.toLowerCase()} yet`}</h2>
      <p>{embeddedCourseId ? `Published ${libraryTitle.toLowerCase()} linked to this course will appear here.` : `Published ${libraryTitle.toLowerCase()} will appear here.`}</p>
    </div>}
    {unassignedItems.length > 0 && <section className="library-content-section">
      <div className="list-heading"><h2>Unassigned {kind === 'BOOK' ? 'Books' : 'Materials'}</h2><span>{unassignedItems.length} item{unassignedItems.length === 1 ? '' : 's'}</span></div>
      <div className={listView ? 'library-item-list list-view' : 'library-item-list'}>{unassignedItems.map(renderLibraryItem)}</div>
    </section>}
    {assignedItems.length > 0 && <section className="library-content-section">
      {manager && <div className="list-heading"><h2>Assigned & Published</h2><span>{assignedItems.length} item{assignedItems.length === 1 ? '' : 's'}</span></div>}
      <div className={listView ? 'library-item-list list-view' : 'library-item-list'}>{assignedItems.map(renderLibraryItem)}</div>
    </section>}
    {user?.role === 'STUDENT' && !embeddedCourseId && <>
      {media.isError && <p role="alert" className="notice notice-error">{errorText(media.error)}</p>}
      {(['VIDEO', 'AUDIO'] as const).map((type) => {
        const mediaItems = media.data?.items.filter((item) => item.type === type) ?? [];
        return <section className="library-content-section" key={type}>
          <div className="list-heading"><h2>{type === 'VIDEO' ? 'Videos' : 'Audios'}</h2><span>{mediaItems.length} item{mediaItems.length === 1 ? '' : 's'}</span></div>
          {media.isLoading && <p className="loading">Loading {type === 'VIDEO' ? 'videos' : 'audios'}…</p>}
          {!media.isLoading && !mediaItems.length && <div className="card empty-state"><h2>No {type === 'VIDEO' ? 'videos' : 'audios'} yet</h2><p>Published media for your active courses will appear here.</p></div>}
          <div className="library-media-grid">{mediaItems.map((item) => <article className="card library-media-card" key={item.id}>
            {item.thumbnailUrl && !item.locked
              ? <img className="library-media-thumbnail" src={`${apiUrl}${item.thumbnailUrl}`} alt={`${item.title} thumbnail`} />
              : <div className="library-content-thumbnail library-media-placeholder" aria-hidden="true">{type === 'VIDEO' ? <Video /> : <Headphones />}</div>}
            <p className="eyebrow"><span className="status-pill status-published">{type}</span> · {item.course.code} · {item.topic?.title ?? 'General lesson'}</p>
            <h3>{item.title}</h3>
            <time className="library-content-date" dateTime={item.publishedAt ?? item.createdAt}>Published {new Date(item.publishedAt ?? item.createdAt).toLocaleDateString()}</time>
            {item.locked
              ? <Link className="button" to={embeddedCourseId ? `/student/payments?courseId=${encodeURIComponent(embeddedCourseId)}` : '/student/payments'}>Pay My Fee</Link>
              : <StudentMediaEmbed media={item} />}
            <div className="button-row"><span className="media-status">{item.completed ? 'Completed' : `${Math.round(item.progressPercent)}% complete`}</span>
              <Link className="button button-secondary" to={`/student/courses/${encodeURIComponent(item.course.id)}/media/${encodeURIComponent(item.id)}`}>Open full player</Link>
            </div>
          </article>)}</div>
        </section>;
      })}
    </>}
  </PortalPage>;
}

export function MyAttendancePage() {
  const [courseId, setCourseId] = useState('');
  const attendance = useQuery({
    queryKey: ['student-attendance', courseId],
    queryFn: () => api<AttendanceSummary>(`/portal/student/attendance${courseId ? `?courseId=${courseId}` : ''}`),
  });
  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, AttendanceSummary['sessions']>();
    for (const session of attendance.data?.sessions ?? []) {
      const date = new Date(session.startsAt);
      const key = date.toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
      groups.set(key, [...(groups.get(key) ?? []), session]);
    }
    return [...groups.entries()];
  }, [attendance.data?.sessions]);
  return <PortalPage><PageHeader title="My Attendance" backTo="/student" breadcrumbs={['Progress', 'Attendance']} />
    {attendance.isError && <p role="alert" className="notice notice-error">{errorText(attendance.error)}</p>}
    <div className="card attendance-filter"><label className="field"><span>Course</span><select className="input" value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">All courses</option>{attendance.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></label></div>
    <div className="stats-grid">{attendance.data?.courses.map((course) => <article className="card stat-card" key={course.id}><p className="eyebrow">{course.code}</p><h2>{course.percentage}%</h2><p>{course.present} of {course.total} sessions</p>{course.low && <p className="notice notice-warning">Below the {course.minimumAttendancePercent}% attendance requirement.</p>}</article>)}</div>
    <div className="card"><h2>Session calendar</h2>{!groupedByMonth.length && <p className="empty-state">No completed sessions are recorded yet.</p>}
      {groupedByMonth.map(([month, sessions]) => <section className="attendance-month" key={month}><h3>{month}</h3><div className="course-list">{sessions.map((session) => <article className="attendance-row" key={session.id}><span>{new Date(session.startsAt).toLocaleDateString()} · {session.title}</span><span>{session.course?.title}</span><strong>{session.status}</strong></article>)}</div></section>)}
    </div>
  </PortalPage>;
}

export function TrackKnowledgePage() {
  const client = useQueryClient();
  const [tab, setTab] = useState<'LEARNING_GAMES' | 'PLAY' | 'PROGRESS'>('LEARNING_GAMES');
  const knowledge = useQuery({ queryKey: ['student-knowledge'], queryFn: () => api<Knowledge>('/portal/student/knowledge') });
  const rate = useMutation({
    mutationFn: ({ gameKey, rating }: { gameKey: string; rating: number }) =>
      api('/portal/student/knowledge/ratings', { method: 'PUT', body: JSON.stringify({ gameKey, rating }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['student-knowledge'] }); },
  });
  const attempts = knowledge.data?.attempts ?? [];
  return <PortalPage><PageHeader title="Track My Knowledge" backTo="/student" breadcrumbs={['Practice', 'Track My Knowledge']} />
    <div className="media-tabs" role="tablist" aria-label="Knowledge tabs">
      <button className={`tab-button${tab === 'LEARNING_GAMES' ? ' active' : ''}`} role="tab" aria-selected={tab === 'LEARNING_GAMES'} onClick={() => setTab('LEARNING_GAMES')}>Learning Games</button>
      <button className={`tab-button${tab === 'PLAY' ? ' active' : ''}`} role="tab" aria-selected={tab === 'PLAY'} onClick={() => setTab('PLAY')}>Play and Practice</button>
      <button className={`tab-button${tab === 'PROGRESS' ? ' active' : ''}`} role="tab" aria-selected={tab === 'PROGRESS'} onClick={() => setTab('PROGRESS')}>My Progress</button>
    </div>
    {knowledge.isError && <p role="alert" className="notice notice-error">{errorText(knowledge.error)}</p>}
    {tab === 'LEARNING_GAMES' ? <LearningGamesPanel /> : tab === 'PLAY' ? <div className="knowledge-game-grid">{games.map((game) => {
      const rating = knowledge.data?.ratings.find((item) => item.gameKey === game.key)?.rating ?? 0;
      return <article className="card" key={game.key}><p className="eyebrow">LEARNING GAME</p><h2>{game.title}</h2><p>{game.description}</p>
        <div className="button-row"><Link className="button button-secondary" to="/student/practice">Play / practice</Link><span className="star-rating" aria-label={`Rate ${game.title}`}>{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" aria-label={`${value} stars`} aria-pressed={rating === value} onClick={() => rate.mutate({ gameKey: game.key, rating: value })}>{value <= rating ? '★' : '☆'}</button>)}</span></div>
      </article>;
    })}</div> : <><div className="stats-grid"><article className="card stat-card"><p className="eyebrow">Assessment average</p><h2>{attempts.length ? Math.round(attempts.reduce((sum, item) => sum + (item.percentage ?? 0), 0) / attempts.length) : 0}%</h2><p>{attempts.length} submitted assessments</p></article><article className="card stat-card"><p className="eyebrow">Practice sessions</p><h2>{knowledge.data?.practice.length ?? 0}</h2><p>completed or in progress</p></article><article className="card stat-card"><p className="eyebrow">Learning media</p><h2>{knowledge.data?.media.completed ?? 0}/{knowledge.data?.media.total ?? 0}</h2><p>completed videos and audios</p></article></div>
      <div className="card"><h2>Assessment results</h2>{attempts.length ? <div className="knowledge-chart">{attempts.map((attempt) => <div className="knowledge-bar-row" key={attempt.id}><span>{attempt.assessment.title}</span><div className="knowledge-bar"><span style={{ width: `${Math.min(100, Math.max(0, attempt.percentage ?? 0))}%` }} /></div><strong>{Math.round(attempt.percentage ?? 0)}%</strong></div>)}</div> : <p className="empty-state">Complete an assessment to see your progress.</p>}</div>
      <div className="card"><h2>Recent practice</h2>{knowledge.data?.practice.slice(0, 10).map((item) => <p key={item.id}>{formatWhen(item.createdAt)} · {item.course.title} · {item.score}/{item.totalQuestions}</p>)}</div>
    </>}
    {rate.isError && <p role="alert" className="notice notice-error">{errorText(rate.error)}</p>}
  </PortalPage>;
}

export function MyCertificatesPage() {
  const achievements = useQuery({
    queryKey: ['student-achievements'],
    queryFn: () => api<{ certificateCount: number; completedCourses: number; passedAssessments: number; certificates: Certificate[] }>('/student/achievements'),
  });
  const certificates = achievements.data?.certificates ?? [];
  const [downloadError, setDownloadError] = useState('');
  const download = async (certificate: Certificate) => {
    setDownloadError('');
    try {
      await downloadCertificatePdf(certificate);
    } catch (error) {
      setDownloadError(errorText(error));
    }
  };
  return <PortalPage><PageHeader title="My Achievement" backTo="/student" breadcrumbs={['Progress', 'My Achievement']} />
    {achievements.isError && <p role="alert" className="notice notice-error">{errorText(achievements.error)}</p>}
    {downloadError && <p role="alert" className="notice notice-error">{downloadError}</p>}
    <div className="stats-grid achievement-summary">
      <article className="card stat-card"><p className="eyebrow">Total Certificates</p><h2><AnimatedNumber value={achievements.data?.certificateCount ?? 0} /></h2></article>
      <article className="card stat-card"><p className="eyebrow">Completed Courses</p><h2><AnimatedNumber value={achievements.data?.completedCourses ?? 0} /></h2></article>
      <article className="card stat-card"><p className="eyebrow">Assessments Passed</p><h2><AnimatedNumber value={achievements.data?.passedAssessments ?? 0} /></h2></article>
    </div>
    {achievements.isLoading && <p className="loading">Loading your achievements…</p>}
    {!achievements.isLoading && certificates.length === 0 && <div className="card empty-state"><h2>Complete a course to earn your first certificate</h2></div>}
    <div className="course-list achievement-certificates">{certificates.map((certificate) => <article className="card" key={certificate.id}>
      <p className={certificate.isSample ? 'notice notice-info' : 'eyebrow'}>{certificate.isSample ? 'SAMPLE · NOT ISSUED' : certificate.certificateNo}</p><h2>{certificate.course.title}</h2>
      <p>{certificate.organization.name} · {certificate.isSample ? 'Sample course completion' : 'Completed'} {new Date(certificate.issuedAt).toLocaleDateString()} · {certificate.score === null || certificate.score === undefined ? 'Score unavailable' : `Score ${Math.round(certificate.score)}%`} · {certificate.isSample ? 'Sample reference' : `Certificate ID ${certificate.certificateNo}`}</p>
      <div className="button-row">
        <Link className="button button-secondary" to={`/student/certificates/${certificate.id}`}>View</Link>
        <Button onClick={() => void download(certificate)}>{certificate.isSample ? 'Download Sample Certificate' : 'Download'}</Button>
        <Link className="button button-secondary" to={`/student/certificates/${certificate.id}?print=true`}>Print</Link>
        {!certificate.isSample && <Link to={`/certificate-verify/${certificate.verificationCode}`}>Verify certificate</Link>}
      </div>
    </article>)}</div>
  </PortalPage>;
}

export function CertificateDetailPage() {
  const { certificateId } = useParams();
  const certificates = useQuery({ queryKey: ['student-certificates'], queryFn: () => api<{ certificates: Certificate[] }>('/portal/student/certificates') });
  const certificate = certificates.data?.certificates.find((item) => item.id === certificateId);
  const artwork = useMemo(() => certificate ? certificateArtworkData(certificate) : null, [certificate]);
  const backTo = certificate ? `/student/courses/${encodeURIComponent(certificate.course.id)}/certificate` : '/student/certificates';
  const [downloadError, setDownloadError] = useState('');
  useEffect(() => {
    if (certificate && new URLSearchParams(window.location.search).get('print') === 'true') window.print();
  }, [certificate]);
  return <PortalPage><PageHeader title="Certificate" backTo={backTo} breadcrumbs={['My Courses', 'My Certificate']} />
    {downloadError && <p role="alert" className="notice notice-error">{downloadError}</p>}
    {certificates.isLoading && <p className="loading">Loading certificate…</p>}
    {certificates.isError && <p role="alert" className="notice notice-error">{errorText(certificates.error)}</p>}
    {!certificates.isLoading && !certificates.isError && !certificate && <div className="card empty-state"><h2>Certificate not found</h2><p>This certificate is not available in your account.</p></div>}
    {certificate && artwork && <article className="certificate-page certificate-print-root">
      <CertificateArtwork data={artwork} />
      <div className="button-row no-print">
        <Button onClick={() => { void downloadCertificatePdf(certificate).catch((error: unknown) => setDownloadError(errorText(error))); }}>
          {certificate.isSample ? 'Download Sample Certificate' : 'Download Certificate'}
        </Button>
        <Button variant="secondary" onClick={() => window.print()}>Print Certificate</Button>
      </div>
    </article>}
  </PortalPage>;
}

export function CourseCertificatePage({ courseId }: { courseId: string }) {
  const client = useQueryClient();
  const [downloadError, setDownloadError] = useState('');
  const [samplePreviewOpen, setSamplePreviewOpen] = useState(false);
  const certificates = useQuery({
    queryKey: ['student-certificates'],
    queryFn: () => api<{ certificates: Certificate[] }>('/portal/student/certificates'),
  });
  const certificate = certificates.data?.certificates.find((item) => item.course.id === courseId);
  const artwork = useMemo(() => certificate ? certificateArtworkData(certificate) : null, [certificate]);
  useEffect(() => {
    if (!certificate) return;
    void Promise.all([
      client.invalidateQueries({ queryKey: ['student-courses-enrolled'] }),
      client.invalidateQueries({ queryKey: ['student-course', courseId] }),
    ]);
  }, [certificate, client, courseId]);
  const download = async (item: Certificate) => {
    setDownloadError('');
    try {
      await downloadCertificatePdf(item);
    } catch (error) {
      setDownloadError(errorText(error));
    }
  };
  return <section className="course-section course-certificate-section">
    <h2>My certificate</h2>
    {certificates.isError && <p role="alert" className="notice notice-error">{errorText(certificates.error)}</p>}
    {certificates.isLoading && <p className="loading">Loading your certificate…</p>}
    {!certificates.isLoading && !certificates.isError && !certificate && <div className="card empty-state">
      <p className="status-pill status-pending">NOT YET ISSUED</p>
      <h3>Certificate status</h3>
      <p>Your certificates will appear here once you complete a course.</p>
      <p className="muted">Eligibility follows the course’s existing completion rules, including syllabus, attendance, published media, and required assessment criteria.</p>
    </div>}
    {certificate && artwork && <article className="card certificate-summary">
      <div className="certificate-summary-details">
        <p className={certificate.isSample ? 'notice notice-info' : 'notice notice-success'}>
          {certificate.isSample ? 'SAMPLE · NOT ISSUED' : 'Course completed · Certificate issued'}
        </p>
        <p className="eyebrow">{certificate.organization.name}</p>
        <h3>{certificate.course.title}</h3>
        <p>{certificate.student.name}</p>
        <p className="muted">{certificate.isSample
          ? `Sample completion ${new Date(certificate.issuedAt).toLocaleDateString()} · Not an issued certificate`
          : `Completed ${new Date(certificate.issuedAt).toLocaleDateString()} · Certificate ID ${certificate.certificateNo}`}
        </p>
        <div className="button-row">
          <Link className="button button-secondary" to={`/student/certificates/${certificate.id}`}>View Certificate</Link>
          <Button onClick={() => void download(certificate)}>{certificate.isSample ? 'Download Sample Certificate' : 'Download Certificate'}</Button>
        </div>
      </div>
      <div className="certificate-summary-preview"><CertificateArtwork data={artwork} compact /></div>
    </article>}
    {downloadError && <p role="alert" className="notice notice-error">{downloadError}</p>}
    <div className="certificate-sample-action">
      <p className="muted">Review the certificate design using clearly marked sample data. This preview does not create an issued certificate.</p>
      <Button type="button" variant="secondary" onClick={() => setSamplePreviewOpen(true)}>Preview Sample Certificate</Button>
    </div>
    {samplePreviewOpen && <CertificatePreviewDialog data={sampleCertificateArtwork} onClose={() => setSamplePreviewOpen(false)} />}
  </section>;
}

export function CertificateVerificationPage() {
  const { verificationCode } = useParams();
  const certificate = useQuery({
    queryKey: ['certificate-verification', verificationCode],
    queryFn: () => api<{ certificate: Omit<Certificate, 'id' | 'verificationCode' | 'student'> & { student: { name: string } } }>(`/public/certificates/${verificationCode}`),
    enabled: Boolean(verificationCode),
  });
  return <section className="narrow-card card"><PageHeader title="Certificate verification" backTo="/student/login" breadcrumbs={['Public', 'Verification']} />
    {certificate.isLoading && <p>Verifying…</p>}{certificate.isError && <p role="alert" className="notice notice-error">{errorText(certificate.error)}</p>}
    {certificate.data && <><p className="notice notice-success">Certificate verified</p><p>{certificate.data.certificate.student.name} completed {certificate.data.certificate.course.title} at {certificate.data.certificate.organization.name}.</p><p>Certificate No. {certificate.data.certificate.certificateNo}</p></>}
  </section>;
}
