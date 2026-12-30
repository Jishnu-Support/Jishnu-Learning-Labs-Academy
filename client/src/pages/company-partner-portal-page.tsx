import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type CompanyPartner = {
  id: string;
  name: string;
  industry: string | null;
  website: string | null;
  contactName: string;
  contactEmail: string;
  experienceRequired: string | null;
  certificateRequired: boolean;
  status: string;
};

type Candidate = {
  id: string;
  name: string;
  email: string;
  studentProfile: { studentId: string; learnerCategory: string | null; collegeName: string | null; registerNumber: string | null; passedOutYear: number | null } | null;
  certificates: Array<{ id: string; course: { title: string; code: string } }>;
};

type Selection = {
  id: string;
  roleTitle: string | null;
  status: 'SHORTLISTED' | 'INTERVIEWING' | 'SELECTED' | 'OFFERED' | 'HIRED' | 'DECLINED';
  notes: string | null;
  student?: { id: string; name: string; email: string; studentProfile: { studentId: string } | null };
};

export function CompanyPartnerPortalPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [onlyCertified, setOnlyCertified] = useState(true);
  const [studentId, setStudentId] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [status, setStatus] = useState<Selection['status']>('SHORTLISTED');
  const [notes, setNotes] = useState('');

  const companiesQuery = useQuery({
    queryKey: ['partner-portal-company'],
    queryFn: () => api<{ companies: CompanyPartner[] }>('/company-placement/companies'),
  });

  const candidatesQuery = useQuery({
    queryKey: ['partner-portal-candidates'],
    queryFn: () => api<{ candidates: Candidate[] }>('/company-placement/candidates'),
  });

  const selectionsQuery = useQuery({
    queryKey: ['partner-portal-selections'],
    queryFn: () => api<{ selections: Selection[] }>('/company-placement/selections'),
  });

  const company = companiesQuery.data?.companies[0];

  const mutation = useMutation({
    mutationFn: () => api('/company-placement/selections', {
      method: 'POST',
      body: JSON.stringify({
        companyId: company?.id ?? 'self',
        studentId,
        roleTitle: roleTitle.trim() || undefined,
        status,
        notes: notes.trim() || undefined,
      }),
    }),
    onSuccess: () => {
      setRoleTitle('');
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['partner-portal-selections'] });
    },
  });

  const candidates = useMemo(() => {
    const raw = candidatesQuery.data?.candidates ?? [];
    return onlyCertified ? raw.filter((c) => c.certificates.length > 0) : raw;
  }, [candidatesQuery.data, onlyCertified]);

  const selections = selectionsQuery.data?.selections ?? [];

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'COMPANY_PARTNER'} />
      <section className="portal-content">
        <PageHeader
          title={company ? `${company.name} — Placement Hub` : 'Recruiters Portal'}
          backTo="/company"
          breadcrumbs={['Recruiters', 'Placement Hub']}
        />

        {company && (
          <div className="card" style={{ padding: '18px', marginBottom: '18px' }}>
            <p className="eyebrow">{company.industry ?? 'Hiring Partner'} · {company.status}</p>
            <p className="muted">
              Contact: {company.contactName} ({company.contactEmail})
              {company.experienceRequired ? ` · Experience: ${company.experienceRequired}` : ''}
            </p>
          </div>
        )}

        <form
          className="card module-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <h2>Shortlist / Select Candidate</h2>
          <label className="course-instructor-option">
            <input type="checkbox" checked={onlyCertified} onChange={(e) => setOnlyCertified(e.target.checked)} />
            <span>Show certified graduates only</span>
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Candidate</span>
              <select className="input" required value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">Select candidate</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.studentProfile?.studentId ?? c.email}) · {c.certificates.length} certificate(s)
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Role Title</span>
              <input className="input" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} placeholder="e.g. Junior Software Developer" />
            </label>
            <label className="field">
              <span>Status</span>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Selection['status'])}>
                <option value="SHORTLISTED">Shortlisted</option>
                <option value="INTERVIEWING">Interviewing</option>
                <option value="SELECTED">Selected</option>
                <option value="OFFERED">Offered</option>
                <option value="HIRED">Hired</option>
                <option value="DECLINED">Declined</option>
              </select>
            </label>
            <label className="field">
              <span>Notes</span>
              <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Interview feedback or offer notes" />
            </label>
          </div>
          {mutation.error && <p className="notice notice-error">{mutation.error instanceof ApiError ? mutation.error.message : 'Unable to save selection.'}</p>}
          <div><Button type="submit" disabled={mutation.isPending || !company}>Save Candidate Status</Button></div>
        </form>

        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Candidate</th><th>Role</th><th>Status</th><th>Notes</th></tr></thead>
            <tbody>
              {selections.length === 0 ? (
                <tr><td colSpan={4}>No candidates shortlisted yet.</td></tr>
              ) : selections.map((sel) => (
                <tr key={sel.id}>
                  <td>{sel.student?.name ?? '—'} ({sel.student?.studentProfile?.studentId ?? sel.student?.email})</td>
                  <td>{sel.roleTitle ?? '—'}</td>
                  <td><span className="status-pill status-approved">{sel.status}</span></td>
                  <td>{sel.notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
