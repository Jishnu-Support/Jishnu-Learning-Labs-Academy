import { isPlatformRole } from '../types';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, apiUrl, ApiError } from '../lib/api';
import { roleHomeRoute } from '../lib/auth-routes';
import { AppLink } from '../components/app-link';

const notificationTypes = [
  'CONTENT_PUBLISHED', 'SESSION_SCHEDULED', 'SESSION_REMINDER', 'ASSESSMENT_PUBLISHED', 'ASSESSMENT_CLOSING',
  'ASSESSMENT_RESULTS', 'ACCOUNT_PENDING', 'ACCOUNT_STATUS', 'REQUEST_STATUS', 'PAYMENT_STATUS',
  'SUBSCRIPTION_STATUS', 'CERTIFICATE_ISSUED', 'ATTENDANCE_ALERT', 'CLASS_BOOKED', 'PAYOUT_RECORDED', 'SYSTEM',
] as const;
type NotificationType = typeof notificationTypes[number];
type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};
type NotificationResponse = { notifications: NotificationItem[]; pagination: { page: number; pageSize: number; total: number; totalPages: number }; unreadCount: number };
type Campaign = {
  id: string;
  title: string;
  body: string;
  type: NotificationType;
  audience: 'STUDENTS' | 'TUTORS' | 'ALL';
  organizationId: string | null;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED';
  scheduledAt: string | null;
  publishedAt: string | null;
  organization: { id: string; name: string } | null;
};
type CampaignForm = {
  title: string;
  body: string;
  type: NotificationType;
  audience: Campaign['audience'];
  organizationId: string;
  scheduledAt: string;
};

function labelForType(type: NotificationType) {
  return type.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function NotificationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManageCampaigns = user?.role === 'ORG_ADMIN' || isPlatformRole(user?.role);
  const isSuperAdmin = isPlatformRole(user?.role);
  const [campaignId, setCampaignId] = useState('');
  const [campaignForm, setCampaignForm] = useState<CampaignForm>({
    title: '', body: '', type: 'SYSTEM', audience: 'ALL', organizationId: '', scheduledAt: '',
  });
  const [adminTab, setAdminTab] = useState<'INBOX' | 'SENT'>('INBOX');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [type, setType] = useState<NotificationType | ''>('');
  const [page, setPage] = useState(1);
  const notifications = useQuery({
    queryKey: ['notifications', filter, type, page],
    queryFn: () => api<NotificationResponse>(`/notifications?page=${page}&pageSize=25&unreadOnly=${filter === 'unread'}${type ? `&type=${type}` : ''}`),
    refetchInterval: 30_000,
    enabled: !isSuperAdmin || adminTab === 'INBOX',
  });
  const campaignsQuery = useQuery({
    queryKey: ['notification-campaigns'],
    queryFn: () => api<{ campaigns: Campaign[] }>('/notifications/campaigns'),
    enabled: canManageCampaigns && (!isSuperAdmin || adminTab === 'SENT'),
  });
  const organizationsQuery = useQuery({
    queryKey: ['notification-campaign-organizations'],
    queryFn: () => api<{ organizations: Array<{ id: string; name: string }> }>('/notifications/campaigns/organizations'),
    enabled: isSuperAdmin,
  });
  useEffect(() => {
    const stream = new EventSource(`${apiUrl}/notifications/events`, { withCredentials: true });
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    stream.addEventListener('notification', refresh);
    return () => {
      stream.removeEventListener('notification', refresh);
      stream.close();
    };
  }, [queryClient]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const markRead = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }), onSuccess: refresh });
  const markAllRead = useMutation({ mutationFn: () => api('/notifications/read-all', { method: 'POST' }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const saveCampaign = useMutation({
    mutationFn: ({ status }: { status: Campaign['status'] }) => {
      const body = {
        title: campaignForm.title,
        body: campaignForm.body,
        type: campaignForm.type,
        audience: campaignForm.audience,
        ...(isSuperAdmin ? { organizationId: campaignForm.organizationId || null } : {}),
        status,
        ...(status === 'SCHEDULED' ? { scheduledAt: new Date(campaignForm.scheduledAt).toISOString() } : {}),
      };
      return api<{ campaign: Campaign }>(campaignId
        ? `/notifications/campaigns/${encodeURIComponent(campaignId)}`
        : '/notifications/campaigns', {
        method: campaignId ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
    },
    onSuccess: async () => {
      setCampaignId('');
      setCampaignForm({ title: '', body: '', type: 'SYSTEM', audience: 'ALL', organizationId: '', scheduledAt: '' });
      await queryClient.invalidateQueries({ queryKey: ['notification-campaigns'] });
    },
  });
  const deleteCampaign = useMutation({
    mutationFn: (id: string) => api(`/notifications/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['notification-campaigns'] }); },
  });
  const editCampaign = (item: Campaign) => {
    setCampaignId(item.id);
    setCampaignForm({
      title: item.title,
      body: item.body,
      type: item.type,
      audience: item.audience,
      organizationId: item.organizationId ?? '',
      scheduledAt: item.scheduledAt ? new Date(new Date(item.scheduledAt).getTime() - new Date(item.scheduledAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '',
    });
  };
  const items = notifications.data?.notifications ?? [];
  const backTo = roleHomeRoute(user?.role ?? 'STUDENT');

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content notification-page">
      <PageHeader title="Notifications" backTo={backTo} breadcrumbs={['Workspace', 'Notifications']} />
      {isSuperAdmin && <div className="media-tabs" role="tablist" aria-label="Super Admin notifications">
        <button className={`tab-button${adminTab === 'INBOX' ? ' active' : ''}`} role="tab" aria-selected={adminTab === 'INBOX'} onClick={() => setAdminTab('INBOX')}>Inbox</button>
        <button className={`tab-button${adminTab === 'SENT' ? ' active' : ''}`} role="tab" aria-selected={adminTab === 'SENT'} onClick={() => setAdminTab('SENT')}>Sent / Managed</button>
      </div>}
      {canManageCampaigns && (!isSuperAdmin || adminTab === 'SENT') && <section className="card">
        <h2>{campaignId ? 'Edit notification' : 'Create notification'}</h2>
        <p className="muted">Save a draft, publish now, or schedule delivery to approved students, tutors, and organization admins.</p>
        {isSuperAdmin && <p className="notice notice-info">Publishing to organizations sends notifications to their eligible users. It does not add a copy to your own inbox.</p>}
        {campaignsQuery.error && <p className="notice notice-error" role="alert">{campaignsQuery.error instanceof ApiError ? campaignsQuery.error.message : 'Could not load notification campaigns.'}</p>}
        {saveCampaign.error && <p className="notice notice-error" role="alert">{saveCampaign.error instanceof ApiError ? saveCampaign.error.message : 'Could not save this notification.'}</p>}
        <div className="form-grid">
          <label className="field"><span>Title</span><input className="input" required minLength={3} maxLength={160} value={campaignForm.title} onChange={(event) => setCampaignForm((form) => ({ ...form, title: event.target.value }))} /></label>
          <label className="field"><span>Type</span><select className="input" value={campaignForm.type} onChange={(event) => setCampaignForm((form) => ({ ...form, type: event.target.value as NotificationType }))}>{notificationTypes.map((item) => <option key={item} value={item}>{labelForType(item)}</option>)}</select></label>
          <label className="field"><span>Audience</span><select className="input" value={campaignForm.audience} onChange={(event) => setCampaignForm((form) => ({ ...form, audience: event.target.value as Campaign['audience'] }))}><option value="STUDENTS">Students</option><option value="TUTORS">Tutors</option><option value="ALL">Students, tutors, and organization admins</option></select></label>
          {isSuperAdmin && <label className="field"><span>Organization scope</span><select className="input" value={campaignForm.organizationId} onChange={(event) => setCampaignForm((form) => ({ ...form, organizationId: event.target.value }))}><option value="">All active organizations</option>{organizationsQuery.data?.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></label>}
          <label className="field form-grid-span"><span>Message</span><textarea className="input textarea" required minLength={3} maxLength={4000} value={campaignForm.body} onChange={(event) => setCampaignForm((form) => ({ ...form, body: event.target.value }))} /></label>
          {!campaignId || campaignsQuery.data?.campaigns.find((item) => item.id === campaignId)?.status !== 'PUBLISHED'
            ? <label className="field"><span>Schedule date and time</span><input className="input" type="datetime-local" value={campaignForm.scheduledAt} onChange={(event) => setCampaignForm((form) => ({ ...form, scheduledAt: event.target.value }))} /></label>
            : null}
        </div>
        <div className="row-actions">
          <Button disabled={saveCampaign.isPending || !campaignForm.title.trim() || !campaignForm.body.trim()} onClick={() => saveCampaign.mutate({ status: 'DRAFT' })}>{saveCampaign.isPending ? 'Saving…' : 'Save as draft'}</Button>
          <Button disabled={saveCampaign.isPending || !campaignForm.title.trim() || !campaignForm.body.trim()} onClick={() => saveCampaign.mutate({ status: 'PUBLISHED' })}>Publish now</Button>
          <Button variant="secondary" disabled={saveCampaign.isPending || !campaignForm.title.trim() || !campaignForm.body.trim() || !campaignForm.scheduledAt} onClick={() => saveCampaign.mutate({ status: 'SCHEDULED' })}>Schedule</Button>
          {campaignId && <Button variant="ghost" onClick={() => { setCampaignId(''); setCampaignForm({ title: '', body: '', type: 'SYSTEM', audience: 'ALL', organizationId: '', scheduledAt: '' }); }}>Cancel editing</Button>}
        </div>
        {campaignsQuery.data && <div className="notification-list">
          <h3>Managed notifications</h3>
          {campaignsQuery.data.campaigns.length === 0 && <p className="muted">No drafts or scheduled notifications.</p>}
          {campaignsQuery.data.campaigns.map((item) => <article className="card notification-row" key={item.id}>
            <div className="notification-row-content"><p className="eyebrow">{item.status} · {labelForType(item.type)}</p><h3>{item.title}</h3><p>{item.body}</p><p className="muted">{item.audience} · {item.organization?.name ?? 'All active organizations'}{item.scheduledAt ? ` · ${new Date(item.scheduledAt).toLocaleString()}` : ''}</p></div>
            <div className="row-actions"><Button variant="secondary" onClick={() => editCampaign(item)}>Edit</Button><Button variant="ghost" disabled={deleteCampaign.isPending} onClick={() => {
              if (window.confirm('Delete this notification campaign and its delivered notifications?')) deleteCampaign.mutate(item.id);
            }}>Delete</Button></div>
          </article>)}
          {deleteCampaign.error && <p className="notice notice-error" role="alert">{deleteCampaign.error instanceof ApiError ? deleteCampaign.error.message : 'Could not delete the notification campaign.'}</p>}
        </div>}
      </section>}
      {(!isSuperAdmin || adminTab === 'INBOX') && <>
      {isSuperAdmin && <p className="muted">This inbox contains notifications received by your Super Admin account. Organization campaigns are listed in Sent / Managed.</p>}
      <div className="notification-toolbar">
        <div className="row-actions" role="tablist" aria-label="Notification status">
          <Button variant={filter === 'all' ? 'primary' : 'secondary'} role="tab" aria-selected={filter === 'all'} onClick={() => { setFilter('all'); setPage(1); }}>All</Button>
          <Button variant={filter === 'unread' ? 'primary' : 'secondary'} role="tab" aria-selected={filter === 'unread'} onClick={() => { setFilter('unread'); setPage(1); }}>Unread</Button>
        </div>
        <label className="field notification-type-filter"><span>Type</span><select className="input" value={type} onChange={(event) => { setType(event.target.value as NotificationType | ''); setPage(1); }}><option value="">All types</option>{notificationTypes.map((item) => <option key={item} value={item}>{labelForType(item)}</option>)}</select></label>
        <Button variant="secondary" disabled={!notifications.data?.unreadCount || markAllRead.isPending} onClick={() => markAllRead.mutate()}>Mark all read</Button>
      </div>
      {notifications.isLoading && <p className="loading">Loading notifications…</p>}
      {notifications.error && <p className="notice notice-error" role="alert">{notifications.error instanceof ApiError ? notifications.error.message : 'Could not load notifications.'}</p>}
      {notifications.data && items.length === 0 && <div className="card empty-state"><h2>No notifications</h2><p>{filter === 'unread' ? 'You have no unread notifications.' : 'New updates will appear here.'}</p></div>}
      <div className="notification-list">{items.map((item) => (
        <article className={`card notification-row ${item.readAt ? '' : 'unread'}`} key={item.id}>
          <div className="notification-row-content">
            <p className="eyebrow">{labelForType(item.type)}</p>
            <h2>{item.title}</h2>
            <p>{item.body}</p>
            <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
          </div>
          <div className="row-actions">
            {item.link && <AppLink className="text-link" to={item.link}>Open</AppLink>}
            {!item.readAt && <Button variant="secondary" onClick={() => markRead.mutate(item.id)}>Mark read</Button>}
            <Button variant="ghost" onClick={() => remove.mutate(item.id)}>Delete</Button>
          </div>
        </article>
      ))}</div>
      {notifications.data && notifications.data.pagination.totalPages > 1 && <div className="row-actions notification-pagination" aria-label="Notification pages">
        <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
        <span>Page {notifications.data.pagination.page} of {notifications.data.pagination.totalPages}</span>
        <Button variant="secondary" disabled={page >= notifications.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
      </div>}
      </>}
      </section>
    </div>
  );
}
