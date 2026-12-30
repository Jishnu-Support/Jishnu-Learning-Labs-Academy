import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type CouponRow = {
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  flashSaleEndsAt: string | null;
  active: boolean;
};

type RewardRow = {
  id: string;
  amount: string;
  status: string;
  createdAt: string;
  referrerUser: { name: string; email: string };
  referredStudent: { name: string };
  course: { title: string } | null;
};

export function CommerceManagementPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('20');
  const [maxUses, setMaxUses] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('30');
  const [flashSaleHours, setFlashSaleHours] = useState('');
  const [bundleTitle, setBundleTitle] = useState('');
  const [bundleDesc, setBundleDesc] = useState('');
  const [bundlePrice, setBundlePrice] = useState('999');
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const couponsQuery = useQuery({
    queryKey: ['commerce-coupons'],
    queryFn: () => api<{ coupons: CouponRow[] }>('/marketplace/coupons'),
  });

  const coursesQuery = useQuery({
    queryKey: ['commerce-courses'],
    queryFn: () => api<{ courses: Array<{ id: string; code: string; title: string }> }>('/courses'),
  });

  const rewardsQuery = useQuery({
    queryKey: ['commerce-referral-rewards'],
    queryFn: () => api<{ rewards: RewardRow[] }>('/marketplace/referral-rewards'),
  });

  const createCouponMutation = useMutation({
    mutationFn: () => api('/marketplace/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code,
        discountType,
        discountValue: Number(discountValue),
        ...(maxUses ? { maxUses: Number(maxUses) } : {}),
        ...(expiresInDays ? { expiresInDays: Number(expiresInDays) } : {}),
        ...(flashSaleHours ? { flashSaleHours: Number(flashSaleHours) } : {}),
      }),
    }),
    onSuccess: async () => {
      setError('');
      setCode('');
      setNotice('Coupon created.');
      await queryClient.invalidateQueries({ queryKey: ['commerce-coupons'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create coupon.'),
  });

  const toggleCouponMutation = useMutation({
    mutationFn: (couponId: string) => api(`/marketplace/coupons/${encodeURIComponent(couponId)}/toggle`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['commerce-coupons'] });
    },
  });

  const createBundleMutation = useMutation({
    mutationFn: () => api('/marketplace/bundles', {
      method: 'POST',
      body: JSON.stringify({
        title: bundleTitle,
        description: bundleDesc || undefined,
        bundlePrice: Number(bundlePrice),
        courseIds: selectedCourseIds,
      }),
    }),
    onSuccess: async () => {
      setError('');
      setBundleTitle('');
      setBundleDesc('');
      setSelectedCourseIds([]);
      setNotice('Course bundle published.');
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create bundle.'),
  });

  const backTo = user?.role === 'ORG_ADMIN' ? '/org-admin' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'ORG_ADMIN'} />
      <section className="portal-content">
        <p className="eyebrow">COMMERCE &amp; GROWTH</p>
        <PageHeader title="Coupons, Bundles & Referral Rewards" backTo={backTo} breadcrumbs={['Dashboard', 'Commerce']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <section className="card module-section" style={{ padding: '20px' }}>
          <h2>Create Coupon / Flash Sale</h2>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              createCouponMutation.mutate();
            }}
          >
            <div className="form-grid">
              <Field label="Promo Code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="e.g. SAVE20" />
              <label className="field">
                <span>Discount Type</span>
                <select className="input" value={discountType} onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED')}>
                  <option value="PERCENTAGE">Percentage (%)</option>
                  <option value="FIXED">Fixed Amount (₹)</option>
                </select>
              </label>
              <Field label="Discount Value" type="number" min={1} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} required />
              <Field label="Max Uses (optional)" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
              <Field label="Expires in Days" type="number" min={1} value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} />
              <Field label="Flash Sale Hours (optional)" type="number" min={1} value={flashSaleHours} onChange={(e) => setFlashSaleHours(e.target.value)} />
            </div>
            <div>
              <Button type="submit" disabled={createCouponMutation.isPending}>Create Coupon</Button>
            </div>
          </form>

          {(couponsQuery.data?.coupons ?? []).length > 0 && (
            <div className="approval-list" style={{ marginTop: '16px' }}>
              {(couponsQuery.data?.coupons ?? []).map((coupon) => (
                <div className="card approval-row" key={coupon.id}>
                  <div>
                    <span className={`status-pill ${coupon.active ? 'status-published' : 'status-draft'}`}>
                      {coupon.active ? 'ACTIVE' : 'PAUSED'}
                    </span>
                    <strong> {coupon.code}</strong> · {coupon.discountValue}{coupon.discountType === 'PERCENTAGE' ? '%' : ' ₹'} off
                    <p className="muted">Used {coupon.usedCount}{coupon.maxUses ? ` / ${coupon.maxUses}` : ''}</p>
                  </div>
                  <Button variant="secondary" onClick={() => toggleCouponMutation.mutate(coupon.id)}>
                    {coupon.active ? 'Pause' : 'Activate'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card module-section" style={{ padding: '20px' }}>
          <h2>Create Course Bundle</h2>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              createBundleMutation.mutate();
            }}
          >
            <div className="form-grid">
              <Field label="Bundle Title" value={bundleTitle} onChange={(e) => setBundleTitle(e.target.value)} required />
              <Field label="Bundle Price (₹)" type="number" min={0} value={bundlePrice} onChange={(e) => setBundlePrice(e.target.value)} required />
              <label className="field form-grid-span">
                <span>Description</span>
                <textarea className="input textarea" value={bundleDesc} onChange={(e) => setBundleDesc(e.target.value)} />
              </label>
              <div className="form-grid-span">
                <strong>Select 2+ Courses:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
                  {(coursesQuery.data?.courses ?? []).map((course) => (
                    <label key={course.id} className="field checkbox-field">
                      <input
                        type="checkbox"
                        checked={selectedCourseIds.includes(course.id)}
                        onChange={(e) => setSelectedCourseIds((prev) => (
                          e.target.checked ? [...prev, course.id] : prev.filter((id) => id !== course.id)
                        ))}
                      />
                      <span>{course.code} · {course.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <Button type="submit" disabled={selectedCourseIds.length < 2 || createBundleMutation.isPending}>
                Publish Bundle
              </Button>
            </div>
          </form>
        </section>

        <section className="card module-section" style={{ padding: '20px' }}>
          <h2>Affiliate &amp; Referral Rewards</h2>
          {(rewardsQuery.data?.rewards ?? []).length === 0 ? (
            <p className="muted">No referral rewards earned yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Referrer</th><th>Student</th><th>Course</th><th>Reward</th><th>Status</th></tr></thead>
                <tbody>
                  {(rewardsQuery.data?.rewards ?? []).map((r) => (
                    <tr key={r.id}>
                      <td>{r.referrerUser.name}</td>
                      <td>{r.referredStudent.name}</td>
                      <td>{r.course?.title ?? '—'}</td>
                      <td>₹{r.amount}</td>
                      <td>{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
