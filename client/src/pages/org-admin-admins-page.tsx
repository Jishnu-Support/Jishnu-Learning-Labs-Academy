import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type OrgAdminItem = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

export function OrgAdminAdminsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [createdNotice, setCreatedNotice] = useState<{ email: string; temporaryPassword: string } | null>(null);

  const query = useQuery({
    queryKey: ['org-admin-admins'],
    queryFn: () => api<{ admins: OrgAdminItem[] }>('/org-admin/admins'),
  });

  const createMutation = useMutation({
    mutationFn: () => api<{ admin: OrgAdminItem; temporaryPassword: string }>('/org-admin/admins', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone: phone.trim() || undefined }),
    }),
    onSuccess: (data) => {
      setCreatedNotice({ email: data.admin.email, temporaryPassword: data.temporaryPassword });
      setName('');
      setEmail('');
      setPhone('');
      queryClient.invalidateQueries({ queryKey: ['org-admin-admins'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ adminId, active }: { adminId: string; active: boolean }) =>
      api<{ admin: OrgAdminItem }>(`/org-admin/admins/${encodeURIComponent(adminId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-admin-admins'] });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (adminId: string) =>
      api<{ userId: string; email: string; temporaryPassword: string }>(
        `/org-admin/admins/users/${encodeURIComponent(adminId)}/reset-password`,
        { method: 'POST' },
      ),
    onSuccess: (data) => {
      setCreatedNotice({ email: data.email, temporaryPassword: data.temporaryPassword });
      queryClient.invalidateQueries({ queryKey: ['org-admin-admins'] });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setCreatedNotice(null);
    createMutation.mutate();
  };

  const admins = query.data?.admins ?? [];

  return (
    <div className="portal-layout">
      <PortalSidebar role="ORG_ADMIN" />
      <section className="portal-content">
        <p className="eyebrow">ORGANIZATION ADMIN PORTAL</p>
        <PageHeader
          title="Organization Admins"
          backTo="/org-admin"
          breadcrumbs={['Overview', 'Organization Admins']}
        />
        <p className="muted">Add and manage co-admin logins for your organization.</p>

        {createdNotice && (
          <div className="credential-notice" role="status">
            <strong>Organization Admin created</strong>
            <span>Email: {createdNotice.email}. Share this one-time temporary password (must be changed on first login):</span>
            <code>{createdNotice.temporaryPassword}</code>
          </div>
        )}

        <form className="card module-form" onSubmit={handleSubmit}>
          <h2>Add Co-Admin Login</h2>
          <div className="form-grid">
            <label className="field">
              <span>Full Name</span>
              <input className="input" required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Karthik Admin" />
            </label>
            <label className="field">
              <span>Email</span>
              <input className="input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="coadmin@org.local" />
            </label>
            <label className="field">
              <span>Phone (optional)</span>
              <input className="input" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" />
            </label>
          </div>
          {createMutation.error && (
            <p className="notice notice-error" role="alert">
              {createMutation.error instanceof ApiError ? createMutation.error.message : 'Unable to create Organization Admin.'}
            </p>
          )}
          <div className="row-actions">
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating…' : 'Create Organization Admin'}
            </Button>
          </div>
        </form>

        {statusMutation.error && (
          <p className="notice notice-error" role="alert">
            {statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Unable to update admin status.'}
          </p>
        )}

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Status</th>
                <th>Password</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {admins.length === 0 ? (
                <tr>
                  <td colSpan={7}>No organization admins found.</td>
                </tr>
              ) : admins.map((admin) => (
                <tr key={admin.id}>
                  <td>{admin.name}</td>
                  <td>{admin.email}</td>
                  <td>{admin.phone ?? '—'}</td>
                  <td>
                    <span className={`status-pill status-${admin.isActive ? 'approved' : 'suspended'}`}>
                      {admin.isActive ? 'ACTIVE' : 'SUSPENDED'}
                    </span>
                  </td>
                  <td>{admin.mustChangePassword ? 'Temp password pending' : 'Active'}</td>
                  <td>{new Date(admin.createdAt).toLocaleDateString()}</td>
                  <td>
                    <div className="table-actions">
                      {admin.id === user?.id ? (
                        <span className="muted">Current account</span>
                      ) : (
                        <>
                          {admin.isActive ? (
                            <Button
                              variant="danger"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate({ adminId: admin.id, active: false })}
                            >
                              Suspend
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate({ adminId: admin.id, active: true })}
                            >
                              Reactivate
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            disabled={resetPasswordMutation.isPending}
                            onClick={() => resetPasswordMutation.mutate(admin.id)}
                          >
                            Reset Password
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
