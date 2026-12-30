import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type DoubtTicketRow = {
  id: string;
  subject: string;
  description: string;
  status: 'OPEN' | 'ASSIGNED' | 'RESOLVED';
  slaDueAt: string;
  createdAt: string;
  course: { id: string; code: string; title: string } | null;
  studentUser: { id: string; name: string; email: string };
  assignedMentor: { id: string; name: string } | null;
  messages: Array<{ id: string; body: string; createdAt: string; senderUser: { name: string; role: string } }>;
};

type AdaptiveData = {
  averageQuizPercent: number;
  codingPassRatePercent: number;
  recommendedDifficulty: string;
  weakCategories: string[];
  recommendedCourses: Array<{ id: string; code: string; title: string; category: string; difficulty: string; averageRating: number }>;
};

export function DoubtsMentorshipPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStudent = user?.role === 'STUDENT';
  const isMentor = ['ORG_ADMIN', 'TUTOR', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.role ?? '');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [courseId, setCourseId] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const adaptiveQuery = useQuery({
    queryKey: ['adaptive-recommendations'],
    queryFn: () => api<AdaptiveData>('/interactive/adaptive-recommendations'),
    enabled: isStudent,
  });

  const recommendedPracticeQuery = useQuery({
    queryKey: ['recommended-practice-qa'],
    queryFn: () => api<{ weakTopics: string[]; questions: Array<{ id: string; courseId: string; type: string; prompt: string; topic: string; difficulty: string; course: { title: string; code: string } }> }>('/learning/student/practice/recommended'),
    enabled: isStudent,
  });

  const doubtsQuery = useQuery({
    queryKey: ['doubt-tickets'],
    queryFn: () => api<{ tickets: DoubtTicketRow[] }>('/interactive/doubts'),
  });

  const coursesQuery = useQuery({
    queryKey: ['doubts-courses'],
    queryFn: () => api<{ enrollments: Array<{ course: { id: string; code: string; title: string } }> }>('/student/courses/enrolled'),
    enabled: isStudent,
  });

  const createTicketMutation = useMutation({
    mutationFn: () => api('/interactive/doubts', {
      method: 'POST',
      body: JSON.stringify({ subject, description, ...(courseId ? { courseId } : {}) }),
    }),
    onSuccess: async () => {
      setError('');
      setSubject('');
      setDescription('');
      setNotice('Doubt ticket submitted with 24h SLA.');
      await queryClient.invalidateQueries({ queryKey: ['doubt-tickets'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not submit doubt.'),
  });

  const assignMutation = useMutation({
    mutationFn: (ticketId: string) => api(`/interactive/doubts/${encodeURIComponent(ticketId)}/assign`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['doubt-tickets'] });
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (ticketId: string) => api(`/interactive/doubts/${encodeURIComponent(ticketId)}/resolve`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['doubt-tickets'] });
    },
  });

  const replyMutation = useMutation({
    mutationFn: ({ ticketId, body }: { ticketId: string; body: string }) => api(
      `/interactive/doubts/${encodeURIComponent(ticketId)}/reply`,
      { method: 'POST', body: JSON.stringify({ body }) },
    ),
    onSuccess: async (_data, vars) => {
      setReplyDrafts((prev) => ({ ...prev, [vars.ticketId]: '' }));
      await queryClient.invalidateQueries({ queryKey: ['doubt-tickets'] });
    },
  });

  const backTo = isStudent ? '/student' : user?.role === 'ORG_ADMIN' ? '/org-admin' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <p className="eyebrow">ADAPTIVE LEARNING &amp; MENTORSHIP</p>
        <PageHeader title="Doubt Resolution & Recommendations" backTo={backTo} breadcrumbs={['Dashboard', 'Doubts & Adaptive']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {isStudent && adaptiveQuery.data && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Adaptive Learning Recommendations</h2>
            <p className="muted">
              Quiz Average: <strong>{adaptiveQuery.data.averageQuizPercent}%</strong> · Coding Pass Rate: <strong>{adaptiveQuery.data.codingPassRatePercent}%</strong> · Recommended Level: <strong>{adaptiveQuery.data.recommendedDifficulty}</strong>
            </p>
            {adaptiveQuery.data.weakCategories.length > 0 && (
              <p className="notice notice-info">Focus areas to revise: {adaptiveQuery.data.weakCategories.join(', ')}</p>
            )}
            {adaptiveQuery.data.recommendedCourses.length > 0 && (
              <div className="notes-grid" style={{ marginTop: '12px' }}>
                {adaptiveQuery.data.recommendedCourses.map((c) => (
                  <article className="card note-card" key={c.id}>
                    <span className="status-pill status-published">{c.difficulty}</span>
                    <h3>{c.code} · {c.title}</h3>
                    <p className="muted">{c.category} · {c.averageRating.toFixed(1)} ★</p>
                    <Link className="button button-secondary" to="/student/marketplace">View in Marketplace</Link>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {isStudent && recommendedPracticeQuery.data && recommendedPracticeQuery.data.questions.length > 0 && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Suggested Practice Q/A for You</h2>
            {recommendedPracticeQuery.data.weakTopics.length > 0 && (
              <p className="muted">Suggested topics: {recommendedPracticeQuery.data.weakTopics.join(', ')}</p>
            )}
            <div className="notes-grid" style={{ marginTop: '12px' }}>
              {recommendedPracticeQuery.data.questions.slice(0, 4).map((q) => (
                <article className="card note-card" key={q.id}>
                  <span className="status-pill status-published">{q.type.replace('_', ' ')} · {q.difficulty}</span>
                  <h3>{q.topic}</h3>
                  <p>{q.prompt}</p>
                  <p className="muted">{q.course.code} · {q.course.title}</p>
                  <Link className="button button-secondary" to={`/student/courses/${encodeURIComponent(q.courseId)}/practice`}>Practice Now</Link>
                </article>
              ))}
            </div>
          </section>
        )}

        {isStudent && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Ask a Mentor (1-on-1 Doubt Ticket)</h2>
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                createTicketMutation.mutate();
              }}
            >
              <div className="form-grid">
                <Field label="Doubt Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required placeholder="e.g. Recursion base case confusion" />
                <label className="field">
                  <span>Course (optional)</span>
                  <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                    <option value="">General question</option>
                    {(coursesQuery.data?.enrollments ?? []).map((e) => <option key={e.course.id} value={e.course.id}>{e.course.code} · {e.course.title}</option>)}
                  </select>
                </label>
                <label className="field form-grid-span">
                  <span>Describe your doubt</span>
                  <textarea className="input textarea" value={description} onChange={(e) => setDescription(e.target.value)} required />
                </label>
              </div>
              <div>
                <Button type="submit" disabled={createTicketMutation.isPending}>Submit Doubt Ticket</Button>
              </div>
            </form>
          </section>
        )}

        <section className="module-section">
          <h2>Mentorship Doubt Queue ({doubtsQuery.data?.tickets.length ?? 0})</h2>
          {doubtsQuery.isLoading && <p className="loading">Loading doubt tickets…</p>}
          <div className="form-stack">
            {(doubtsQuery.data?.tickets ?? []).map((ticket) => (
              <article className="card" key={ticket.id} style={{ padding: '18px' }}>
                <div className="course-meta">
                  <div>
                    <span className={`status-pill status-${ticket.status.toLowerCase()}`}>{ticket.status}</span>
                    <strong style={{ marginLeft: '8px' }}>{ticket.subject}</strong>
                  </div>
                  <small className="muted">SLA Due: {new Date(ticket.slaDueAt).toLocaleString()}</small>
                </div>
                <p style={{ margin: '8px 0' }}>{ticket.description}</p>
                <p className="muted" style={{ fontSize: '12px' }}>
                  Student: {ticket.studentUser.name}
                  {ticket.course ? ` · Course: ${ticket.course.title}` : ''}
                  {ticket.assignedMentor ? ` · Mentor: ${ticket.assignedMentor.name}` : ''}
                </p>

                {isMentor && ticket.status !== 'RESOLVED' && (
                  <div className="row-actions" style={{ marginTop: '8px' }}>
                    {!ticket.assignedMentor && (
                      <Button variant="secondary" onClick={() => assignMutation.mutate(ticket.id)}>Assign to Me</Button>
                    )}
                    <Button onClick={() => resolveMutation.mutate(ticket.id)}>Mark Resolved</Button>
                  </div>
                )}

                {ticket.messages.map((m) => (
                  <div key={m.id} style={{ marginTop: '8px', paddingLeft: '12px', borderLeft: '3px solid var(--border-subtle)' }}>
                    <p style={{ margin: '2px 0' }}>{m.body}</p>
                    <small className="muted">{m.senderUser.name} ({m.senderUser.role})</small>
                  </div>
                ))}

                {ticket.status !== 'RESOLVED' && (
                  <div className="inline-input" style={{ marginTop: '10px' }}>
                    <input
                      className="input"
                      placeholder="Write a message…"
                      value={replyDrafts[ticket.id] ?? ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [ticket.id]: e.target.value }))}
                    />
                    <Button
                      variant="secondary"
                      disabled={!replyDrafts[ticket.id]?.trim() || replyMutation.isPending}
                      onClick={() => replyMutation.mutate({ ticketId: ticket.id, body: replyDrafts[ticket.id]!.trim() })}
                    >
                      Send
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      </section>
    </div>
  );
}
