import { isPlatformRole } from '../types';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Toast } from '../components/feedback';
import { Button } from '../components/ui/button';
import { api, apiBlob, ApiError } from '../lib/api';
import { roleHomeRoute } from '../lib/auth-routes';
import { TutorRatingsPanel } from './tutor-ratings-page';

const categories = [
  ['CONTENT', 'Learning content'],
  ['SESSIONS', 'Learning sessions'],
  ['ASSESSMENTS', 'Assessments and results'],
  ['ACCOUNT', 'Account and registration updates'],
  ['REQUESTS', 'Requests'],
  ['PAYMENTS', 'Payments and refunds'],
  ['SUBSCRIPTIONS', 'Subscriptions'],
  ['CERTIFICATES', 'Certificates'],
  ['ATTENDANCE', 'Attendance'],
  ['CLASSES', 'Class bookings'],
  ['PAYOUTS', 'Tutor payouts'],
  ['SYSTEM', 'Platform updates'],
] as const;
const qualificationGroups = [
  { label: 'School', values: ['10th (SSLC)', '12th (HSC)'] },
  { label: 'Diploma/ITI', values: ['Diploma', 'ITI'] },
  { label: 'Undergraduate', values: ['B.A.', 'B.Sc.', 'B.Com.', 'B.B.A.', 'B.C.A.', 'B.E.', 'B.Tech', 'B.Arch', 'B.Ed', 'B.Pharm', 'B.Sc Nursing', 'B.Des', 'B.L./LL.B.', 'MBBS', 'BDS', 'BAMS', 'BHMS', 'BPT'] },
  { label: 'Postgraduate', values: ['M.A.', 'M.Sc.', 'M.Com.', 'M.B.A.', 'M.C.A.', 'M.E.', 'M.Tech', 'M.Arch', 'M.Ed', 'M.Pharm', 'LL.M.', 'MD', 'MS', 'M.Phil', 'M.S.W.'] },
  { label: 'Doctorate', values: ['Ph.D.', 'D.Sc.'] },
  { label: 'Other', values: ['Other'] },
] as const;
type Preference = { category: string; enabled: boolean };
type LearnerCategory = 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
const learnerCategoryLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Student',
  COLLEGE: 'College Student',
  PROFESSIONAL: 'Professional',
};
type StudentProfile = {
  fatherName: string | null;
  motherName: string | null;
  currentEducation: string | null;
  educationLevel: string | null;
  learnerCategory: LearnerCategory | null;
  educationYear: string | null;
  currentCourse: string | null;
  institutionName: string | null;
  aadhaarNumber: string | null;
  apaarId: string | null;
  piiConsentAt: string | null;
  isDemoIdentityData: boolean;
  aadhaarFieldEnabled: boolean;
  studentId: string;
  organization: { name: string; code: string | null };
  hasPhoto: boolean;
  user: { name: string; email: string; phone: string | null };
};
type TutorProfileSummary = { learnerCategory: LearnerCategory | null };
type AdminProfile = {
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  maskedAadhaar: string | null;
  qualification: string | null;
  qualificationOther: string | null;
  organization: { name: string } | null;
};
type ProfileForm = {
  name: string; email: string; phone: string; fatherName: string; motherName: string;
  currentEducation: string; currentCourse: string; institutionName: string; aadhaarNumber: string; apaarId: string;
  educationLevel: string; educationYear: string; piiConsent: boolean;
};

type SampleTutorProfile = { name: string; phone: string; qualification: string; organization: string };
const initialSampleTutorProfile: SampleTutorProfile = {
  name: 'Demo Tutor',
  phone: '+91 90000 00001',
  qualification: 'M.Sc. Mathematics',
  organization: 'Jishnu Learning Labs — Sample Organization',
};

export function TutorSampleProfile() {
  const [profile, setProfile] = useState(initialSampleTutorProfile);
  const [draft, setDraft] = useState(profile);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = () => {
    if (!draft.name.trim() || !draft.phone.trim() || !draft.qualification.trim() || !draft.organization.trim()) return;
    setProfile(draft);
    setEditing(false);
    setSaved(true);
  };

  return <section className="card tutor-sample-profile">
    <div className="tutor-sample-heading">
      <img src="/brand/sample-tutor-avatar.svg" alt="Sample tutor profile portrait" />
      <div><p className="eyebrow">Sample profile preview</p><h2>{profile.name}</h2><p className="muted">All details below are fictional sample data.</p></div>
    </div>
    <div className="tutor-sample-fields">
      <label className="field"><span>Name</span><input className="input" value={editing ? draft.name : profile.name} readOnly={!editing} maxLength={120} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} /></label>
      <label className="field"><span>Contact number</span><input className="input" value={editing ? draft.phone : profile.phone} readOnly={!editing} maxLength={20} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} /></label>
      <label className="field"><span>Qualification</span><input className="input" value={editing ? draft.qualification : profile.qualification} readOnly={!editing} maxLength={120} onChange={(event) => setDraft((current) => ({ ...current, qualification: event.target.value }))} /></label>
      <label className="field"><span>Organization name</span><input className="input" value={editing ? draft.organization : profile.organization} readOnly={!editing} maxLength={160} onChange={(event) => setDraft((current) => ({ ...current, organization: event.target.value }))} /></label>
      <label className="field"><span>Aadhaar card number (masked sample)</span><input className="input" value="XXXX-XXXX-1234" readOnly /></label>
      <div className="field"><span>Rating (sample)</span><strong className="tutor-sample-rating" aria-label="4.5 out of 5 stars">★★★★☆ <span>4.5 / 5</span></strong></div>
    </div>
    <div className="button-row">
      {editing
        ? <><Button onClick={save}>Save sample profile</Button><Button variant="secondary" onClick={() => { setDraft(profile); setEditing(false); }}>Cancel</Button></>
        : <Button variant="secondary" onClick={() => { setDraft(profile); setSaved(false); setEditing(true); }}>Edit profile</Button>}
    </div>
    {saved && <p className="notice notice-success" role="status">Sample profile updated in this browser session.</p>}
  </section>;
}

export function MyProfilePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [preferences, setPreferences] = useState<Preference[]>([]);
  const [profileForm, setProfileForm] = useState<ProfileForm>({
    name: '', email: '', phone: '', fatherName: '', motherName: '', currentEducation: '',
    currentCourse: '', institutionName: '', aadhaarNumber: '', apaarId: '', educationLevel: '',
    educationYear: '', piiConsent: false,
  });
  const [adminForm, setAdminForm] = useState({
    name: '', email: '', phone: '', address: '', organizationName: '',
    qualification: '', qualificationOther: '', aadhaarNumber: '',
  });
  const [adminCurrentPassword, setAdminCurrentPassword] = useState('');
  const [qualificationSearch, setQualificationSearch] = useState('');
  const [aadhaarEditing, setAadhaarEditing] = useState(false);
  const [aadhaarVisible, setAadhaarVisible] = useState(false);
  const [clearAadhaar, setClearAadhaar] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordVisibility, setPasswordVisibility] = useState({ current: false, next: false, confirm: false });
  const [revealPassword, setRevealPassword] = useState('');
  const [revealedIdentifiers, setRevealedIdentifiers] = useState<{ aadhaar?: string | null; apaar?: string | null }>({});
  const revealTimers = useRef<Partial<Record<'aadhaar' | 'apaar', number>>>({});
  const [toast, setToast] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const isStudent = user?.role === 'STUDENT';
  const profileQuery = useQuery({
    queryKey: ['student-my-profile'],
    queryFn: () => api<{ profile: StudentProfile }>('/students/me'),
    enabled: isStudent,
  });
  const tutorProfileQuery = useQuery({
    queryKey: ['tutor-my-profile', user?.id],
    queryFn: async () => {
      if (!user?.id) throw new Error('Tutor account is unavailable');
      return api<{ tutor: TutorProfileSummary }>('/tutors/me');
    },
    enabled: user?.role === 'TUTOR' && Boolean(user.id),
  });
  const isProfileAdmin = user?.role === 'ORG_ADMIN' || isPlatformRole(user?.role);
  const adminProfileQuery = useQuery({
    queryKey: ['admin-profile'],
    queryFn: () => api<{ profile: AdminProfile }>('/profiles/me'),
    enabled: isProfileAdmin,
  });
  useEffect(() => {
    const profile = adminProfileQuery.data?.profile;
    if (!profile) return;
    setAdminForm({
      name: profile.name,
      email: profile.email,
      phone: profile.phone ?? '',
      address: profile.address ?? '',
      organizationName: profile.organization?.name ?? '',
      qualification: profile.qualification ?? '',
      qualificationOther: profile.qualificationOther ?? '',
      aadhaarNumber: '',
    });
    setAadhaarEditing(false);
    setAadhaarVisible(false);
    setClearAadhaar(false);
    setAdminCurrentPassword('');
  }, [adminProfileQuery.data]);
  const currentAdminEmail = adminProfileQuery.data?.profile.email ?? '';
  const emailChanged = adminForm.email.trim() !== currentAdminEmail;
  const filteredQualificationGroups = qualificationGroups.map((group) => ({
    ...group,
    values: group.values.filter((value) =>
      value === adminForm.qualification ||
      value.toLocaleLowerCase().includes(qualificationSearch.trim().toLocaleLowerCase())),
  })).filter((group) => group.values.length > 0);
  const profileEmailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminForm.email.trim());
  const profilePhoneIsValid = !adminForm.phone.trim() || (/^\+?[0-9][0-9\s().-]*$/.test(adminForm.phone.trim()) && adminForm.phone.trim().length >= 7);
  const profileAadhaarIsValid = !adminForm.aadhaarNumber || /^\d{12}$/.test(adminForm.aadhaarNumber);
  const adminProfileIsValid = adminForm.name.trim().length >= 2 &&
    profileEmailIsValid &&
    profilePhoneIsValid &&
    profileAadhaarIsValid &&
    (adminForm.qualification !== 'Other' || adminForm.qualificationOther.trim().length > 0) &&
    (!emailChanged || adminCurrentPassword.length > 0) &&
    (user?.role !== 'ORG_ADMIN' || adminForm.organizationName.trim().length >= 2);
  const saveAdminProfile = useMutation({
    mutationFn: () => api<{ profile: AdminProfile }>('/profiles/me', {
      method: 'PUT',
      body: JSON.stringify({
        name: adminForm.name,
        email: adminForm.email,
        phone: adminForm.phone || null,
        address: adminForm.address || null,
        ...(user?.role === 'ORG_ADMIN' ? { organizationName: adminForm.organizationName } : {}),
        ...(emailChanged ? { currentPassword: adminCurrentPassword } : {}),
        ...(isPlatformRole(user?.role) ? {
          qualification: adminForm.qualification || null,
          qualificationOther: adminForm.qualification === 'Other' ? adminForm.qualificationOther : null,
          ...(adminForm.aadhaarNumber ? { aadhaarNumber: adminForm.aadhaarNumber } : {}),
          ...(clearAadhaar ? { clearAadhaar: true } : {}),
        } : {}),
      }),
    }),
    onSuccess: async ({ profile }) => {
      setAdminForm({
        name: profile.name,
        email: profile.email,
        phone: profile.phone ?? '',
        address: profile.address ?? '',
        organizationName: profile.organization?.name ?? '',
        qualification: profile.qualification ?? '',
        qualificationOther: profile.qualificationOther ?? '',
        aadhaarNumber: '',
      });
      setAdminCurrentPassword('');
      setAadhaarEditing(false);
      setClearAadhaar(false);
      setToast('Profile updated successfully.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-profile'] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
    },
  });
  const changeAdminPassword = useMutation({
    mutationFn: () => api<{ message: string }>('/profiles/me/password', {
      method: 'POST',
      body: JSON.stringify(passwordForm),
    }),
    onSuccess: async () => {
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setToast('Password changed successfully.');
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
  const profileFieldError = (field: string) => saveAdminProfile.error instanceof ApiError
    ? saveAdminProfile.error.details.find((detail) => detail.path[0] === field)?.message
    : undefined;
  const passwordFieldError = (field: string) => changeAdminPassword.error instanceof ApiError
    ? changeAdminPassword.error.details.find((detail) => detail.path[0] === field)?.message
    : undefined;
  const passwordFormIsValid = passwordForm.currentPassword.length > 0 &&
    passwordForm.newPassword.length >= 8 &&
    passwordForm.newPassword === passwordForm.confirmPassword;
  useEffect(() => {
    const profile = profileQuery.data?.profile;
    if (!profile) return;
    setProfileForm({
      name: profile.user.name,
      email: profile.user.email,
      phone: profile.user.phone ?? '',
      fatherName: profile.fatherName ?? '',
      motherName: profile.motherName ?? '',
      currentEducation: profile.currentEducation ?? '',
      educationLevel: profile.educationLevel ?? '',
      educationYear: profile.educationYear ?? '',
      currentCourse: profile.currentCourse ?? '',
      institutionName: profile.institutionName ?? '',
      aadhaarNumber: '',
      apaarId: '',
      piiConsent: Boolean(profile.piiConsentAt),
    });
  }, [profileQuery.data]);
  useEffect(() => {
    if (!profileQuery.data?.profile.hasPhoto) {
      setPhotoUrl('');
      return;
    }
    let active = true;
    let objectUrl = '';
    void apiBlob('/students/me/photo').then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setPhotoUrl(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => {
      if (active) setPhotoUrl('');
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [profileQuery.data?.profile.hasPhoto]);
  const query = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => api<{ preferences: Preference[] }>('/notifications/preferences'),
  });
  useEffect(() => {
    if (query.data) setPreferences(query.data.preferences);
  }, [query.data]);
  const save = useMutation({
    mutationFn: () => api<{ preferences: Preference[] }>('/notifications/preferences', { method: 'PUT', body: JSON.stringify({ preferences }) }),
    onSuccess: async (result) => {
      setPreferences(result.preferences);
      await queryClient.invalidateQueries({ queryKey: ['notification-preferences'] });
    },
  });
  const saveProfile = useMutation({
    mutationFn: () => {
      const { aadhaarNumber, apaarId, ...rest } = profileForm;
      return api<{ profile: StudentProfile }>('/students/me', {
        method: 'PUT',
        body: JSON.stringify({
          name: rest.name,
          phone: rest.phone || null,
          fatherName: rest.fatherName || null,
          motherName: rest.motherName || null,
          currentEducation: rest.currentEducation || null,
          educationLevel: rest.educationLevel || null,
          educationYear: rest.educationYear || null,
          currentCourse: rest.currentCourse || null,
          institutionName: rest.institutionName || null,
          piiConsent: rest.piiConsent,
          ...(aadhaarNumber ? { aadhaarNumber } : {}),
          ...(apaarId ? { apaarId } : {}),
        }),
      });
    },
    onSuccess: async (result) => {
      queryClient.setQueryData(['student-my-profile'], result);
      setProfileForm((current) => ({ ...current, aadhaarNumber: '', apaarId: '' }));
      setToast('Student profile saved.');
      await queryClient.invalidateQueries({ queryKey: ['student-my-profile'] });
    },
  });
  const revealIdentifier = useMutation({
    mutationFn: (field: 'aadhaar' | 'apaar') => api<{ identifier: { field: 'aadhaar' | 'apaar'; value: string | null } }>(
      '/students/me/sensitive/reveal',
      { method: 'POST', body: JSON.stringify({ field, password: revealPassword }) },
    ),
    onSuccess: ({ identifier }) => {
      setRevealedIdentifiers((current) => ({ ...current, [identifier.field]: identifier.value }));
      setRevealPassword('');
      window.clearTimeout(revealTimers.current[identifier.field]);
      revealTimers.current[identifier.field] = window.setTimeout(() => {
        setRevealedIdentifiers((current) => ({ ...current, [identifier.field]: undefined }));
        delete revealTimers.current[identifier.field];
      }, 60_000);
    },
  });
  useEffect(() => () => {
    Object.values(revealTimers.current).forEach((timer) => window.clearTimeout(timer));
  }, []);
  const savePhoto = useMutation({
    mutationFn: () => {
      if (!photoFile) throw new Error('Select a profile photo first.');
      const body = new FormData();
      body.append('photo', photoFile);
      return api('/students/me/photo', { method: 'PUT', body });
    },
    onSuccess: async () => {
      setPhotoFile(null);
      await queryClient.invalidateQueries({ queryKey: ['student-my-profile'] });
    },
  });
  const updateProfileField = (field: keyof ProfileForm, value: string) =>
    setProfileForm((current) => ({ ...current, [field]: value }));
  const studentProfile = profileQuery.data?.profile;
  const completionValues = studentProfile ? [
    profileForm.name,
    profileForm.phone,
    profileForm.fatherName,
    profileForm.motherName,
    profileForm.educationLevel,
    profileForm.educationYear,
    profileForm.currentCourse,
    profileForm.institutionName,
    studentProfile.hasPhoto,
  ] : [];
  const completion = completionValues.length
    ? Math.round((completionValues.filter(Boolean).length / completionValues.length) * 100)
    : 0;
  const isDirty = Boolean(studentProfile && (
    profileForm.name !== studentProfile.user.name
    || profileForm.phone !== (studentProfile.user.phone ?? '')
    || profileForm.fatherName !== (studentProfile.fatherName ?? '')
    || profileForm.motherName !== (studentProfile.motherName ?? '')
    || profileForm.currentEducation !== (studentProfile.currentEducation ?? '')
    || profileForm.educationLevel !== (studentProfile.educationLevel ?? '')
    || profileForm.educationYear !== (studentProfile.educationYear ?? '')
    || profileForm.currentCourse !== (studentProfile.currentCourse ?? '')
    || profileForm.institutionName !== (studentProfile.institutionName ?? '')
    || profileForm.aadhaarNumber.length > 0
    || profileForm.apaarId.length > 0
    || profileForm.piiConsent !== Boolean(studentProfile.piiConsentAt)
  ));

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content profile-page">
      <PageHeader title="My Profile" backTo={roleHomeRoute(user?.role ?? 'STUDENT')} breadcrumbs={['Workspace', 'My Profile']} hasUnsavedChanges={isDirty} />
      <div className="card profile-summary"><h2>{user?.name}</h2><p>{user?.email}</p><p className="muted">{user?.role === 'TUTOR' ? 'Tutor' : user?.role}</p>
        {isStudent && profileQuery.data && <p>Learner category: {profileQuery.data.profile.learnerCategory ? learnerCategoryLabels[profileQuery.data.profile.learnerCategory] : 'Not specified'}</p>}
        {user?.role === 'TUTOR' && tutorProfileQuery.data && <p>Learner category: {tutorProfileQuery.data.tutor.learnerCategory ? learnerCategoryLabels[tutorProfileQuery.data.tutor.learnerCategory] : 'Not specified'}</p>}
        {user?.role === 'TUTOR' && tutorProfileQuery.isLoading && <p className="muted">Loading learner category…</p>}
        {user?.role === 'TUTOR' && tutorProfileQuery.error && <p className="notice notice-error" role="alert">{tutorProfileQuery.error instanceof ApiError ? tutorProfileQuery.error.message : 'Could not load your learner category.'}</p>}
      </div>
      {user?.role === 'TUTOR' && <><TutorSampleProfile /><TutorRatingsPanel /></>}
      {isStudent && <section className="card student-profile-form">
        <h2>Student information</h2>
        <p className="muted">Keep your personal, education, and contact information up to date. Your registered email, Student ID, and organization are read-only.</p>
        {profileQuery.isLoading && <p className="loading">Loading your profile…</p>}
        {profileQuery.error && <p className="notice notice-error" role="alert">{profileQuery.error instanceof ApiError ? profileQuery.error.message : 'Could not load your profile.'}</p>}
        {studentProfile && <>
          <div className="profile-completeness" aria-label={`Profile ${completion}% complete`}>
            <div className="row-between"><strong>Profile completeness</strong><span>{completion}%</span></div>
            <progress max={100} value={completion}>{completion}%</progress>
          </div>
          {completion < 100 && <div className="notice notice-info" role="status">Complete your profile to help your organization keep your student record accurate.</div>}
          <div className="student-photo-editor">
            {photoUrl ? <img src={photoUrl} alt="Your profile" className="student-profile-photo" /> : <div className="student-photo-placeholder" aria-hidden="true">{profileForm.name.slice(0, 1).toUpperCase()}</div>}
            <label className="field"><span>Profile photo (PNG, JPG, WEBP · max 5 MB)</span><input className="input file-input" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)} /></label>
            <Button disabled={!photoFile || savePhoto.isPending} onClick={() => savePhoto.mutate()}>{savePhoto.isPending ? 'Uploading…' : 'Upload photo'}</Button>
          </div>
          <div className="form-grid">
            <label className="field"><span>Student full name</span><input className="input" required maxLength={120} value={profileForm.name} onChange={(event) => updateProfileField('name', event.target.value)} /></label>
            <label className="field"><span>Student ID (read-only)</span><input className="input" value={studentProfile.studentId} readOnly /></label>
            <label className="field"><span>Organization (read-only)</span><input className="input" value={studentProfile.organization.name} readOnly /></label>
            <label className="field"><span>Registered email (read-only)</span><input className="input" type="email" value={studentProfile.user.email} readOnly /></label>
            <label className="field"><span>Student mobile number (+91)</span><input className="input" type="tel" maxLength={20} placeholder="+91 98765 43210" value={profileForm.phone} onChange={(event) => updateProfileField('phone', event.target.value)} onBlur={(event) => {
              const value = event.currentTarget.value.trim();
              if (/^\d{10}$/.test(value)) updateProfileField('phone', `+91 ${value}`);
            }} /></label>
            <label className="field"><span>Father's name</span><input className="input" maxLength={120} value={profileForm.fatherName} onChange={(event) => updateProfileField('fatherName', event.target.value)} /></label>
            <label className="field"><span>Mother's name</span><input className="input" maxLength={120} value={profileForm.motherName} onChange={(event) => updateProfileField('motherName', event.target.value)} /></label>
            <label className="field"><span>Current education level</span><select className="input" value={profileForm.educationLevel} onChange={(event) => updateProfileField('educationLevel', event.target.value)}>
              <option value="">Select education level</option>
              <option value="SCHOOL">School</option><option value="DIPLOMA">Diploma</option>
              <option value="UG">Undergraduate</option><option value="PG">Postgraduate</option><option value="OTHER">Other</option>
            </select></label>
            {profileForm.educationLevel === 'SCHOOL'
              ? <label className="field"><span>Class</span><select className="input" value={profileForm.educationYear} onChange={(event) => updateProfileField('educationYear', event.target.value)}>
                <option value="">Select class</option>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={String(index + 1)}>Class {index + 1}</option>)}
              </select></label>
              : <label className="field"><span>Class or year</span><input className="input" maxLength={80} value={profileForm.educationYear} onChange={(event) => updateProfileField('educationYear', event.target.value)} /></label>}
            <label className="field"><span>Course, class details, or branch</span><input className="input" maxLength={160} value={profileForm.currentCourse} onChange={(event) => updateProfileField('currentCourse', event.target.value)} /></label>
            <label className="field"><span>Institution / college</span><input className="input" maxLength={200} value={profileForm.institutionName} onChange={(event) => updateProfileField('institutionName', event.target.value)} /></label>
            <label className="field"><span>Additional education details (optional)</span><input className="input" maxLength={160} value={profileForm.currentEducation} onChange={(event) => updateProfileField('currentEducation', event.target.value)} /></label>
          </div>
          <section className="sensitive-id-fields">
            <h3>Optional identity numbers</h3>
            <p className="muted">Only provide these identifiers if legally permitted and needed. Values are encrypted at rest and shown masked. Never enter them in a comment or message.</p>
            {studentProfile.aadhaarFieldEnabled
              ? <label className="field"><span>Aadhaar number (12 digits)</span><input className="input" inputMode="numeric" autoComplete="off" maxLength={12} value={profileForm.aadhaarNumber} onChange={(event) => updateProfileField('aadhaarNumber', event.target.value.replace(/\D/g, ''))} /></label>
              : <p className="muted">Aadhaar collection is disabled by this organization.</p>}
            <label className="field"><span>APAAR ID (12 digits)</span><input className="input" inputMode="numeric" autoComplete="off" maxLength={12} value={profileForm.apaarId} onChange={(event) => updateProfileField('apaarId', event.target.value.replace(/\D/g, ''))} /></label>
            <p className="muted">For students under 18, confirm that required parent or guardian consent has been obtained. You may withdraw consent; doing so removes stored identifiers.</p>
            <label className="preference-row"><span>I consent to secure storage of these optional identifiers for account verification and administration.</span><input type="checkbox" checked={profileForm.piiConsent} onChange={(event) => setProfileForm((current) => ({ ...current, piiConsent: event.target.checked }))} /></label>
            <div className="row-actions">
              <span>Aadhaar: {revealedIdentifiers.aadhaar ?? studentProfile.aadhaarNumber ?? 'Not provided'}</span>
              {studentProfile.aadhaarNumber && studentProfile.aadhaarFieldEnabled && <Button variant="secondary" disabled={!revealPassword || revealIdentifier.isPending} onClick={() => revealIdentifier.mutate('aadhaar')}>Reveal Aadhaar</Button>}
            </div>
            <div className="row-actions">
              <span>APAAR ID: {revealedIdentifiers.apaar ?? studentProfile.apaarId ?? 'Not provided'}</span>
              {studentProfile.apaarId && <Button variant="secondary" disabled={!revealPassword || revealIdentifier.isPending} onClick={() => revealIdentifier.mutate('apaar')}>Reveal APAAR ID</Button>}
            </div>
            {(studentProfile.aadhaarNumber || studentProfile.apaarId) && <label className="field"><span>Re-enter your password to reveal an identifier (visible for 60 seconds)</span><input className="input" type="password" autoComplete="current-password" value={revealPassword} onChange={(event) => setRevealPassword(event.target.value)} /></label>}
            {studentProfile.isDemoIdentityData && <p className="notice notice-info" role="status">These identifiers are fake demo data and must not be used as real identity numbers.</p>}
            {studentProfile.piiConsentAt && <p className="muted">Consent recorded {new Date(studentProfile.piiConsentAt).toLocaleDateString()}.</p>}
            {revealIdentifier.error && <p className="notice notice-error" role="alert">{revealIdentifier.error instanceof ApiError ? revealIdentifier.error.message : 'Identifier could not be revealed.'}</p>}
          </section>
          {saveProfile.error && <p className="notice notice-error" role="alert">{saveProfile.error instanceof ApiError ? saveProfile.error.message : 'Your profile could not be saved.'}</p>}
          {savePhoto.error && <p className="notice notice-error" role="alert">{savePhoto.error instanceof ApiError ? savePhoto.error.message : 'Your photo could not be uploaded.'}</p>}
          <Button disabled={saveProfile.isPending || !profileForm.name.trim()} onClick={() => saveProfile.mutate()}>{saveProfile.isPending ? 'Saving…' : 'Save student information'}</Button>
        </>}
      </section>}
      {isProfileAdmin && <section className="card student-profile-form">
        <h2>{user?.role === 'ORG_ADMIN' ? 'Organization profile' : 'Administrator profile'}</h2>
        {user?.role === 'ORG_ADMIN' && user.organization?.profileCompleted === false && <p className="notice notice-info" role="status">Complete your organization profile to finish setting up your account.</p>}
        {adminProfileQuery.isLoading && <p className="loading">Loading your profile…</p>}
        {adminProfileQuery.error && <p className="notice notice-error" role="alert">{adminProfileQuery.error instanceof ApiError ? adminProfileQuery.error.message : 'Could not load your profile.'}</p>}
        {adminProfileQuery.data && <>
          <div className="form-grid">
            {user?.role === 'ORG_ADMIN' && <label className="field"><span>Organization name</span><input className="input" required maxLength={160} value={adminForm.organizationName} onChange={(event) => setAdminForm((form) => ({ ...form, organizationName: event.target.value }))} /></label>}
            <label className="field"><span>{user?.role === 'ORG_ADMIN' ? 'Contact person name' : 'Name'}</span><input className="input" required maxLength={120} value={adminForm.name} onChange={(event) => setAdminForm((form) => ({ ...form, name: event.target.value }))} /></label>
            <label className="field">
              <span>Contact number</span>
              <input className="input" type="tel" maxLength={30} value={adminForm.phone} aria-invalid={Boolean(profileFieldError('phone'))} onChange={(event) => setAdminForm((form) => ({ ...form, phone: event.target.value }))} />
              {adminForm.phone.trim() && !profilePhoneIsValid && <span className="field-error">Enter a valid phone number or leave this field empty.</span>}
              {profileFieldError('phone') && <span className="field-error">{profileFieldError('phone')}</span>}
            </label>
            <label className="field">
              <span>Email</span>
              <input className="input" type="email" required maxLength={254} value={adminForm.email} aria-invalid={Boolean(profileFieldError('email'))} onChange={(event) => setAdminForm((form) => ({ ...form, email: event.target.value }))} />
              {!profileEmailIsValid && <span className="field-error">Enter a valid email address.</span>}
              {profileFieldError('email') && <span className="field-error">{profileFieldError('email')}</span>}
            </label>
            {emailChanged && <label className="field">
              <span>Current password (required to change email)</span>
              <input className="input" type="password" autoComplete="current-password" value={adminCurrentPassword} aria-invalid={Boolean(profileFieldError('currentPassword'))} onChange={(event) => setAdminCurrentPassword(event.target.value)} />
              {profileFieldError('currentPassword') && <span className="field-error">{profileFieldError('currentPassword')}</span>}
            </label>}
            <label className="field form-grid-span">
              <span>Address (optional)</span>
              <textarea className="input textarea" maxLength={500} value={adminForm.address} aria-invalid={Boolean(profileFieldError('address'))} onChange={(event) => setAdminForm((form) => ({ ...form, address: event.target.value }))} />
              {profileFieldError('address') && <span className="field-error">{profileFieldError('address')}</span>}
            </label>
            {isPlatformRole(user?.role) && <>
              <label className="field form-grid-span">
                <span>Search qualifications</span>
                <input className="input" value={qualificationSearch} onChange={(event) => setQualificationSearch(event.target.value)} placeholder="Search by qualification" />
              </label>
              <label className="field">
                <span>Qualification</span>
                <select className="input" value={adminForm.qualification} aria-invalid={Boolean(profileFieldError('qualification'))} onChange={(event) => setAdminForm((form) => ({ ...form, qualification: event.target.value, qualificationOther: event.target.value === 'Other' ? form.qualificationOther : '' }))}>
                  <option value="">Select qualification (optional)</option>
                  {filteredQualificationGroups.map((group) => <optgroup label={group.label} key={group.label}>
                    {group.values.map((value) => <option key={value} value={value}>{value}</option>)}
                  </optgroup>)}
                </select>
                {profileFieldError('qualification') && <span className="field-error">{profileFieldError('qualification')}</span>}
              </label>
              {adminForm.qualification === 'Other' && <label className="field">
                <span>Other qualification</span>
                <input className="input" maxLength={120} value={adminForm.qualificationOther} aria-invalid={Boolean(profileFieldError('qualificationOther'))} onChange={(event) => setAdminForm((form) => ({ ...form, qualificationOther: event.target.value }))} />
                {!adminForm.qualificationOther.trim() && <span className="field-error">Enter your qualification.</span>}
                {profileFieldError('qualificationOther') && <span className="field-error">{profileFieldError('qualificationOther')}</span>}
              </label>}
              <div className="field form-grid-span">
                <span>Aadhaar number</span>
                <p className="muted">{adminProfileQuery.data.profile.maskedAadhaar ?? 'No Aadhaar number saved.'}</p>
                {!aadhaarEditing && <Button variant="secondary" onClick={() => setAadhaarEditing(true)}>{adminProfileQuery.data.profile.maskedAadhaar ? 'Edit Aadhaar' : 'Add Aadhaar'}</Button>}
                {aadhaarEditing && <>
                  <div className="button-row">
                    <input className="input" type={aadhaarVisible ? 'text' : 'password'} inputMode="numeric" autoComplete="off" maxLength={12} value={adminForm.aadhaarNumber} aria-invalid={Boolean(profileFieldError('aadhaarNumber'))} onChange={(event) => {
                      setAdminForm((form) => ({ ...form, aadhaarNumber: event.target.value.replace(/\D/g, '').slice(0, 12) }));
                      setClearAadhaar(false);
                    }} aria-label="Aadhaar number" />
                    <Button variant="secondary" onClick={() => setAadhaarVisible((visible) => !visible)}>{aadhaarVisible ? 'Hide' : 'Show'}</Button>
                  </div>
                  {adminForm.aadhaarNumber.length > 0 && !profileAadhaarIsValid && <span className="field-error">Aadhaar number must contain exactly 12 digits.</span>}
                  {profileFieldError('aadhaarNumber') && <span className="field-error">{profileFieldError('aadhaarNumber')}</span>}
                  {adminProfileQuery.data.profile.maskedAadhaar && <label className="preference-row">
                    <span>Remove saved Aadhaar number</span>
                    <input type="checkbox" checked={clearAadhaar} onChange={(event) => {
                      setClearAadhaar(event.target.checked);
                      if (event.target.checked) setAdminForm((form) => ({ ...form, aadhaarNumber: '' }));
                    }} />
                  </label>}
                </>}
              </div>
            </>}
          </div>
          {saveAdminProfile.error && <p className="notice notice-error" role="alert">{saveAdminProfile.error instanceof ApiError ? saveAdminProfile.error.message : 'Your profile could not be saved.'}</p>}
          <Button disabled={saveAdminProfile.isPending || !adminProfileIsValid} onClick={() => saveAdminProfile.mutate()}>{saveAdminProfile.isPending ? 'Saving…' : 'Save profile'}</Button>
          {isPlatformRole(user?.role) && <section className="profile-password-section">
            <h3>Change password</h3>
            <div className="form-grid">
              {([
                ['currentPassword', 'Current password', 'current'],
                ['newPassword', 'New password (minimum 8 characters)', 'next'],
                ['confirmPassword', 'Confirm new password', 'confirm'],
              ] as const).map(([field, label, visibilityKey]) => <label className="field" key={field}>
                <span>{label}</span>
                <div className="button-row">
                  <input className="input" type={passwordVisibility[visibilityKey] ? 'text' : 'password'} autoComplete={field === 'currentPassword' ? 'current-password' : 'new-password'} value={passwordForm[field]} aria-invalid={Boolean(passwordFieldError(field))} onChange={(event) => setPasswordForm((form) => ({ ...form, [field]: event.target.value }))} />
                  <Button variant="secondary" onClick={() => setPasswordVisibility((visibility) => ({ ...visibility, [visibilityKey]: !visibility[visibilityKey] }))}>{passwordVisibility[visibilityKey] ? 'Hide' : 'Show'}</Button>
                </div>
                {passwordFieldError(field) && <span className="field-error">{passwordFieldError(field)}</span>}
              </label>)}
            </div>
            {passwordForm.newPassword.length > 0 && passwordForm.newPassword.length < 8 && <p className="field-error">New password must contain at least 8 characters.</p>}
            {passwordForm.confirmPassword.length > 0 && passwordForm.newPassword !== passwordForm.confirmPassword && <p className="field-error">Passwords do not match.</p>}
            {changeAdminPassword.error && <p className="notice notice-error" role="alert">{changeAdminPassword.error instanceof ApiError ? changeAdminPassword.error.message : 'Your password could not be changed.'}</p>}
            <Button disabled={changeAdminPassword.isPending || !passwordFormIsValid} onClick={() => changeAdminPassword.mutate()}>{changeAdminPassword.isPending ? 'Changing password…' : 'Change password'}</Button>
          </section>}
        </>}
      </section>}
      <section className="card preference-card">
        <h2>Notification preferences</h2>
        <p className="muted">Choose which in-app updates you receive. Email notifications are currently disabled.</p>
        {query.isLoading && <p className="loading">Loading preferences…</p>}
        {query.error && <p className="notice notice-error" role="alert">{query.error instanceof ApiError ? query.error.message : 'Could not load preferences.'}</p>}
        {query.data && <div className="preference-list">{categories.map(([category, label]) => {
          const preference = preferences.find((item) => item.category === category);
          return <label className="preference-row" key={category}><span>{label}</span><input type="checkbox" checked={preference?.enabled ?? true} onChange={(event) => setPreferences((current) => current.map((item) => item.category === category ? { ...item, enabled: event.target.checked } : item))} /></label>;
        })}</div>}
        {save.error && <p className="notice notice-error" role="alert">{save.error instanceof ApiError ? save.error.message : 'Could not save preferences.'}</p>}
        <Button disabled={save.isPending || query.isLoading || Boolean(query.error)} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save preferences'}</Button>
      </section>
      {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
      </section>
    </div>
  );
}
