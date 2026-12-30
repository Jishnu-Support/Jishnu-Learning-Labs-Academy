import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toast } from '../components/feedback';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { SuperAdminPeopleTabs } from '../components/super-admin-people-tabs';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type LearnerCategory = 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
type StudentType = 'ORGANIZATION' | 'SELF';
type OrganizationOption = { id: string; name: string; code: string | null };
type CourseOption = { id: string; title: string; code: string };
type TutorOption = { id: string; name: string; subjects: string[]; education: string };
type PeopleOptions = {
  organizations: OrganizationOption[];
  selfOrganizationId: string;
  courses: CourseOption[];
  tutors: TutorOption[];
};
type StudentCreated = { studentProfile: { studentId: string }; name: string; aadhaarNumber: string | null };

const categoryOptions: Array<{ value: LearnerCategory; label: string }> = [
  { value: 'SCHOOL', label: 'School Students' },
  { value: 'COLLEGE', label: 'College Students' },
  { value: 'PROFESSIONAL', label: 'Professionals' },
];

export function SuperAdminStudentCreatePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [type, setType] = useState<StudentType>('ORGANIZATION');
  const [organizationSearch, setOrganizationSearch] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [category, setCategory] = useState<LearnerCategory | ''>('');
  const [name, setName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [classGrade, setClassGrade] = useState('');
  const [collegeName, setCollegeName] = useState('');
  const [degreeDepartment, setDegreeDepartment] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [designation, setDesignation] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [currentEducation, setCurrentEducation] = useState('');
  const [courseId, setCourseId] = useState('');
  const [tutorId, setTutorId] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [aadhaar, setAadhaar] = useState('');
  const [apaarId, setApaarId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<StudentCreated | null>(null);

  const baseOptions = useQuery({
    queryKey: ['super-admin-people-options'],
    queryFn: () => api<PeopleOptions>('/super-admin/people/options'),
  });
  const resolvedOrganizationId = type === 'SELF' ? baseOptions.data?.selfOrganizationId : organizationId;
  const selectedOrganization = baseOptions.data?.organizations.find((item) => item.id === organizationId);
  const params = new URLSearchParams({ type });
  if (type === 'ORGANIZATION' && organizationId) params.set('organizationId', organizationId);
  if (category) params.set('category', category);
  if (courseId) params.set('courseId', courseId);
  const scopedOptionsPath = `/super-admin/people/options?${params.toString()}`;
  const scopedOptions = useQuery({
    queryKey: ['super-admin-people-options', type, resolvedOrganizationId, category, courseId],
    queryFn: () => api<PeopleOptions>(scopedOptionsPath),
    enabled: Boolean(baseOptions.data && resolvedOrganizationId && category),
  });
  const optionsError = baseOptions.error ?? scopedOptions.error;

  useEffect(() => {
    const error = optionsError;
    if (!error) return;
    if (import.meta.env.DEV) {
      console.error('Create Student options request failed', {
        path: scopedOptions.error ? scopedOptionsPath : '/super-admin/people/options',
        error,
      });
    }
    setToastMessage(error instanceof ApiError ? error.message : 'Course or Tutor options could not be loaded.');
  }, [optionsError, scopedOptions.error, scopedOptionsPath]);

  useEffect(() => {
    if (!created) return;
    const timer = window.setTimeout(() => navigate('/super-admin/organizations/students', { replace: true }), 2000);
    return () => window.clearTimeout(timer);
  }, [created, navigate]);

  const resetCategoryFields = () => {
    setCourseId('');
    setTutorId('');
    setSchoolName('');
    setClassGrade('');
    setCollegeName('');
    setDegreeDepartment('');
    setYearOfStudy('');
    setCompanyName('');
    setDesignation('');
  };
  const clearFieldError = (field: string) => {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };
  const fieldError = (field: string) => fieldErrors[field]
    ? <small className="field-error" role="alert">{fieldErrors[field]}</small>
    : null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRequestError('');
    const errors: Record<string, string> = {};
    if (name.trim().length < 2) errors.name = 'Enter a student name.';
    if (type === 'ORGANIZATION' && !organizationId) errors.organizationId = 'Choose an organization from the list.';
    if (!category) errors.category = 'Choose a student category.';
    if (category === 'SCHOOL') {
      if (!schoolName.trim()) errors.schoolName = 'Enter the school name.';
      if (!classGrade.trim()) errors.classGrade = 'Enter the class or grade.';
    } else if (category === 'COLLEGE') {
      if (!collegeName.trim()) errors.collegeName = 'Enter the college name.';
      if (!degreeDepartment.trim()) errors.degreeDepartment = 'Enter the degree or department.';
      if (!yearOfStudy.trim()) errors.yearOfStudy = 'Enter the year of study.';
    } else if (category === 'PROFESSIONAL') {
      if (!companyName.trim()) errors.companyName = 'Enter the company name.';
      if (!designation.trim()) errors.designation = 'Enter the designation.';
    }
    if (fatherName.trim().length < 2) errors.fatherName = "Enter the father's name.";
    if (motherName.trim().length < 2) errors.motherName = "Enter the mother's name.";
    if (currentEducation.trim().length < 2) errors.currentEducation = 'Enter current education.';
    if (!resolvedOrganizationId) errors.organizationId = 'The selected organization is unavailable.';
    if (!courseId) errors.courseId = 'Choose a course available for this category.';
    if (!tutorId) errors.tutorId = 'Choose an approved, active Tutor for this course.';
    if (!/^\+?[0-9\s()-]{8,20}$/.test(phone.trim())) errors.phone = 'Enter a valid phone number.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Enter a valid email address.';
    if (category !== 'SCHOOL' && aadhaar && !/^\d{12}$/.test(aadhaar)) errors.aadhaar = 'Enter exactly 12 digits.';
    if (apaarId.trim() && apaarId.trim().length < 4) errors.apaarId = 'APAAR ID must contain at least 4 characters.';
    if (password.length < 8) errors.password = 'Password must be at least 8 characters.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, string> = {
        name: name.trim(),
        type,
        learnerCategory: category,
        fatherName: fatherName.trim(),
        motherName: motherName.trim(),
        currentEducation: currentEducation.trim(),
        courseId,
        tutorId,
        phone: phone.trim(),
        email: email.trim(),
        password,
      };
      if (type === 'ORGANIZATION') body.organizationId = organizationId;
      if (category === 'SCHOOL') {
        body.schoolName = schoolName.trim();
        body.classGrade = classGrade.trim();
      } else if (category === 'COLLEGE') {
        body.collegeName = collegeName.trim();
        body.degreeDepartment = degreeDepartment.trim();
        body.yearOfStudy = yearOfStudy.trim();
      } else {
        body.companyName = companyName.trim();
        body.designation = designation.trim();
      }
      if (category !== 'SCHOOL' && aadhaar) body.aadhaarNumber = aadhaar;
      if (apaarId.trim()) body.apaarId = apaarId.trim();
      const result = await api<{ student: StudentCreated }>('/super-admin/students', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setCreated(result.student);
      await queryClient.invalidateQueries({ queryKey: ['super-admin-students'] });
    } catch (error) {
      setRequestError(error instanceof ApiError ? error.message : 'Network error. The Student could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const { user } = useAuth();

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'SUPER_ADMIN'} />
      <section className="portal-content">
      <p className="eyebrow">SUPER ADMIN PORTAL</p>
      <PageHeader title="Create Student" backTo="/super-admin/organizations/students" breadcrumbs={['Dashboard', 'Organizations', 'Students', 'Create']} />
      <SuperAdminPeopleTabs />
      <form className="module-form card" noValidate onSubmit={(event) => void submit(event)}>
        <h2>Student details</h2>
        {baseOptions.error && <p className="notice notice-error" role="alert">{baseOptions.error instanceof ApiError ? baseOptions.error.message : 'Organization options could not be loaded.'}</p>}
        <div className="form-grid">
          <label className="field">
            <span>Student Name</span>
            <input className="input" value={name} onChange={(event) => { setName(event.target.value); clearFieldError('name'); }} minLength={2} maxLength={120} required aria-invalid={Boolean(fieldErrors.name)} />
            {fieldError('name')}
          </label>
          <label className="field">
            <span>Student Type</span>
            <select className="input" value={type} onChange={(event) => {
              const nextType = event.target.value === 'SELF' ? 'SELF' : 'ORGANIZATION';
              setType(nextType);
              setOrganizationId('');
              setOrganizationSearch('');
              setCategory('');
              resetCategoryFields();
              setAadhaar('');
              setApaarId('');
              setFieldErrors({});
            }}>
              <option value="ORGANIZATION">Organization</option>
              <option value="SELF">Self / Independent</option>
            </select>
          </label>
          {type === 'ORGANIZATION' ? (
            <>
              <label className="field">
                <span>Organization Name</span>
                <input
                  className="input"
                  list="student-organizations"
                  value={organizationSearch}
                  onChange={(event) => {
                    const value = event.target.value;
                    setOrganizationSearch(value);
                    const match = baseOptions.data?.organizations.find((item) => item.name.toLocaleLowerCase() === value.trim().toLocaleLowerCase());
                    setOrganizationId(match?.id ?? '');
                    clearFieldError('organizationId');
                    setCategory('');
                    resetCategoryFields();
                    setFieldErrors({});
                  }}
                  placeholder="Search organizations"
                  required
                />
                {fieldError('organizationId')}
                <datalist id="student-organizations">
                  {(baseOptions.data?.organizations ?? []).map((organization) => <option key={organization.id} value={organization.name} />)}
                </datalist>
              </label>
              <label className="field">
                <span>Organization ID</span>
                <input className="input" value={selectedOrganization?.code ?? ''} readOnly placeholder="Auto-filled" />
              </label>
            </>
          ) : (
            <div className="form-grid-span">
              <p className="notice notice-info">This account will belong to Independent (SELF). Its courses and Tutors are isolated from real organizations.</p>
              {fieldError('organizationId')}
            </div>
          )}
          <label className="field">
            <span>Student Category</span>
            <select
              className="input"
              value={category}
              onChange={(event) => {
                const nextCategory = event.target.value as LearnerCategory | '';
                setCategory(nextCategory);
                resetCategoryFields();
                if (nextCategory === 'SCHOOL') setAadhaar('');
                setFieldErrors({});
              }}
              required aria-invalid={Boolean(fieldErrors.category)}
            >
              <option value="">Select category</option>
              {categoryOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {fieldError('category')}
          </label>
          {category === 'SCHOOL' && (
            <>
              <label className="field"><span>School Name</span><input className="input" value={schoolName} onChange={(event) => { setSchoolName(event.target.value); clearFieldError('schoolName'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.schoolName)} />{fieldError('schoolName')}</label>
              <label className="field"><span>Class / Grade</span><input className="input" value={classGrade} onChange={(event) => { setClassGrade(event.target.value); clearFieldError('classGrade'); }} maxLength={80} required aria-invalid={Boolean(fieldErrors.classGrade)} />{fieldError('classGrade')}</label>
            </>
          )}
          {category === 'COLLEGE' && (
            <>
              <label className="field"><span>College Name</span><input className="input" value={collegeName} onChange={(event) => { setCollegeName(event.target.value); clearFieldError('collegeName'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.collegeName)} />{fieldError('collegeName')}</label>
              <label className="field"><span>Degree / Department</span><input className="input" value={degreeDepartment} onChange={(event) => { setDegreeDepartment(event.target.value); clearFieldError('degreeDepartment'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.degreeDepartment)} />{fieldError('degreeDepartment')}</label>
              <label className="field"><span>Year of Study</span><input className="input" value={yearOfStudy} onChange={(event) => { setYearOfStudy(event.target.value); clearFieldError('yearOfStudy'); }} maxLength={80} required aria-invalid={Boolean(fieldErrors.yearOfStudy)} />{fieldError('yearOfStudy')}</label>
            </>
          )}
          {category === 'PROFESSIONAL' && (
            <>
              <label className="field"><span>Company Name</span><input className="input" value={companyName} onChange={(event) => { setCompanyName(event.target.value); clearFieldError('companyName'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.companyName)} />{fieldError('companyName')}</label>
              <label className="field"><span>Designation</span><input className="input" value={designation} onChange={(event) => { setDesignation(event.target.value); clearFieldError('designation'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.designation)} />{fieldError('designation')}</label>
            </>
          )}
          <label className="field"><span>Father's Name</span><input className="input" value={fatherName} onChange={(event) => { setFatherName(event.target.value); clearFieldError('fatherName'); }} minLength={2} maxLength={120} required aria-invalid={Boolean(fieldErrors.fatherName)} />{fieldError('fatherName')}</label>
          <label className="field"><span>Mother's Name</span><input className="input" value={motherName} onChange={(event) => { setMotherName(event.target.value); clearFieldError('motherName'); }} minLength={2} maxLength={120} required aria-invalid={Boolean(fieldErrors.motherName)} />{fieldError('motherName')}</label>
          <label className="field"><span>Current Education</span><input className="input" value={currentEducation} onChange={(event) => { setCurrentEducation(event.target.value); clearFieldError('currentEducation'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.currentEducation)} />{fieldError('currentEducation')}</label>
          <label className="field">
            <span>Select Course</span>
            <select className="input" value={courseId} disabled={!category || !resolvedOrganizationId || scopedOptions.isLoading} onChange={(event) => { setCourseId(event.target.value); setTutorId(''); clearFieldError('courseId'); clearFieldError('tutorId'); }} required aria-invalid={Boolean(fieldErrors.courseId)}>
              <option value="">Select course</option>
              {(scopedOptions.data?.courses ?? []).map((course) => <option key={course.id} value={course.id}>{course.title} · {course.code}</option>)}
            </select>
            {!category && <small className="muted">Select category first.</small>}
            {category && !resolvedOrganizationId && <small className="muted">Select an organization or Self type first.</small>}
            {category && resolvedOrganizationId && scopedOptions.isLoading && <small className="muted">Loading courses…</small>}
            {category && resolvedOrganizationId && !scopedOptions.isLoading && !scopedOptions.error
              && scopedOptions.data?.courses.length === 0
              && <small className="notice notice-info">No courses available for this organization and category. Add courses to the organization first.</small>}
            {fieldError('courseId')}
          </label>
          <label className="field">
            <span>Select My Tutor</span>
            <select className="input" value={tutorId} disabled={!courseId || scopedOptions.isLoading} onChange={(event) => { setTutorId(event.target.value); clearFieldError('tutorId'); }} required aria-invalid={Boolean(fieldErrors.tutorId)}>
              <option value="">Select Tutor</option>
              {(scopedOptions.data?.tutors ?? []).map((tutor) => <option key={tutor.id} value={tutor.id}>{tutor.name}{tutor.subjects.length ? ` · ${tutor.subjects.join(', ')}` : ''}</option>)}
            </select>
            {!courseId && <small className="muted">Select course first.</small>}
            {courseId && scopedOptions.isLoading && <small className="muted">Loading Tutors…</small>}
            {fieldError('tutorId')}
            {courseId && !scopedOptions.isLoading && !scopedOptions.error && scopedOptions.data?.tutors.length === 0
              && <small className="notice notice-info">No tutors available for this course.</small>}
          </label>
          <label className="field"><span>Phone</span><input className="input" type="tel" value={phone} onChange={(event) => { setPhone(event.target.value); clearFieldError('phone'); }} maxLength={20} autoComplete="tel" required aria-invalid={Boolean(fieldErrors.phone)} />{fieldError('phone')}</label>
          <label className="field"><span>Email</span><input className="input" type="email" value={email} onChange={(event) => { setEmail(event.target.value); clearFieldError('email'); }} maxLength={254} autoComplete="email" required aria-invalid={Boolean(fieldErrors.email)} />{fieldError('email')}</label>
          {category && category !== 'SCHOOL' && (
            <label className="field">
              <span>Aadhaar Number (optional)</span>
              <input className="input" type="password" inputMode="numeric" autoComplete="off" value={aadhaar} onChange={(event) => { setAadhaar(event.target.value.replace(/\D/g, '').slice(0, 12)); clearFieldError('aadhaar'); }} maxLength={12} aria-invalid={Boolean(fieldErrors.aadhaar)} />
              {fieldError('aadhaar')}
            </label>
          )}
          <label className="field"><span>APAAR ID (optional)</span><input className="input" value={apaarId} onChange={(event) => { setApaarId(event.target.value); clearFieldError('apaarId'); }} maxLength={32} aria-invalid={Boolean(fieldErrors.apaarId)} />{fieldError('apaarId')}</label>
          <label className="field">
            <span>Password (minimum 8 characters)</span>
            <div className="inline-input">
              <input className="input" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError('password'); }} minLength={8} maxLength={128} autoComplete="new-password" required aria-invalid={Boolean(fieldErrors.password)} />
              <Button type="button" variant="secondary" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</Button>
            </div>
            {fieldError('password')}
          </label>
        </div>
        {optionsError && <p className="notice notice-error" role="alert">
          {optionsError instanceof ApiError ? optionsError.message : 'Course or Tutor options could not be loaded.'}
        </p>}
        {requestError && <p className="notice notice-error" role="alert">{requestError}</p>}
        <div className="row-actions">
          <Link className="button button-secondary" to="/super-admin/organizations/students">Cancel</Link>
          <Button type="submit" disabled={saving || baseOptions.isLoading}>{saving ? 'Saving…' : 'Add'}</Button>
        </div>
      </form>
      {created && (
        <div className="dialog-backdrop">
          <section className="dialog card success-dialog" role="dialog" aria-modal="true" aria-labelledby="student-created-title">
            <div className="success-check" aria-hidden="true">✓</div>
            <h2 id="student-created-title">Student created successfully</h2>
            <label className="field"><span>Student ID</span><input className="input" value={created.studentProfile.studentId} readOnly /></label>
            <p className="muted">Returning to the Students list…</p>
          </section>
        </div>
      )}
      {toastMessage && <Toast message={toastMessage} onDismiss={() => setToastMessage('')} />}
      </section>
    </div>
  );
}
