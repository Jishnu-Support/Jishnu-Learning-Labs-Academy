import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';
import { isPlatformRole, type  Role  } from '../types';

type Status = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
type LearnerCategory = 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
type Instructor = { id: string; name: string };
const learnerCategoryLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Student',
  COLLEGE: 'College Student',
  PROFESSIONAL: 'Professional',
};
const learnerCategoryOptions = Object.entries(learnerCategoryLabels) as Array<[LearnerCategory, string]>;
const courseAudienceLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Students',
  COLLEGE: 'College Students',
  PROFESSIONAL: 'Professionals',
};
type Course = {
  id: string;
  organization: { id?: string; name?: string; code?: string; currency: string };
  code: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  category: string;
  learnerCategory: LearnerCategory;
  eligibleLearnerCategories: LearnerCategory[];
  plannedHours: number;
  registrationMonthlyFee: number | string | null;
  startDate: string;
  endDate: string;
  status: Status;
  minimumAttendancePercent: number;
  requiresAssessmentPass: boolean;
  requirePaymentBeforeAccess?: boolean;
  instructors: Array<{ instructor: Instructor }>;
  topics: Array<{ id: string; plannedHours: number }>;
  _count: { enrollments: number; notes: number };
  createdById?: string | null;
  createdBySuperAdminId?: string | null;
  createdAt: string;
  updatedAt: string;
};
type CatalogCourse = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  learnerCategory: LearnerCategory;
  eligibleLearnerCategories: LearnerCategory[];
  plannedHours: number;
};
type CourseForm = {
  code: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  category: string;
  eligibleLearnerCategories: LearnerCategory[];
  plannedHours: string;
  registrationMonthlyFee: string;
  startDate: string;
  endDate: string;
  minimumAttendancePercent: string;
  requiresAssessmentPass: boolean;
  requirePaymentBeforeAccess: boolean;
  instructorIds: string[];
};
const noInstructors: Instructor[] = [];
const learnerCategoryName = (category: LearnerCategory) => learnerCategoryLabels[category];

function routeForRole(role: Role) {
  return role === 'ORG_ADMIN' ? '/org-admin/courses' : '/tutor/courses';
}

function safeReturnTo(value: string | null, base: string) {
  if (base.startsWith('/super-admin/organizations/') && value
    && (value === '/super-admin/courses' || value.startsWith('/super-admin/courses?'))) return value;
  if (value && !value.startsWith('//') && (value === base || value.startsWith(`${base}?`))) return value;
  return base;
}

function roleDashboard(role: Role) {
  return role === 'ORG_ADMIN' ? '/org-admin' : isPlatformRole(role) ? '/super-admin/organizations' : '/tutor';
}

function emptyForm(instructors: Instructor[], role: Role, userId?: string): CourseForm {
  return {
    code: '',
    title: '',
    description: '',
    thumbnailUrl: '',
    category: '',
    eligibleLearnerCategories: ['PROFESSIONAL'],
    plannedHours: '',
    registrationMonthlyFee: '',
    startDate: '',
    endDate: '',
    minimumAttendancePercent: '75',
    requiresAssessmentPass: true,
    requirePaymentBeforeAccess: false,
    instructorIds: role === 'TUTOR' && userId ? [userId] : instructors.slice(0, 1).map(({ id }) => id),
  };
}

export function CoursesPage() {
  const { user } = useAuth();
  const role: Role = isPlatformRole(user?.role) ? 'SUPER_ADMIN' : user?.role === 'ORG_ADMIN' ? 'ORG_ADMIN' : 'TUTOR';
  const { organizationId } = useParams();
  const isPlatformScope = isPlatformRole(role) && !organizationId;
  const base = isPlatformScope
    ? '/super-admin/courses'
    : isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}/courses`
    : routeForRole(role);
  const apiBase = isPlatformRole(role) ? base : '/courses';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showOrganizationPicker, setShowOrganizationPicker] = useState(false);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState('');
  const [courseDialog, setCourseDialog] = useState<'create' | 'catalog' | null>(null);
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseCategory, setNewCourseCategory] = useState<LearnerCategory | ''>('');
  const [newCourseDescription, setNewCourseDescription] = useState('');
  const [newCourseDuration, setNewCourseDuration] = useState('');
  const [courseFormError, setCourseFormError] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? '';
  const category = searchParams.get('category') ?? '';
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const query = useQuery({
    queryKey: ['courses', role, organizationId ?? 'all', search, status, category],
    queryFn: () => api<{ courses: Course[] }>(`${apiBase}?${new URLSearchParams({
      ...(search ? { search } : {}),
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
    })}`),
  });
  const organizations = useQuery({
    queryKey: ['super-admin-organizations', 'course-creation'],
    queryFn: () => api<{ organizations: Array<{ id: string; name: string; code: string; status: string }> }>('/super-admin/organizations'),
    enabled: isPlatformScope && showOrganizationPicker,
  });
  const availableOrganizations = (organizations.data?.organizations ?? []).filter(({ status: organizationStatus }) =>
    organizationStatus === 'ACTIVE' || organizationStatus === 'APPROVED');
  const courses = query.data?.courses ?? [];
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(courses.length / pageSize));
  const visibleCourses = courses.slice((page - 1) * pageSize, page * pageSize);
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState('');
  const catalogQuery = useQuery({
    queryKey: ['shared-course-catalog'],
    queryFn: () => api<{ courses: CatalogCourse[] }>('/courses/catalog'),
    enabled: role === 'ORG_ADMIN' && courseDialog === 'catalog',
  });
  const simpleCourseMutation = useMutation({
    mutationFn: (body: { title: string; category: LearnerCategory; description?: string; durationHours?: number }) =>
      api<{ course: Course }>('/courses/mine', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: async () => {
      setCourseDialog(null);
      setActionError('');
      setNewCourseTitle('');
      setNewCourseCategory('');
      setNewCourseDescription('');
      setNewCourseDuration('');
      setCourseFormError('');
      await queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (cause) => setCourseFormError(cause instanceof ApiError ? cause.message : 'Course could not be created.'),
  });
  const catalogCourseMutation = useMutation({
    mutationFn: (catalogCourseId: string) => api<{ course: Course }>('/courses/catalog', {
      method: 'POST',
      body: JSON.stringify({ catalogCourseId }),
    }),
    onSuccess: async () => {
      setCourseDialog(null);
      setActionError('');
      setCatalogSearch('');
      await queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (cause) => setActionError(cause instanceof ApiError ? cause.message : 'Catalog course could not be added.'),
  });
  const submitSimpleCourse = () => {
    const title = newCourseTitle.trim();
    if (title.length < 2) {
      setCourseFormError('Enter a course name with at least 2 characters.');
      return;
    }
    if (!newCourseCategory) {
      setCourseFormError('Choose a course category.');
      return;
    }
    const durationHours = newCourseDuration ? Number(newCourseDuration) : undefined;
    if (durationHours !== undefined && (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 10000)) {
      setCourseFormError('Duration must be between 1 and 10000 hours.');
      return;
    }
    simpleCourseMutation.mutate({
      title,
      category: newCourseCategory,
      ...(newCourseDescription.trim() ? { description: newCourseDescription.trim() } : {}),
      ...(durationHours !== undefined ? { durationHours } : {}),
    });
  };
  const catalogCoursesByCategory = learnerCategoryOptions.map(([category]) => ({
    category,
    courses: (catalogQuery.data?.courses ?? []).filter((course) =>
      course.learnerCategory === category
      && course.title.toLocaleLowerCase().includes(catalogSearch.trim().toLocaleLowerCase())),
  }));
  const archiveMutation = useMutation({
    mutationFn: ({ courseId, targetOrganizationId }: { courseId: string; targetOrganizationId?: string }) => {
      const scopedBase = isPlatformScope
        ? `/super-admin/organizations/${encodeURIComponent(targetOrganizationId ?? '')}/courses`
        : apiBase;
      return api(`${scopedBase}/${courseId}/archive`, { method: 'POST' });
    },
    onSuccess: async () => {
      setActionError('');
      await queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (cause) => setActionError(cause instanceof ApiError ? cause.message : 'Course could not be archived.'),
  });
  const updateQuery = (key: string, value: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: true });
  };

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content">
        <PageHeader title={role === 'ORG_ADMIN' ? 'My Courses' : 'Courses'} backTo={roleDashboard(role)} breadcrumbs={['Dashboard', role === 'ORG_ADMIN' ? 'My Courses' : 'Courses']} />
        <p className="muted">Build course outlines, assign faculty, and track topic delivery.</p>
        <div className="directory-filters">
          <label className="field search-field"><span>Search courses</span><input className="input" value={search} onChange={(event) => updateQuery('search', event.target.value)} /></label>
          <label className="field"><span>Student audience</span><select className="input" value={category} onChange={(event) => updateQuery('category', event.target.value)}><option value="">All categories</option>{learnerCategoryOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="field"><span>Status</span><select className="input" value={status} onChange={(event) => updateQuery('status', event.target.value)}><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></select></label>
          {role === 'ORG_ADMIN' && <>
            <Button type="button" onClick={() => { setCourseDialog('create'); setCourseFormError(''); }}>+ Add Course</Button>
            <Link className="button button-secondary" to={`${base}/new?returnTo=${encodeURIComponent(`${base}${window.location.search}`)}`}>Add New Course</Link>
          </>}
          {isPlatformRole(role) && (isPlatformScope
            ? <Button type="button" onClick={() => setShowOrganizationPicker(true)}>Add New Course</Button>
            : <Link className="button button-primary" to={`${base}/new?returnTo=${encodeURIComponent(`${base}${window.location.search}`)}`}>Add New Course</Link>)}
        </div>
        {query.isLoading && <p className="loading">Loading courses…</p>}
        {query.error && <p className="notice notice-error" role="alert">{query.error instanceof ApiError ? query.error.message : 'Courses could not be loaded.'}</p>}
        {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}
        {query.data && courses.length === 0 && <div className="card empty-state">
          <h2>{!search && !status && !category && isPlatformRole(role) && organizationId ? 'No courses added yet.' : 'No courses found'}</h2>
          <p>{search || status || category ? 'Adjust your search or filters.' : 'Create a course to get started.'}</p>
        </div>}
        {courses.length > 0 && <div className="table-scroll card course-management-table-scroll">
          <table className={`data-table course-management-table${isPlatformScope ? ' course-management-table--platform' : ''}`}>
            <thead><tr>{isPlatformScope && <th>Organization</th>}<th>Course ID</th><th>Course name</th><th>Description</th><th>Assigned Tutors</th><th>Category / Audience</th><th>Duration</th><th>Status</th><th>Added by</th><th>Created</th><th>Actions</th></tr></thead>
            <tbody>{visibleCourses.map((course) => <tr key={course.id}>
              {isPlatformScope && <td>{course.organization.name}<small>{course.organization.code}</small></td>}
              <td><code title={course.id}>{course.id.slice(0, 12)}</code><small className="course-code">{course.code}</small></td>
              <td><strong>{course.title}</strong></td>
              <td className="course-management-description">{course.description || 'No description provided.'}</td>
              <td>{course.instructors.map(({ instructor }) => instructor.name).join(', ') || 'No Tutors assigned'}</td>
              <td><strong>{course.category}</strong><small>{course.eligibleLearnerCategories.map(learnerCategoryName).join(', ')}</small></td>
              <td>{course.plannedHours} planned hours<small>{new Date(course.startDate).toLocaleDateString()} – {new Date(course.endDate).toLocaleDateString()}</small></td>
              <td><span className={`status-pill status-${course.status.toLowerCase()}`}>{course.status}</span></td>
              <td>{course.createdById ? 'Organization Admin' : 'Super Admin'}</td>
              <td>{new Date(course.createdAt).toLocaleDateString()}</td>
              <td className="table-actions">
                {(role !== 'TUTOR' || course.instructors.some(({ instructor }) => instructor.id === user?.id)) && <Link className="button button-secondary" to={`${isPlatformScope
                  ? `/super-admin/organizations/${encodeURIComponent(course.organization.id ?? '')}/courses`
                  : base}/${course.id}?returnTo=${encodeURIComponent(`${base}${window.location.search}`)}`}>View course</Link>}
                {course.status !== 'ARCHIVED' && (role === 'ORG_ADMIN' || isPlatformRole(role)) && <>
                  <Link className="button button-ghost" to={`${isPlatformScope
                    ? `/super-admin/organizations/${encodeURIComponent(course.organization.id ?? '')}/courses`
                    : base}/${course.id}/edit?returnTo=${encodeURIComponent(`${base}${window.location.search}`)}`}>Edit</Link>
                  <Button type="button" variant="danger" disabled={archiveMutation.isPending} onClick={() => {
                    if (window.confirm(`Archive ${course.title}? Existing course records and enrollments will be preserved.`)) {
                      archiveMutation.mutate({ courseId: course.id, targetOrganizationId: course.organization.id });
                    }
                  }}>Archive</Button>
                </>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
        {courses.length > pageSize && <nav className="pagination" aria-label="Course pages">
          <Button variant="secondary" disabled={page <= 1} onClick={() => updateQuery('page', String(page - 1))}>Previous</Button>
          <span>Page {page} of {pageCount}</span>
          <Button variant="secondary" disabled={page >= pageCount} onClick={() => updateQuery('page', String(page + 1))}>Next</Button>
        </nav>}
        {showOrganizationPicker && <div className="dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowOrganizationPicker(false);
        }}>
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="course-organization-title">
            <h2 id="course-organization-title">Choose an organization</h2>
            <p className="muted">Courses are created within an organization so Tutor assignments and student access remain tenant-scoped.</p>
            {organizations.isLoading && <p className="loading" role="status">Loading organizations…</p>}
            {organizations.error && <p className="notice notice-error" role="alert">{organizations.error instanceof ApiError ? organizations.error.message : 'Organizations could not be loaded.'}</p>}
            {organizations.data && availableOrganizations.length === 0 && <p className="muted">No active organizations are available for course creation.</p>}
            {availableOrganizations.length > 0 && <label className="field">
              <span>Organization</span>
              <select className="input" value={selectedOrganizationId} onChange={(event) => setSelectedOrganizationId(event.target.value)}>
                <option value="">Select an organization</option>
                {availableOrganizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name} ({organization.code})</option>)}
              </select>
            </label>}
            <div className="row-actions">
              <Button type="button" disabled={!selectedOrganizationId} onClick={() => navigate(
                `/super-admin/organizations/${encodeURIComponent(selectedOrganizationId)}/courses/new?returnTo=${encodeURIComponent(`${base}${window.location.search}`)}`,
              )}>Continue</Button>
              <Button type="button" variant="secondary" onClick={() => setShowOrganizationPicker(false)}>Cancel</Button>
            </div>
          </section>
        </div>}
        {courseDialog === 'create' && <div className="dialog-backdrop">
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="create-course-title">
            <h2 id="create-course-title">Add Course</h2>
            <p className="muted">This course will be added to your organization and made available for student and Tutor selection.</p>
            <div className="form-grid">
              <label className="field">
                <span>Course Name</span>
                <input className="input" value={newCourseTitle} maxLength={160} onChange={(event) => setNewCourseTitle(event.target.value)} />
              </label>
              <label className="field">
                <span>Category</span>
                <select className="input" value={newCourseCategory} onChange={(event) => setNewCourseCategory(event.target.value as LearnerCategory | '')}>
                  <option value="">Select category</option>
                  {learnerCategoryOptions.map(([value]) => <option key={value} value={value}>{courseAudienceLabels[value]}</option>)}
                </select>
              </label>
              <label className="field form-grid-span">
                <span>Description (optional)</span>
                <textarea className="input textarea" maxLength={5000} value={newCourseDescription} onChange={(event) => setNewCourseDescription(event.target.value)} />
              </label>
              <label className="field">
                <span>Duration (hours, optional)</span>
                <input className="input" type="number" min={1} max={10000} value={newCourseDuration} onChange={(event) => setNewCourseDuration(event.target.value)} />
              </label>
            </div>
            {courseFormError && <p className="notice notice-error" role="alert">{courseFormError}</p>}
            <div className="row-actions">
              <Button type="button" disabled={simpleCourseMutation.isPending} onClick={submitSimpleCourse}>
                {simpleCourseMutation.isPending ? 'Saving…' : 'Add Course'}
              </Button>
              <Button type="button" variant="secondary" disabled={simpleCourseMutation.isPending} onClick={() => setCourseDialog('catalog')}>Add from catalog</Button>
              <Button type="button" variant="secondary" disabled={simpleCourseMutation.isPending} onClick={() => setCourseDialog(null)}>Cancel</Button>
            </div>
          </section>
        </div>}
        {courseDialog === 'catalog' && <div className="dialog-backdrop">
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="shared-course-catalog-title">
            <h2 id="shared-course-catalog-title">Add from catalog</h2>
            <p className="muted">Choose a shared course to add a tenant-owned copy to your organization.</p>
            <label className="field">
              <span>Search courses</span>
              <input className="input" value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} />
            </label>
            {catalogQuery.isLoading && <p className="loading" role="status">Loading course catalog…</p>}
            {catalogQuery.error && <p className="notice notice-error" role="alert">{catalogQuery.error instanceof ApiError ? catalogQuery.error.message : 'Course catalog could not be loaded.'}</p>}
            {catalogCoursesByCategory.map(({ category: group, courses: options }) => (
              <fieldset key={group}>
                <legend>{courseAudienceLabels[group]}</legend>
                {options.length === 0 ? <p className="muted">No matching courses.</p> : options.map((course) => (
                  <div className="row-actions" key={course.id}>
                    <span>{course.title}</span>
                    <Button type="button" disabled={catalogCourseMutation.isPending} onClick={() => catalogCourseMutation.mutate(course.id)}>
                      {catalogCourseMutation.isPending ? 'Adding…' : 'Add'}
                    </Button>
                  </div>
                ))}
              </fieldset>
            ))}
            {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}
            <div className="row-actions">
              <Button type="button" variant="secondary" onClick={() => setCourseDialog('create')}>Back</Button>
              <Button type="button" variant="secondary" onClick={() => setCourseDialog(null)}>Cancel</Button>
            </div>
          </section>
        </div>}
      </section>
    </div>
  );
}

export function CourseFormPage() {
  const { user } = useAuth();
  const role: Role = isPlatformRole(user?.role) ? 'SUPER_ADMIN' : user?.role === 'ORG_ADMIN' ? 'ORG_ADMIN' : 'TUTOR';
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const organizationId = params.organizationId;
  const apiBase = isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}/courses`
    : '/courses';
  const base = isPlatformRole(role)
    ? `/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}/courses`
    : routeForRole(role);
  const courseId = params.courseId;
  const returnTo = safeReturnTo(searchParams.get('returnTo'), base);
  const instructorQuery = useQuery({ queryKey: ['course-faculty', role, organizationId], queryFn: () => api<{ instructors: Instructor[] }>(`${apiBase}/faculty`) });
  const courseQuery = useQuery({
    queryKey: ['course', courseId, role, organizationId],
    queryFn: () => api<{ course: Course }>(`${apiBase}/${courseId}`),
    enabled: Boolean(courseId),
  });
  const instructors = instructorQuery.data?.instructors ?? noInstructors;
  const [form, setForm] = useState<CourseForm>(() => emptyForm([], role, user?.id));
  const [baseline, setBaseline] = useState('');
  const [error, setError] = useState('');
  const [instructorSearch, setInstructorSearch] = useState('');
  const queryClient = useQueryClient();
  useEffect(() => {
    if (courseQuery.data) {
      const course = courseQuery.data.course;
      const values: CourseForm = {
        code: course.code,
        title: course.title,
        description: course.description ?? '',
        thumbnailUrl: course.thumbnailUrl ?? '',
        category: course.category,
        eligibleLearnerCategories: course.eligibleLearnerCategories?.length
          ? course.eligibleLearnerCategories
          : [course.learnerCategory],
        plannedHours: String(course.plannedHours),
        registrationMonthlyFee: course.registrationMonthlyFee === null ? '' : String(course.registrationMonthlyFee),
        startDate: course.startDate.slice(0, 10),
        endDate: course.endDate.slice(0, 10),
        minimumAttendancePercent: String(course.minimumAttendancePercent),
        requiresAssessmentPass: course.requiresAssessmentPass,
        requirePaymentBeforeAccess: course.requirePaymentBeforeAccess ?? false,
        instructorIds: course.instructors.map(({ instructor }) => instructor.id),
      };
      setForm(values);
      setBaseline(JSON.stringify(values));
    }
  }, [courseQuery.data]);
  useEffect(() => {
    if (!courseId && instructorQuery.data && baseline === '') {
      const values = emptyForm(instructors, role, user?.id);
      setForm(values);
      setBaseline(JSON.stringify(values));
    }
  }, [baseline, courseId, instructorQuery.data, instructors, role, user?.id]);

  const dirty = Boolean(baseline && JSON.stringify(form) !== baseline);
  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        plannedHours: Number(form.plannedHours),
        minimumAttendancePercent: Number(form.minimumAttendancePercent),
        description: form.description || null,
        thumbnailUrl: form.thumbnailUrl || null,
        ...((role === 'ORG_ADMIN' || isPlatformRole(role)) ? {
          learnerCategory: form.eligibleLearnerCategories[0] ?? 'PROFESSIONAL',
          eligibleLearnerCategories: form.eligibleLearnerCategories,
        } : {}),
        ...(role === 'ORG_ADMIN' || isPlatformRole(role)
          ? { registrationMonthlyFee: form.registrationMonthlyFee.trim() ? Number(form.registrationMonthlyFee) : null }
          : {}),
      };
      return api<{ course: Course }>(courseId ? `${apiBase}/${courseId}` : apiBase, {
        method: courseId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['courses'] });
      navigate(returnTo, { replace: true });
    },
    onError: (cause) => setError(cause instanceof ApiError ? cause.message : 'Course could not be saved.'),
  });
  const update = <K extends keyof CourseForm>(key: K, value: CourseForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const selectedCourse = courseQuery.data?.course;
  const pageTitle = courseId ? 'Edit course' : 'Add New Course';
  const backTo = returnTo || base;
  const invalidDateOrder = Boolean(form.startDate && form.endDate && form.endDate < form.startDate);
  const selectedInstructors = instructors.filter(({ id }) => form.instructorIds.includes(id));
  const filteredInstructors = instructors.filter(({ name }) => name.toLowerCase().includes(instructorSearch.trim().toLowerCase()));

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content">
        <PageHeader title={pageTitle} backTo={backTo} breadcrumbs={['Courses', selectedCourse?.title ?? pageTitle]} hasUnsavedChanges={dirty} />
        {courseQuery.isLoading && <p className="loading">Loading course…</p>}
        {(courseQuery.error || instructorQuery.error) && <p className="notice notice-error" role="alert">
          {[courseQuery.error, instructorQuery.error].filter(Boolean).map((cause) => cause instanceof ApiError ? cause.message : 'Course form data could not be loaded.').join(' ')}
        </p>}
        {(instructorQuery.data || !courseId) && <form className="card course-editor course-form" onSubmit={(event) => { event.preventDefault(); setError(''); mutation.mutate(); }}>
          <div className="form-grid">
            <Field label="Course code" value={form.code} onChange={(event) => update('code', event.target.value.toUpperCase())} required maxLength={24} />
            <Field label="Course title" value={form.title} onChange={(event) => update('title', event.target.value)} required maxLength={160} />
            <Field label="Category" value={form.category} onChange={(event) => update('category', event.target.value)} required maxLength={100} />
            <Field label="Planned hours" type="number" min={1} value={form.plannedHours} onChange={(event) => update('plannedHours', event.target.value)} required />
            <Field label="Start date" type="date" value={form.startDate} onChange={(event) => update('startDate', event.target.value)} required />
            <Field label="End date" type="date" value={form.endDate} onChange={(event) => update('endDate', event.target.value)} required />
            <Field label="Minimum attendance (%)" type="number" min={0} max={100} value={form.minimumAttendancePercent} onChange={(event) => update('minimumAttendancePercent', event.target.value)} required />
            {(role === 'ORG_ADMIN' || isPlatformRole(role)) && <Field label="First-month registration fee (organization currency)" type="number" min={0.01} step="0.01" value={form.registrationMonthlyFee} onChange={(event) => update('registrationMonthlyFee', event.target.value)} />}
          </div>
          {(role === 'ORG_ADMIN' || isPlatformRole(role)) && <fieldset className="course-instructor-list">
            <legend>Available to learner categories</legend>
            <p className="muted">Students see this course only when their registration category is selected.</p>
            {learnerCategoryOptions.map(([value, label]) => (
              <label key={value} className="course-instructor-option">
                <input
                  type="checkbox"
                  checked={form.eligibleLearnerCategories.includes(value)}
                  onChange={(event) => update('eligibleLearnerCategories', event.target.checked
                    ? [...form.eligibleLearnerCategories, value]
                    : form.eligibleLearnerCategories.filter((category) => category !== value))}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>}
          {(role === 'ORG_ADMIN' || isPlatformRole(role)) && <p className="muted">This fee is collected for the registration period only. Future renewals continue through Pay My Fee using the selected Tutor’s plan.</p>}
          <label className="field"><span>Description</span><textarea className="input textarea" value={form.description} onChange={(event) => update('description', event.target.value)} maxLength={5000} /></label>
          <Field label="Course thumbnail URL (HTTPS)" type="url" value={form.thumbnailUrl} onChange={(event) => update('thumbnailUrl', event.target.value)} maxLength={2000} />
          <label className="course-instructor-option"><input type="checkbox" checked={form.requiresAssessmentPass} onChange={(event) => update('requiresAssessmentPass', event.target.checked)} /><span>Require passing the course assessment for completion</span></label>
          <label className="course-instructor-option"><input type="checkbox" checked={form.requirePaymentBeforeAccess} onChange={(event) => update('requirePaymentBeforeAccess', event.target.checked)} /><span>Require payment before course content displays (payment-gated)</span></label>
          <fieldset className="course-instructor-list"><legend>Assign Tutors</legend>
            {instructorQuery.isLoading && <p className="loading" role="status">Loading approved Tutors…</p>}
            {!instructorQuery.isLoading && instructors.length === 0 && <p className="muted">No approved Tutors are available.</p>}
            {instructors.length > 0 && <>
              <div className="selected-instructor-tags" aria-label="Selected Tutors">
                {selectedInstructors.map((instructor) => <span className="selected-instructor-tag" key={instructor.id}>
                  {instructor.name}
                  {role !== 'TUTOR' && <Button type="button" variant="ghost" aria-label={`Remove ${instructor.name}`} onClick={() => update('instructorIds', form.instructorIds.filter((id) => id !== instructor.id))}>×</Button>}
                </span>)}
                {selectedInstructors.length === 0 && <span className="muted">No Tutors selected.</span>}
              </div>
              <details className="tutor-multiselect">
                <summary>Select Tutors ({selectedInstructors.length} selected)</summary>
                <label className="field"><span>Search Tutors</span><input className="input" type="search" value={instructorSearch} onChange={(event) => setInstructorSearch(event.target.value)} placeholder="Search by Tutor name" /></label>
                <div className="course-instructor-options" role="group" aria-label="Available Tutors">
                  {filteredInstructors.length
                    ? filteredInstructors.map((instructor) => <label key={instructor.id} className="course-instructor-option">
                      <input type="checkbox" checked={form.instructorIds.includes(instructor.id)} disabled={role === 'TUTOR'}
                        onChange={(event) => update('instructorIds', event.target.checked
                          ? [...form.instructorIds, instructor.id]
                          : form.instructorIds.filter((id) => id !== instructor.id))} />
                      <span>{instructor.name}</span>
                    </label>)
                    : <p className="muted">No Tutors match that search.</p>}
                </div>
              </details>
            </>}
          </fieldset>
          {invalidDateOrder && <p className="notice notice-error" role="alert">End date must be on or after the start date.</p>}
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <div className="row-actions">
            <Button type="submit" disabled={mutation.isPending || !form.instructorIds.length || invalidDateOrder || ((role === 'ORG_ADMIN' || isPlatformRole(role)) && !form.eligibleLearnerCategories.length)}>{mutation.isPending ? 'Saving…' : courseId ? 'Save changes' : 'Create course'}</Button>
            <Button type="button" variant="secondary" onClick={() => {
              if (!dirty || window.confirm('Discard changes? You have unsaved changes.')) navigate(backTo);
            }} disabled={mutation.isPending}>Cancel</Button>
          </div>
        </form>}
      </section>
    </div>
  );
}
