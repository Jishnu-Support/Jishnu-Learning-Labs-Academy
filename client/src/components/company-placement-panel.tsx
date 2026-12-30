import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { Button } from './ui/button';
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
  _count?: { selections: number };
};

type Candidate = {
  id: string;
  name: string;
  email: string;
  studentProfile: { studentId: string; learnerCategory: string | null; passedOutYear: number | null } | null;
  certificates: Array<{ id: string }>;
};

type PlacementSelection = {
  id: string;
  roleTitle: string | null;
  status: 'SHORTLISTED' | 'INTERVIEWING' | 'SELECTED' | 'OFFERED' | 'HIRED' | 'DECLINED';
  notes: string | null;
  company: { id: string; name: string; industry: string | null };
  student?: { id: string; name: string; email: string; studentProfile: { studentId: string } | null };
};

export function CompanyPlacementPanel() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStudent = user?.role === 'STUDENT';
  const isAdmin = user?.role === 'ORG_ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'COMPANY_ADMIN';

  const [companyId, setCompanyId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [selectionStatus, setSelectionStatus] = useState<PlacementSelection['status']>('SHORTLISTED');

  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyIndustry, setNewCompanyIndustry] = useState('');
  const [newCompanyContact, setNewCompanyContact] = useState('');
  const [newCompanyEmail, setNewCompanyEmail] = useState('');
  const [partnerLoginNotice, setPartnerLoginNotice] = useState<{ companyName: string; email: string; temporaryPassword: string } | null>(null);

  const companiesQuery = useQuery({
    queryKey: ['company-placement-companies'],
    queryFn: () => api<{ companies: CompanyPartner[] }>('/company-placement/companies'),
    enabled: !isStudent,
  });

  const candidatesQuery = useQuery({
    queryKey: ['company-placement-candidates'],
    queryFn: () => api<{ candidates: Candidate[] }>('/company-placement/candidates'),
    enabled: !isStudent,
  });

  const selectionsQuery = useQuery({
    queryKey: ['company-placement-selections', isStudent],
    queryFn: () => api<{ selections: PlacementSelection[] }>(
      isStudent ? '/company-placement/student/selections' : '/company-placement/selections',
    ),
  });

  const addCompanyMutation = useMutation({
    mutationFn: () => api('/company-placement/companies', {
      method: 'POST',
      body: JSON.stringify({
        name: newCompanyName,
        industry: newCompanyIndustry || undefined,
        contactName: newCompanyContact,
        contactEmail: newCompanyEmail,
      }),
    }),
    onSuccess: () => {
      setNewCompanyName('');
      setNewCompanyIndustry('');
      setNewCompanyContact('');
      setNewCompanyEmail('');
      queryClient.invalidateQueries({ queryKey: ['company-placement-companies'] });
    },
  });

  const createPartnerLoginMutation = useMutation({
    mutationFn: (cId: string) => api<{ user: { email: string }; company: { name: string }; temporaryPassword: string }>(
      `/company-placement/companies/${encodeURIComponent(cId)}/create-login`,
      { method: 'POST' },
    ),
    onSuccess: (res) => {
      setPartnerLoginNotice({
        companyName: res.company.name,
        email: res.user.email,
        temporaryPassword: res.temporaryPassword,
      });
    },
  });

  const selectCandidateMutation = useMutation({
    mutationFn: () => api('/company-placement/selections', {
      method: 'POST',
      body: JSON.stringify({
        companyId,
        studentId,
        roleTitle: roleTitle || undefined,
        status: selectionStatus,
      }),
    }),
    onSuccess: () => {
      setRoleTitle('');
      queryClient.invalidateQueries({ queryKey: ['company-placement-selections'] });
      queryClient.invalidateQueries({ queryKey: ['company-placement-companies'] });
    },
  });

  const companies = companiesQuery.data?.companies ?? [];
  const candidates = candidatesQuery.data?.candidates ?? [];
  const selections = selectionsQuery.data?.selections ?? [];

  if (isStudent) {
    return (
      <section className="module-section">
        <h2>My Company Placement Selections</h2>
        {selections.length === 0 ? (
          <p className="muted">No company placement updates yet.</p>
        ) : (
          <div className="approval-list">
            {selections.map((sel) => (
              <div className="card approval-row" key={sel.id}>
                <div>
                  <span className="status-pill status-approved">{sel.status}</span>
                  <strong> {sel.company.name}</strong> {sel.roleTitle ? `· ${sel.roleTitle}` : ''}
                  {sel.notes && <p className="muted">{sel.notes}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="module-section">
      <h2>Partner Companies &amp; Employee Selection</h2>

      {isAdmin && (
        <form
          className="card module-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            addCompanyMutation.mutate();
          }}
        >
          <h3>Register Hiring Company</h3>
          <div className="form-grid">
            <label className="field"><span>Company Name</span><input className="input" required value={newCompanyName} onChange={(e) => setNewCompanyName(e.target.value)} /></label>
            <label className="field"><span>Industry</span><input className="input" value={newCompanyIndustry} onChange={(e) => setNewCompanyIndustry(e.target.value)} /></label>
            <label className="field"><span>Contact Name</span><input className="input" required value={newCompanyContact} onChange={(e) => setNewCompanyContact(e.target.value)} /></label>
            <label className="field"><span>Contact Email</span><input className="input" type="email" required value={newCompanyEmail} onChange={(e) => setNewCompanyEmail(e.target.value)} /></label>
          </div>
          {addCompanyMutation.error && <p className="notice notice-error">{addCompanyMutation.error instanceof ApiError ? addCompanyMutation.error.message : 'Unable to add company.'}</p>}
          <div><Button type="submit" disabled={addCompanyMutation.isPending}>Add Partner Company</Button></div>
        </form>
      )}

      {isAdmin && partnerLoginNotice && (
        <div className="credential-notice" role="status">
          <strong>Recruiter login created for {partnerLoginNotice.companyName}</strong>
          <span>Email: {partnerLoginNotice.email}. Share this temporary password (sign in at /company/login):</span>
          <code>{partnerLoginNotice.temporaryPassword}</code>
        </div>
      )}

      {isAdmin && (
        <div className="table-scroll" style={{ marginBottom: '16px' }}>
          <table className="data-table">
            <thead><tr><th>Partner Company</th><th>Contact</th><th>Status</th><th>Recruiter Login</th></tr></thead>
            <tbody>
              {companies.length === 0 ? (
                <tr><td colSpan={4} className="muted">No partner companies registered yet. Register a hiring company above to provision a Recruiter Login.</td></tr>
              ) : companies.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}{c.industry ? ` · ${c.industry}` : ''}</td>
                  <td>{c.contactName} ({c.contactEmail})</td>
                  <td><span className="status-pill status-approved">{c.status}</span></td>
                  <td>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={createPartnerLoginMutation.isPending}
                      onClick={() => createPartnerLoginMutation.mutate(c.id)}
                    >
                      Create Recruiter Login
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form
        className="card module-form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          selectCandidateMutation.mutate();
        }}
      >
        <h3>Select Candidate for Company</h3>
        <div className="form-grid">
          <label className="field">
            <span>Partner Company</span>
            <select className="input" required value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              <option value="">Select company</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Student Candidate</span>
            <select className="input" required value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">Select student</option>
              {candidates.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.studentProfile?.studentId ?? s.email}) · {s.certificates.length} certs
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Role Title</span>
            <input className="input" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} placeholder="e.g. Junior Software Engineer" />
          </label>
          <label className="field">
            <span>Selection Status</span>
            <select className="input" value={selectionStatus} onChange={(e) => setSelectionStatus(e.target.value as PlacementSelection['status'])}>
              <option value="SHORTLISTED">Shortlisted</option>
              <option value="INTERVIEWING">Interviewing</option>
              <option value="SELECTED">Selected</option>
              <option value="OFFERED">Offered</option>
              <option value="HIRED">Hired</option>
              <option value="DECLINED">Declined</option>
            </select>
          </label>
        </div>
        {selectCandidateMutation.error && <p className="notice notice-error">{selectCandidateMutation.error instanceof ApiError ? selectCandidateMutation.error.message : 'Unable to save selection.'}</p>}
        <div><Button type="submit" disabled={selectCandidateMutation.isPending}>Save Selection</Button></div>
      </form>

      <div className="table-scroll">
        <table className="data-table">
          <thead><tr><th>Company</th><th>Candidate</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            {selections.length === 0 ? (
              <tr><td colSpan={4}>No candidate selections recorded yet.</td></tr>
            ) : selections.map((sel) => (
              <tr key={sel.id}>
                <td>{sel.company.name}</td>
                <td>{sel.student?.name ?? '—'} ({sel.student?.studentProfile?.studentId ?? sel.student?.email})</td>
                <td>{sel.roleTitle ?? '—'}</td>
                <td><span className="status-pill status-approved">{sel.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
