import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { api, ApiError } from '../lib/api';
import { isPlatformRole, type  Role  } from '../types';

type TutorRegistration = {
  tutorId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  interestedCourse: string | null;
  createdAt: string;
  organization: { id: string; name: string; code: string | null } | null;
  user: { id: string; name: string; email: string; phone: string | null; createdAt: string };
};
type StudentRegistration = {
  studentId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  interestedCourse: string | null;
  createdAt: string;
  organization: { id: string; name: string; code: string | null } | null;
  user: { id: string; name: string; email: string; phone: string | null; createdAt: string };
};

export function MyApprovalsPage({ role }: { role: Extract<Role, 'ORG_ADMIN' | 'COMPANY_ADMIN' | 'SUPER_ADMIN'> }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'TUTOR' | 'STUDENT'>('TUTOR');
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<TutorRegistration | StudentRegistration | null>(null);
  const [decision, setDecision] = useState<{ item: TutorRegistration | StudentRegistration; action: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');

  const tutors = useQuery({
    queryKey: ['my-approvals', role, 'tutors', status],
    queryFn: () => api<{ registrations: TutorRegistration[] }>(
      `${isPlatformRole(role) ? '/super-admin/approvals/tutors' : '/org-admin/tutors/registrations'}?status=${status}`,
    ),
  });
  const students = useQuery({
    queryKey: ['my-approvals', role, 'students', status],
    queryFn: () => api<{ registrations: StudentRegistration[] }>(
      `${isPlatformRole(role) ? '/super-admin/approvals/students' : '/org-admin/students/registrations'}?status=${status}`,
    ),
  });
  const mutation = useMutation({
    mutationFn: async ({ item, action }: { item: TutorRegistration | StudentRegistration; action: 'approve' | 'reject' }) => {
      if ('tutorId' in item) {
        const prefix = isPlatformRole(role) ? '/super-admin/approvals/tutors' : '/org-admin/tutors';
        return api(`${prefix}/${encodeURIComponent(item.user.id)}/${action}`, {
          method: 'POST',
          body: JSON.stringify(action === 'reject' ? { reason } : {}),
        });
      }
      const prefix = isPlatformRole(role) ? '/super-admin/approvals/students' : '/org-admin/students/registrations';
      return api(`${prefix}/${encodeURIComponent(item.user.id)}/${action}`, {
        method: 'POST',
        body: JSON.stringify(action === 'reject' ? { reason } : {}),
      });
    },
    onSuccess: async (_data, variables) => {
      setDecision(null);
      setReason('');
      setNotice('tutorId' in variables.item
        ? `Tutor registration ${variables.action === 'approve' ? 'approved successfully.' : 'rejected successfully.'}`
        : `Student registration ${variables.action === 'approve' ? 'approved successfully.' : 'rejected successfully.'}`);
      await queryClient.invalidateQueries({ queryKey: ['my-approvals', role] });
    },
  });

  const matches = (item: TutorRegistration | StudentRegistration) =>
    `${item.user.name} ${item.user.email} ${'tutorId' in item ? item.tutorId : item.studentId} ${item.organization?.name ?? ''}`.toLowerCase().includes(search.toLowerCase());
  const tutorRows = (tutors.data?.registrations ?? []).filter(matches);
  const studentRows = (students.data?.registrations ?? []).filter(matches);
  const isLoading = tab === 'TUTOR' ? tutors.isLoading : students.isLoading;
  const error = tab === 'TUTOR' ? tutors.error : students.error;
  const rows = tab === 'TUTOR' ? tutorRows : studentRows;

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content">
        <p className="eyebrow">{isPlatformRole(role) ? 'SUPER ADMIN PORTAL' : 'ORG ADMIN PORTAL'}</p>
        <PageHeader title="My Approvals" backTo={isPlatformRole(role) ? '/super-admin/dashboard' : '/org-admin'} breadcrumbs={['Dashboard', 'My Approvals']} />
        <div className="button-row" role="tablist" aria-label="Registration type">
          <Button variant={tab === 'TUTOR' ? 'primary' : 'secondary'} onClick={() => setTab('TUTOR')}>Tutors <span className="status-pill status-pending">{tutorRows.length}</span></Button>
          <Button variant={tab === 'STUDENT' ? 'primary' : 'secondary'} onClick={() => setTab('STUDENT')}>Students <span className="status-pill status-pending">{studentRows.length}</span></Button>
        </div>
        <div className="directory-filters">
          <label className="field search-field"><span>Search</span><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, ID or organization" /></label>
          <label className="field"><span>Status</span><select className="input" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label>
        </div>
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {mutation.error && <p className="notice notice-error" role="alert">{mutation.error instanceof ApiError ? mutation.error.message : 'The decision could not be saved.'}</p>}
        {isLoading && <p className="loading">Loading registrations…</p>}
        {error && <p className="notice notice-error">{error instanceof ApiError ? error.message : 'Could not load registrations.'}</p>}
        {!isLoading && !error && (rows.length === 0
          ? <div className="card empty-state"><h2>No {status.toLowerCase()} {tab.toLowerCase()} registrations</h2><p>There are no registrations matching this view.</p></div>
          : <div className="approval-list">{rows.map((item) => (
            <article className="card approval-row" key={'tutorId' in item ? item.tutorId : item.studentId}>
              <div>
                <span className="student-id">{'tutorId' in item ? item.tutorId : item.studentId}</span>
                <h2>{item.user.name}</h2>
                <p className="muted">{item.user.email} · {item.user.phone ?? 'No contact number'}</p>
                <p className="muted">{item.organization?.name ?? 'Organization not available'} · Course: {item.interestedCourse ?? 'Not provided'}</p>
                <p className="muted">Registered {new Date(item.createdAt).toLocaleString()}</p>
                <span className={`registration-status status-${item.status.toLowerCase()}`}>{item.status}</span>
              </div>
              <div className="row-actions">
                <Button variant="secondary" onClick={() => setSelected(item)}>View Details</Button>
                {item.status === 'PENDING' && <>
                  <Button disabled={mutation.isPending} onClick={() => setDecision({ item, action: 'approve' })}>Approve</Button>
                  <Button variant="danger" disabled={mutation.isPending} onClick={() => { setReason(''); setDecision({ item, action: 'reject' }); }}>Reject</Button>
                </>}
              </div>
            </article>
          ))}</div>)}
        {selected && (
          <div className="dialog-backdrop"><section className="dialog detail-dialog card" role="dialog" aria-modal="true">
            <p className="eyebrow">REGISTRATION DETAILS</p><h2>{selected.user.name}</h2>
            <dl className="detail-grid">
              <dt>Type</dt><dd>{'tutorId' in selected ? 'Tutor' : 'Student'}</dd>
              <dt>ID</dt><dd>{'tutorId' in selected ? selected.tutorId : selected.studentId}</dd>
              <dt>Email</dt><dd>{selected.user.email}</dd><dt>Contact</dt><dd>{selected.user.phone ?? 'Not provided'}</dd>
              <dt>Organization</dt><dd>{selected.organization?.name ?? 'Not available'}</dd>
              <dt>Course</dt><dd>{selected.interestedCourse ?? 'Not provided'}</dd>
              <dt>Status</dt><dd>{selected.status}</dd><dt>Registered</dt><dd>{new Date(selected.createdAt).toLocaleString()}</dd>
            </dl>
            <div className="row-actions"><Button variant="secondary" onClick={() => setSelected(null)}>Close</Button></div>
          </section></div>
        )}
        {decision && (
          <div className="dialog-backdrop"><section className="dialog card" role="dialog" aria-modal="true">
            <p className="eyebrow">REGISTRATION DECISION</p><h2>{decision.action === 'approve' ? 'Approve' : 'Reject'} {decision.item.user.name}?</h2>
            {decision.action === 'reject' && <label className="field"><span>Rejection reason (optional)</span><textarea className="input textarea" value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} /></label>}
            <div className="row-actions"><Button variant="secondary" onClick={() => setDecision(null)}>Cancel</Button><Button variant={decision.action === 'reject' ? 'danger' : 'primary'} disabled={mutation.isPending} onClick={() => mutation.mutate(decision)}>{mutation.isPending ? 'Saving…' : `Confirm ${decision.action}`}</Button></div>
          </section></div>
        )}
      </section>
    </div>
  );
}
