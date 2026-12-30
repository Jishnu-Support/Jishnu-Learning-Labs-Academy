import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { SuperAdminPeopleTabs } from '../components/super-admin-people-tabs';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type OrganizationOption = { id: string; name: string; code: string | null };
type PeopleOptions = {
  organizations: OrganizationOption[];
  selfOrganizationId: string;
  courses: Array<{ id: string; organizationId: string; title: string; code: string }>;
};
type TutorCreated = { user: { id: string; name: string }; tutorProfile: { tutorId: string } };
type TutorType = 'ORGANIZATION' | 'SELF';

function ProofUpload({
  label,
  file,
  required,
  error,
  onChange,
  onRemove,
}: {
  label: string;
  file: File | null;
  required: boolean;
  error?: string;
  onChange: (file: File | null) => void;
  onRemove: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    onChange(selected);
    event.target.value = '';
  };
  return (
    <label className="field">
      <span>{label}{required ? ' (required)' : ''}</span>
      <input className="input file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required={required && !file} onChange={handleChange} />
      {error && <small className="field-error" role="alert">{error}</small>}
      {file && (
        <div className="people-file-preview">
          {file.type.startsWith('image/') && previewUrl
            ? <img src={previewUrl} alt={`${label} preview`} />
            : previewUrl && <iframe src={previewUrl} title={`${label} preview`} />}
          <span>{file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MB</span>
          <Button type="button" variant="secondary" onClick={onRemove}>Remove</Button>
        </div>
      )}
      <span className="muted">PDF, JPG or PNG · maximum 5 MB</span>
    </label>
  );
}

export function SuperAdminTutorCreatePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const options = useQuery({
    queryKey: ['super-admin-people-options'],
    queryFn: () => api<PeopleOptions>('/super-admin/people/options'),
  });
  const [type, setType] = useState<TutorType>('ORGANIZATION');
  const [organizationSearch, setOrganizationSearch] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [name, setName] = useState('');
  const [education, setEducation] = useState('');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [newSubject, setNewSubject] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [degree, setDegree] = useState<File | null>(null);
  const [aadhaar, setAadhaar] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [requestError, setRequestError] = useState('');
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<TutorCreated | null>(null);
  const selectedOrganization = options.data?.organizations.find((item) => item.id === organizationId);

  useEffect(() => {
    if (!created) return;
    const timer = window.setTimeout(() => navigate('/super-admin/organizations/tutors', { replace: true }), 2000);
    return () => window.clearTimeout(timer);
  }, [created, navigate]);

  const addSubject = () => {
    const value = newSubject.trim();
    if (!value || subjects.some((subject) => subject.toLocaleLowerCase() === value.toLocaleLowerCase())) return;
    setSubjects((current) => [...current, value]);
    setNewSubject('');
    clearFieldError('subjects');
  };

  const clearFieldError = (field: string) => {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const selectProof = (field: string, setter: (value: File | null) => void) => (file: File | null) => {
    if (!file) {
      setter(null);
      clearFieldError(field);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFieldErrors((current) => ({ ...current, [field]: 'Each proof document must be no larger than 5 MB.' }));
      setter(null);
      return;
    }
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) || !/\.(pdf|jpe?g|png)$/i.test(file.name)) {
      setFieldErrors((current) => ({ ...current, [field]: 'Proof documents must be PDF, JPG or PNG files.' }));
      setter(null);
      return;
    }
    clearFieldError(field);
    setter(file);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRequestError('');
    const errors: Record<string, string> = {};
    if (name.trim().length < 2) errors.name = 'Enter a Tutor name.';
    if (type === 'ORGANIZATION' && !organizationId) errors.organizationId = 'Choose an organization from the list.';
    if (education.trim().length < 2) errors.education = 'Enter the Tutor education or qualification.';
    if (subjects.length === 0) errors.subjects = 'Add at least one subject.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Enter a valid email address.';
    if (password.length < 8) errors.password = 'Password must be at least 8 characters.';
    if (type === 'SELF' && !degree) errors.degreeCertificate = 'Upload the Degree Certificate.';
    if (type === 'SELF' && !aadhaar) errors.aadhaarCard = 'Upload the Aadhaar Card.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      return;
    }
    setSaving(true);
    try {
      const body = new FormData();
      body.set('name', name.trim());
      body.set('type', type);
      if (type === 'ORGANIZATION') body.set('organizationId', organizationId);
      body.set('educationQualification', education.trim());
      body.set('subjectsHandled', JSON.stringify(subjects));
      body.set('email', email.trim());
      body.set('password', password);
      if (type === 'SELF' && degree && aadhaar) {
        body.set('degreeCertificate', degree);
        body.set('aadhaarCard', aadhaar);
      }
      const result = await api<{ tutor: TutorCreated }>('/super-admin/tutors', { method: 'POST', body });
      setCreated(result.tutor);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['super-admin-tutors'] }),
        queryClient.invalidateQueries({ queryKey: ['super-admin-people-options'] }),
      ]);
    } catch (error) {
      setRequestError(error instanceof ApiError ? error.message : 'Network error. The Tutor could not be created.');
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
      <PageHeader title="Create Tutor" backTo="/super-admin/organizations/tutors" breadcrumbs={['Dashboard', 'Organizations', 'Tutors', 'Create']} />
      <SuperAdminPeopleTabs />
      <form className="module-form card" noValidate onSubmit={(event) => void submit(event)}>
        <h2>Tutor details</h2>
        {options.error && <p className="notice notice-error" role="alert">{options.error instanceof ApiError ? options.error.message : 'Organization options could not be loaded.'}</p>}
        <div className="form-grid">
          <label className="field">
            <span>Tutor Name</span>
            <input className="input" value={name} onChange={(event) => { setName(event.target.value); clearFieldError('name'); }} minLength={2} maxLength={120} required aria-invalid={Boolean(fieldErrors.name)} />
            {fieldErrors.name && <small className="field-error" role="alert">{fieldErrors.name}</small>}
          </label>
          <label className="field">
            <span>Tutor Type</span>
            <select className="input" value={type} onChange={(event) => {
              const nextType = event.target.value === 'SELF' ? 'SELF' : 'ORGANIZATION';
              setType(nextType);
              setOrganizationId('');
              setOrganizationSearch('');
              setDegree(null);
              setAadhaar(null);
              setFieldErrors({});
            }}>
              <option value="ORGANIZATION">Organization</option>
              <option value="SELF">Self / Independent</option>
            </select>
          </label>
          {type === 'ORGANIZATION' && (
            <>
              <label className="field">
                <span>Organization Name</span>
                <input
                  className="input"
                  list="tutor-organizations"
                  value={organizationSearch}
                  onChange={(event) => {
                    const value = event.target.value;
                    setOrganizationSearch(value);
                    const match = options.data?.organizations.find((item) => item.name.toLocaleLowerCase() === value.trim().toLocaleLowerCase());
                    setOrganizationId(match?.id ?? '');
                    clearFieldError('organizationId');
                  }}
                  placeholder="Search organizations"
                  required
                />
                {fieldErrors.organizationId && <small className="field-error" role="alert">{fieldErrors.organizationId}</small>}
                <datalist id="tutor-organizations">
                  {(options.data?.organizations ?? []).map((organization) => <option key={organization.id} value={organization.name} />)}
                </datalist>
              </label>
              <label className="field">
                <span>Organization ID</span>
                <input className="input" value={selectedOrganization?.code ?? ''} readOnly placeholder="Auto-filled" />
              </label>
            </>
          )}
          {type === 'SELF' && <p className="notice notice-info form-grid-span">This account will belong to the Independent system organization (SELF).</p>}
          <label className="field form-grid-span">
            <span>Education / Qualification</span>
            <input className="input" value={education} onChange={(event) => { setEducation(event.target.value); clearFieldError('education'); }} maxLength={200} required aria-invalid={Boolean(fieldErrors.education)} />
            {fieldErrors.education && <small className="field-error" role="alert">{fieldErrors.education}</small>}
          </label>
          <div className="field form-grid-span">
            <span>Subjects Handled (select or add at least one)</span>
            <div className="inline-input">
              <input
                className="input"
                list="tutor-subject-options"
                value={newSubject}
                onChange={(event) => setNewSubject(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addSubject(); } }}
                maxLength={100}
                placeholder="Enter a subject"
              />
              <datalist id="tutor-subject-options">
                {(options.data?.courses ?? [])
                  .filter((course) => type === 'SELF'
                    ? course.organizationId === options.data?.selfOrganizationId
                    : course.organizationId === organizationId)
                  .map((course) => <option key={course.id} value={course.title} />)}
              </datalist>
              <Button type="button" variant="secondary" onClick={addSubject}>Add subject</Button>
            </div>
            {fieldErrors.subjects && <small className="field-error" role="alert">{fieldErrors.subjects}</small>}
            {subjects.length > 0 && <div className="row-actions" aria-label="Selected subjects">{subjects.map((subject) => (
              <span className="status-pill status-published" key={subject}>
                {subject}
                <button className="subject-remove-button" type="button" aria-label={`Remove ${subject}`} onClick={() => { setSubjects((current) => current.filter((entry) => entry !== subject)); clearFieldError('subjects'); }}>×</button>
              </span>
            ))}</div>}
          </div>
          {type === 'SELF' && (
            <>
              <ProofUpload label="Degree Certificate" file={degree} required error={fieldErrors.degreeCertificate} onChange={selectProof('degreeCertificate', setDegree)} onRemove={() => { setDegree(null); clearFieldError('degreeCertificate'); }} />
              <ProofUpload label="Aadhaar Card" file={aadhaar} required error={fieldErrors.aadhaarCard} onChange={selectProof('aadhaarCard', setAadhaar)} onRemove={() => { setAadhaar(null); clearFieldError('aadhaarCard'); }} />
            </>
          )}
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); clearFieldError('email'); }} maxLength={254} required aria-invalid={Boolean(fieldErrors.email)} />
            {fieldErrors.email && <small className="field-error" role="alert">{fieldErrors.email}</small>}
          </label>
          <label className="field">
            <span>Password (minimum 8 characters)</span>
            <div className="inline-input">
              <input className="input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError('password'); }} minLength={8} maxLength={128} required aria-invalid={Boolean(fieldErrors.password)} />
              <Button type="button" variant="secondary" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</Button>
            </div>
            {fieldErrors.password && <small className="field-error" role="alert">{fieldErrors.password}</small>}
          </label>
        </div>
        {requestError && <p className="notice notice-error" role="alert">{requestError}</p>}
        <div className="row-actions">
          <Link className="button button-secondary" to="/super-admin/organizations/tutors">Cancel</Link>
          <Button type="submit" disabled={saving || options.isLoading}>{saving ? 'Saving…' : 'Add'}</Button>
        </div>
      </form>
      {created && (
        <div className="dialog-backdrop">
          <section className="dialog card success-dialog" role="dialog" aria-modal="true" aria-labelledby="tutor-created-title">
            <div className="success-check" aria-hidden="true">✓</div>
            <h2 id="tutor-created-title">Tutor created successfully</h2>
            <p>{created.user.name} · {created.tutorProfile.tutorId}</p>
            <p className="muted">Returning to the Tutors list…</p>
          </section>
        </div>
      )}
      </section>
    </div>
  );
}
