import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { CourseCoverImage } from '../components/course-cover-image';
import { withCourseCover } from '../components/course-cover';
import { ConfirmDialog } from '../components/feedback';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type CourseCard = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  coverImage?: string | null;
  progressPercent?: number;
  category: string;
  eligibleLearnerCategories?: Array<'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL'>;
  plannedHours: number;
  registrationMonthlyFee?: number | string | null;
  organization?: { currency: string };
  instructors: Array<{ instructor: { name: string } }>;
  _count: { topics: number };
  enrollments?: Array<{ id: string; status: string }>;
};
type Enrollment = {
  id: string;
  status: 'ACTIVE' | 'COMPLETED';
  enrolledAt: string;
  completedAt: string | null;
  selectedTutor: { id: string; name: string; expertise: string[]; hasPhoto: boolean } | null;
  pendingTutor: { id: string; name: string } | null;
  course: CourseCard & {
    topics: Array<{ covered: boolean }>;
    learnedHours: number;
    subscriptionStatus: string;
    nextSession: { id: string; title: string; startsAt: string; durationMinutes: number } | null;
  };
};

function studentCourseRoute(searchParams: URLSearchParams) {
  return `/student/courses${searchParams.size ? `?${searchParams.toString()}` : ''}`;
}

const learnerCategoryLabels = {
  SCHOOL: 'School Student',
  COLLEGE: 'College Student',
  PROFESSIONAL: 'Professional',
} as const;

function StudentCourseListPage({ catalogOnly }: { catalogOnly: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [courseCategoryFilter, setCourseCategoryFilter] = useState('');
  const [pendingEnrollment, setPendingEnrollment] = useState<CourseCard | null>(null);
  const [enrollmentNotice, setEnrollmentNotice] = useState<{ status: 'success' | 'pending'; courseTitle: string } | null>(null);
  const tab = catalogOnly ? 'browse' : 'enrolled';
  const search = searchParams.get('search') ?? '';
  const browse = useQuery({
    queryKey: ['student-course-browse', search],
    queryFn: () => api<{ courses: CourseCard[] }>(`/student/courses/browse?${new URLSearchParams(search ? { search } : {})}`),
    enabled: catalogOnly,
  });
  const promotions = useQuery({
    queryKey: ['student-course-promotions', 'catalog', user?.id],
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
    enabled: catalogOnly,
  });
  const enrolled = useQuery({
    queryKey: ['student-courses-enrolled'],
    queryFn: () => api<{ enrollments: Enrollment[] }>('/student/courses/enrolled'),
    enabled: !catalogOnly,
  });
  const enrollMutation = useMutation({
    mutationFn: (courseId: string) => api<{ enrollment: { status: string } }>(`/student/courses/${courseId}/enroll`, { method: 'POST' }),
    onSuccess: async (result, courseId) => {
      setPendingEnrollment(null);
      const courseTitle = courses.find((course) => course.id === courseId)?.title ?? 'this course';
      setEnrollmentNotice({ status: result.enrollment.status === 'ACTIVE' ? 'success' : 'pending', courseTitle });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-course-browse'] }),
        queryClient.invalidateQueries({ queryKey: ['student-courses-enrolled'] }),
      ]);
    },
  });
  const courses = browse.data?.courses ?? [];
  const filteredCourses = courses.filter((course) => !courseCategoryFilter || course.category === courseCategoryFilter);
  const courseCategories = [...new Set(courses.map((course) => course.category))].sort((a, b) => a.localeCompare(b));
  const enrollments = enrolled.data?.enrollments ?? [];
  const activeEnrollments = enrollments.filter(({ status }) => status === 'ACTIVE');
  const completedEnrollments = enrollments.filter(({ status }) => status === 'COMPLETED');
  const pageSize = 8;
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageCount = Math.max(1, Math.ceil(filteredCourses.length / pageSize));

  const updateQuery = (key: string, value: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: true });
  };
  const returnTo = catalogOnly ? '/student/enroll-courses' : studentCourseRoute(searchParams);
  const pageTitle = catalogOnly ? 'Enroll New Courses' : 'My Courses';
  const pageCourses = filteredCourses.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="portal-layout">
      <PortalSidebar role="STUDENT" />
      <section className="portal-content">
        <PageHeader title={pageTitle} backTo="/student" breadcrumbs={['Dashboard', pageTitle]} />
        <p className="muted">{catalogOnly ? 'Courses are filtered using the learner category on your registration profile.' : 'Continue with courses you are actively enrolled in.'}</p>
        {catalogOnly && <p><Link className="text-link" to="/student/courses">View My Courses</Link></p>}
        {tab === 'browse' && <>
          {catalogOnly && promotions.data?.advertisements?.length ? (
            <section className="student-course-promotions" aria-label="Active course advertisements">
              <div className="student-course-promotions-heading"><div><p className="eyebrow">Course offers</p><h2>Promotions for you</h2></div></div>
              <div className="student-course-promotion-grid">{promotions.data.advertisements.slice(0, 3).map((ad) => (
                <article className="student-course-promotion-card" key={ad.id}>
                  {ad.bannerUrl ? <img src={ad.bannerUrl} alt="" /> : <div className="student-course-promotion-placeholder"><span>{ad.discountPercent ? `${ad.discountPercent}% OFF` : 'Course offer'}</span></div>}
                  <div className="student-course-promotion-content">
                    <p className="eyebrow">{ad.course.title}</p>
                    <h3>{ad.title}</h3>
                    <p>{ad.shortDescription}</p>
                    {ad.offerPrice != null && <strong>Offer price: ₹{Number(ad.offerPrice).toLocaleString()}</strong>}
                    <small>Expires {new Date(ad.expiresAt).toLocaleDateString()}</small>
                    <Link className="button" to={`/student/courses/${ad.course.id}?returnTo=${encodeURIComponent(returnTo)}`}>{ad.ctaText}</Link>
                  </div>
                </article>
              ))}</div>
            </section>
          ) : null}
          <div className="directory-filters">
            <label className="field search-field course-search"><span>Search courses</span><input className="input" value={search} onChange={(event) => updateQuery('search', event.target.value)} /></label>
            <label className="field"><span>Filter by subject/category</span><select className="input" value={courseCategoryFilter} onChange={(event) => {
              setCourseCategoryFilter(event.target.value);
              updateQuery('page', '');
            }}><option value="">All subjects</option>{courseCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          </div>
          {enrollmentNotice && <p className={`notice ${enrollmentNotice.status === 'success' ? 'notice-success' : 'notice-info'}`} role="status">
            {enrollmentNotice.status === 'success'
              ? 'You have successfully enrolled in this course!'
              : `Your enrollment for ${enrollmentNotice.courseTitle} is pending approval.`}
            {enrollmentNotice.status === 'success' && <> <Link className="text-link" to="/student/courses">View My Courses</Link></>}
          </p>}
          {browse.isLoading && <p className="loading">Loading published courses…</p>}
          {browse.error && <p className="notice notice-error" role="alert">{browse.error instanceof ApiError ? browse.error.message : 'Courses could not be loaded.'}</p>}
          {browse.data && filteredCourses.length === 0 && <div className="card empty-state"><h2>{courses.length ? 'No matching courses found' : 'No eligible courses yet'}</h2><p>{courseCategoryFilter || search
            ? 'Try a different search or subject filter.'
            : 'No published courses are currently available for your registered education category.'}</p></div>}
          <div className="student-course-grid">{pageCourses.map((course) => {
            const enrollment = course.enrollments?.find((item) => item.status !== 'DROPPED');
            const courseWithCover = withCourseCover(course);
            const fee = course.registrationMonthlyFee === null || course.registrationMonthlyFee === undefined
              ? null
              : new Intl.NumberFormat(undefined, {
                style: 'currency',
                currency: course.organization?.currency ?? 'INR',
              }).format(Number(course.registrationMonthlyFee));
            return <article className="card course-card" key={course.id}>
              <CourseCoverImage course={courseWithCover} />
              <div className="course-meta"><span>{course.code}</span><span>{course.category}</span></div>
              <h2>{course.title}</h2>
              <p>{course.description || 'No description provided.'}</p>
              <p className="muted">{course.eligibleLearnerCategories?.map((category) => learnerCategoryLabels[category]).join(' · ')}</p>
              <p className="muted">{course.plannedHours} planned hours · {course._count.topics} lessons/topics</p>
              <p className="muted">Instructor: {course.instructors.map(({ instructor }) => instructor.name).join(', ') || 'Not assigned'}</p>
              <p className="muted">{fee ? `First-month registration fee: ${fee}` : 'No first-month registration fee listed'}</p>
              <div className="course-actions">
                <Link className="button button-secondary" to={`/student/courses/${course.id}?returnTo=${encodeURIComponent(returnTo)}`}>View Details</Link>
                {enrollment
                  ? <span className={`status-pill status-${enrollment.status.toLowerCase()}`}>{enrollment.status === 'ACTIVE' ? 'Already Enrolled' : enrollment.status.replaceAll('_', ' ')}</span>
                  : <Button disabled={enrollMutation.isPending} onClick={() => { setEnrollmentNotice(null); setPendingEnrollment(course); }}>Enroll Now</Button>}
              </div>
            </article>;
          })}</div>
          {filteredCourses.length > pageSize && <nav className="pagination" aria-label="Course pages">
            <Button variant="secondary" disabled={page <= 1} onClick={() => updateQuery('page', String(page - 1))}>Previous</Button>
            <span>Page {page} of {pageCount}</span>
            <Button variant="secondary" disabled={page >= pageCount} onClick={() => updateQuery('page', String(page + 1))}>Next</Button>
          </nav>}
          {enrollMutation.error && <p className="notice notice-error" role="alert">{enrollMutation.error instanceof ApiError ? enrollMutation.error.message : 'Enrollment could not be completed.'}</p>}
        </>}
        {tab === 'enrolled' && <>
          {enrolled.isLoading && <p className="loading">Loading enrolled courses…</p>}
          {enrolled.error && <p className="notice notice-error" role="alert">Your courses could not be loaded.</p>}
          {enrolled.data && activeEnrollments.length === 0 && <div className="card empty-state"><h2>No active courses yet</h2><p>Explore published courses to find one to join.</p><Link className="button" to="/student/enroll-courses">Enroll New Courses</Link></div>}
          {activeEnrollments.length > 0 && <div className="student-course-grid">{activeEnrollments.map(({ id, status, course, selectedTutor, pendingTutor }) => {
            const progress = course.progressPercent;
            const courseWithCover = withCourseCover(course);
            return <article className="card course-card" key={id}>
              <CourseCoverImage course={courseWithCover} />
              <div className="course-meta"><span>{course.code}</span><span className={`status-pill status-${status.toLowerCase()}`}>{status}</span></div>
              <h2>{course.title}</h2>
              <p>{course.description || 'No description provided.'}</p>
              <p className="muted">My tutor: {selectedTutor?.name ?? 'Choose your Tutor'}</p>
              {pendingTutor && <p className="notice notice-info">Tutor change to {pendingTutor.name} takes effect at the next renewal.</p>}
              <p className="muted">{course.learnedHours} of {course.plannedHours} hours learned · {progress}% course progress</p>
              <p className="muted">Subscription: {course.subscriptionStatus.replaceAll('_', ' ')}</p>
              {course.nextSession && <p className="muted">Next session: {course.nextSession.title} · {new Date(course.nextSession.startsAt).toLocaleString()}</p>}
              <div className="course-actions">
                {!pendingTutor && <Link className="button button-secondary" to={`/student/tutors?courseId=${encodeURIComponent(course.id)}`}>{selectedTutor ? 'Change tutor' : 'Choose your tutor'}</Link>}
                <Link className="button button-secondary" to={`/student/courses/${course.id}/overview?returnTo=${encodeURIComponent(returnTo)}`}>Continue course</Link>
              </div>
            </article>;
          })}</div>}
          {completedEnrollments.length > 0 && <section className="completed-courses-section">
            <div className="list-heading"><h2>Completed Courses</h2><span>{completedEnrollments.length}</span></div>
            <div className="student-course-grid">{completedEnrollments.map(({ id, completedAt, course }) => <article className="card course-card" key={id}>
              <CourseCoverImage course={withCourseCover(course)} />
              <div className="course-meta"><span>{course.code}</span><span className="status-pill status-published">COMPLETED</span></div>
              <h3>{course.title}</h3>
              <p>{course.description || 'No description provided.'}</p>
              <p className="muted">Completed{completedAt ? ` on ${new Date(completedAt).toLocaleDateString()}` : ''} · {course.progressPercent}% course progress</p>
              <p className="notice notice-info">Course completed. Course materials are no longer available.</p>
              <div className="course-actions">
                <Link className="button button-secondary" to={`/student/courses/${course.id}/overview`}>Course summary</Link>
                <Link className="button" to={`/student/courses/${course.id}/certificate`}>View certificate</Link>
              </div>
            </article>)}</div>
          </section>}
        </>}
        <p className="muted course-greeting">Welcome{user?.name ? `, ${user.name.split(' ')[0]}` : ''}.</p>
        {pendingEnrollment && <ConfirmDialog
          title={`Enroll in ${pendingEnrollment.title}?`}
          message={`${pendingEnrollment.description || 'Confirm enrollment for this course.'} This will add the course to My Courses immediately after enrollment.`}
          confirmLabel="Enroll Now"
          busy={enrollMutation.isPending}
          onCancel={() => setPendingEnrollment(null)}
          onConfirm={() => enrollMutation.mutate(pendingEnrollment.id)}
        />}
      </section>
    </div>
  );
}

export function StudentCoursesPage() {
  return <StudentCourseListPage catalogOnly={false} />;
}

export function StudentCourseCatalogPage() {
  return <StudentCourseListPage catalogOnly />;
}
