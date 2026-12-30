import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { PortalSidebar } from '../components/portal-sidebar';
import { Toast } from '../components/feedback';
import { DailyWisdomCards } from '../components/daily-wisdom-cards';
import { StreakCard, StudentAchievementsCard, StudentProgressCard } from '../components/dashboard-widgets';
import { UpcomingScheduleCard } from '../components/upcoming-schedule-card';
import type { Role } from '../types';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

const roleTitles: Record<Role, string> = {
  STUDENT: 'STUDENT',
  TUTOR: 'TUTOR',
  ORG_ADMIN: 'ORG ADMIN',
  COMPANY_PARTNER: 'HIRING PARTNER',
  COMPANY_ADMIN: 'COMPANY ADMIN',
  SUPER_ADMIN: 'COMPANY SUPER ADMIN',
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
    COMPANY_ADMIN: [
      { title: 'My Approvals', description: 'Review pending Tutor and Student registrations across organizations.', href: '/super-admin/approvals', label: 'Open approvals' },
      { title: 'Payments', description: 'Review organization-wide fee activity and payment settings.', href: '/super-admin/payments', label: 'Manage payments' },
      { title: 'Organizations', description: 'Monitor organizations and suspend or reactivate access when needed.', href: '/super-admin/organizations', label: 'Manage organizations' },
    ],
    SUPER_ADMIN: [
      { title: 'Company & Org Admins', description: 'Create and manage multiple Company Super Admins, Company Admins, and Organization Admins.', href: '/super-admin/admins', label: 'Manage admins' },
      { title: 'My Approvals', description: 'Review pending Tutor and Student registrations across organizations.', href: '/super-admin/approvals', label: 'Open approvals' },
      { title: 'Payments', description: 'Review organization-wide fee activity and payment settings.', href: '/super-admin/payments', label: 'Manage payments' },
      { title: 'Organizations', description: 'Monitor organizations and suspend or reactivate access when needed.', href: '/super-admin/organizations', label: 'Manage organizations' },
    ],
    STUDENT: [
      { title: 'My Courses & Player', description: 'Resume lessons in the split-screen player with Q&A and timestamped notes.', href: '/student/courses', label: 'Continue Learning' },
      { title: 'Course Marketplace', description: 'Browse courses by skill, difficulty, and rating with bundles & cart.', href: '/student/marketplace', label: 'Explore Marketplace' },
      { title: 'Practice & Sandbox', description: 'Solve coding challenges with automated test cases and adaptive practice.', href: '/student/sandbox', label: 'Open Sandbox' },
      { title: 'Doubts & Mentorship', description: 'Ask a mentor 1-on-1 and track resolution status.', href: '/student/doubts', label: 'Ask a Mentor' },
    ],
    ORG_ADMIN: [
      { title: 'Enterprise & Analytics', description: 'Course drop-off funnels, seat limits, SSO, bulk CSV import, and parent links.', href: '/org-admin/enterprise', label: 'Open Analytics' },
      { title: 'Commerce & Bundles', description: 'Create promo coupons, flash sales, course bundles, and track referral rewards.', href: '/org-admin/commerce', label: 'Manage Commerce' },
      { title: 'Learning Journeys', description: 'Build multi-course career tracks and award verifiable Skill Badges.', href: '/org-admin/journeys', label: 'Manage Journeys' },
      { title: 'Cohorts & Placement', description: 'Grade cohort assignments, score mock interviews, and shortlist candidates.', href: '/org-admin/placement', label: 'Open Placement' },
      { title: 'Courses & Curriculum', description: 'Create organization courses, Section → Lesson trees, and assign Tutors.', href: '/org-admin/courses', label: 'Manage Courses' },
      { title: 'My Approvals', description: 'Approve or reject pending Tutor, Student, and Tutor-Link registrations.', href: '/org-admin/approvals', label: 'Open Approvals' },
    ],
    TUTOR: [
      { title: 'My Courses & Curriculum', description: 'Build Section → Lesson trees, upload videos, and publish study materials.', href: '/tutor/courses', label: 'Open My Courses' },
      { title: 'Doubts & Mentorship', description: 'Reply to student doubt tickets within SLA and guide learners.', href: '/tutor/doubts', label: 'Open Doubt Queue' },
      { title: 'Coding Sandbox', description: 'Create programming challenges with automated test cases.', href: '/tutor/sandbox', label: 'Open Sandbox' },
      { title: 'Expert Sessions', description: 'Schedule and host live sessions for your assigned courses.', href: '/tutor/sessions', label: 'Open Sessions' },
    ],
  };
  const cards = links[role] ?? [];
  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="dashboard portal-content">
        {toastMessage && <Toast message={toastMessage} onDismiss={() => {}} />}
        <header className="dashboard-hero">
          <p className="eyebrow">{roleTitles[role]} PORTAL</p>
          <h1>Good to have you here, {user?.name.split(' ')[0]}.</h1>
          <p>
            {user?.organization?.name
              ? `${user.organization.name} · Unified learning, practice, mentorship, and career readiness.`
              : 'Your Jishnu Learning Labs command center for learning, mentorship, and growth.'}
          </p>
          <div className="dashboard-hero-actions">
            {role === 'STUDENT' && (
              <>
                <Link className="button button-primary" to="/student/courses">Continue Learning</Link>
                <Link className="button button-secondary" to="/student/marketplace">Explore Marketplace</Link>
                <Link className="button button-secondary" to="/student/journeys">Career Tracks</Link>
              </>
            )}
            {role === 'TUTOR' && (
              <>
                <Link className="button button-primary" to="/tutor/courses">Manage Courses</Link>
                <Link className="button button-secondary" to="/tutor/doubts">Doubt Queue</Link>
                <Link className="button button-secondary" to="/tutor/sandbox">Coding Sandbox</Link>
              </>
            )}
            {role === 'ORG_ADMIN' && (
              <>
                <Link className="button button-primary" to="/org-admin/enterprise">Enterprise &amp; Analytics</Link>
                <Link className="button button-secondary" to="/org-admin/commerce">Coupons &amp; Bundles</Link>
                <Link className="button button-secondary" to="/org-admin/courses">Courses</Link>
              </>
            )}
            {(role === 'SUPER_ADMIN' || role === 'COMPANY_ADMIN') && (
              <>
                <Link className="button button-primary" to="/super-admin/organizations">Manage Organizations</Link>
                <Link className="button button-secondary" to="/super-admin/courses">Platform Courses</Link>
                {role === 'SUPER_ADMIN' && <Link className="button button-secondary" to="/super-admin/admins">Company &amp; Org Admins</Link>}
              </>
            )}
          </div>
        </header>
        {role === 'STUDENT'
          ? <div className="student-dashboard-widgets"><StudentProgressCard /><div className="student-dashboard-side"><StreakCard /><StudentAchievementsCard /></div></div>
          : <StreakCard />}
        {(role === 'STUDENT' || role === 'TUTOR') && (
          <UpcomingScheduleCard calendarHref={role === 'STUDENT' ? '/student/calendar' : '/tutor/calendar'} />
        )}
        <DailyWisdomCards />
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
