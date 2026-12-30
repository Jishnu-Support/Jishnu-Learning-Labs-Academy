import { isPlatformRole } from '../types';
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, Eye, GripVertical, Image, LayoutList, Megaphone,
  Plus, Search, Settings2, ToggleLeft, ToggleRight, Upload, X,
} from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type Tab = 'fields' | 'courses' | 'ads';
type LearnerCategory = 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
type FieldType = 'SHORT_TEXT' | 'LONG_TEXT' | 'EMAIL' | 'PHONE' | 'NUMBER' | 'DROPDOWN' | 'RADIO' | 'CHECKBOX' | 'DATE' | 'FILE_UPLOAD';

type CustomField = {
  id: string;
  key: string;
  label: string;
  description: string;
  placeholder: string;
  type: FieldType;
  options: string[];
  required: boolean;
  enabled: boolean;
  displayOrder: number;
  learnerCategory: LearnerCategory | null;
  isSystem: boolean;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
};

type Course = {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  category: string;
  status: string;
  learnerCategory?: LearnerCategory;
  eligibleLearnerCategories?: LearnerCategory[];
  organization?: { id?: string; name: string; code: string };
};

type Visibility = {
  id: string;
  courseId: string;
  learnerCategory: LearnerCategory;
  enabled: boolean;
  displayOrder: number;
  course: Course;
};

type Advertisement = {
  id: string;
  courseId: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  bannerUrl?: string | null;
  offerType: 'SPECIAL_COURSE_OFFER' | 'LIMITED_TIME_DISCOUNT' | 'NEW_COURSE_LAUNCH' | 'EARLY_BIRD_OFFER' | 'PROMOTIONAL_ANNOUNCEMENT';
  originalPrice: number | null;
  offerPrice: number | null;
  discountPercent: number | null;
  startAt: string;
  expiresAt: string;
  audience: 'ALL' | LearnerCategory;
  ctaText: string;
  status: 'DRAFT' | 'PUBLISHED' | 'EXPIRED' | 'UNPUBLISHED';
  course: Course;
};

type RegistrationCourseDraft = {
  code: string;
  title: string;
  description: string;
  category: string;
  plannedHours: string;
  registrationMonthlyFee: string;
  startDate: string;
  endDate: string;
  instructorId: string;
};

const learnerLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Students',
  COLLEGE: 'College Students',
  PROFESSIONAL: 'Professional',
};

function emptyRegistrationCourse(): RegistrationCourseDraft {
  const start = new Date();
  const end = new Date(start);
  end.setFullYear(end.getFullYear() + 1);
  const dateValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return {
    code: '',
    title: '',
    description: '',
    category: '',
    plannedHours: '1',
    registrationMonthlyFee: '',
    startDate: dateValue(start),
    endDate: dateValue(end),
    instructorId: '',
  };
}

const coreFields = [
  { key: 'name', label: 'Student Name', type: 'SHORT_TEXT', required: true, enabled: true, system: true },
  { key: 'phone', label: 'Mobile Number', type: 'PHONE', required: true, enabled: true, system: true },
  { key: 'email', label: 'Email Address', type: 'EMAIL', required: true, enabled: true, system: true },
  { key: 'learnerCategory', label: 'Student Category', type: 'RADIO', required: true, enabled: true, system: true },
  { key: 'gender', label: 'Gender', type: 'RADIO', required: true, enabled: true, system: false },
  { key: 'aadhaarNumber', label: 'Aadhaar Card', type: 'FILE_UPLOAD', required: true, enabled: true, system: true },
  { key: 'apaarId', label: 'APAAR ID', type: 'SHORT_TEXT', required: false, enabled: true, system: false },
  { key: 'interestedCourseId', label: 'Interested Course', type: 'DROPDOWN', required: true, enabled: true, system: true },
];

const emptyField = {
  key: '',
  label: '',
  description: '',
  placeholder: '',
  type: 'SHORT_TEXT' as FieldType,
  optionsText: '',
  required: false,
  enabled: true,
  displayOrder: 0,
  learnerCategory: '' as '' | LearnerCategory,
};

const emptyAdvertisement = {
  courseId: '',
  title: '',
  shortDescription: '',
  fullDescription: '',
  offerType: 'PROMOTIONAL_ANNOUNCEMENT' as Advertisement['offerType'],
  originalPrice: '',
  offerPrice: '',
  discountPercent: '',
  startAt: '',
  expiresAt: '',
  audience: 'ALL' as Advertisement['audience'],
  ctaText: 'View Course',
  status: 'DRAFT' as Advertisement['status'],
};

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Something went wrong.';
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="customize-field"><span>{label}</span>{children}</label>;
}

function PreviewControl({ field }: { field: { label: string; type: FieldType; options?: string[]; required: boolean; placeholder?: string } }) {
  const options = field.options ?? [];
  if (field.type === 'LONG_TEXT') return <textarea className="input" placeholder={field.placeholder} />;
  if (field.type === 'DROPDOWN') return <select className="input"><option value="">Select</option>{options.map((option) => <option key={option}>{option}</option>)}</select>;
  if (field.type === 'RADIO') return <div className="customize-preview-options">{options.length ? options.map((option) => <label key={option}><input type="radio" name={`preview-${field.label}`} /> {option}</label>) : <><label><input type="radio" name={`preview-${field.label}`} /> Male</label><label><input type="radio" name={`preview-${field.label}`} /> Female</label></>}</div>;
  if (field.type === 'CHECKBOX') return <div className="customize-preview-options">{options.map((option) => <label key={option}><input type="checkbox" /> {option}</label>)}</div>;
  if (field.type === 'DATE') return <input className="input" type="date" />;
  if (field.type === 'FILE_UPLOAD') return <input className="input" type="file" />;
  return <input className="input" type={field.type === 'EMAIL' ? 'email' : field.type === 'PHONE' ? 'tel' : field.type === 'NUMBER' ? 'number' : 'text'} placeholder={field.placeholder} />;
}

export function EditCustomizePage() {
  const { user } = useAuth();
  const role = isPlatformRole(user?.role) ? 'SUPER_ADMIN' : 'ORG_ADMIN';
  const isSuper = isPlatformRole(role);
  const base = isSuper ? '/super-admin/customization' : '/org-admin/customization';
  const backTo = isSuper ? '/super-admin/dashboard' : '/org-admin';
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('fields');
  const [organizationId, setOrganizationId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [fieldDraft, setFieldDraft] = useState({ ...emptyField });
  const [fieldEditorOpen, setFieldEditorOpen] = useState(false);
  const [editingFieldId, setEditingFieldId] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [courseCategory, setCourseCategory] = useState<LearnerCategory>('SCHOOL');
  const [courseSearch, setCourseSearch] = useState('');
  const [courseEditorOpen, setCourseEditorOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState('');
  const [courseDraft, setCourseDraft] = useState<RegistrationCourseDraft>(emptyRegistrationCourse);
  const [adEditorOpen, setAdEditorOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState('');
  const [adDraft, setAdDraft] = useState({ ...emptyAdvertisement });
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [adPreviewOpen, setAdPreviewOpen] = useState(false);

  const organizationParams = isSuper && organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
  const courseScopeReady = !isSuper || Boolean(organizationId);
  const courseApiBase = isSuper && organizationId
    ? `/super-admin/organizations/${encodeURIComponent(organizationId)}/courses`
    : '/courses';
  const fields = useQuery({
    queryKey: ['customization-fields', role, organizationId],
    queryFn: () => api<{ fields: CustomField[] }>(`${base}/fields${organizationParams}`),
  });
  const visibility = useQuery({
    queryKey: ['customization-course-visibility', role, organizationId],
    queryFn: () => api<{ courses: Visibility[] }>(`${base}/course-visibility${organizationParams}`),
    enabled: courseScopeReady,
  });
  const advertisements = useQuery({
    queryKey: ['customization-advertisements', role, organizationId],
    queryFn: () => api<{ advertisements: Advertisement[] }>(`${base}/advertisements${organizationParams}`),
  });
  const organizations = useQuery({
    queryKey: ['customization-organizations'],
    queryFn: () => api<{ organizations: Array<{ id: string; name: string; code: string }> }>('/super-admin/organizations'),
    enabled: isSuper,
  });
  const courses = useQuery({
    queryKey: ['customization-courses', role, organizationId],
    queryFn: () => api<{ courses: Course[] }>(courseApiBase),
    enabled: courseScopeReady,
  });
  const courseInstructors = useQuery({
    queryKey: ['customization-course-instructors', role, organizationId],
    queryFn: () => api<{ instructors: Array<{ id: string; name: string }> }>(`${courseApiBase}/faculty`),
    enabled: courseEditorOpen && !editingCourseId && courseScopeReady,
  });

  useEffect(() => {
    setNotice('');
    setError('');
    setCourseEditorOpen(false);
    setEditingCourseId('');
  }, [tab, organizationId]);

  const fieldMutation = useMutation({
    mutationFn: () => api(`${base}/fields${organizationParams}`, {
      method: 'POST',
      body: JSON.stringify({
        key: fieldDraft.key,
        label: fieldDraft.label,
        description: fieldDraft.description,
        placeholder: fieldDraft.placeholder,
        type: fieldDraft.type,
        options: ['DROPDOWN', 'RADIO', 'CHECKBOX'].includes(fieldDraft.type)
          ? fieldDraft.optionsText.split(',').map((value) => value.trim()).filter(Boolean)
          : [],
        required: fieldDraft.required,
        enabled: fieldDraft.enabled,
        displayOrder: Number(fieldDraft.displayOrder),
        learnerCategory: fieldDraft.learnerCategory || null,
      }),
    }),
    onSuccess: async () => {
      setFieldEditorOpen(false);
      setEditingFieldId('');
      setFieldDraft({ ...emptyField });
      setNotice(editingFieldId ? 'Custom field updated as draft.' : 'Custom field added as draft.');
      await queryClient.invalidateQueries({ queryKey: ['customization-fields', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const publishField = useMutation({
    mutationFn: ({ id, published }: { id: string; published: boolean }) => api(`${base}/fields/${id}/published${organizationParams}`, {
      method: 'PATCH',
      body: JSON.stringify({ published }),
    }),
    onSuccess: async (_, input) => {
      setNotice(input.published ? 'Registration field published.' : 'Registration field moved to draft.');
      await queryClient.invalidateQueries({ queryKey: ['customization-fields', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const deleteField = useMutation({
    mutationFn: (id: string) => api(`${base}/fields/${id}${organizationParams}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Custom field deleted.');
      await queryClient.invalidateQueries({ queryKey: ['customization-fields', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const setVisibility = useMutation({
    mutationFn: (input: Visibility) => api(`${base}/course-visibility${organizationParams}`, {
      method: 'POST',
      body: JSON.stringify({
        courseId: input.courseId,
        learnerCategory: input.learnerCategory,
        enabled: input.enabled,
        displayOrder: input.displayOrder,
      }),
    }),
    onSuccess: async () => {
      setNotice('Course registration visibility updated.');
      await queryClient.invalidateQueries({ queryKey: ['customization-course-visibility', role, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['registration-options'] });
      await queryClient.invalidateQueries({ queryKey: ['registration-courses'] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const courseMutation = useMutation({
    mutationFn: () => api<{ course: Course }>(
      editingCourseId ? `${courseApiBase}/${editingCourseId}` : courseApiBase,
      {
        method: editingCourseId ? 'PATCH' : 'POST',
        body: JSON.stringify({
          code: courseDraft.code,
          title: courseDraft.title,
          description: courseDraft.description || null,
          category: courseDraft.category,
          ...(editingCourseId ? {} : {
            learnerCategory: courseCategory,
            eligibleLearnerCategories: [courseCategory],
            plannedHours: Number(courseDraft.plannedHours),
            registrationMonthlyFee: Number(courseDraft.registrationMonthlyFee),
            startDate: courseDraft.startDate,
            endDate: courseDraft.endDate,
            minimumAttendancePercent: 75,
            requiresAssessmentPass: false,
            instructorIds: [courseDraft.instructorId],
            registrationVisibilityEnabled: true,
          }),
        }),
      },
    ),
    onSuccess: async () => {
      const wasEditing = Boolean(editingCourseId);
      setCourseEditorOpen(false);
      setEditingCourseId('');
      setCourseDraft(emptyRegistrationCourse());
      setNotice(wasEditing ? 'Course details updated.' : `${learnerLabels[courseCategory]} course added and enabled for registration.`);
      await queryClient.invalidateQueries({ queryKey: ['customization-courses', role, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customization-course-visibility', role, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['registration-options'] });
      await queryClient.invalidateQueries({ queryKey: ['registration-courses'] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const archiveCourse = useMutation({
    mutationFn: (id: string) => api(`${courseApiBase}/${id}/archive`, { method: 'POST' }),
    onSuccess: async () => {
      setNotice('Course archived. Existing registrations and learning records are preserved.');
      await queryClient.invalidateQueries({ queryKey: ['customization-courses', role, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customization-course-visibility', role, organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['registration-options'] });
      await queryClient.invalidateQueries({ queryKey: ['registration-courses'] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const adMutation = useMutation({
    mutationFn: (status: 'DRAFT' | 'PUBLISHED') => {
      const body = new FormData();
      const payload = {
        courseId: adDraft.courseId,
        title: adDraft.title,
        shortDescription: adDraft.shortDescription,
        fullDescription: adDraft.fullDescription,
        offerType: adDraft.offerType,
        originalPrice: adDraft.originalPrice,
        offerPrice: adDraft.offerPrice,
        discountPercent: adDraft.discountPercent,
        startAt: adDraft.startAt ? new Date(adDraft.startAt).toISOString() : '',
        expiresAt: adDraft.expiresAt ? new Date(adDraft.expiresAt).toISOString() : '',
        audience: adDraft.audience,
        ctaText: adDraft.ctaText,
        status,
      };
      Object.entries(payload).forEach(([key, value]) => body.append(key, value == null ? '' : String(value)));
      if (bannerFile) body.append('banner', bannerFile);
      return api(editingAdId
        ? `${base}/advertisements/${editingAdId}${organizationParams}`
        : `${base}/advertisements${organizationParams}`,
      { method: editingAdId ? 'PATCH' : 'POST', body });
    },
    onSuccess: async () => {
      setAdEditorOpen(false);
      setEditingAdId('');
      setAdDraft({ ...emptyAdvertisement });
      setBannerFile(null);
      setNotice(editingAdId ? 'Advertisement updated.' : 'Advertisement created.');
      await queryClient.invalidateQueries({ queryKey: ['customization-advertisements', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const adStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'PUBLISHED' | 'UNPUBLISHED' | 'EXPIRED' }) => api(`${base}/advertisements/${id}/status${organizationParams}`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
    onSuccess: async () => {
      setNotice('Advertisement status updated.');
      await queryClient.invalidateQueries({ queryKey: ['customization-advertisements', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });
  const deleteAd = useMutation({
    mutationFn: (id: string) => api(`${base}/advertisements/${id}${organizationParams}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Advertisement deleted.');
      await queryClient.invalidateQueries({ queryKey: ['customization-advertisements', role, organizationId] });
    },
    onError: (reason) => setError(errorText(reason)),
  });

  const customFields = fields.data?.fields ?? [];
  const visibleCourses = visibility.data?.courses ?? [];
  const allCourses = (courses.data?.courses ?? []).filter((course) =>
    !courseSearch || `${course.title} ${course.code} ${course.category}`.toLowerCase().includes(courseSearch.toLowerCase()));
  const categoryCourses = allCourses.filter((course) =>
    course.eligibleLearnerCategories?.includes(courseCategory) || course.learnerCategory === courseCategory);
  const categoryCourseCounts = Object.fromEntries(
    (['SCHOOL', 'COLLEGE', 'PROFESSIONAL'] as const).map((category) => [
      category,
      (courses.data?.courses ?? []).filter((course) =>
        course.eligibleLearnerCategories?.includes(category) || course.learnerCategory === category).length,
    ]),
  ) as Record<LearnerCategory, number>;
  const previewFields: Array<{ label: string; type: FieldType; required: boolean; placeholder?: string; options: string[] }> = [
    ...coreFields.map((field) => ({
      label: field.label,
      type: field.type as FieldType,
      required: field.required,
      placeholder: '',
      options: field.key === 'learnerCategory' ? ['School Student', 'College Student', 'Professional'] : [],
    })),
    ...customFields.filter((field) => field.enabled).map((field) => ({
      label: field.label,
      type: field.type,
      required: field.required,
      placeholder: field.placeholder,
      options: field.options,
    })),
  ];

  const openFieldEditor = (field?: CustomField) => {
    if (field) {
      setEditingFieldId(field.id);
      setFieldDraft({
        key: field.key,
        label: field.label,
        description: field.description,
        placeholder: field.placeholder,
        type: field.type,
        optionsText: field.options.join(', '),
        required: field.required,
        enabled: field.enabled,
        displayOrder: field.displayOrder,
        learnerCategory: field.learnerCategory ?? '',
      });
    } else {
      setEditingFieldId('');
      setFieldDraft({ ...emptyField });
    }
    setFieldEditorOpen(true);
  };

  const openAdEditor = (ad?: Advertisement) => {
    if (ad) {
      setEditingAdId(ad.id);
      setAdDraft({
        courseId: ad.courseId,
        title: ad.title,
        shortDescription: ad.shortDescription,
        fullDescription: ad.fullDescription,
        offerType: ad.offerType,
        originalPrice: ad.originalPrice == null ? '' : String(ad.originalPrice),
        offerPrice: ad.offerPrice == null ? '' : String(ad.offerPrice),
        discountPercent: ad.discountPercent == null ? '' : String(ad.discountPercent),
        startAt: ad.startAt ? ad.startAt.slice(0, 16) : '',
        expiresAt: ad.expiresAt ? ad.expiresAt.slice(0, 16) : '',
        audience: ad.audience,
        ctaText: ad.ctaText,
        status: ad.status,
      });
    } else {
      setEditingAdId('');
      setAdDraft({ ...emptyAdvertisement });
    }
    setBannerFile(null);
    setAdEditorOpen(true);
  };

  const openCourseEditor = (course?: Course) => {
    setError('');
    if (course) {
      setEditingCourseId(course.id);
      setCourseDraft({
        ...emptyRegistrationCourse(),
        code: course.code,
        title: course.title,
        description: course.description ?? '',
        category: course.category,
      });
    } else {
      setEditingCourseId('');
      setCourseDraft(emptyRegistrationCourse());
    }
    setCourseEditorOpen(true);
  };

  const reorderField = (field: CustomField, direction: -1 | 1) => {
    const ordered = [...customFields].sort((a, b) => a.displayOrder - b.displayOrder);
    const index = ordered.findIndex((item) => item.id === field.id);
    const next = ordered[index + direction];
    if (!next) return;
    const fieldPayload = (item: CustomField) => ({
      key: item.key,
      label: item.label,
      description: item.description,
      placeholder: item.placeholder,
      type: item.type,
      options: item.options,
      required: item.required,
      enabled: item.enabled,
      displayOrder: item.displayOrder,
      learnerCategory: item.learnerCategory,
    });
    void api(`${base}/fields${organizationParams}`, { method: 'POST', body: JSON.stringify({ ...fieldPayload(field), displayOrder: next.displayOrder }) })
      .then(() => api(`${base}/fields${organizationParams}`, { method: 'POST', body: JSON.stringify({ ...fieldPayload(next), displayOrder: field.displayOrder }) }))
      .then(() => queryClient.invalidateQueries({ queryKey: ['customization-fields', role, organizationId] }))
      .catch((reason) => setError(errorText(reason)));
  };

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content customize-page">
        <header className="customize-header">
          <div>
            <PageHeader title="Edit & Customize" backTo={backTo} breadcrumbs={[isSuper ? 'Super Admin' : 'Organization', 'Edit & Customize']} />
            <p className="customize-subtitle">Configure registration, course visibility, and course promotions.</p>
          </div>
          {isSuper && (
            <label className="customize-org-picker">
              <span>Target organization</span>
              <select className="input" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
                <option value="">Platform-wide / all organizations</option>
                {organizations.data?.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
              </select>
            </label>
          )}
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <nav className="customize-tabs" aria-label="Edit and Customize sections">
          <button type="button" className={tab === 'fields' ? 'active' : ''} onClick={() => setTab('fields')}><Settings2 size={17} /> Registration Form Builder</button>
          <button type="button" className={tab === 'courses' ? 'active' : ''} onClick={() => setTab('courses')}><LayoutList size={17} /> Course Dropdown Management</button>
          <button type="button" className={tab === 'ads' ? 'active' : ''} onClick={() => setTab('ads')}><Megaphone size={17} /> Course Ads & Offers</button>
        </nav>
        {tab === 'fields' && (
          <div className="customize-layout">
            <section className="customize-panel">
              <div className="customize-panel-header">
                <div><p className="eyebrow">Registration setup</p><h2>Form fields</h2></div>
                <div className="customize-actions">
                  <Button variant="secondary" onClick={() => setPreviewOpen(true)}><Eye size={16} /> Preview</Button>
                  <Button onClick={() => openFieldEditor()}><Plus size={16} /> Add New Field</Button>
                </div>
              </div>
              {fields.isLoading ? <div className="customize-skeleton">{[1,2,3].map((item) => <div key={item} />)}</div> : (
                <div className="customize-field-list">
                  {coreFields.map((field, index) => (
                    <article className="customize-field-row" key={field.key}>
                      <div className="customize-drag"><GripVertical size={16} /></div>
                      <div className="customize-field-index">{String(index + 1).padStart(2, '0')}</div>
                      <div className="customize-field-copy"><strong>{field.label}</strong><span>{field.type.replaceAll('_', ' ').toLowerCase()} · {field.required ? 'Required' : 'Optional'} · System field</span></div>
                      <span className="customize-status customize-status--published">Enabled</span>
                    </article>
                  ))}
                  {customFields.map((field) => (
                    <article className="customize-field-row" key={field.id}>
                      <div className="customize-drag"><GripVertical size={16} /></div>
                      <div className="customize-field-index">{String(field.displayOrder + 1).padStart(2, '0')}</div>
                      <div className="customize-field-copy"><strong>{field.label}</strong><span>{field.type.replaceAll('_', ' ').toLowerCase()} · {field.required ? 'Required' : 'Optional'} · {field.learnerCategory ? learnerLabels[field.learnerCategory] : 'All categories'}</span></div>
                      <button type="button" className={`customize-toggle ${field.enabled ? 'active' : ''}`} onClick={() => {
                        void api(`${base}/fields${organizationParams}`, {
                          method: 'POST',
                          body: JSON.stringify({
                            key: field.key, label: field.label, description: field.description, placeholder: field.placeholder,
                            type: field.type, options: field.options, required: field.required, enabled: !field.enabled,
                            displayOrder: field.displayOrder, learnerCategory: field.learnerCategory,
                          }),
                        }).then(() => queryClient.invalidateQueries({ queryKey: ['customization-fields', role, organizationId] }))
                          .catch((reason) => setError(errorText(reason)));
                      }}>{field.enabled ? <ToggleRight size={23} /> : <ToggleLeft size={23} />}<span>{field.enabled ? 'Enabled' : 'Disabled'}</span></button>
                      <span className={`customize-status customize-status--${field.status.toLowerCase()}`}>{field.status}</span>
                      <div className="customize-row-actions">
                        <button type="button" title="Move up" onClick={() => reorderField(field, -1)}><ArrowUp size={16} /></button>
                        <button type="button" title="Move down" onClick={() => reorderField(field, 1)}><ArrowDown size={16} /></button>
                        <button type="button" title="Edit field" onClick={() => openFieldEditor(field)}><Settings2 size={16} /></button>
                        <button type="button" title="Delete field" onClick={() => { if (window.confirm(`Delete "${field.label}"? Existing submitted values are preserved until safely removable.`)) deleteField.mutate(field.id); }}><X size={16} /></button>
                        {field.status === 'PUBLISHED'
                          ? <button type="button" title="Move to draft" onClick={() => publishField.mutate({ id: field.id, published: false })}><ToggleLeft size={16} /></button>
                          : <button type="button" title="Publish field" onClick={() => publishField.mutate({ id: field.id, published: true })}><ToggleRight size={16} /></button>}
                      </div>
                    </article>
                  ))}
                  {!customFields.length && <div className="customize-empty-inline">No custom fields yet. Add a field to extend the registration form.</div>}
                </div>
              )}
            </section>
          </div>
        )}
        {tab === 'courses' && (
          <section className="customize-panel">
            <div className="customize-panel-header">
              <div><p className="eyebrow">Registration dropdown</p><h2>Manage Registration Courses</h2></div>
              <div className="customize-course-toolbar">
                <label className="customize-search"><Search size={16} /><input value={courseSearch} onChange={(event) => setCourseSearch(event.target.value)} placeholder={`Search ${learnerLabels[courseCategory].toLowerCase()}`} /></label>
                <Button onClick={() => openCourseEditor()} disabled={!courseScopeReady}><Plus size={16} /> Add Course</Button>
              </div>
            </div>
            <div className="customize-category-tabs">
              {(['SCHOOL', 'COLLEGE', 'PROFESSIONAL'] as const).map((category) => (
                <button type="button" key={category} className={courseCategory === category ? 'active' : ''} onClick={() => setCourseCategory(category)}>
                  {learnerLabels[category]} <span className="customize-tab-count">{categoryCourseCounts[category]}</span>
                </button>
              ))}
            </div>
            {isSuper && !organizationId ? (
              <div className="customize-empty-inline">Select a target organization above to manage its registration courses.</div>
            ) : courses.isLoading || visibility.isLoading ? <div className="customize-skeleton">{[1,2,3].map((item) => <div key={item} />)}</div> : (
              courses.isError || visibility.isError ? <p className="notice notice-error">{errorText(courses.error ?? visibility.error)}</p> : (
              <div className="customize-table-scroll">
                <table className="customize-table">
                  <thead><tr><th>Course</th><th>Subject</th><th>Status</th><th>Registration</th><th>Display order</th><th>Actions</th></tr></thead>
                  <tbody>
                    {categoryCourses.map((course) => {
                      const visibilityRow = visibleCourses.find((item) =>
                        item.courseId === course.id && item.learnerCategory === courseCategory);
                      const isVisible = visibilityRow?.enabled ?? course.status === 'PUBLISHED';
                      return (
                        <tr key={course.id}>
                          <td><strong>{course.title}</strong><small>{course.code}{course.description ? ` · ${course.description}` : ''}</small></td>
                          <td>{course.category}</td>
                          <td>
                            <span className={`customize-status ${course.status === 'ARCHIVED' ? 'customize-status--archived' : isVisible ? 'customize-status--published' : 'customize-status--draft'}`}>
                              {course.status === 'ARCHIVED' ? 'Archived' : isVisible ? 'Active' : 'Inactive'}
                            </span>
                            <small className="customize-course-lifecycle">{course.status.toLowerCase()}</small>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`customize-toggle ${isVisible ? 'active' : ''}`}
                              aria-label={`${isVisible ? 'Disable' : 'Enable'} ${course.title} for ${learnerLabels[courseCategory]}`}
                              disabled={course.status === 'ARCHIVED' || setVisibility.isPending}
                              onClick={() => setVisibility.mutate({
                                id: visibilityRow?.id ?? '',
                                courseId: course.id,
                                learnerCategory: courseCategory,
                                enabled: !isVisible,
                                displayOrder: visibilityRow?.displayOrder ?? 0,
                                course,
                              })}
                            >{isVisible ? <ToggleRight size={23} /> : <ToggleLeft size={23} />}<span>{isVisible ? 'Enabled' : 'Disabled'}</span></button>
                          </td>
                          <td><input
                            className="customize-order-input"
                            type="number"
                            min="0"
                            aria-label={`Display order for ${course.title}`}
                            defaultValue={visibilityRow?.displayOrder ?? 0}
                            disabled={course.status === 'ARCHIVED'}
                            onBlur={(event) => {
                              const displayOrder = Number(event.currentTarget.value);
                              if (displayOrder !== (visibilityRow?.displayOrder ?? 0)) {
                                setVisibility.mutate({
                                  id: visibilityRow?.id ?? '',
                                  courseId: course.id,
                                  learnerCategory: courseCategory,
                                  enabled: isVisible,
                                  displayOrder,
                                  course,
                                });
                              }
                            }}
                          /></td>
                          <td><div className="customize-row-actions">
                            <button type="button" title={`Edit ${course.title}`} aria-label={`Edit ${course.title}`} disabled={course.status === 'ARCHIVED'} onClick={() => openCourseEditor(course)}><Settings2 size={16} /></button>
                            <button type="button" title={`Delete ${course.title}`} aria-label={`Delete ${course.title}`} disabled={course.status === 'ARCHIVED'} onClick={() => {
                              if (window.confirm(`Archive "${course.title}"? It will be removed from future registration forms. Existing registrations and learning records will be preserved.`)) {
                                archiveCourse.mutate(course.id);
                              }
                            }}><X size={16} /></button>
                          </div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!categoryCourses.length && <div className="customize-empty-inline">{courseSearch ? 'No courses match your search.' : `No courses are set up for ${learnerLabels[courseCategory].toLowerCase()} yet.`}</div>}
              </div>
              )
            )}
          </section>
        )}
        {tab === 'ads' && (
          <section className="customize-panel">
            <div className="customize-panel-header">
              <div><p className="eyebrow">Course promotions</p><h2>Course Ads & Offers</h2></div>
              <Button onClick={() => openAdEditor()}><Plus size={16} /> Create Advertisement</Button>
            </div>
            {advertisements.isLoading ? <div className="customize-skeleton">{[1,2,3].map((item) => <div key={item} />)}</div> : (
              advertisements.data?.advertisements.length ? (
                <div className="customize-ad-grid">
                  {advertisements.data.advertisements.map((ad) => (
                    <article className="customize-ad-card" key={ad.id}>
                      <div className="customize-ad-banner">
                        {ad.bannerUrl
                          ? <img src={ad.bannerUrl} alt="" />
                          : <div><Image size={26} /><span>{ad.offerType.replaceAll('_', ' ')}</span></div>}
                      </div>
                      <div className="customize-ad-content">
                        <div className="customize-ad-heading"><div><p className="eyebrow">{ad.course.title}</p><h3>{ad.title}</h3></div><span className={`customize-status customize-status--${ad.status.toLowerCase()}`}>{ad.status}</span></div>
                        <p>{ad.shortDescription}</p>
                        <div className="customize-ad-meta"><span>{ad.offerType.replaceAll('_', ' ')}</span><span>{ad.audience === 'ALL' ? 'All Students' : learnerLabels[ad.audience]}</span><span>{new Date(ad.startAt).toLocaleDateString()} – {new Date(ad.expiresAt).toLocaleDateString()}</span></div>
                        <div className="customize-ad-actions">
                          <button type="button" onClick={() => openAdEditor(ad)}><Settings2 size={15} /> Edit</button>
                          <button type="button" onClick={() => { setEditingAdId(ad.id); setAdDraft({
                            courseId: ad.courseId,
                            title: ad.title,
                            shortDescription: ad.shortDescription,
                            fullDescription: ad.fullDescription,
                            offerType: ad.offerType,
                            originalPrice: ad.originalPrice == null ? '' : String(ad.originalPrice),
                            offerPrice: ad.offerPrice == null ? '' : String(ad.offerPrice),
                            discountPercent: ad.discountPercent == null ? '' : String(ad.discountPercent),
                            startAt: ad.startAt.slice(0, 16),
                            expiresAt: ad.expiresAt.slice(0, 16),
                            audience: ad.audience,
                            ctaText: ad.ctaText,
                            status: ad.status,
                          }); setAdPreviewOpen(true); }}><Eye size={15} /> Preview</button>
                          {ad.status === 'PUBLISHED'
                            ? <button type="button" onClick={() => adStatus.mutate({ id: ad.id, status: 'UNPUBLISHED' })}>Unpublish</button>
                            : <button type="button" onClick={() => adStatus.mutate({ id: ad.id, status: 'PUBLISHED' })}>Publish</button>}
                          <button type="button" onClick={() => { if (window.confirm(`Delete "${ad.title}"?`)) deleteAd.mutate(ad.id); }}>Delete</button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="customize-empty">
                  <div><Megaphone size={26} /></div>
                  <h3>No course advertisements</h3>
                  <p>Create a promotion to display course offers in the Student Portal.</p>
                  <Button onClick={() => openAdEditor()}><Plus size={16} /> Create Advertisement</Button>
                </div>
              )
            )}
          </section>
        )}
        {courseEditorOpen && (
          <div className="customize-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCourseEditorOpen(false); }}>
            <aside className="customize-drawer" role="dialog" aria-modal="true" aria-label="Registration course editor">
              <div className="customize-drawer-header">
                <div><p className="eyebrow">{learnerLabels[courseCategory]} registration</p><h2>{editingCourseId ? 'Edit Course' : 'Add Course'}</h2></div>
                <button type="button" onClick={() => setCourseEditorOpen(false)} aria-label="Close"><X size={20} /></button>
              </div>
              <form className="customize-drawer-body" onSubmit={(event) => {
                event.preventDefault();
                if (!courseDraft.title.trim() || !courseDraft.code.trim() || !courseDraft.category.trim()) {
                  setError('Enter a course name, course code, and subject.');
                  return;
                }
                if (!editingCourseId && (!courseDraft.instructorId || !courseDraft.startDate || !courseDraft.endDate)) {
                  setError('Choose an active Tutor and course dates.');
                  return;
                }
                if (!editingCourseId && Number(courseDraft.plannedHours) < 1) {
                  setError('Planned hours must be at least one.');
                  return;
                }
                if (!editingCourseId && Number(courseDraft.registrationMonthlyFee) <= 0) {
                  setError('Enter a registration fee greater than zero.');
                  return;
                }
                if (courseDraft.startDate && courseDraft.endDate < courseDraft.startDate) {
                  setError('End date must be on or after the start date.');
                  return;
                }
                setError('');
                courseMutation.mutate();
              }}>
                <div className="customize-form-grid">
                  <Field label="Course name"><input className="input" required maxLength={160} value={courseDraft.title} onChange={(event) => {
                    const title = event.target.value;
                    setCourseDraft((current) => ({
                      ...current,
                      title,
                      ...(!editingCourseId ? { code: title.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) } : {}),
                    }));
                  }} /></Field>
                  <Field label="Course code"><input className="input" required minLength={2} maxLength={24} pattern="[A-Z0-9][A-Z0-9-]*" value={courseDraft.code} onChange={(event) => setCourseDraft((current) => ({ ...current, code: event.target.value.toUpperCase() }))} /></Field>
                  <Field label="Subject"><input className="input" required maxLength={100} value={courseDraft.category} onChange={(event) => setCourseDraft((current) => ({ ...current, category: event.target.value }))} placeholder="e.g. Mathematics" /></Field>
                  <label className="customize-field customize-form-span"><span>Description (optional)</span><textarea className="input" maxLength={5000} value={courseDraft.description} onChange={(event) => setCourseDraft((current) => ({ ...current, description: event.target.value }))} /></label>
                  {!editingCourseId && <>
                    <Field label="Assigned Tutor">
                      <select className="input" required value={courseDraft.instructorId} onChange={(event) => setCourseDraft((current) => ({ ...current, instructorId: event.target.value }))}>
                        <option value="">Select an active Tutor</option>
                        {courseInstructors.data?.instructors.map((instructor) => <option key={instructor.id} value={instructor.id}>{instructor.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Planned hours"><input className="input" type="number" min="1" max="10000" required value={courseDraft.plannedHours} onChange={(event) => setCourseDraft((current) => ({ ...current, plannedHours: event.target.value }))} /></Field>
                    <Field label="Registration fee"><input className="input" type="number" min="0.01" step="0.01" required value={courseDraft.registrationMonthlyFee} onChange={(event) => setCourseDraft((current) => ({ ...current, registrationMonthlyFee: event.target.value }))} /></Field>
                    <Field label="Course start date"><input className="input" type="date" required value={courseDraft.startDate} onChange={(event) => setCourseDraft((current) => ({ ...current, startDate: event.target.value }))} /></Field>
                    <Field label="Course end date"><input className="input" type="date" required value={courseDraft.endDate} onChange={(event) => setCourseDraft((current) => ({ ...current, endDate: event.target.value }))} /></Field>
                  </>}
                </div>
                {!editingCourseId && courseInstructors.isError && <p className="notice notice-error">{errorText(courseInstructors.error)}</p>}
                {!editingCourseId && !courseInstructors.isLoading && !courseInstructors.data?.instructors.length && <p className="notice notice-error">Add and approve a Tutor in this organization before adding a course.</p>}
                {courseMutation.error && <p className="notice notice-error">{errorText(courseMutation.error)}</p>}
                {error && <p className="notice notice-error" role="alert">{error}</p>}
                <div className="customize-drawer-footer">
                  <button type="button" className="customize-button customize-button--secondary" onClick={() => setCourseEditorOpen(false)}>Cancel</button>
                  <button type="submit" className="customize-button customize-button--primary" disabled={courseMutation.isPending || (!editingCourseId && (!courseInstructors.data?.instructors.length || courseInstructors.isLoading))}>{courseMutation.isPending ? 'Saving...' : editingCourseId ? 'Save changes' : 'Add and enable course'}</button>
                </div>
              </form>
            </aside>
          </div>
        )}
        {fieldEditorOpen && (
          <div className="customize-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFieldEditorOpen(false); }}>
            <aside className="customize-drawer" role="dialog" aria-modal="true" aria-label="Custom field editor">
              <div className="customize-drawer-header"><div><p className="eyebrow">Registration field</p><h2>{editingFieldId ? 'Edit custom field' : 'Add new field'}</h2></div><button type="button" onClick={() => setFieldEditorOpen(false)} aria-label="Close"><X size={20} /></button></div>
              <form className="customize-drawer-body" onSubmit={(event) => { event.preventDefault(); if (!fieldDraft.key || !fieldDraft.label) { setError('Enter a field key and label.'); return; } fieldMutation.mutate(); }}>
                <div className="customize-form-grid">
                  <Field label="Stable field key"><input className="input" value={fieldDraft.key} onChange={(event) => setFieldDraft((current) => ({ ...current, key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))} placeholder="school_name" disabled={Boolean(editingFieldId)} /></Field>
                  <Field label="Field label"><input className="input" value={fieldDraft.label} onChange={(event) => setFieldDraft((current) => ({ ...current, label: event.target.value }))} placeholder="School Name" /></Field>
                  <Field label="Field type"><select className="input" value={fieldDraft.type} onChange={(event) => setFieldDraft((current) => ({ ...current, type: event.target.value as FieldType }))}><option value="SHORT_TEXT">Short Text</option><option value="LONG_TEXT">Long Text</option><option value="EMAIL">Email</option><option value="PHONE">Phone Number</option><option value="NUMBER">Number</option><option value="DROPDOWN">Dropdown</option><option value="RADIO">Radio Button</option><option value="CHECKBOX">Checkbox</option><option value="DATE">Date</option><option value="FILE_UPLOAD">File Upload</option></select></Field>
                  <Field label="Display order"><input className="input" type="number" min="0" value={fieldDraft.displayOrder} onChange={(event) => setFieldDraft((current) => ({ ...current, displayOrder: Number(event.target.value) }))} /></Field>
                  <Field label="Placeholder"><input className="input" value={fieldDraft.placeholder} onChange={(event) => setFieldDraft((current) => ({ ...current, placeholder: event.target.value }))} /></Field>
                  <Field label="Student category"><select className="input" value={fieldDraft.learnerCategory} onChange={(event) => setFieldDraft((current) => ({ ...current, learnerCategory: event.target.value as '' | LearnerCategory }))}><option value="">All categories</option><option value="SCHOOL">School Student</option><option value="COLLEGE">College Student</option><option value="PROFESSIONAL">Professional</option></select></Field>
                  <label className="customize-field customize-form-span"><span>Help text / description</span><textarea className="input" value={fieldDraft.description} onChange={(event) => setFieldDraft((current) => ({ ...current, description: event.target.value }))} /></label>
                  {['DROPDOWN','RADIO','CHECKBOX'].includes(fieldDraft.type) && <label className="customize-field customize-form-span"><span>Options (comma separated)</span><input className="input" value={fieldDraft.optionsText} onChange={(event) => setFieldDraft((current) => ({ ...current, optionsText: event.target.value }))} placeholder="Option A, Option B, Option C" /></label>}
                </div>
                <div className="customize-switches">
                  <button type="button" className={fieldDraft.required ? 'active' : ''} onClick={() => setFieldDraft((current) => ({ ...current, required: !current.required }))}>{fieldDraft.required ? <ToggleRight size={22} /> : <ToggleLeft size={22} />} Required</button>
                  <button type="button" className={fieldDraft.enabled ? 'active' : ''} onClick={() => setFieldDraft((current) => ({ ...current, enabled: !current.enabled }))}>{fieldDraft.enabled ? <ToggleRight size={22} /> : <ToggleLeft size={22} />} Enabled</button>
                </div>
                {fieldMutation.error && <p className="notice notice-error">{errorText(fieldMutation.error)}</p>}
                <div className="customize-drawer-footer"><button type="button" className="customize-button customize-button--secondary" onClick={() => setFieldEditorOpen(false)}>Cancel</button><button type="submit" className="customize-button customize-button--primary" disabled={fieldMutation.isPending}>{fieldMutation.isPending ? 'Saving…' : 'Save as Draft'}</button></div>
              </form>
            </aside>
          </div>
        )}
        {previewOpen && (
          <div className="customize-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewOpen(false); }}>
            <aside className="customize-drawer customize-preview-drawer" role="dialog" aria-modal="true" aria-label="Registration form preview">
              <div className="customize-drawer-header"><div><p className="eyebrow">Live preview</p><h2>Student Registration Form</h2></div><button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close"><X size={20} /></button></div>
              <div className="customize-drawer-body customize-registration-preview">{previewFields.map((field) => <Field key={field.label} label={`${field.label}${field.required ? ' *' : ''}`} ><PreviewControl field={field} /></Field>)}</div>
            </aside>
          </div>
        )}
        {adEditorOpen && (
          <div className="customize-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAdEditorOpen(false); }}>
            <aside className="customize-drawer customize-ad-drawer" role="dialog" aria-modal="true" aria-label="Course advertisement editor">
              <div className="customize-drawer-header"><div><p className="eyebrow">Course promotion</p><h2>{editingAdId ? 'Edit Advertisement' : 'Create Advertisement'}</h2></div><button type="button" onClick={() => setAdEditorOpen(false)} aria-label="Close"><X size={20} /></button></div>
              <form className="customize-drawer-body" onSubmit={(event) => {
                event.preventDefault();
                if (!adDraft.courseId || !adDraft.title || !adDraft.shortDescription || !adDraft.startAt || !adDraft.expiresAt) { setError('Complete the course, title, description, and validity dates.'); return; }
                if (new Date(adDraft.expiresAt) <= new Date(adDraft.startAt)) { setError('Expiry must be after the start date.'); return; }
                adMutation.mutate('PUBLISHED');
              }}>
                <div className="customize-form-grid">
                  <Field label="Course"><select className="input" value={adDraft.courseId} onChange={(event) => setAdDraft((current) => ({ ...current, courseId: event.target.value }))}><option value="">Select course</option>{(courses.data?.courses ?? []).map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select></Field>
                  <Field label="Advertisement title"><input className="input" value={adDraft.title} onChange={(event) => setAdDraft((current) => ({ ...current, title: event.target.value }))} /></Field>
                  <label className="customize-field customize-form-span"><span>Short description</span><textarea className="input" value={adDraft.shortDescription} onChange={(event) => setAdDraft((current) => ({ ...current, shortDescription: event.target.value }))} /></label>
                  <label className="customize-field customize-form-span"><span>Full description</span><textarea className="input" value={adDraft.fullDescription} onChange={(event) => setAdDraft((current) => ({ ...current, fullDescription: event.target.value }))} /></label>
                  <Field label="Offer type"><select className="input" value={adDraft.offerType} onChange={(event) => setAdDraft((current) => ({ ...current, offerType: event.target.value as Advertisement['offerType'] }))}><option value="SPECIAL_COURSE_OFFER">Special Course Offer</option><option value="LIMITED_TIME_DISCOUNT">Limited-Time Discount</option><option value="NEW_COURSE_LAUNCH">New Course Launch</option><option value="EARLY_BIRD_OFFER">Early Bird Offer</option><option value="PROMOTIONAL_ANNOUNCEMENT">Promotional Announcement</option></select></Field>
                  <Field label="Target audience"><select className="input" value={adDraft.audience} onChange={(event) => setAdDraft((current) => ({ ...current, audience: event.target.value as Advertisement['audience'] }))}><option value="ALL">All Students</option><option value="SCHOOL">School Students</option><option value="COLLEGE">College Students</option><option value="PROFESSIONAL">Professionals</option></select></Field>
                  <Field label="Original price"><input className="input" type="number" min="0" value={adDraft.originalPrice} onChange={(event) => setAdDraft((current) => ({ ...current, originalPrice: event.target.value }))} /></Field>
                  <Field label="Offer price"><input className="input" type="number" min="0" value={adDraft.offerPrice} onChange={(event) => setAdDraft((current) => ({ ...current, offerPrice: event.target.value }))} /></Field>
                  <Field label="Discount percentage"><input className="input" type="number" min="0" max="100" value={adDraft.discountPercent} onChange={(event) => setAdDraft((current) => ({ ...current, discountPercent: event.target.value }))} /></Field>
                  <Field label="Start date"><input className="input" type="datetime-local" value={adDraft.startAt} onChange={(event) => setAdDraft((current) => ({ ...current, startAt: event.target.value }))} /></Field>
                  <Field label="Expiry date"><input className="input" type="datetime-local" value={adDraft.expiresAt} onChange={(event) => setAdDraft((current) => ({ ...current, expiresAt: event.target.value }))} /></Field>
                  <Field label="Call-to-action text"><input className="input" value={adDraft.ctaText} onChange={(event) => setAdDraft((current) => ({ ...current, ctaText: event.target.value }))} /></Field>
                  <label className="customize-field customize-form-span"><span>Advertisement banner (JPG, PNG or WEBP; up to 5 MB)</span><input className="input" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={(event) => setBannerFile(event.target.files?.[0] ?? null)} /><div className="customize-banner-preview">{bannerFile ? <img src={URL.createObjectURL(bannerFile)} alt="Banner preview" /> : adDraft.title ? <div><Megaphone size={26} /><strong>{adDraft.title}</strong></div> : <div><Upload size={22} /><span>Banner preview</span></div>}</div></label>
                </div>
                {adMutation.error && <p className="notice notice-error">{errorText(adMutation.error)}</p>}
                <div className="customize-drawer-footer"><button type="button" className="customize-button customize-button--secondary" onClick={() => setAdEditorOpen(false)}>Cancel</button><button type="button" className="customize-button customize-button--secondary" disabled={adMutation.isPending} onClick={() => adMutation.mutate('DRAFT')}>Save Draft</button><button type="submit" className="customize-button customize-button--primary" disabled={adMutation.isPending}>{adMutation.isPending ? 'Saving…' : 'Publish Advertisement'}</button></div>
              </form>
            </aside>
          </div>
        )}
        {adPreviewOpen && (
          <div className="customize-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAdPreviewOpen(false); }}>
            <aside className="customize-drawer customize-ad-preview" role="dialog" aria-modal="true" aria-label="Advertisement preview">
              <div className="customize-drawer-header"><div><p className="eyebrow">Student preview</p><h2>Course advertisement</h2></div><button type="button" onClick={() => setAdPreviewOpen(false)} aria-label="Close"><X size={20} /></button></div>
              <div className="customize-drawer-body">
                <article className="customize-ad-preview-card"><div className="customize-ad-banner"><div><Megaphone size={28} /><span>{adDraft.offerType.replaceAll('_', ' ')}</span></div></div><div><p className="eyebrow">{adDraft.audience === 'ALL' ? 'All Students' : learnerLabels[adDraft.audience]}</p><h2>{adDraft.title}</h2><p>{adDraft.shortDescription}</p>{adDraft.offerPrice && <strong>{adDraft.offerPrice}</strong>}<p>{adDraft.fullDescription}</p><Button>{adDraft.ctaText}</Button></div></article>
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
