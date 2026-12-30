import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { SuperAdminPeopleTabs } from '../components/super-admin-people-tabs';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

const createOrganizationSchema = z.object({
  organizationName: z.string().trim().min(2, 'Enter the organization name').max(160),
  organizationId: z.string().trim().min(2, 'Enter the organization ID').max(64)
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value), 'Use letters, numbers, and single hyphens only'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  email: z.string().trim().email('Enter a valid email address').max(254),
  description: z.string().trim().min(1, 'Enter a description').max(2000),
  offeredCourses: z.object({
    catalogCourseIds: z.array(z.string()).max(100),
    customCourses: z.array(z.object({
      name: z.string().trim().min(2).max(160),
      category: z.enum(['SCHOOL', 'COLLEGE', 'PROFESSIONAL']),
      description: z.string().trim().max(5000).optional(),
      durationHours: z.number().int().min(1).max(10000).optional(),
    })),
  }).superRefine((value, context) => {
    if (value.catalogCourseIds.length + value.customCourses.length === 0) {
      context.addIssue({ code: 'custom', message: 'Select at least one course', path: ['catalogCourseIds'] });
    }
  }),
});

type CreateOrganizationInput = z.input<typeof createOrganizationSchema>;
type CreateOrganizationValues = z.output<typeof createOrganizationSchema>;
type LearnerCategory = 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
type CatalogCourse = {
  id: string;
  title: string;
  description: string | null;
  learnerCategory: LearnerCategory;
  plannedHours: number;
};
type CustomCourse = CreateOrganizationValues['offeredCourses']['customCourses'][number];
const categoryLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Students',
  COLLEGE: 'College Students',
  PROFESSIONAL: 'Professionals',
};
const learnerCategories: LearnerCategory[] = ['SCHOOL', 'COLLEGE', 'PROFESSIONAL'];

export function CreateOrganizationPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [catalogSearch, setCatalogSearch] = useState('');
  const [customCourseName, setCustomCourseName] = useState('');
  const [customCourseCategory, setCustomCourseCategory] = useState<LearnerCategory | ''>('');
  const [customCourseDescription, setCustomCourseDescription] = useState('');
  const [customCourseDuration, setCustomCourseDuration] = useState('');
  const [customCourseError, setCustomCourseError] = useState('');
  const catalogQuery = useQuery({
    queryKey: ['platform-course-catalog', 'create-organization'],
    queryFn: () => api<{ courses: CatalogCourse[] }>('/super-admin/courses?status=PUBLISHED'),
  });
  const form = useForm<CreateOrganizationInput, undefined, CreateOrganizationValues>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      organizationName: '', organizationId: '', password: '', email: '', description: '',
      offeredCourses: { catalogCourseIds: [], customCourses: [] },
    },
  });
  const selectedCourseIds = useWatch({ control: form.control, name: 'offeredCourses.catalogCourseIds' }) ?? [];
  const selectedCustomCourses = useWatch({ control: form.control, name: 'offeredCourses.customCourses' }) ?? [];
  const catalogByCategory = learnerCategories.reduce<Record<LearnerCategory, CatalogCourse[]>>((grouped, category) => {
    const seen = new Set<string>();
    grouped[category] = (catalogQuery.data?.courses ?? []).filter((course) => {
      if (course.learnerCategory !== category) return false;
      const key = course.title.trim().toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return course.title.toLocaleLowerCase().includes(catalogSearch.trim().toLocaleLowerCase());
    });
    return grouped;
  }, { SCHOOL: [], COLLEGE: [], PROFESSIONAL: [] });
  const catalogById = new Map((catalogQuery.data?.courses ?? []).map((course) => [course.id, course]));
  const selectedCatalogCourses = selectedCourseIds
    .map((id) => catalogById.get(id))
    .filter((course): course is CatalogCourse => Boolean(course));
  const updateCatalogSelection = (courseIds: string[]) => {
    form.setValue('offeredCourses.catalogCourseIds', courseIds, { shouldDirty: true, shouldValidate: true });
  };
  const addCustomCourse = () => {
    const name = customCourseName.trim();
    if (name.length < 2) {
      setCustomCourseError('Enter a course name with at least 2 characters.');
      return;
    }
    if (!customCourseCategory) {
      setCustomCourseError('Choose a course category.');
      return;
    }
    const duplicate = selectedCatalogCourses.some((course) =>
      course.title.trim().toLocaleLowerCase() === name.toLocaleLowerCase()
      && course.learnerCategory === customCourseCategory)
      || selectedCustomCourses.some((course) =>
        course.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase()
        && course.category === customCourseCategory);
    if (duplicate) {
      setCustomCourseError('This course is already selected in that category.');
      return;
    }
    const durationHours = customCourseDuration ? Number(customCourseDuration) : undefined;
    if (durationHours !== undefined && (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 10000)) {
      setCustomCourseError('Duration must be between 1 and 10000 hours.');
      return;
    }
    const customCourse: CustomCourse = {
      name,
      category: customCourseCategory,
      ...(customCourseDescription.trim() ? { description: customCourseDescription.trim() } : {}),
      ...(durationHours !== undefined ? { durationHours } : {}),
    };
    form.setValue('offeredCourses.customCourses', [...selectedCustomCourses, customCourse], {
      shouldDirty: true,
      shouldValidate: true,
    });
    setCustomCourseName('');
    setCustomCourseCategory('');
    setCustomCourseDescription('');
    setCustomCourseDuration('');
    setCustomCourseError('');
  };
  const mutation = useMutation({
    mutationFn: (values: CreateOrganizationValues) => api<{ organization: { id: string }; message: string }>(
      '/super-admin/organizations',
      { method: 'POST', body: JSON.stringify(values) },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['platform-organizations'] });
      form.reset();
    },
  });
  useEffect(() => {
    if (!mutation.isSuccess) return;
    const timer = window.setTimeout(() => navigate('/super-admin/organizations', { replace: true }), 2000);
    return () => window.clearTimeout(timer);
  }, [mutation.isSuccess, navigate]);

  const { user } = useAuth();
  const fieldError = (key: keyof CreateOrganizationValues) => form.formState.errors[key]?.message;

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'SUPER_ADMIN'} />
      <section className="portal-content create-organization-page">
      <p className="eyebrow">SUPER ADMIN PORTAL</p>
      <PageHeader title="Create Organization" backTo="/super-admin/organizations" breadcrumbs={['Dashboard', 'Organizations', 'Create']} hasUnsavedChanges={form.formState.isDirty} />
      <SuperAdminPeopleTabs />
      <p className="muted">Create an active organization and its approved Org Admin account.</p>
      <form className="card form-stack create-organization-form" onSubmit={form.handleSubmit((values) => {
        if (!mutation.isPending) mutation.mutate(values);
      })} noValidate>
        <div className="form-grid">
          <Field label="Organization Name" autoComplete="organization" maxLength={160} aria-invalid={Boolean(fieldError('organizationName'))} {...form.register('organizationName')} error={fieldError('organizationName')} />
          <Field label="Organization ID" autoComplete="off" maxLength={64} aria-invalid={Boolean(fieldError('organizationId'))} {...form.register('organizationId')} error={fieldError('organizationId')} />
          <Field label="Email" type="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(fieldError('email'))} {...form.register('email')} error={fieldError('email')} />
          <Field label="Password" type="password" autoComplete="new-password" maxLength={128} aria-invalid={Boolean(fieldError('password'))} {...form.register('password')} error={fieldError('password')} />
          <label className="field form-grid-span">
            <span>Description about the organization</span>
            <textarea className="input textarea" maxLength={2000} aria-invalid={Boolean(fieldError('description'))} {...form.register('description')} />
            {fieldError('description') && <small className="field-error" role="alert">{fieldError('description')}</small>}
          </label>
        </div>
        <section className="form-grid-span" aria-labelledby="courses-offered-heading">
          <h2 id="courses-offered-heading">Courses Offered</h2>
          <p className="muted">Choose at least one course. Selected catalog courses will be copied into this organization.</p>
          {catalogQuery.isLoading && <p className="loading" role="status">Loading course catalog…</p>}
          {catalogQuery.error && <p className="notice notice-error" role="alert">
            {catalogQuery.error instanceof ApiError ? catalogQuery.error.message : 'The course catalog could not be loaded.'}
          </p>}
          <label className="field">
            <span>Search catalog courses</span>
            <input className="input" value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} />
          </label>
          {learnerCategories.map((category) => {
            const courses = catalogByCategory[category];
            const allSelected = courses.length > 0 && courses.every(({ id }) => selectedCourseIds.includes(id));
            return (
              <fieldset className="card" key={category}>
                <legend>{categoryLabels[category]}</legend>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={courses.length === 0}
                  onClick={() => updateCatalogSelection(allSelected
                    ? selectedCourseIds.filter((id) => !courses.some((course) => course.id === id))
                    : [...new Set([...selectedCourseIds, ...courses.map(({ id }) => id)])])}
                >
                  {allSelected ? 'Deselect all' : 'Select all in category'}
                </Button>
                {courses.length === 0
                  ? <p className="muted">No matching catalog courses.</p>
                  : <div className="form-grid">
                    {courses.map((course) => (
                      <label className="field" key={course.id}>
                        <span className="inline-input">
                          <input
                            type="checkbox"
                            checked={selectedCourseIds.includes(course.id)}
                            onChange={(event) => updateCatalogSelection(event.target.checked
                              ? [...selectedCourseIds, course.id]
                              : selectedCourseIds.filter((id) => id !== course.id))}
                          />
                          {course.title}
                        </span>
                      </label>
                    ))}
                  </div>}
              </fieldset>
            );
          })}
          <section className="card form-stack" aria-labelledby="custom-course-heading">
            <h3 id="custom-course-heading">+ Add custom course</h3>
            <div className="form-grid">
              <label className="field">
                <span>Course name</span>
                <input className="input" value={customCourseName} maxLength={160} onChange={(event) => setCustomCourseName(event.target.value)} />
              </label>
              <label className="field">
                <span>Course category</span>
                <select className="input" value={customCourseCategory} onChange={(event) => setCustomCourseCategory(event.target.value as LearnerCategory | '')}>
                  <option value="">Select category</option>
                  {learnerCategories.map((category) => <option key={category} value={category}>{categoryLabels[category]}</option>)}
                </select>
              </label>
              <label className="field form-grid-span">
                <span>Description (optional)</span>
                <textarea className="input textarea" maxLength={5000} value={customCourseDescription} onChange={(event) => setCustomCourseDescription(event.target.value)} />
              </label>
              <label className="field">
                <span>Duration in hours (optional)</span>
                <input className="input" type="number" min={1} max={10000} value={customCourseDuration} onChange={(event) => setCustomCourseDuration(event.target.value)} />
              </label>
            </div>
            {customCourseError && <p className="field-error" role="alert">{customCourseError}</p>}
            <Button type="button" variant="secondary" onClick={addCustomCourse}>Add custom course to selection</Button>
          </section>
          {(selectedCatalogCourses.length > 0 || selectedCustomCourses.length > 0) && (
            <div className="row-actions" aria-label="Selected courses">
              {selectedCatalogCourses.map((course) => (
                <span className="status-pill" key={course.id}>
                  {course.title} · {categoryLabels[course.learnerCategory]}
                  <Button type="button" variant="ghost" aria-label={`Remove ${course.title}`} onClick={() => updateCatalogSelection(selectedCourseIds.filter((id) => id !== course.id))}>×</Button>
                </span>
              ))}
              {selectedCustomCourses.map((course, index) => (
                <span className="status-pill" key={`${course.category}-${course.name}-${index}`}>
                  {course.name} · {categoryLabels[course.category]}
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove ${course.name}`}
                    onClick={() => form.setValue('offeredCourses.customCourses', selectedCustomCourses.filter((_, courseIndex) => courseIndex !== index), { shouldDirty: true, shouldValidate: true })}
                  >×</Button>
                </span>
              ))}
            </div>
          )}
          {form.formState.errors.offeredCourses?.catalogCourseIds?.message
            && <small className="field-error" role="alert">{form.formState.errors.offeredCourses.catalogCourseIds.message}</small>}
        </section>
        {mutation.error && <p className="notice notice-error" role="alert">
          {mutation.error instanceof ApiError ? mutation.error.message : 'Organization could not be created. Check your connection and try again.'}
        </p>}
        <div className="row-actions">
          <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Add'}</Button>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => navigate('/super-admin/organizations')}>Cancel</Button>
        </div>
      </form>
      {mutation.isSuccess && <div className="dialog-backdrop" role="presentation">
        <section className="dialog card organization-created-dialog" role="dialog" aria-modal="true" aria-labelledby="organization-created-title">
          <CircleCheck className="organization-created-icon" aria-hidden="true" />
          <h2 id="organization-created-title">{mutation.data.message || 'Organization created successfully'}</h2>
          <p className="muted">Returning to the Organizations list…</p>
        </section>
      </div>}
      </section>
    </div>
  );
}
