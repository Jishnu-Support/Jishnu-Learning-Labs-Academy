import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { SuperAdminPeopleTabs } from '../components/super-admin-people-tabs';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { ApiError, api, apiBlob } from '../lib/api';

type OrganizationOption = { id: string; name: string; code: string | null };
type PeopleOptions = { organizations: OrganizationOption[]; selfOrganizationId: string };
type Tutor = {
  organizationId: string;
  tutorId: string;
  expertise: string[];
  educationQualification: string | null;
  proofDocuments: Array<{ id: string; type: 'DEGREE_CERTIFICATE' | 'AADHAAR_CARD' }>;
  organizationName: string;
  user: { id: string; name: string; email: string; status: string; isActive: boolean; createdAt: string };
};
type PageResult = { tutors: Tutor[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } };

export function SuperAdminTutorsPage() {
  const [search, setSearch] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [proof, setProof] = useState<{ url: string; title: string; type: string } | null>(null);
  const [proofError, setProofError] = useState('');
  const options = useQuery({
    queryKey: ['super-admin-people-options'],
    queryFn: () => api<PeopleOptions>('/super-admin/people/options'),
  });
  const query = useQuery({
    queryKey: ['super-admin-tutors', search, organizationId, status, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (organizationId) params.set('organizationId', organizationId);
      if (status) params.set('status', status);
      return api<PageResult>(`/super-admin/tutors?${params.toString()}`);
    },
  });
  const showProof = async (tutor: Tutor, type: 'DEGREE_CERTIFICATE' | 'AADHAAR_CARD') => {
    const document = tutor.proofDocuments.find((item) => item.type === type);
    if (!document) return;
    setProofError('');
    try {
      const blob = await apiBlob(`/super-admin/tutors/${encodeURIComponent(tutor.user.id)}/proofs/${type}`);
      setProof({
        url: URL.createObjectURL(blob),
        title: `${tutor.user.name} · ${type === 'AADHAAR_CARD' ? 'Aadhaar Card' : 'Degree Certificate'}`,
        type,
      });
    } catch (error) {
      setProofError(error instanceof ApiError ? error.message : 'The private proof document could not be opened.');
    }
  };
  const closeProof = () => setProof(null);
  useEffect(() => () => {
    if (proof) URL.revokeObjectURL(proof.url);
  }, [proof]);
  const { user } = useAuth();
  const result = query.data;
  const pageInfo = result?.pagination;

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'SUPER_ADMIN'} />
      <section className="portal-content">
      <p className="eyebrow">SUPER ADMIN PORTAL</p>
      <PageHeader title="Tutors" backTo="/super-admin/dashboard" breadcrumbs={['Dashboard', 'Organizations', 'Tutors']} />
      <SuperAdminPeopleTabs />
      <div className="organization-list-toolbar">
        <p className="muted">Approved Tutor accounts across organizations and Independent.</p>
        <Link className="button button-primary" to="/super-admin/organizations/tutors/create">+ Add Tutor</Link>
      </div>
      <div className="directory-filters">
        <label className="field search-field">
          <span>Search Tutors</span>
          <input className="input" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Name, email, Tutor ID, subject" />
        </label>
        <label className="field">
          <span>Organization</span>
          <select className="input" value={organizationId} onChange={(event) => { setOrganizationId(event.target.value); setPage(1); }}>
            <option value="">All organizations and Independent</option>
            {(options.data?.organizations ?? []).map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
            {options.data?.organizations && <option value={options.data.selfOrganizationId}>Independent</option>}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select className="input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="APPROVED">Approved</option>
            <option value="PENDING">Pending</option>
            <option value="REJECTED">Rejected</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </label>
      </div>
      {query.error && <p className="notice notice-error" role="alert">{query.error instanceof ApiError ? query.error.message : 'Could not load Tutors.'}</p>}
      {proofError && <p className="notice notice-error" role="alert">{proofError}</p>}
      {query.isLoading && <p className="loading">Loading Tutors…</p>}
      {result?.tutors.length === 0 && <div className="card empty-state"><h2>No Tutors found</h2><p>Change your search or filters, or add a Tutor.</p></div>}
      {result && result.tutors.length > 0 && (
        <>
          <div className="table-scroll card">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Organization</th><th>Subjects</th><th>Education</th><th>Email</th><th>Status</th><th>Proof</th></tr></thead>
              <tbody>{result.tutors.map((tutor) => (
                <tr key={tutor.user.id}>
                  <td>{tutor.user.name}<br /><span className="muted">{tutor.tutorId}</span></td>
                  <td>{tutor.organizationName}</td>
                  <td>{tutor.expertise.length ? tutor.expertise.join(', ') : '—'}</td>
                  <td>{tutor.educationQualification || '—'}</td>
                  <td>{tutor.user.email}</td>
                  <td><span className={`status-pill status-${tutor.user.status.toLowerCase()}`}>{tutor.user.status}</span></td>
                  <td>{tutor.proofDocuments.length
                    ? <div className="people-proof-links">
                      <span>Proof uploaded</span>
                      {tutor.proofDocuments.map((document) => (
                        <Button key={document.id} variant="secondary" onClick={() => void showProof(tutor, document.type)}>
                          View {document.type === 'AADHAAR_CARD' ? 'Aadhaar' : 'Degree'}
                        </Button>
                      ))}
                    </div>
                    : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="pagination">
            <span>{pageInfo?.total ?? 0} Tutors · Page {pageInfo?.page ?? 1} of {Math.max(pageInfo?.totalPages ?? 0, 1)}</span>
            <div className="row-actions">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
              <Button variant="secondary" disabled={page >= (pageInfo?.totalPages ?? 1)} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
      {proof && (
        <div className="dialog-backdrop">
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="tutor-proof-title">
            <div className="viewer-header">
              <div><p className="eyebrow">PRIVATE TUTOR DOCUMENT</p><h2 id="tutor-proof-title">{proof.title}</h2></div>
              <Button variant="secondary" onClick={closeProof}>Close</Button>
            </div>
            {proof.type === 'AADHAAR_CARD' && <p className="notice notice-info">Handle this identity document as confidential personal information.</p>}
            <iframe className="people-proof-frame" src={proof.url} title={proof.title} />
          </section>
        </div>
      )}
      </section>
    </div>
  );
}
