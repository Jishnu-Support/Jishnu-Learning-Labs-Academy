import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '../components/brand-logo';
import { Field } from '../components/field';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type ParentDigest = {
  parentName: string;
  studentName: string;
  organizationName: string;
  courses: Array<{ code: string; title: string; status: string }>;
  attendanceSummary: Array<{ status: string; count: number }>;
  recentAssessments: Array<{ id: string; title: string; score: number | null; totalMarks: number; submittedAt: string | null }>;
};

export function ParentPortalPage() {
  const [accessCode, setAccessCode] = useState('');
  const [submittedCode, setSubmittedCode] = useState('');

  const digestQuery = useQuery({
    queryKey: ['parent-digest', submittedCode],
    queryFn: () => api<{ digest: ParentDigest }>(`/public/parent-digest?accessCode=${encodeURIComponent(submittedCode)}`),
    enabled: Boolean(submittedCode),
    retry: false,
  });

  return (
    <section className="narrow-card card" style={{ marginTop: '36px' }}>
      <BrandLogo className="registration-logo" />
      <p className="eyebrow">PARENT PORTAL</p>
      <h1>Student Progress Digest</h1>
      <p className="muted">Enter the parent access code provided by your school or organization to view attendance, courses, and assessment scores.</p>

      <form
        className="inline-input"
        style={{ marginBottom: '18px' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (accessCode.trim()) setSubmittedCode(accessCode.trim());
        }}
      >
        <Field label="Parent Access Code" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="e.g. PAR-1A2B3C4D" />
        <Button type="submit">View Digest</Button>
      </form>

      {digestQuery.isLoading && <p className="loading">Loading student digest…</p>}
      {digestQuery.error && (
        <p className="notice notice-error" role="alert">
          {digestQuery.error instanceof ApiError ? digestQuery.error.message : 'Could not load parent digest.'}
        </p>
      )}
      {digestQuery.data?.digest && (
        <div className="form-stack">
          <div className="notice notice-info">
            <strong>{digestQuery.data.digest.studentName}</strong> · {digestQuery.data.digest.organizationName} (Parent: {digestQuery.data.digest.parentName})
          </div>
          <div>
            <h3>Enrolled Courses</h3>
            {digestQuery.data.digest.courses.length === 0 ? <p className="muted">No courses yet.</p> : (
              <ul>
                {digestQuery.data.digest.courses.map((c) => <li key={c.code}>{c.code} · {c.title} ({c.status})</li>)}
              </ul>
            )}
          </div>
          <div>
            <h3>Attendance Summary</h3>
            {digestQuery.data.digest.attendanceSummary.length === 0 ? <p className="muted">No attendance records yet.</p> : (
              <ul>
                {digestQuery.data.digest.attendanceSummary.map((a) => <li key={a.status}>{a.status}: {a.count}</li>)}
              </ul>
            )}
          </div>
          <div>
            <h3>Recent Assessments</h3>
            {digestQuery.data.digest.recentAssessments.length === 0 ? <p className="muted">No completed assessments yet.</p> : (
              <ul>
                {digestQuery.data.digest.recentAssessments.map((a) => (
                  <li key={a.id}>{a.title}: {a.score ?? 0} / {a.totalMarks}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      <p className="form-foot"><Link to="/student/login">Back to Sign In</Link></p>
    </section>
  );
}
