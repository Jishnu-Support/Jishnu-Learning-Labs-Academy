import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from './ui/button';
import { api, ApiError } from '../lib/api';

type ReviewRow = {
  id: string;
  rating: number;
  comment: string;
  verifiedLearner: boolean;
  createdAt: string;
  studentUser: { id: string; name: string };
};

type ReviewsResponse = {
  averageRating: number;
  reviewCount: number;
  histogram: Record<string, number>;
  reviews: ReviewRow[];
};

export function CourseReviewsPanel({ courseId, canReview = false }: { courseId: string; canReview?: boolean }) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');

  const reviewsQuery = useQuery({
    queryKey: ['course-reviews', courseId],
    queryFn: () => api<ReviewsResponse>(`/marketplace/courses/${encodeURIComponent(courseId)}/reviews`),
  });

  const submitMutation = useMutation({
    mutationFn: () => api(`/marketplace/courses/${encodeURIComponent(courseId)}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    }),
    onSuccess: async () => {
      setError('');
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['course-reviews', courseId] });
      await queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not submit review.'),
  });

  const data = reviewsQuery.data;
  const total = data?.reviewCount ?? 0;

  return (
    <section className="card course-section" style={{ marginTop: '18px' }}>
      <h2>Course Reviews &amp; Ratings</h2>
      {reviewsQuery.isLoading && <p className="loading">Loading reviews…</p>}
      {data && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <strong style={{ fontSize: '32px' }}>{data.averageRating.toFixed(1)} ★</strong>
              <p className="muted" style={{ margin: 0 }}>{total} {total === 1 ? 'review' : 'reviews'}</p>
            </div>
            <div style={{ flex: '1 1 240px', display: 'grid', gap: '6px' }}>
              {[5, 4, 3, 2, 1].map((star) => {
                const count = data.histogram[String(star)] ?? 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={star} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                    <span style={{ minWidth: '34px' }}>{star} ★</span>
                    <progress value={pct} max={100} style={{ flex: 1 }} />
                    <span style={{ minWidth: '32px', textAlign: 'right' }}>{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {canReview && (
            <form
              className="form-stack"
              style={{ marginBottom: '18px', paddingBottom: '16px', borderBottom: '1px solid var(--border-subtle)' }}
              onSubmit={(e) => {
                e.preventDefault();
                submitMutation.mutate();
              }}
            >
              <div className="form-grid">
                <label className="field">
                  <span>Your Rating</span>
                  <select className="input" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                    <option value={5}>5 ★ — Excellent</option>
                    <option value={4}>4 ★ — Very Good</option>
                    <option value={3}>3 ★ — Good</option>
                    <option value={2}>2 ★ — Fair</option>
                    <option value={1}>1 ★ — Needs Improvement</option>
                  </select>
                </label>
                <label className="field form-grid-span">
                  <span>Review Comment</span>
                  <textarea className="input textarea" value={comment} onChange={(e) => setComment(e.target.value)} required minLength={3} />
                </label>
              </div>
              {error && <p className="notice notice-error">{error}</p>}
              <div>
                <Button type="submit" disabled={submitMutation.isPending}>
                  {submitMutation.isPending ? 'Saving…' : 'Submit Review'}
                </Button>
              </div>
            </form>
          )}

          {data.reviews.length === 0 ? (
            <p className="muted">No reviews yet.</p>
          ) : (
            <div className="form-stack">
              {data.reviews.map((review) => (
                <article className="card" key={review.id} style={{ padding: '14px' }}>
                  <div className="course-meta">
                    <strong>{review.studentUser.name} · {review.rating} ★</strong>
                    {review.verifiedLearner && <span className="status-pill status-published">Verified Learner</span>}
                  </div>
                  <p style={{ margin: '8px 0 4px' }}>{review.comment}</p>
                  <small className="muted">{new Date(review.createdAt).toLocaleDateString()}</small>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
