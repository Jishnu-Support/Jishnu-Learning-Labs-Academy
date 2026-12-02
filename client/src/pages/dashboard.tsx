import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { PortalSidebar } from '../components/portal-sidebar';
import { Toast } from '../components/feedback';
import { DailyWisdomCards } from '../components/daily-wisdom-cards';
import { StreakCard, StudentAchievementsCard, StudentProgressCard } from '../components/dashboard-widgets';
import type { Role } from '../types';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

const roleTitles: Record<Role, string> = {
  STUDENT: 'STUDENT',
  TUTOR: 'TUTOR',
  ORG_ADMIN: 'ORG ADMIN',
  SUPER_ADMIN: 'SUPER ADMIN',
};

export function Dashboard({ role }: { role: Role }) {
  const { user } = useAuth();
  const promotions = useQuery({
    queryKey: ['student-course-promotions', user?.id],
    queryFn: () => api<{ advertisements: Array<{
      id: string;
      title: string;
      shortDescription: string;
      offerPrice: number | null;
      discountPercent: number | null;
      expiresAt: string;
      ctaText: string;
      bannerUrl: string | null;
      course: { id: string; title: string };
    }> }>('/student/customization/advertisements'),
    enabled: role === 'STUDENT',
  });
  const location = useLocation();
  const toastMessage = typeof location.state === 'object' && location.state && 'toast' in location.state
    ? String((location.state as { toast?: string }).toast)
    : '';
  const links: Partial<Record<Role, Array<{ title: string; description: string; href: string; label: string }>>> = {
    SUPER_ADMIN: [
      { title: 'My Approvals', description: 'Review pending Tutor and Student registrations across organizations.', href: '/super-admin/approvals', label: 'Open approvals' },
      { title: 'Payments', description: 'Review organization-wide fee activity and payment settings.', href: '/super-admin/payments', label: 'Manage payments' },
      { title: 'Organizations', description: 'Monitor organizations and suspend or reactivate access when needed.', href: '/super-admin/organizations', label: 'Manage organizations' },
    ],
    STUDENT: [
      { title: 'My Course', description: 'Continue learning in your active courses and open course materials.', href: '/student/courses', label: 'Open My Course' },
      { title: 'Reference Books', description: 'Browse published reference books for your learning.', href: '/student/library', label: 'Open Reference Books' },
    ],
    ORG_ADMIN: [
      { title: 'My Approvals', description: 'Approve or reject pending Tutor and Student registrations.', href: '/org-admin/approvals', label: 'Open approvals' },
      { title: 'Payments', description: 'Review organization fee payments, subscriptions, refunds, and settings.', href: '/org-admin/payments', label: 'Manage payments' },
      { title: 'Courses', description: 'Create organization courses, assign Tutors, and track progress.', href: '/org-admin/courses', label: 'Manage courses' },
      { title: 'Pending Tutors', description: 'Review Tutor registrations for your organization.', href: '/org-admin/tutors/pending', label: 'Review registrations' },
      { title: 'Media', description: 'Upload and manage course videos and audio.', href: '/org-admin/media', label: 'Upload media' },
    ],
    TUTOR: [
      { title: 'My Course', description: 'Manage your assigned courses, study materials, assessments, and progress.', href: '/tutor/courses', label: 'Open My Course' },
      { title: 'Expert Sessions', description: 'Schedule or host sessions for your assigned courses.', href: '/tutor/sessions', label: 'Open Expert Sessions' },
    ],
  };
  const cards = links[role] ?? [];
  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="dashboard portal-content">
        {toastMessage && <Toast message={toastMessage} onDismiss={() => {}} />}
        <p className="eyebrow">{roleTitles[role]} PORTAL</p>
        <h1>Good to have you here, {user?.name.split(' ')[0]}.</h1>
        <p className="muted">You are signed in to your organization’s Jishnu Learning Labs workspace.</p>
        <DailyWisdomCards />
        {role === 'STUDENT'
          ? <div className="student-dashboard-widgets"><StudentProgressCard /><div className="student-dashboard-side"><StreakCard /><StudentAchievementsCard /></div></div>
          : <StreakCard />}
        {role === 'STUDENT' && promotions.data?.advertisements.length ? (
          <section className="student-course-promotions" aria-label="Recommended course offers">
            <div className="student-course-promotions-heading"><div><p className="eyebrow">Limited opportunities</p><h2>Recommended courses</h2></div><Link className="text-link" to="/student/enroll-courses">View all courses</Link></div>
            <div className="student-course-promotion-grid">{promotions.data.advertisements.slice(0, 3).map((ad) => (
              <article className="student-course-promotion-card" key={ad.id}>
                {ad.bannerUrl ? <img src={ad.bannerUrl} alt="" /> : <div className="student-course-promotion-placeholder"><span>{ad.discountPercent ? `${ad.discountPercent}% OFF` : 'Course offer'}</span></div>}
                <div className="student-course-promotion-content">
                  <p className="eyebrow">{ad.course.title}</p>
                  <h3>{ad.title}</h3>
                  <p>{ad.shortDescription}</p>
                  {ad.offerPrice != null && <strong>Offer price: ₹{Number(ad.offerPrice).toLocaleString()}</strong>}
                  <small>Expires {new Date(ad.expiresAt).toLocaleDateString()}</small>
                  <Link className="button" to={`/student/courses/${ad.course.id}?returnTo=${encodeURIComponent('/student')}`}>{ad.ctaText}</Link>
                </div>
              </article>
            ))}</div>
          </section>
        ) : null}
        {cards.length > 0
          ? <div className="dashboard-grid">{cards.map((card, index) => (
            <article className="card feature-card" key={card.href}>
              <span className="feature-index">{String(index + 1).padStart(2, '0')}</span>
              <h2>{card.title}</h2>
              <p>{card.description}</p>
              <Link className="text-link" to={card.href}>{card.label} →</Link>
            </article>
          ))}</div>
          : <div className="card empty-state"><h2>Your workspace is ready.</h2><p>Use the sidebar to open your organization modules.</p></div>}
      </section>
    </div>
  );
}
