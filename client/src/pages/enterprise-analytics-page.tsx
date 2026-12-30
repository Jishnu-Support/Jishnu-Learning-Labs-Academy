import { isPlatformRole } from '../types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type AnalyticsData = {
  totalStudents: number;
  totalEnrollments: number;
  totalRevenue: number;
  activeDaysLast30: number;
  courseFunnel: Array<{
    courseId: string;
    code: string;
    title: string;
    enrolled: number;
    lessons: Array<{ lessonId: string; title: string; completedCount: number; completionRate: number }>;
  }>;
};

type EnterpriseSettings = {
  seatLimit: number | null;
  usedSeats: number;
  ssoEnabled: boolean;
  ssoProvider: string | null;
};

type ParentLinkRow = {
  id: string;
  parentName: string;
  parentEmail: string;
  accessCode: string;
  studentUser: { id: string; name: string; email: string };
};

export function EnterpriseAnalyticsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ORG_ADMIN' || isPlatformRole(user?.role);

  const [seatLimit, setSeatLimit] = useState('');
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [ssoProvider, setSsoProvider] = useState('');
  const [csvText, setCsvText] = useState('Jane Doe,jane@example.com,9876543210');
  const [importResults, setImportResults] = useState<Array<{ email: string; studentId: string; temporaryPassword: string }>>([]);
  const [parentStudentId, setParentStudentId] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const analyticsQuery = useQuery({
    queryKey: ['enterprise-analytics'],
    queryFn: () => api<AnalyticsData>('/enterprise/analytics'),
  });

  const settingsQuery = useQuery({
    queryKey: ['enterprise-settings'],
    queryFn: () => api<{ settings: EnterpriseSettings }>('/enterprise/settings'),
    enabled: isAdmin,
  });

  const parentLinksQuery = useQuery({
    queryKey: ['enterprise-parent-links'],
    queryFn: () => api<{ links: ParentLinkRow[] }>('/enterprise/parent-links'),
  });

  const studentsQuery = useQuery({
    queryKey: ['enterprise-students-list'],
    queryFn: () => api<{ students: Array<{ userId: string; studentId: string; user: { id: string; name: string } }> }>('/students?limit=50'),
  });

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      setSeatLimit(settingsQuery.data.settings.seatLimit ? String(settingsQuery.data.settings.seatLimit) : '');
      setSsoEnabled(settingsQuery.data.settings.ssoEnabled);
      setSsoProvider(settingsQuery.data.settings.ssoProvider ?? '');
    }
  }, [settingsQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: () => api('/enterprise/settings', {
      method: 'PUT',
      body: JSON.stringify({
        seatLimit: seatLimit.trim() ? Number(seatLimit) : null,
        ssoEnabled,
        ssoProvider: ssoProvider.trim() || null,
      }),
    }),
    onSuccess: async () => {
      setError('');
      setNotice('Enterprise seat & SSO settings saved.');
      await queryClient.invalidateQueries({ queryKey: ['enterprise-settings'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update settings.'),
  });

  const bulkImportMutation = useMutation({
    mutationFn: () => {
      const rows = csvText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name = '', email = '', phone = ''] = line.split(',').map((s) => s.trim());
          return { name, email, ...(phone ? { phone } : {}) };
        });
      return api<{ createdCount: number; skippedCount: number; created: Array<{ email: string; studentId: string; temporaryPassword: string }> }>(
        '/enterprise/bulk-import-students',
        { method: 'POST', body: JSON.stringify({ rows }) },
      );
    },
    onSuccess: async (res) => {
      setError('');
      setImportResults(res.created);
      setNotice(`Imported ${res.createdCount} student(s), skipped ${res.skippedCount} existing.`);
      await queryClient.invalidateQueries({ queryKey: ['enterprise-settings'] });
      await queryClient.invalidateQueries({ queryKey: ['enterprise-analytics'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Bulk import failed.'),
  });

  const createParentLinkMutation = useMutation({
    mutationFn: () => api('/enterprise/parent-links', {
      method: 'POST',
      body: JSON.stringify({ studentUserId: parentStudentId, parentName, parentEmail }),
    }),
    onSuccess: async () => {
      setError('');
      setParentName('');
      setParentEmail('');
      setNotice('Parent portal access code created.');
      await queryClient.invalidateQueries({ queryKey: ['enterprise-parent-links'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create parent link.'),
  });

  const backTo = isAdmin ? '/org-admin' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'ORG_ADMIN'} />
      <section className="portal-content">
        <p className="eyebrow">ENTERPRISE &amp; ANALYTICS</p>
        <PageHeader title="Analytics, Seat Management & Parent Links" backTo={backTo} breadcrumbs={['Dashboard', 'Enterprise & Analytics']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {analyticsQuery.data && (
          <>
            <div className="dashboard-grid" style={{ marginTop: '18px' }}>
              <article className="card feature-card">
                <span className="feature-index">STUDENTS</span>
                <h2>{analyticsQuery.data.totalStudents}</h2>
                <p>Total students in organization</p>
              </article>
              <article className="card feature-card">
                <span className="feature-index">ENROLLMENTS</span>
                <h2>{analyticsQuery.data.totalEnrollments}</h2>
                <p>Active &amp; completed enrollments</p>
              </article>
              <article className="card feature-card">
                <span className="feature-index">REVENUE</span>
                <h2>₹{analyticsQuery.data.totalRevenue}</h2>
                <p>Paid fee revenue</p>
              </article>
              <article className="card feature-card">
                <span className="feature-index">ENGAGEMENT</span>
                <h2>{analyticsQuery.data.activeDaysLast30}</h2>
                <p>Active learner days (last 30 days)</p>
              </article>
            </div>

            <section className="card module-section" style={{ padding: '20px' }}>
              <h2>Course Drop-Off Funnels</h2>
              {analyticsQuery.data.courseFunnel.length === 0 ? (
                <p className="muted">No courses available.</p>
              ) : (
                <div className="form-stack">
                  {analyticsQuery.data.courseFunnel.map((course) => (
                    <div className="card" key={course.courseId} style={{ padding: '14px' }}>
                      <strong>{course.code} · {course.title}</strong> ({course.enrolled} enrolled)
                      {course.lessons.length === 0 ? (
                        <p className="muted" style={{ margin: '6px 0 0' }}>No curriculum lessons added yet.</p>
                      ) : (
                        <div style={{ display: 'grid', gap: '6px', marginTop: '10px' }}>
                          {course.lessons.map((l) => (
                            <div key={l.lessonId} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                              <span style={{ minWidth: '180px' }}>{l.title}</span>
                              <progress value={l.completionRate} max={100} style={{ flex: 1 }} />
                              <span>{l.completionRate}% ({l.completedCount})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {isAdmin && (
          <>
            <section className="card module-section" style={{ padding: '20px' }}>
              <h2>Enterprise Seat Caps &amp; SSO</h2>
              {settingsQuery.data?.settings && (
                <p className="muted">
                  Seats used: <strong>{settingsQuery.data.settings.usedSeats}</strong>
                  {settingsQuery.data.settings.seatLimit ? ` / ${settingsQuery.data.settings.seatLimit}` : ' (Unlimited)'}
                </p>
              )}
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveSettingsMutation.mutate();
                }}
              >
                <div className="form-grid">
                  <Field label="Seat Limit (blank for unlimited)" type="number" min={1} value={seatLimit} onChange={(e) => setSeatLimit(e.target.value)} />
                  <Field label="SSO Provider (e.g. SAML, Google, AzureAD)" value={ssoProvider} onChange={(e) => setSsoProvider(e.target.value)} />
                  <label className="field checkbox-field form-grid-span">
                    <input type="checkbox" checked={ssoEnabled} onChange={(e) => setSsoEnabled(e.target.checked)} />
                    <span>Enable Enterprise SSO</span>
                  </label>
                </div>
                <div>
                  <Button type="submit" disabled={saveSettingsMutation.isPending}>Save Enterprise Settings</Button>
                </div>
              </form>
            </section>

            <section className="card module-section" style={{ padding: '20px' }}>
              <h2>Bulk CSV Student Import</h2>
              <p className="muted">Enter one student per line: <code>Full Name,email@example.com,9876543210</code></p>
              <textarea className="input textarea" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
              <div style={{ marginTop: '10px' }}>
                <Button disabled={bulkImportMutation.isPending} onClick={() => bulkImportMutation.mutate()}>
                  {bulkImportMutation.isPending ? 'Importing…' : 'Import Students'}
                </Button>
              </div>
              {importResults.length > 0 && (
                <div className="table-scroll" style={{ marginTop: '14px' }}>
                  <table className="data-table">
                    <thead><tr><th>Email</th><th>Student ID</th><th>One-Time Password</th></tr></thead>
                    <tbody>
                      {importResults.map((row) => (
                        <tr key={row.studentId}>
                          <td>{row.email}</td>
                          <td>{row.studentId}</td>
                          <td><code>{row.temporaryPassword}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        <section className="card module-section" style={{ padding: '20px' }}>
          <h2>Parent Portal Access Links</h2>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              createParentLinkMutation.mutate();
            }}
          >
            <div className="form-grid">
              <label className="field">
                <span>Student</span>
                <select className="input" value={parentStudentId} onChange={(e) => setParentStudentId(e.target.value)} required>
                  <option value="">Select student…</option>
                  {(studentsQuery.data?.students ?? []).map((s, idx) => (
                    <option key={s.userId ?? s.studentId ?? idx} value={s.userId}>{s.studentId} · {s.user.name}</option>
                  ))}
                </select>
              </label>
              <Field label="Parent Name" value={parentName} onChange={(e) => setParentName(e.target.value)} required />
              <Field label="Parent Email" type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} required />
            </div>
            <div>
              <Button type="submit" disabled={createParentLinkMutation.isPending}>Generate Parent Access Code</Button>
            </div>
          </form>
          {(parentLinksQuery.data?.links ?? []).length > 0 && (
            <div className="approval-list" style={{ marginTop: '14px' }}>
              {(parentLinksQuery.data?.links ?? []).map((link) => (
                <div className="card approval-row" key={link.id}>
                  <div>
                    <strong>{link.parentName}</strong> ({link.parentEmail}) → {link.studentUser.name}
                    <p className="muted">Access Code: <code>{link.accessCode}</code></p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
