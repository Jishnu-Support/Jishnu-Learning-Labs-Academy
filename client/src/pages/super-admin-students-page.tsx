import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { SuperAdminPeopleTabs } from '../components/super-admin-people-tabs';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type OrganizationOption = { id: string; name: string; code: string | null };
type CourseOption = { id: string; title: string; code: string; organizationName?: string };
type PeopleOptions = { organizations: OrganizationOption[]; selfOrganizationId: string; courses: CourseOption[] };
type Student = {
  organizationId: string;
  studentId: string;
  learnerCategory: 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL' | null;
  currentCourse: string | null;
  name: string;
  email: string;
  status: string;
  isActive: boolean;
  organizationName: string;
  course: { id: string; title: string; code: string } | null;
  tutor: { name: string } | null;
};
type PageResult = { students: Student[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } };

const categoryLabels: Record<NonNullable<Student['learnerCategory']>, string> = {
  SCHOOL: 'School Students',
  COLLEGE: 'College Students',
  PROFESSIONAL: 'Professionals',
};

export function SuperAdminStudentsPage() {
  const [search, setSearch] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [category, setCategory] = useState('');
  const [courseId, setCourseId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const options = useQuery({
    queryKey: ['super-admin-people-options', category],
    queryFn: () => api<PeopleOptions>(`/super-admin/people/options${category ? `?category=${category}` : ''}`),
  });
  const query = useQuery({
    queryKey: ['super-admin-students', search, organizationId, category, courseId, status, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (organizationId) params.set('organizationId', organizationId);
      if (category) params.set('category', category);
      if (courseId) params.set('courseId', courseId);
      if (status) params.set('status', status);
      return api<PageResult>(`/super-admin/students?${params.toString()}`);
    },
  });
  const { user } = useAuth();
  const result = query.data;
  const pageInfo = result?.pagination;

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'SUPER_ADMIN'} />
      <section className="portal-content">
      <p className="eyebrow">SUPER ADMIN PORTAL</p>
      <PageHeader title="Students" backTo="/super-admin/dashboard" breadcrumbs={['Dashboard', 'Organizations', 'Students']} />
      <SuperAdminPeopleTabs />
      <div className="organization-list-toolbar">
        <p className="muted">Manage approved student accounts and their course and Tutor assignments.</p>
        <Link className="button button-primary" to="/super-admin/organizations/students/create">+ Add Student</Link>
      </div>
      <div className="directory-filters people-student-filters">
        <label className="field search-field">
          <span>Search by Student ID or name</span>
          <input className="input" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Student ID or name" />
        </label>
        <label className="field">
          <span>Organization</span>
          <select className="input" value={organizationId} onChange={(event) => { setOrganizationId(event.target.value); setPage(1); }}>
            <option value="">All organizations and Independent</option>
            {(options.data?.organizations ?? []).map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
            {options.data?.organizations && <option value={options.data.selfOrganizationId}>Independent</option>}
          </select>
        </label>
        <label className="field">
          <span>Category</span>
          <select className="input" value={category} onChange={(event) => { setCategory(event.target.value); setCourseId(''); setPage(1); }}>
            <option value="">All categories</option>
            <option value="SCHOOL">School Students</option>
            <option value="COLLEGE">College Students</option>
            <option value="PROFESSIONAL">Professionals</option>
          </select>
        </label>
        <label className="field">
          <span>Course</span>
          <select className="input" value={courseId} onChange={(event) => { setCourseId(event.target.value); setPage(1); }}>
            <option value="">All courses</option>
            {(options.data?.courses ?? []).map((course) => (
                <option key={`${course.organizationName ?? ''}-${course.id}`} value={course.id}>
                  {course.title}{course.organizationName ? ` · ${course.organizationName}` : ''}
                </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select className="input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="APPROVED">Approved</option>
            <option value="PENDING">Pending</option>
            <option value="REJECTED">Rejected</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </label>
      </div>
      {query.error && <p className="notice notice-error" role="alert">{query.error instanceof ApiError ? query.error.message : 'Could not load Students.'}</p>}
      {query.isLoading && <p className="loading">Loading Students…</p>}
      {result?.students.length === 0 && <div className="card empty-state"><h2>No Students found</h2><p>Change your search or filters, or add a Student.</p></div>}
      {result && result.students.length > 0 && (
        <>
          <div className="table-scroll card">
            <table className="data-table">
              <thead><tr><th>Student ID</th><th>Name</th><th>Organization</th><th>Category</th><th>Course</th><th>Tutor</th><th>Email</th><th>Status</th></tr></thead>
              <tbody>{result.students.map((student) => (
                <tr key={`${student.organizationId}-${student.studentId}`}>
                  <td>{student.studentId}</td>
                  <td>{student.name}</td>
                  <td>{student.organizationName}</td>
                  <td>{student.learnerCategory ? categoryLabels[student.learnerCategory] : '—'}</td>
                  <td>{student.course?.title ?? student.currentCourse ?? '—'}</td>
                  <td>{student.tutor?.name ?? '—'}</td>
                  <td>{student.email}</td>
                  <td><span className={`status-pill status-${student.status.toLowerCase()}`}>{student.status}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="pagination">
            <span>{pageInfo?.total ?? 0} Students · Page {pageInfo?.page ?? 1} of {Math.max(pageInfo?.totalPages ?? 0, 1)}</span>
            <div className="row-actions">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
              <Button variant="secondary" disabled={page >= (pageInfo?.totalPages ?? 1)} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
      </section>
    </div>
  );
}
