import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { BrandLogo } from '../components/brand-logo';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

const schema = z.object({
  organizationName: z.string().trim().min(2, 'Enter the organization name'),
  organizationCode: z.string().trim()
    .refine((v) => !v || /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(v), 'Use letters, numbers, and hyphens only (e.g. my-academy)')
    .optional(),
  organizationHeadName: z.string().trim().min(2, 'Enter the organization head name'),
  contactNumber: z.string().trim().min(7, 'Enter a valid contact number'),
  email: z.string().trim().email('Enter a valid email address'),
  address: z.string().trim().min(2, 'Enter the organization address'),
  city: z.string().trim().min(2, 'Enter the city'),
  state: z.string().trim().min(2, 'Enter the state or region'),
  country: z.string().trim().min(2, 'Enter the country'),
  registrationNumber: z.string().trim().optional(),
  website: z.string().trim().url('Enter a valid website URL').or(z.literal('')),
  password: z.string().min(8, 'Use at least 8 characters'),
  makeDefault: z.boolean().optional(),
  acceptedTerms: z.boolean().refine((v) => v === true, 'Accept the Terms and Conditions to continue'),
});
type FormValues = z.infer<typeof schema>;

export function OrganizationRegistrationPage() {
  const [registration, setRegistration] = useState<{ code: string | null; status: string } | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      organizationName: '', organizationCode: '', organizationHeadName: '', contactNumber: '', email: '', address: '',
      city: '', state: '', country: '', registrationNumber: '', website: '', password: '', makeDefault: false, acceptedTerms: false,
    },
  });
  const publicOrganizations = useQuery({
    queryKey: ['public-organizations'],
    queryFn: () => api<{ defaultOrganization: { id: string; name: string } | null }>('/public/organizations'),
  });
  const hasDefaultOrg = Boolean(publicOrganizations.data?.defaultOrganization);
  const mutation = useMutation({
    mutationFn: (values: FormValues) => api<{ organization: { code: string | null; status: string } }>('/organizations/register', {
      method: 'POST',
      body: JSON.stringify({ ...values, makeDefault: hasDefaultOrg ? false : Boolean(values.makeDefault) }),
    }),
    onSuccess: (data) => setRegistration(data.organization),
  });
  const navigate = useNavigate();
  if (registration) {
    const copyCode = async () => {
      if (!registration.code) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(registration.code);
          setCopyMessage('Organization code copied.');
          return;
        }
      } catch {
        // Fallback below for HTTP/LAN origins where navigator.clipboard is restricted.
      }
      try {
        const el = document.createElement('textarea');
        el.value = registration.code;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(el);
        setCopyMessage(copied ? 'Organization code copied.' : 'Copy was unavailable. Select and copy the code above.');
      } catch {
        setCopyMessage('Copy was unavailable. Select and copy the code above.');
      }
    };
    return (
      <section className="narrow-card card">
        <BrandLogo className="registration-logo" />
        <p className="eyebrow">REGISTRATION COMPLETED SUCCESSFULLY</p>
        {registration.status === 'PENDING' ? (
          <>
            <PageHeader title="Registration completed successfully" backTo="/org-admin/login" breadcrumbs={['Organization', 'Registration']} />
            <p className="muted">Your organization is pending Super Admin approval. The Org Admin account will be available after approval.</p>
            <Link className="text-link" to="/super-admin/login">Platform Admin sign in</Link>
          </>
        ) : (
          <>
            <PageHeader title="Registration completed successfully" backTo="/org-admin/login" breadcrumbs={['Organization', 'Registration']} />
            <p className="muted">Save this organization code. You need it each time you sign in to the Org Admin portal.</p>
            <p className="organization-code" aria-label="Organization code">{registration.code}</p>
            {copyMessage && <p className="notice" role="status">{copyMessage}</p>}
            <div className="row-actions">
              <Button variant="secondary" onClick={() => void copyCode()}>Copy code</Button>
              <Button onClick={() => navigate('/org-admin/login')}>Go to login</Button>
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <section className="narrow-card card organization-registration-card">
      <BrandLogo className="registration-logo" />
      <p className="eyebrow">JISHNU LEARNING LABS</p>
      <PageHeader title="Register your organization" backTo="/org-admin/login" breadcrumbs={['Organization', 'Register']} hasUnsavedChanges={form.formState.isDirty} />
      <p className="muted">Register your organization and create its Org Admin account.</p>
      <form className="form-stack" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
        <div className="form-grid">
          <Field label="Organization name" autoComplete="organization" {...form.register('organizationName')} error={form.formState.errors.organizationName?.message} />
          <Field label="Preferred organization code (optional)" placeholder="e.g. my-academy" {...form.register('organizationCode')} error={form.formState.errors.organizationCode?.message} />
          <Field label="Organization head name" autoComplete="name" {...form.register('organizationHeadName')} error={form.formState.errors.organizationHeadName?.message} />
          <Field label="Contact number" type="tel" autoComplete="tel" {...form.register('contactNumber')} error={form.formState.errors.contactNumber?.message} />
          <Field label="Email address" type="email" autoComplete="email" {...form.register('email')} error={form.formState.errors.email?.message} />
          <Field label="Address" autoComplete="street-address" {...form.register('address')} error={form.formState.errors.address?.message} />
          <Field label="City" autoComplete="address-level2" {...form.register('city')} error={form.formState.errors.city?.message} />
          <Field label="State / region" autoComplete="address-level1" {...form.register('state')} error={form.formState.errors.state?.message} />
          <Field label="Country" autoComplete="country-name" {...form.register('country')} error={form.formState.errors.country?.message} />
          <Field label="Registration number (optional)" {...form.register('registrationNumber')} error={form.formState.errors.registrationNumber?.message} />
          <Field label="Website (optional)" type="url" autoComplete="url" {...form.register('website')} error={form.formState.errors.website?.message} />
          <div className="form-grid-span"><Field label="Password for the Org Admin account" type="password" autoComplete="new-password" {...form.register('password')} error={form.formState.errors.password?.message} /></div>
          {!hasDefaultOrg ? (
            <label className="field checkbox-field form-grid-span">
              <input type="checkbox" {...form.register('makeDefault')} />
              <span>Set as default organization (only one organization can be default; self-registered students link here automatically)</span>
            </label>
          ) : (
            <p className="muted form-grid-span">
              Default organization is already configured ({publicOrganizations.data?.defaultOrganization?.name}). Only a Super Admin can change it.
            </p>
          )}
          <div className="form-grid-span">
            <label className="field checkbox-field">
              <input type="checkbox" {...form.register('acceptedTerms')} />
              <span>I accept the Terms and Conditions</span>
            </label>
            {form.formState.errors.acceptedTerms && <p className="field-error" role="alert">{form.formState.errors.acceptedTerms.message}</p>}
          </div>
        </div>
        {mutation.error && <p className="notice notice-error" role="alert">{mutation.error instanceof ApiError ? mutation.error.message : 'Organization registration failed. Please try again.'}</p>}
        <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Registering…' : 'Register organization'}</Button>
      </form>
      <p className="form-foot">Already registered? <Link to="/org-admin/login">Org Admin sign in</Link></p>
    </section>
  );
}
