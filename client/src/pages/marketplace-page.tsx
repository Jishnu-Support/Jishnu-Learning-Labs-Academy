import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { CourseReviewsPanel } from '../components/course-reviews-panel';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type CatalogCourse = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string;
  difficulty: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  tags: string[];
  plannedHours: number;
  effectivePrice: number;
  isFreeCourse: boolean;
  averageRating: number;
  reviewCount: number;
  inWishlist: boolean;
  inCart: boolean;
  enrolled: boolean;
  enrollmentCount: number;
  sectionCount: number;
};

type CatalogBundle = {
  id: string;
  title: string;
  description: string | null;
  bundlePrice: number;
  courses: Array<{ id: string; code: string; title: string }>;
};

type CartSummary = {
  items: Array<{ id: string; courseId: string; code: string; title: string; price: number }>;
  subtotal: number;
  discount: number;
  total: number;
  appliedCoupon: { code: string; discountType: string; discountValue: number } | null;
};

type EmiPlan = {
  id: string;
  totalAmount: string;
  installmentsCount: number;
  paidInstallments: number;
  nextDueDate: string | null;
  status: string;
  course: { id: string; code: string; title: string };
};

export function MarketplacePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [priceType, setPriceType] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [sort, setSort] = useState('newest');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [emiInstallments, setEmiInstallments] = useState(1);
  const [reviewCourseId, setReviewCourseId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const catalogQuery = useQuery({
    queryKey: ['marketplace-catalog', search, tag, difficulty, priceType, minRating, maxHours, sort],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (tag.trim()) params.set('tag', tag.trim());
      if (difficulty) params.set('difficulty', difficulty);
      if (priceType) params.set('priceType', priceType);
      if (minRating) params.set('minRating', minRating);
      if (maxHours) params.set('maxHours', maxHours);
      if (sort) params.set('sort', sort);
      return api<{ courses: CatalogCourse[]; bundles: CatalogBundle[] }>(`/marketplace/catalog?${params}`);
    },
  });

  const cartQuery = useQuery({
    queryKey: ['marketplace-cart', appliedCoupon],
    queryFn: () => api<CartSummary>(`/marketplace/cart${appliedCoupon ? `?couponCode=${encodeURIComponent(appliedCoupon)}` : ''}`),
    enabled: user?.role === 'STUDENT',
    retry: false,
  });

  const emiQuery = useQuery({
    queryKey: ['marketplace-emi'],
    queryFn: () => api<{ plans: EmiPlan[] }>('/marketplace/emi-plans'),
    enabled: user?.role === 'STUDENT',
  });

  const wishlistMutation = useMutation({
    mutationFn: (courseId: string) => api(`/marketplace/courses/${encodeURIComponent(courseId)}/wishlist`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
  });

  const cartMutation = useMutation({
    mutationFn: (courseId: string) => api(`/marketplace/courses/${encodeURIComponent(courseId)}/cart`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
      await queryClient.invalidateQueries({ queryKey: ['marketplace-cart'] });
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: () => api<{ enrolledCount: number; totalPaid: number }>('/marketplace/checkout', {
      method: 'POST',
      body: JSON.stringify({
        ...(appliedCoupon ? { couponCode: appliedCoupon } : {}),
        emiInstallments,
      }),
    }),
    onSuccess: async (res) => {
      setError('');
      setAppliedCoupon('');
      setCouponCode('');
      setNotice(`Enrolled in ${res.enrolledCount} course(s)! Total: ₹${res.totalPaid}.`);
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
      await queryClient.invalidateQueries({ queryKey: ['marketplace-cart'] });
      await queryClient.invalidateQueries({ queryKey: ['marketplace-emi'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Checkout failed.'),
  });

  const bundleCheckoutMutation = useMutation({
    mutationFn: (bundleId: string) => api<{ enrolledCount: number }>(`/marketplace/bundles/${encodeURIComponent(bundleId)}/checkout`, {
      method: 'POST',
      body: '{}',
    }),
    onSuccess: async (res) => {
      setNotice(`Bundle enrolled (${res.enrolledCount} courses)!`);
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
  });

  const payEmiMutation = useMutation({
    mutationFn: (planId: string) => api(`/marketplace/emi-plans/${encodeURIComponent(planId)}/pay`, { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      setNotice('EMI installment recorded.');
      await queryClient.invalidateQueries({ queryKey: ['marketplace-emi'] });
    },
  });

  const courses = catalogQuery.data?.courses ?? [];
  const bundles = catalogQuery.data?.bundles ?? [];
  const isStudent = user?.role === 'STUDENT';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <p className="eyebrow">COURSE MARKETPLACE</p>
        <PageHeader title="Discover Courses & Bundles" backTo={isStudent ? '/student' : '/tutor'} breadcrumbs={['Dashboard', 'Marketplace']} />
        <p className="muted">Filter by keyword, skill tag, difficulty, price, rating, and duration.</p>

        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="card" style={{ padding: '18px', margin: '18px 0' }}>
          <div className="form-grid">
            <Field label="Keyword Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title, category, code…" />
            <Field label="Skill / Tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. python, sap, react" />
            <label className="field">
              <span>Difficulty</span>
              <select className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="">All levels</option>
                <option value="BEGINNER">Beginner</option>
                <option value="INTERMEDIATE">Intermediate</option>
                <option value="ADVANCED">Advanced</option>
              </select>
            </label>
            <label className="field">
              <span>Price</span>
              <select className="input" value={priceType} onChange={(e) => setPriceType(e.target.value)}>
                <option value="">Free &amp; Paid</option>
                <option value="FREE">Free Only</option>
                <option value="PAID">Paid Only</option>
              </select>
            </label>
            <label className="field">
              <span>Minimum Rating</span>
              <select className="input" value={minRating} onChange={(e) => setMinRating(e.target.value)}>
                <option value="">Any rating</option>
                <option value="4">4.0 ★ &amp; up</option>
                <option value="3">3.0 ★ &amp; up</option>
              </select>
            </label>
            <Field label="Max Duration (hours)" type="number" min={1} value={maxHours} onChange={(e) => setMaxHours(e.target.value)} />
            <label className="field">
              <span>Sort By</span>
              <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="newest">Newest</option>
                <option value="popular">Most Popular</option>
                <option value="rating">Highest Rated</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </label>
          </div>
        </div>

        {isStudent && cartQuery.data && cartQuery.data.items.length > 0 && (
          <section className="card" style={{ padding: '18px', marginBottom: '20px' }}>
            <h2>Shopping Cart ({cartQuery.data.items.length})</h2>
            <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '8px' }}>
              {cartQuery.data.items.map((item) => (
                <li key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span><strong>{item.code}</strong> · {item.title}</span>
                  <span>
                    ₹{item.price}{' '}
                    <Button variant="secondary" onClick={() => cartMutation.mutate(item.courseId)}>Remove</Button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="form-grid" style={{ marginTop: '12px' }}>
              <div className="inline-input">
                <input className="input" placeholder="Coupon / Promo code" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} />
                <Button variant="secondary" onClick={() => setAppliedCoupon(couponCode.trim())}>Apply</Button>
              </div>
              <label className="field">
                <span>Payment Plan (EMI / Full)</span>
                <select className="input" value={emiInstallments} onChange={(e) => setEmiInstallments(Number(e.target.value))}>
                  <option value={1}>Full Payment (1x)</option>
                  <option value={3}>3 Monthly Installments (EMI)</option>
                  <option value={6}>6 Monthly Installments (EMI)</option>
                </select>
              </label>
            </div>
            <p style={{ marginTop: '12px' }}>
              Subtotal: ₹{cartQuery.data.subtotal} · Discount: −₹{cartQuery.data.discount} · <strong>Total: ₹{cartQuery.data.total}</strong>
            </p>
            <Button disabled={checkoutMutation.isPending} onClick={() => checkoutMutation.mutate()}>
              {checkoutMutation.isPending ? 'Processing…' : 'Checkout & Enroll'}
            </Button>
          </section>
        )}

        {catalogQuery.isLoading && <p className="loading">Loading courses…</p>}
        <div className="notes-grid">
          {courses.map((course) => (
            <article className="card marketplace-card" key={course.id}>
              <div className="marketplace-card-banner">
                <span className="status-pill">{course.difficulty}</span>
                <span>{course.averageRating.toFixed(1)} ★ ({course.reviewCount})</span>
              </div>
              <div className="marketplace-card-body">
                <p className="eyebrow" style={{ margin: 0 }}>{course.code} · {course.category}</p>
                <h2>{course.title}</h2>
                <p className="course-description">{course.description}</p>
                <p className="muted" style={{ fontSize: '12px', margin: 0 }}>
                  {course.plannedHours}h · {course.sectionCount} sections · {course.enrollmentCount} learners
                </p>
                {course.tags.length > 0 && (
                  <p className="muted" style={{ fontSize: '12px', margin: 0 }}>Tags: {course.tags.join(', ')}</p>
                )}
                <div className="course-actions" style={{ marginTop: 'auto', alignItems: 'center' }}>
                  <span className="marketplace-price-tag" style={{ marginRight: 'auto' }}>
                    {course.isFreeCourse ? 'FREE' : `₹${course.effectivePrice}`}
                  </span>
                  <Button variant="secondary" onClick={() => setReviewCourseId(reviewCourseId === course.id ? null : course.id)}>
                    Reviews
                  </Button>
                  {isStudent && !course.enrolled && (
                    <>
                      <Button variant="secondary" onClick={() => wishlistMutation.mutate(course.id)}>
                        {course.inWishlist ? 'Saved ♥' : 'Wishlist ♡'}
                      </Button>
                      <Button onClick={() => cartMutation.mutate(course.id)}>
                        {course.inCart ? 'In Cart ✓' : 'Add to Cart'}
                      </Button>
                    </>
                  )}
                  {isStudent && course.enrolled && (
                    <Link className="button button-primary" to={`/student/courses/${encodeURIComponent(course.id)}/player`}>
                      Open Player
                    </Link>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>

        {reviewCourseId && <CourseReviewsPanel courseId={reviewCourseId} canReview={isStudent} />}

        {bundles.length > 0 && (
          <section className="module-section">
            <h2>Course Bundles</h2>
            <div className="notes-grid">
              {bundles.map((bundle) => (
                <article className="card note-card" key={bundle.id}>
                  <h3>{bundle.title}</h3>
                  <p className="muted">{bundle.description}</p>
                  <p>Includes {bundle.courses.map((c) => c.title).join(', ')}</p>
                  <div className="course-actions">
                    <strong>Bundle Price: ₹{bundle.bundlePrice}</strong>
                    {isStudent && (
                      <Button disabled={bundleCheckoutMutation.isPending} onClick={() => bundleCheckoutMutation.mutate(bundle.id)}>
                        Buy Bundle
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {isStudent && (emiQuery.data?.plans ?? []).length > 0 && (
          <section className="module-section">
            <h2>My EMI / Installment Plans</h2>
            <div className="approval-list">
              {(emiQuery.data?.plans ?? []).map((plan) => (
                <div className="card approval-row" key={plan.id}>
                  <div>
                    <strong>{plan.course.code} · {plan.course.title}</strong>
                    <p className="muted">
                      Paid {plan.paidInstallments} / {plan.installmentsCount} installments · Total ₹{plan.totalAmount} · {plan.status}
                    </p>
                  </div>
                  {plan.status === 'ACTIVE' && (
                    <Button variant="secondary" disabled={payEmiMutation.isPending} onClick={() => payEmiMutation.mutate(plan.id)}>
                      Pay Next Installment
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </section>
    </div>
  );
}
