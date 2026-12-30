import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type AdminUser = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  phone: string | null;
  role: 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'ORG_ADMIN';
  status: string;
  isActive: boolean;
  mustChangePassword: boolean;
  organizationId: string | null;
  createdAt: string;
  organization: { id: string; name: string; code: string | null; status: string } | null;
};

type AdminsResponse = {
  superAdmins: AdminUser[];
  companyAdmins: AdminUser[];
  orgAdmins: AdminUser[];
  organizations: Array<{ id: string; name: string; code: string | null }>;
};

export function SuperAdminAdminsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'ORG_ADMIN'>('SUPER_ADMIN');
  const [orgFilter, setOrgFilter] = useState('');
  const [formRole, setFormRole] = useState<'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'ORG_ADMIN'>('COMPANY_ADMIN');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [createdNotice, setCreatedNotice] = useState<{ email: string; username: string | null; role: string; temporaryPassword: string } | null>(null);

  const query = useQuery({
    queryKey: ['super-admin-admins', orgFilter],
    queryFn: () => api<AdminsResponse>(`/super-admin/admins${orgFilter ? `?organizationId=${encodeURIComponent(orgFilter)}` : ''}`),
  });

  const createMutation = useMutation({
    mutationFn: () => api<{ admin: AdminUser; temporaryPassword: string }>('/super-admin/admins', {
      method: 'POST',
      body: JSON.stringify({
        role: formRole,
        name,
        email,
        username: formRole === 'ORG_ADMIN' ? undefined : username.trim() || undefined,
        phone: phone.trim() || undefined,
        organizationId: formRole === 'ORG_ADMIN' ? organizationId : undefined,
      }),
    }),
    onSuccess: (data) => {
      setCreatedNotice({
        email: data.admin.email,
        username: data.admin.username,
        role: data.admin.role,
        temporaryPassword: data.temporaryPassword,
      });
      setName('');
      setEmail('');
      setUsername('');
      setPhone('');
      setTab(data.admin.role);
      queryClient.invalidateQueries({ queryKey: ['super-admin-admins'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ adminId, active }: { adminId: string; active: boolean }) =>
      api<{ admin: AdminUser }>(`/super-admin/admins/${encodeURIComponent(adminId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['super-admin-admins'] });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setCreatedNotice(null);
    createMutation.mutate();
  };

  const rows = tab === 'SUPER_ADMIN'
    ? query.data?.superAdmins ?? []
    : tab === 'COMPANY_ADMIN'
      ? query.data?.companyAdmins ?? []
      : query.data?.orgAdmins ?? [];

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'SUPER_ADMIN'} />
      <section className="portal-content">
        <p className="eyebrow">COMPANY PORTAL · ACCESS CONTROL</p>
        <PageHeader
          title="Company Super Admins, Company Admins & Org Admins"
          backTo="/super-admin/dashboard"
          breadcrumbs={['Dashboard', 'Company & Org Admins']}
        />
        <p className="muted">Create and manage multiple Company Super Admin logins, Company Admin logins, and Organization Admin logins.</p>

        {createdNotice && (
          <div className="credential-notice" role="status">
            <strong>{createdNotice.role === 'SUPER_ADMIN' ? 'Company Super Admin' : createdNotice.role === 'COMPANY_ADMIN' ? 'Company Admin' : 'Organization Admin'} created</strong>
            <span>
              Login: {createdNotice.username ? `${createdNotice.username} / ` : ''}{createdNotice.email}. Share this one-time temporary password (must be changed on first login):
            </span>
            <code>{createdNotice.temporaryPassword}</code>
          </div>
        )}

        <form className="card module-form" onSubmit={handleSubmit}>
          <h2>Add Admin Login</h2>
          <div className="form-grid">
            <label className="field">
              <span>Role</span>
              <select
                className="input"
                value={formRole}
                onChange={(event) => setFormRole(event.target.value as 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'ORG_ADMIN')}
              >
                <option value="COMPANY_ADMIN">Company Admin (Operational)</option>
                <option value="SUPER_ADMIN">Company Super Admin (Full Control)</option>
                <option value="ORG_ADMIN">Organization Admin (Tenant)</option>
              </select>
            </label>
            <label className="field">
              <span>Full Name</span>
              <input className="input" required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Priya Sharma" />
            </label>
            <label className="field">
              <span>Email</span>
              <input className="input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@jishnu.local" />
            </label>
            {formRole !== 'ORG_ADMIN' ? (
              <label className="field">
                <span>Username (optional)</span>
                <input className="input" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="e.g. COMP_Admin_3" />
              </label>
            ) : (
              <label className="field">
                <span>Organization</span>
                <select className="input" required value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
                  <option value="">Select organization</option>
                  {(query.data?.organizations ?? []).map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.code})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Phone (optional)</span>
              <input className="input" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" />
            </label>
          </div>
          {createMutation.error && (
            <p className="notice notice-error" role="alert">
              {createMutation.error instanceof ApiError ? createMutation.error.message : 'Unable to create admin login.'}
            </p>
          )}
          <div className="row-actions">
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating…' : 'Create Admin Login'}
            </Button>
          </div>
        </form>

        <div className="tabs" role="tablist" aria-label="Admin role lists">
          <button type="button" className={`tab-button ${tab === 'SUPER_ADMIN' ? 'active' : ''}`} onClick={() => setTab('SUPER_ADMIN')}>
            Super Admins ({query.data?.superAdmins.length ?? 0})
          </button>
          <button type="button" className={`tab-button ${tab === 'COMPANY_ADMIN' ? 'active' : ''}`} onClick={() => setTab('COMPANY_ADMIN')}>
            Company Admins ({query.data?.companyAdmins.length ?? 0})
          </button>
          <button type="button" className={`tab-button ${tab === 'ORG_ADMIN' ? 'active' : ''}`} onClick={() => setTab('ORG_ADMIN')}>
            Organization Admins ({query.data?.orgAdmins.length ?? 0})
          </button>
        </div>

        {tab === 'ORG_ADMIN' && (
          <div className="directory-filters">
            <label className="field">
              <span>Filter by organization</span>
              <select className="input" value={orgFilter} onChange={(event) => setOrgFilter(event.target.value)}>
                <option value="">All organizations</option>
                {(query.data?.organizations ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.code})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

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
                <th>Login / Email</th>
                {tab === 'ORG_ADMIN' && <th>Organization</th>}
                <th>Status</th>
                <th>Password</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={tab === 'ORG_ADMIN' ? 7 : 6}>No admin accounts found.</td>
                </tr>
              ) : rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>
                    {row.username ? <strong>{row.username} · </strong> : null}
                    {row.email}
                  </td>
                  {tab === 'ORG_ADMIN' && (
                    <td>{row.organization ? `${row.organization.name} (${row.organization.code})` : '—'}</td>
                  )}
                  <td>
                    <span className={`status-pill status-${row.isActive ? 'approved' : 'suspended'}`}>
                      {row.isActive ? 'ACTIVE' : 'SUSPENDED'}
                    </span>
                  </td>
                  <td>{row.mustChangePassword ? 'Temp password pending' : 'Active'}</td>
                  <td>{new Date(row.createdAt).toLocaleDateString()}</td>
                  <td>
                    <div className="table-actions">
                      {row.id === user?.id ? (
                        <span className="muted">Current account</span>
                      ) : row.isActive ? (
                        <Button
                          variant="danger"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ adminId: row.id, active: false })}
                        >
                          Suspend
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ adminId: row.id, active: true })}
                        >
                          Reactivate
                        </Button>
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
