import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from './ui/button';
import { Field } from './field';
import { api, ApiError } from '../lib/api';

type InviteRow = {
  id: string;
  targetRole: 'STUDENT' | 'TUTOR';
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type TutorOrgLink = {
  id: string;
  tutorCode: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  linkSource: string;
  organization: { id: string; name: string; code: string | null; isDefault: boolean };
};

type OrgTutorLinkRequest = {
  id: string;
  tutorCode: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  linkSource: string;
  createdAt: string;
  tutorUser: { id: string; name: string; email: string; phone: string | null; qualification: string | null };
};

export function RegistrationLinksPanel({
  mode,
  hasOrganization,
}: {
  mode: 'ORG_ADMIN' | 'TUTOR';
  hasOrganization: boolean;
}) {
  const queryClient = useQueryClient();
  const [targetRole, setTargetRole] = useState<'STUDENT' | 'TUTOR'>('STUDENT');
  const [maxUses, setMaxUses] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('30');
  const [createdInviteUrl, setCreatedInviteUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [linkOrgId, setLinkOrgId] = useState('');
  const [linkOrgCode, setLinkOrgCode] = useState('');
  const [linkInviteToken, setLinkInviteToken] = useState('');

  const invitesQuery = useQuery({
    queryKey: ['registration-invites', mode],
    queryFn: () => api<{ invites: InviteRow[]; referralCode: string | null }>('/auth/invites'),
    enabled: hasOrganization,
  });

  const publicOrgsQuery = useQuery({
    queryKey: ['public-organizations'],
    queryFn: () => api<{ organizations: Array<{ id: string; name: string; code: string | null; isDefault: boolean }> }>('/organizations/public'),
    enabled: mode === 'TUTOR',
  });

  const tutorLinksQuery = useQuery({
    queryKey: ['tutor-organization-links'],
    queryFn: () => api<{ links: TutorOrgLink[] }>('/auth/tutors/organization-links'),
    enabled: mode === 'TUTOR',
  });

  const orgTutorLinksQuery = useQuery({
    queryKey: ['org-admin-tutor-links'],
    queryFn: () => api<{ links: OrgTutorLinkRequest[] }>('/auth/org-admin/tutor-links'),
    enabled: mode === 'ORG_ADMIN' && hasOrganization,
  });

  const createInviteMutation = useMutation({
    mutationFn: () => api<{ invite: InviteRow & { invitePath: string } }>('/auth/invites', {
      method: 'POST',
      body: JSON.stringify({
        targetRole: mode === 'TUTOR' ? 'STUDENT' : targetRole,
        ...(maxUses ? { maxUses: Number(maxUses) } : {}),
        ...(expiresInDays ? { expiresInDays: Number(expiresInDays) } : {}),
      }),
    }),
    onSuccess: async (data) => {
      setError('');
      const fullUrl = `${window.location.origin}${data.invite.invitePath}`;
      setCreatedInviteUrl(fullUrl);
      setNotice('Invitation link created.');
      await queryClient.invalidateQueries({ queryKey: ['registration-invites'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create invitation link.'),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: string) => api(`/auth/invites/${encodeURIComponent(inviteId)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Invitation link revoked.');
      await queryClient.invalidateQueries({ queryKey: ['registration-invites'] });
    },
  });

  const requestTutorLinkMutation = useMutation({
    mutationFn: () => api<{ link: TutorOrgLink }>('/auth/tutors/organization-links', {
      method: 'POST',
      body: JSON.stringify({
        ...(linkInviteToken.trim()
          ? { inviteToken: linkInviteToken.trim() }
          : linkOrgCode.trim()
            ? { organizationCode: linkOrgCode.trim() }
            : { organizationId: linkOrgId }),
      }),
    }),
    onSuccess: async (data) => {
      setError('');
      setLinkOrgId('');
      setLinkOrgCode('');
      setLinkInviteToken('');
      setNotice(`Organization link to ${data.link.organization.name}: ${data.link.status}.`);
      await queryClient.invalidateQueries({ queryKey: ['tutor-organization-links'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not link to organization.'),
  });

  const activateLinkMutation = useMutation({
    mutationFn: (linkId: string) => api(`/auth/tutors/organization-links/${encodeURIComponent(linkId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
    onSuccess: () => {
      window.location.reload();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not switch organization.'),
  });

  const decideTutorLinkMutation = useMutation({
    mutationFn: ({ linkId, approve }: { linkId: string; approve: boolean }) => api(
      `/auth/org-admin/tutor-links/${encodeURIComponent(linkId)}/${approve ? 'approve' : 'reject'}`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
    onSuccess: async () => {
      setNotice('Tutor link request updated.');
      await queryClient.invalidateQueries({ queryKey: ['org-admin-tutor-links'] });
    },
  });

  return (
    <section className="card module-section" style={{ padding: '20px', marginTop: '24px' }}>
      <div className="list-heading">
        <h2>{mode === 'TUTOR' ? 'Organization Linking, Referrals & Student Invites' : 'Invitation Links & Tutor Link Requests'}</h2>
        {mode === 'TUTOR' && hasOrganization && (
          <Link className="button button-primary" to="/tutor/students/register">+ Register Student</Link>
        )}
      </div>

      {notice && <p className="notice notice-success" role="status">{notice}</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}

      {mode === 'TUTOR' && (
        <div className="form-stack" style={{ marginTop: '14px' }}>
          <h3>Link to an Organization</h3>
          <div className="form-grid">
            <label className="field">
              <span>Select Organization (Dropdown)</span>
              <select className="input" value={linkOrgId} onChange={(e) => setLinkOrgId(e.target.value)}>
                <option value="">Choose an organization…</option>
                {(publicOrgsQuery.data?.organizations ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}{org.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Or Organization Code" value={linkOrgCode} onChange={(e) => setLinkOrgCode(e.target.value)} placeholder="e.g. jll-demo" />
            <Field label="Or Tutor Invite Token" value={linkInviteToken} onChange={(e) => setLinkInviteToken(e.target.value)} placeholder="Paste invite token" />
          </div>
          <div>
            <Button
              type="button"
              disabled={requestTutorLinkMutation.isPending || (!linkOrgId && !linkOrgCode.trim() && !linkInviteToken.trim())}
              onClick={() => requestTutorLinkMutation.mutate()}
            >
              {requestTutorLinkMutation.isPending ? 'Linking…' : 'Link Organization'}
            </Button>
          </div>
          {(tutorLinksQuery.data?.links ?? []).length > 0 && (
            <div className="approval-list">
              {(tutorLinksQuery.data?.links ?? []).map((link) => (
                <div className="card approval-row" key={link.id}>
                  <div>
                    <span className={`status-pill status-${link.status.toLowerCase()}`}>{link.status}</span>
                    <strong> {link.organization.name}</strong>
                    {link.tutorCode && <p className="muted">Tutor Code: {link.tutorCode}</p>}
                  </div>
                  {link.status === 'APPROVED' && (
                    <Button variant="secondary" disabled={activateLinkMutation.isPending} onClick={() => activateLinkMutation.mutate(link.id)}>
                      Switch to Organization
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {hasOrganization && (
        <div className="form-stack" style={{ marginTop: '20px' }}>
          <h3>{mode === 'TUTOR' ? 'Your Student Referral Code & Invitation Links' : 'Generate Registration Invitation Link'}</h3>
          {invitesQuery.data?.referralCode && (
            <p className="notice notice-info">
              Your Student Referral Code: <strong>{invitesQuery.data.referralCode}</strong>
            </p>
          )}
          <div className="form-grid">
            {mode === 'ORG_ADMIN' && (
              <label className="field">
                <span>Invite Role</span>
                <select className="input" value={targetRole} onChange={(e) => setTargetRole(e.target.value as 'STUDENT' | 'TUTOR')}>
                  <option value="STUDENT">Student</option>
                  <option value="TUTOR">Tutor</option>
                </select>
              </label>
            )}
            <Field label="Max Uses (optional)" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} placeholder="Unlimited" />
            <Field label="Expires in Days" type="number" min={1} value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} />
          </div>
          <div>
            <Button type="button" disabled={createInviteMutation.isPending} onClick={() => createInviteMutation.mutate()}>
              {createInviteMutation.isPending ? 'Creating…' : 'Create Invitation Link'}
            </Button>
          </div>
          {createdInviteUrl && (
            <div className="notice notice-info">
              <strong>Shareable Invitation Link:</strong> <code>{createdInviteUrl}</code>{' '}
              <Button
                type="button"
                variant="secondary"
                onClick={() => void navigator.clipboard?.writeText(createdInviteUrl).then(() => setNotice('Link copied to clipboard.'))}
              >
                Copy Link
              </Button>
            </div>
          )}
          {(invitesQuery.data?.invites ?? []).length > 0 && (
            <div className="approval-list">
              {(invitesQuery.data?.invites ?? []).map((invite) => (
                <div className="card approval-row" key={invite.id}>
                  <div>
                    <span className="status-pill">{invite.targetRole}</span>
                    <span className="muted"> Used {invite.usedCount}{invite.maxUses ? ` / ${invite.maxUses}` : ''}</span>
                    {invite.revokedAt && <span className="status-pill status-rejected"> REVOKED</span>}
                  </div>
                  {!invite.revokedAt && (
                    <Button variant="secondary" disabled={revokeInviteMutation.isPending} onClick={() => revokeInviteMutation.mutate(invite.id)}>
                      Revoke
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'ORG_ADMIN' && hasOrganization && (orgTutorLinksQuery.data?.links ?? []).length > 0 && (
        <div className="form-stack" style={{ marginTop: '20px' }}>
          <h3>Incoming Tutor Organization Link Requests</h3>
          <div className="approval-list">
            {(orgTutorLinksQuery.data?.links ?? []).map((link) => (
              <div className="card approval-row" key={link.id}>
                <div>
                  <span className={`status-pill status-${link.status.toLowerCase()}`}>{link.status}</span>
                  <strong> {link.tutorUser.name}</strong>
                  <p className="muted">{link.tutorUser.email} · {link.tutorUser.phone ?? 'No phone'} · Source: {link.linkSource}</p>
                </div>
                {link.status === 'PENDING' && (
                  <div className="row-actions">
                    <Button disabled={decideTutorLinkMutation.isPending} onClick={() => decideTutorLinkMutation.mutate({ linkId: link.id, approve: true })}>
                      Approve
                    </Button>
                    <Button variant="danger" disabled={decideTutorLinkMutation.isPending} onClick={() => decideTutorLinkMutation.mutate({ linkId: link.id, approve: false })}>
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
