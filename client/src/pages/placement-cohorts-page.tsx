import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { CompanyPlacementPanel } from '../components/company-placement-panel';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type AssignmentRow = {
  id: string;
  title: string;
  instructions: string;
  dueAt: string;
  maxScore: number;
  course: { code: string; title: string };
  submissions: Array<{
    id: string;
    submissionText: string;
    score: number | null;
    feedback: string | null;
    studentUser: { id: string; name: string; email: string };
  }>;
};

type InterviewRow = {
  id: string;
  targetRole: string;
  scheduledFor: string;
  meetingUrl: string | null;
  status: 'REQUESTED' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  score: number | null;
  feedback: string | null;
  studentUser: { name: string; email: string };
  mentorUser: { name: string } | null;
};

type ShortlistCandidate = {
  studentId: string;
  name: string;
  email: string;
  completedCourses: number;
  badges: number;
  bestInterviewScore: number | null;
  targetRole: string | null;
};

export function PlacementCohortsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStudent = user?.role === 'STUDENT';
  const isManager = ['ORG_ADMIN', 'TUTOR', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.role ?? '');

  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [submissionDrafts, setSubmissionDrafts] = useState<Record<string, string>>({});
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [targetRole, setTargetRole] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const assignmentsQuery = useQuery({
    queryKey: ['cohort-assignments'],
    queryFn: () => api<{ assignments: AssignmentRow[] }>('/journeys/assignments'),
  });

  const interviewsQuery = useQuery({
    queryKey: ['mock-interviews'],
    queryFn: () => api<{ interviews: InterviewRow[] }>('/journeys/mock-interviews'),
  });

  const shortlistQuery = useQuery({
    queryKey: ['placement-shortlist'],
    queryFn: () => api<{ candidates: ShortlistCandidate[] }>('/journeys/placement-shortlist'),
    enabled: isManager,
  });

  const coursesQuery = useQuery({
    queryKey: ['cohorts-courses'],
    queryFn: () => api<{ courses: Array<{ id: string; code: string; title: string }> }>('/courses'),
    enabled: isManager,
  });

  const createAssignmentMutation = useMutation({
    mutationFn: () => api('/journeys/assignments', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title,
        instructions,
        dueAt: new Date(dueAt).toISOString(),
        maxScore: 100,
      }),
    }),
    onSuccess: async () => {
      setError('');
      setTitle('');
      setInstructions('');
      setNotice('Cohort assignment published.');
      await queryClient.invalidateQueries({ queryKey: ['cohort-assignments'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create assignment.'),
  });

  const submitAssignmentMutation = useMutation({
    mutationFn: ({ assignmentId, text }: { assignmentId: string; text: string }) => api(
      `/journeys/assignments/${encodeURIComponent(assignmentId)}/submit`,
      { method: 'POST', body: JSON.stringify({ submissionText: text }) },
    ),
    onSuccess: async () => {
      setNotice('Assignment submitted.');
      await queryClient.invalidateQueries({ queryKey: ['cohort-assignments'] });
    },
  });

  const gradeMutation = useMutation({
    mutationFn: ({ submissionId, score, feedback }: { submissionId: string; score: number; feedback: string }) => api(
      `/journeys/submissions/${encodeURIComponent(submissionId)}/grade`,
      { method: 'POST', body: JSON.stringify({ score, feedback }) },
    ),
    onSuccess: async () => {
      setNotice('Submission graded.');
      await queryClient.invalidateQueries({ queryKey: ['cohort-assignments'] });
    },
  });

  const requestInterviewMutation = useMutation({
    mutationFn: () => api('/journeys/mock-interviews', {
      method: 'POST',
      body: JSON.stringify({ targetRole, scheduledFor: new Date(scheduledFor).toISOString() }),
    }),
    onSuccess: async () => {
      setError('');
      setTargetRole('');
      setScheduledFor('');
      setNotice('Mock interview requested.');
      await queryClient.invalidateQueries({ queryKey: ['mock-interviews'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not book mock interview.'),
  });

  const completeInterviewMutation = useMutation({
    mutationFn: ({ id, score, feedback }: { id: string; score: number; feedback: string }) => api(
      `/journeys/mock-interviews/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'COMPLETED', score, feedback }) },
    ),
    onSuccess: async () => {
      setNotice('Mock interview completed and scored.');
      await queryClient.invalidateQueries({ queryKey: ['mock-interviews'] });
      await queryClient.invalidateQueries({ queryKey: ['placement-shortlist'] });
    },
  });

  const backTo = isStudent ? '/student' : user?.role === 'ORG_ADMIN' ? '/org-admin' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <p className="eyebrow">COHORTS &amp; PLACEMENT PREP</p>
        <PageHeader title="Cohort Assignments, Mock Interviews & Placement" backTo={backTo} breadcrumbs={['Dashboard', 'Cohorts & Placement']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {isManager && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Publish Cohort Assignment</h2>
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                createAssignmentMutation.mutate();
              }}
            >
              <div className="form-grid">
                <label className="field">
                  <span>Course</span>
                  <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
                    <option value="">Select course…</option>
                    {(coursesQuery.data?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
                  </select>
                </label>
                <Field label="Assignment Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
                <Field label="Due Date & Time" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} required />
                <label className="field form-grid-span">
                  <span>Instructions</span>
                  <textarea className="input textarea" value={instructions} onChange={(e) => setInstructions(e.target.value)} required />
                </label>
              </div>
              <div>
                <Button type="submit" disabled={createAssignmentMutation.isPending}>Publish Assignment</Button>
              </div>
            </form>
          </section>
        )}

        <section className="module-section">
          <h2>Cohort Assignments</h2>
          <div className="form-stack">
            {(assignmentsQuery.data?.assignments ?? []).map((a) => (
              <article className="card" key={a.id} style={{ padding: '18px' }}>
                <div className="course-meta">
                  <strong>{a.course.code} · {a.title}</strong>
                  <small className="muted">Due: {new Date(a.dueAt).toLocaleString()} · Max: {a.maxScore}</small>
                </div>
                <p style={{ margin: '8px 0' }}>{a.instructions}</p>

                {isStudent && (
                  <div className="form-stack" style={{ marginTop: '10px' }}>
                    {a.submissions[0] && (
                      <p className="notice notice-info">
                        Submitted: {a.submissions[0].submissionText}
                        {a.submissions[0].score !== null ? ` · Score: ${a.submissions[0].score}/${a.maxScore}` : ' · Pending grading'}
                      </p>
                    )}
                    <div className="inline-input">
                      <input
                        className="input"
                        placeholder="Paste assignment link or answer…"
                        value={submissionDrafts[a.id] ?? ''}
                        onChange={(e) => setSubmissionDrafts((p) => ({ ...p, [a.id]: e.target.value }))}
                      />
                      <Button
                        disabled={!submissionDrafts[a.id]?.trim()}
                        onClick={() => submitAssignmentMutation.mutate({ assignmentId: a.id, text: submissionDrafts[a.id]!.trim() })}
                      >
                        Submit
                      </Button>
                    </div>
                  </div>
                )}

                {isManager && a.submissions.map((sub) => (
                  <div key={sub.id} style={{ marginTop: '10px', padding: '10px', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
                    <p style={{ margin: 0 }}><strong>{sub.studentUser.name}</strong>: {sub.submissionText}</p>
                    {sub.score !== null ? (
                      <small className="muted">Graded: {sub.score}/{a.maxScore} — {sub.feedback ?? 'No feedback'}</small>
                    ) : (
                      <div className="inline-input" style={{ marginTop: '6px' }}>
                        <input
                          className="input"
                          type="number"
                          placeholder="Score"
                          value={gradeDrafts[sub.id]?.score ?? ''}
                          onChange={(e) => setGradeDrafts((p) => ({ ...p, [sub.id]: { score: e.target.value, feedback: p[sub.id]?.feedback ?? '' } }))}
                        />
                        <input
                          className="input"
                          placeholder="Feedback"
                          value={gradeDrafts[sub.id]?.feedback ?? ''}
                          onChange={(e) => setGradeDrafts((p) => ({ ...p, [sub.id]: { score: p[sub.id]?.score ?? '0', feedback: e.target.value } }))}
                        />
                        <Button
                          variant="secondary"
                          onClick={() => gradeMutation.mutate({
                            submissionId: sub.id,
                            score: Number(gradeDrafts[sub.id]?.score ?? 0),
                            feedback: gradeDrafts[sub.id]?.feedback ?? '',
                          })}
                        >
                          Grade
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </article>
            ))}
          </div>
        </section>

        <section className="module-section">
          <h2>Mock Interviews</h2>
          {isStudent && (
            <form
              className="card form-stack"
              style={{ padding: '18px', marginBottom: '16px' }}
              onSubmit={(e) => {
                e.preventDefault();
                requestInterviewMutation.mutate();
              }}
            >
              <h3>Book a Mock Interview</h3>
              <div className="form-grid">
                <Field label="Target Role" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} required placeholder="e.g. Backend Engineer" />
                <Field label="Preferred Date & Time" type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} required />
              </div>
              <div>
                <Button type="submit" disabled={requestInterviewMutation.isPending}>Book Mock Interview</Button>
              </div>
            </form>
          )}
          <div className="approval-list">
            {(interviewsQuery.data?.interviews ?? []).map((interview) => (
              <div className="card approval-row" key={interview.id}>
                <div>
                  <span className={`status-pill status-${interview.status.toLowerCase()}`}>{interview.status}</span>
                  <strong> {interview.targetRole}</strong> · {interview.studentUser.name}
                  <p className="muted">
                    Scheduled: {new Date(interview.scheduledFor).toLocaleString()}
                    {interview.score !== null ? ` · Score: ${interview.score}/100` : ''}
                    {interview.feedback ? ` · ${interview.feedback}` : ''}
                  </p>
                </div>
                {isManager && interview.status !== 'COMPLETED' && (
                  <Button
                    variant="secondary"
                    onClick={() => completeInterviewMutation.mutate({ id: interview.id, score: 85, feedback: 'Strong problem solving and communication.' })}
                  >
                    Complete &amp; Score (85)
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>

        {isManager && (shortlistQuery.data?.candidates ?? []).length > 0 && (
          <section className="module-section">
            <h2>Employer Placement Shortlist</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Candidate</th><th>Target Role</th><th>Completed Courses</th><th>Badges</th><th>Best Interview</th></tr></thead>
                <tbody>
                  {(shortlistQuery.data?.candidates ?? []).map((c) => (
                    <tr key={c.studentId}>
                      <td>{c.name} ({c.email})</td>
                      <td>{c.targetRole ?? '—'}</td>
                      <td>{c.completedCourses}</td>
                      <td>{c.badges}</td>
                      <td>{c.bestInterviewScore !== null ? `${c.bestInterviewScore}/100` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <CompanyPlacementPanel />
      </section>
    </div>
  );
}
