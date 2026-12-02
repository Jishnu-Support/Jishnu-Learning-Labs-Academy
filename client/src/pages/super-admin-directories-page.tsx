import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, apiBlob, ApiError, downloadBlob } from '../lib/api';
import type { AccountStatus } from '../types';

type Pagination = { page: number; pageSize: number; total: number; totalPages: number };
type Student = {
  studentId: string;
  status: AccountStatus;
  createdAt: string;
  user: { id: string; name: string; email?: string; phone?: string | null; batches: Array<{ id: string; name: string }> };
};
type StudentDetails = Student & {
  fatherName: string | null;
  motherName: string | null;
  learnerCategory: 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL' | null;
  gender: 'MALE' | 'FEMALE' | null;
  registerNumber: string | null;
  collegeName: string | null;
  pursuingYear: string | null;
  passedOutYear: number | null;
  professionalRole: 'EMPLOYEE' | 'ENTREPRENEUR' | 'HOMEMAKER' | null;
  organizationName: string | null;
  aadhaarNumber: string | null;
  apaarId: string | null;
  registrationDocuments: Array<{ id: string; type: string; originalName: string; fileSize: number; createdAt: string }>;
  user: Student['user'] & { createdAt: string };
};
type Tutor = {
  tutorId: string;
  joiningDate: string;
  expertise: string[];
  ratingSummary: { averageRating: number | null; reviewCount: number };
  hasResume: boolean;
  resumeOriginalName: string | null;
  user: { id: string; name: string; email: string; phone: string | null; status: AccountStatus; createdAt: string };
};
type TutorDetails = Tutor & {
  bio: string | null;
  hasPhoto: boolean;
  ratingBreakdown: Array<{ rating: number; count: number }>;
  assignedCourses: Array<{
    id: string;
    code: string;
    title: string;
    category: string;
    eligibleLearnerCategories: Array<'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL'>;
    plannedHours: number;
    startDate: string;
    endDate: string;
    status: string;
  }>;
  reviews: Array<{ id: string; rating: number; review: string | null; createdAt: string }>;
};
type DirectoryResponse<T> = { students?: T[]; tutors?: T[]; pagination: Pagination };

const directoryHeader = (reason: string) => ({ 'X-Access-Reason': reason.trim() });
const learnerCategoryLabels = {
  SCHOOL: 'School Student',
  COLLEGE: 'College Student',
  PROFESSIONAL: 'Professional',
} as const;

export function SuperAdminDirectoriesPage() {
  const { organizationId = '' } = useParams();
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  const [accessReason, setAccessReason] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const canLoad = accessReason.length >= 8 && Boolean(organizationId);
  const params = new URLSearchParams({ page: '1', pageSize: '100' });
  if (activeSearch) params.set('search', activeSearch);
  const headers = directoryHeader(accessReason);
  const students = useQuery({
    queryKey: ['super-admin-directory', organizationId, 'students', activeSearch, accessReason],
    queryFn: () => api<DirectoryResponse<Student>>(
      `/super-admin/organizations/${encodeURIComponent(organizationId)}/directories/students?${params}`,
      { headers },
    ),
    enabled: canLoad,
  });
  const tutors = useQuery({
    queryKey: ['super-admin-directory', organizationId, 'tutors', activeSearch, accessReason],
    queryFn: () => api<DirectoryResponse<Tutor>>(
      `/super-admin/organizations/${encodeURIComponent(organizationId)}/directories/tutors?${params}`,
      { headers },
    ),
    enabled: canLoad,
  });
  const tutorDetail = useQuery({
    queryKey: ['super-admin-directory', organizationId, 'tutor-detail', selectedTutorId, accessReason],
    queryFn: () => api<{ tutor: TutorDetails }>(
      `/super-admin/organizations/${encodeURIComponent(organizationId)}/directories/tutors/${encodeURIComponent(selectedTutorId!)}`,
      { headers },
    ),
    enabled: canLoad && Boolean(selectedTutorId),
  });
  const studentDetail = useQuery({
    queryKey: ['super-admin-directory', organizationId, 'student-detail', selectedStudentId, accessReason],
    queryFn: () => api<{ student: StudentDetails }>(
      `/super-admin/organizations/${encodeURIComponent(organizationId)}/directories/students/${encodeURIComponent(selectedStudentId!)}`,
      { headers },
    ),
    enabled: canLoad && Boolean(selectedStudentId),
  });
  const documentMutation = useMutation({
    mutationFn: async (document: StudentDetails['registrationDocuments'][number]) => {
      const path = `/super-admin/organizations/${encodeURIComponent(organizationId)}/directories/students/${encodeURIComponent(selectedStudentId!)}/registration-documents/${encodeURIComponent(document.id)}`;
      await downloadBlob(await apiBlob(path, { headers }), document.originalName);
    },
  });

  return (
    <div className="portal-layout">
      <PortalSidebar role="SUPER_ADMIN" />
      <section className="portal-content">
        <PageHeader title="Organization Directories" backTo="/super-admin/organizations" breadcrumbs={['Super Admin', 'Organizations', 'Directories']} />
        <p className="muted">Organization ID: {organizationId}. Directory, student detail, and document access is recorded in the audit log; identity numbers remain masked.</p>
        <div className="card form-grid">
          <label className="field"><span>Access reason (8–500 characters)</span><textarea className="input textarea" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder="Explain why this directory access is required" /></label>
          <label className="field"><span>Search by name or ID</span><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <div className="row-actions"><Button disabled={reason.trim().length < 8} onClick={() => { setAccessReason(reason.trim()); setActiveSearch(search.trim()); }}>Access directories</Button></div>
        </div>
        {!canLoad && <p className="muted">Enter a reason of at least 8 characters, then select Access directories.</p>}
        {(students.error || tutors.error) && <p className="notice notice-error" role="alert">
          {[students.error, tutors.error].filter(Boolean).map((error) => error instanceof ApiError ? error.message : 'A directory could not be loaded.').join(' ')}
        </p>}
        {canLoad && (students.isLoading || tutors.isLoading) && <p className="loading" role="status">Loading organization directories…</p>}
        {students.data && <section className="card">
          <h2>Students <span className="muted">({students.data.pagination.total})</span></h2>
          {!students.data.students?.length ? <p className="empty-state">No students found.</p> : <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Student</th><th>Student ID</th><th>Email</th><th>Phone</th><th>Batches</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>{students.data.students.map((student) => <tr key={student.user.id}>
              <td><Button variant="ghost" className="tutor-name-button" onClick={() => setSelectedStudentId(student.studentId)}>{student.user.name}</Button></td><td>{student.studentId}</td><td>{student.user.email ?? '—'}</td><td>{student.user.phone ?? '—'}</td>
              <td>{student.user.batches.map((batch) => batch.name).join(', ') || '—'}</td>
              <td><span className={`status-pill status-${student.status.toLowerCase()}`}>{student.status}</span></td>
              <td>{new Date(student.createdAt).toLocaleDateString()}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>}
        {selectedStudentId && <div className="dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedStudentId(null);
        }}>
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="super-admin-student-detail-title">
            <div className="list-heading">
              <h2 id="super-admin-student-detail-title">{studentDetail.data?.student.user.name ?? 'Student details'}</h2>
              <Button type="button" variant="secondary" onClick={() => setSelectedStudentId(null)}>Close</Button>
            </div>
            {studentDetail.isLoading && <p className="loading" role="status">Loading student details…</p>}
            {studentDetail.error && <p className="notice notice-error" role="alert">{studentDetail.error instanceof ApiError ? studentDetail.error.message : 'Student details could not be loaded.'}</p>}
            {studentDetail.data && <>
              <dl className="detail-grid">
                <dt>Student ID</dt><dd>{studentDetail.data.student.studentId}</dd>
                <dt>Email</dt><dd>{studentDetail.data.student.user.email ?? '—'}</dd>
                <dt>Contact</dt><dd>{studentDetail.data.student.user.phone ?? '—'}</dd>
                <dt>Status</dt><dd>{studentDetail.data.student.status}</dd>
                <dt>Registration category</dt><dd>{studentDetail.data.student.learnerCategory ? learnerCategoryLabels[studentDetail.data.student.learnerCategory] : '—'}</dd>
                <dt>Gender</dt><dd>{studentDetail.data.student.gender === 'MALE' ? 'Male' : studentDetail.data.student.gender === 'FEMALE' ? 'Female' : '—'}</dd>
                <dt>Father</dt><dd>{studentDetail.data.student.fatherName ?? '—'}</dd>
                <dt>Mother</dt><dd>{studentDetail.data.student.motherName ?? '—'}</dd>
                {studentDetail.data.student.learnerCategory === 'COLLEGE' && <>
                  <dt>College</dt><dd>{studentDetail.data.student.collegeName ?? '—'}</dd>
                  <dt>Register number</dt><dd>{studentDetail.data.student.registerNumber ?? '—'}</dd>
                  <dt>Pursuing year</dt><dd>{studentDetail.data.student.pursuingYear ?? '—'}</dd>
                </>}
                {studentDetail.data.student.learnerCategory === 'PROFESSIONAL' && <>
                  <dt>Passed out year</dt><dd>{studentDetail.data.student.passedOutYear ?? '—'}</dd>
                  <dt>Current role</dt><dd>{studentDetail.data.student.professionalRole?.replaceAll('_', ' ') ?? '—'}</dd>
                  {studentDetail.data.student.professionalRole === 'EMPLOYEE' && <>
                    <dt>Organization</dt><dd>{studentDetail.data.student.organizationName ?? '—'}</dd>
                  </>}
                </>}
                <dt>Aadhaar</dt><dd>{studentDetail.data.student.aadhaarNumber ?? 'Not provided'}</dd>
                <dt>APAAR ID</dt><dd>{studentDetail.data.student.apaarId ?? 'Not provided'}</dd>
                <dt>Registered</dt><dd>{new Date(studentDetail.data.student.createdAt).toLocaleDateString()}</dd>
              </dl>
              <section className="student-registration-documents">
                <h3>Registration Documents</h3>
                {studentDetail.data.student.registrationDocuments.length
                  ? <ul>{studentDetail.data.student.registrationDocuments.map((document) => (
                    <li key={document.id}>
                      <span>{document.type.replaceAll('_', ' ')} — {document.originalName}</span>
                      <Button variant="secondary" disabled={documentMutation.isPending} onClick={() => documentMutation.mutate(document)}>Download</Button>
                    </li>
                  ))}</ul>
                  : <p className="muted">No registration documents available.</p>}
                {documentMutation.error && <p className="notice notice-error" role="alert">{documentMutation.error instanceof ApiError ? documentMutation.error.message : 'Document could not be opened.'}</p>}
              </section>
            </>}
          </section>
        </div>}
        {tutors.data && <section className="card">
          <h2>Tutors <span className="muted">({tutors.data.pagination.total})</span></h2>
          {!tutors.data.tutors?.length ? <p className="empty-state">No tutors found.</p> : <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Tutor</th><th>Tutor ID</th><th>Email</th><th>Phone</th><th>Rating</th><th>Expertise</th><th>Resume</th><th>Status</th></tr></thead>
            <tbody>{tutors.data.tutors.map((tutor) => <tr key={tutor.user.id}>
              <td><Button variant="ghost" className="tutor-name-button" onClick={() => setSelectedTutorId(tutor.user.id)}>{tutor.user.name}</Button></td><td>{tutor.tutorId}</td><td>{tutor.user.email}</td><td>{tutor.user.phone ?? '—'}</td>
              <td>{tutor.ratingSummary.averageRating === null ? 'No ratings' : `${tutor.ratingSummary.averageRating.toFixed(1)} / 5 · ${tutor.ratingSummary.reviewCount}`}</td>
              <td>{tutor.expertise.join(', ') || '—'}</td><td>{tutor.hasResume ? tutor.resumeOriginalName : '—'}</td>
              <td><span className={`status-pill status-${tutor.user.status.toLowerCase()}`}>{tutor.user.status}</span></td>
            </tr>)}</tbody>
          </table></div>}
        </section>}
        {selectedTutorId && <div className="dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedTutorId(null);
        }}>
          <section className="dialog card detail-dialog" role="dialog" aria-modal="true" aria-labelledby="super-admin-tutor-detail-title">
            <div className="list-heading">
              <h2 id="super-admin-tutor-detail-title">{tutorDetail.data?.tutor.user.name ?? 'Tutor details'}</h2>
              <Button type="button" variant="secondary" onClick={() => setSelectedTutorId(null)}>Close</Button>
            </div>
            {tutorDetail.isLoading && <p className="loading" role="status">Loading Tutor details…</p>}
            {tutorDetail.error && <p className="notice notice-error" role="alert">{tutorDetail.error instanceof ApiError ? tutorDetail.error.message : 'Tutor details could not be loaded.'}</p>}
            {tutorDetail.data && <>
              <dl className="detail-grid">
                <dt>Tutor ID</dt><dd>{tutorDetail.data.tutor.tutorId}</dd>
                <dt>Email</dt><dd>{tutorDetail.data.tutor.user.email}</dd>
                <dt>Contact</dt><dd>{tutorDetail.data.tutor.user.phone ?? '—'}</dd>
                <dt>Joining date</dt><dd>{new Date(tutorDetail.data.tutor.joiningDate).toLocaleDateString()}</dd>
                <dt>Status</dt><dd>{tutorDetail.data.tutor.user.status}</dd>
              </dl>
              <section className="tutor-detail-section">
                <h3>Assigned Courses</h3>
                {tutorDetail.data.tutor.assignedCourses.length
                  ? <ul className="tutor-assigned-courses">{tutorDetail.data.tutor.assignedCourses.map((course) => <li key={course.id}>
                    <strong>{course.title}</strong><span>{course.code} · {course.category}</span>
                    <span>{course.eligibleLearnerCategories.map((category) => learnerCategoryLabels[category]).join(', ')}</span>
                    <span>{course.plannedHours} planned hours · {course.status}</span>
                  </li>)}</ul>
                  : <p className="muted">No courses assigned yet</p>}
              </section>
              <section className="tutor-detail-section">
                <h3>Tutor Ratings</h3>
                <p>{tutorDetail.data.tutor.ratingSummary.averageRating === null
                  ? 'No ratings yet'
                  : `${tutorDetail.data.tutor.ratingSummary.averageRating.toFixed(1)} / 5`}
                  {' '}· {tutorDetail.data.tutor.ratingSummary.reviewCount} reviews</p>
                <ul className="tutor-rating-breakdown">{tutorDetail.data.tutor.ratingBreakdown.map(({ rating, count }) => (
                  <li key={rating}><span>{rating} {rating === 1 ? 'star' : 'stars'}</span><strong>{count}</strong></li>
                ))}</ul>
                {tutorDetail.data.tutor.reviews.length === 0
                  ? <p className="muted">No student reviews yet.</p>
                  : <ul className="tutor-review-list">{tutorDetail.data.tutor.reviews.map((review) => <li className="tutor-review-item" key={review.id}>
                    <strong>{review.rating} / 5 stars</strong>
                    <p>{review.review || 'No written feedback.'}</p>
                    <small>{new Date(review.createdAt).toLocaleDateString()}</small>
                  </li>)}</ul>}
              </section>
            </>}
          </section>
        </div>}
      </section>
    </div>
  );
}
