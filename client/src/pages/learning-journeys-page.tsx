import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type JourneyRow = {
  id: string;
  title: string;
  roleTrack: string;
  description: string | null;
  steps: Array<{
    id: string;
    stageLabel: string;
    prerequisite: boolean;
    enrollmentStatus: string | null;
    course: { id: string; code: string; title: string; difficulty: string; plannedHours: number };
  }>;
};

type BadgeRow = {
  id: string;
  title: string;
  skillTag: string;
  verifyCode: string;
  issuedAt: string;
  studentUser: { name: string };
};

export function LearningJourneysPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isManager = ['ORG_ADMIN', 'TUTOR', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.role ?? '');
  const [title, setTitle] = useState('');
  const [roleTrack, setRoleTrack] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCourses, setSelectedCourses] = useState<Array<{ courseId: string; stageLabel: string }>>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const journeysQuery = useQuery({
    queryKey: ['learning-journeys'],
    queryFn: () => api<{ journeys: JourneyRow[] }>('/journeys/tracks'),
  });

  const badgesQuery = useQuery({
    queryKey: ['skill-badges'],
    queryFn: () => api<{ badges: BadgeRow[] }>('/journeys/badges'),
  });

  const coursesQuery = useQuery({
    queryKey: ['journeys-courses'],
    queryFn: () => api<{ courses: Array<{ id: string; code: string; title: string }> }>('/courses'),
    enabled: isManager,
  });

  const createMutation = useMutation({
    mutationFn: () => api('/journeys/tracks', {
      method: 'POST',
      body: JSON.stringify({
        title,
        roleTrack,
        description: description || undefined,
        steps: selectedCourses,
      }),
    }),
    onSuccess: async () => {
      setError('');
      setTitle('');
      setRoleTrack('');
      setDescription('');
      setSelectedCourses([]);
      setNotice('Learning Journey published.');
      await queryClient.invalidateQueries({ queryKey: ['learning-journeys'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create learning journey.'),
  });

  const backTo = user?.role === 'STUDENT' ? '/student' : user?.role === 'ORG_ADMIN' ? '/org-admin' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <p className="eyebrow">LEARNING JOURNEYS &amp; SKILL BADGES</p>
        <PageHeader title="Career Tracks & Skill Badges" backTo={backTo} breadcrumbs={['Dashboard', 'Learning Journeys']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {isManager && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Create Learning Journey</h2>
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
            >
              <div className="form-grid">
                <Field label="Journey Title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Full-Stack Engineer Path" />
                <Field label="Role Track" value={roleTrack} onChange={(e) => setRoleTrack(e.target.value)} required placeholder="e.g. Software Developer" />
                <label className="field form-grid-span">
                  <span>Description</span>
                  <textarea className="input textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
                </label>
                <div className="form-grid-span">
                  <strong>Select Courses in Track Order:</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
                    {(coursesQuery.data?.courses ?? []).map((course) => {
                      const idx = selectedCourses.findIndex((c) => c.courseId === course.id);
                      const checked = idx >= 0;
                      return (
                        <label key={course.id} className="field checkbox-field">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => setSelectedCourses((prev) => (
                              e.target.checked
                                ? [...prev, { courseId: course.id, stageLabel: prev.length === 0 ? 'Foundation' : prev.length === 1 ? 'Core' : 'Capstone' }]
                                : prev.filter((c) => c.courseId !== course.id)
                            ))}
                          />
                          <span>{checked ? `#${idx + 1} ` : ''}{course.code} · {course.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div>
                <Button type="submit" disabled={selectedCourses.length === 0 || createMutation.isPending}>
                  Publish Learning Journey
                </Button>
              </div>
            </form>
          </section>
        )}

        <section className="module-section">
          <h2>Guided Learning Journeys</h2>
          {journeysQuery.isLoading && <p className="loading">Loading learning journeys…</p>}
          {!journeysQuery.isLoading && (journeysQuery.data?.journeys ?? []).length === 0 && (
            <div className="card empty-state">
              <h3>No learning journeys published yet</h3>
              <p className="muted">Role-based guided tracks will appear here once published for your organization.</p>
            </div>
          )}
          <div className="form-stack">
            {(journeysQuery.data?.journeys ?? []).map((journey) => (
              <article className="card" key={journey.id} style={{ padding: '20px' }}>
                <span className="status-pill status-published">{journey.roleTrack}</span>
                <h3 style={{ margin: '8px 0 4px' }}>{journey.title}</h3>
                {journey.description && <p className="muted">{journey.description}</p>}
                <ol className="course-topics" style={{ marginTop: '12px' }}>
                  {journey.steps.map((step, idx) => (
                    <li key={step.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                      <div>
                        <span className="status-pill">{step.stageLabel}</span>{' '}
                        <strong>Step {idx + 1}: {step.course.code} · {step.course.title}</strong>
                        <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
                          {step.course.difficulty} · {step.course.plannedHours}h
                          {step.enrollmentStatus ? ` · Status: ${step.enrollmentStatus}` : ''}
                        </p>
                      </div>
                      {user?.role === 'STUDENT' && step.enrollmentStatus && (
                        <Link className="button button-secondary" to={`/student/courses/${encodeURIComponent(step.course.id)}/player`}>
                          Open Player
                        </Link>
                      )}
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </section>

        <section className="module-section">
          <h2>Skill Badges &amp; Verifiable Credentials</h2>
          {(badgesQuery.data?.badges ?? []).length === 0 ? (
            <p className="muted">No skill badges issued yet.</p>
          ) : (
            <div className="notes-grid">
              {(badgesQuery.data?.badges ?? []).map((badge) => (
                <article className="card note-card" key={badge.id}>
                  <span className="status-pill status-published">{badge.skillTag}</span>
                  <h3>{badge.title}</h3>
                  <p className="muted">Recipient: {badge.studentUser.name} · Issued {new Date(badge.issuedAt).toLocaleDateString()}</p>
                  <p>Verification Code: <code>{badge.verifyCode}</code></p>
                  <Link className="button button-secondary" to={`/verify/${encodeURIComponent(badge.verifyCode)}`}>
                    Verify Public Link
                  </Link>
                </article>
              ))}
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
