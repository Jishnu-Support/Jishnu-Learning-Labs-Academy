import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BrandLogo } from '../components/brand-logo';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type Props = {
  mode?: 'company' | 'recruiter';
};

export function CompanyRegistrationPage({ mode = 'company' }: Props) {
  const isRecruiter = mode === 'recruiter';
  const [form, setForm] = useState({
    organizationCode: '',
    name: '',
    address: '',
    industry: '',
    website: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    description: '',
    experienceRequired: '',
    certificateRequired: true,
  });
  const [validationError, setValidationError] = useState('');
  const [registeredName, setRegisteredName] = useState('');

  const mutation = useMutation({
    mutationFn: () => api<{ company: { name: string }; organization: { name: string; code: string | null } }>(
      '/company-placement/public/register',
      {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          address: form.address.trim() || undefined,
          industry: form.industry.trim() || undefined,
          website: form.website.trim() || undefined,
          contactName: form.contactName.trim(),
          contactEmail: form.contactEmail.trim(),
          contactPhone: form.contactPhone.trim() || undefined,
          description: form.description.trim() || undefined,
          organizationCode: isRecruiter ? (form.organizationCode.trim() || undefined) : undefined,
          experienceRequired: isRecruiter ? (form.experienceRequired.trim() || undefined) : undefined,
          certificateRequired: form.certificateRequired,
        }),
      },
    ),
    onSuccess: (res) => {
      setValidationError('');
      setRegisteredName(res.company.name);
      setForm({
        organizationCode: '',
        name: '',
        address: '',
        industry: '',
        website: '',
        contactName: '',
        contactEmail: '',
        contactPhone: '',
        description: '',
        experienceRequired: '',
        certificateRequired: true,
      });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setRegisteredName('');
    setValidationError('');

    if (isRecruiter) {
      if (!form.contactName.trim() || !form.name.trim() || !form.contactEmail.trim() || !form.contactPhone.trim()) {
        setValidationError('Please fill in the required fields.');
        return;
      }
    } else if (
      !form.name.trim() ||
      !form.address.trim() ||
      !form.contactName.trim() ||
      !form.industry.trim() ||
      !form.contactEmail.trim() ||
      !form.contactPhone.trim() ||
      !form.description.trim()
    ) {
      setValidationError('Please fill in the required fields.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
      setValidationError('Please enter a valid email address.');
      return;
    }

    mutation.mutate();
  };

  return (
    <section className="auth-layout">
      <div className="auth-story">
        <div className="auth-brand-card"><BrandLogo className="auth-logo" /></div>
        <p className="eyebrow">{isRecruiter ? 'CAMPUS RECRUITMENT & TALENT' : 'COMPANY PLACEMENT PARTNER'}</p>
        <h1>{isRecruiter ? 'Register as a Recruiter for campus hiring.' : 'Register your company with Jishnu Learning Labs.'}</h1>
        <p>
          {isRecruiter
            ? 'Connect with certified graduates, specify role experience requirements, and shortlist candidates directly.'
            : 'Partner with our learning organizations to discover job-ready, certified talent across domains.'}
        </p>
        <div className="story-rule" />
        <p className="story-note">
          {isRecruiter ? (
            <>Registering a company profile instead? <Link to="/companies/register">Company registration</Link></>
          ) : (
            <>Registering as an individual recruiter? <Link to="/recruiters/register">Recruiter registration</Link></>
          )}
        </p>
      </div>
      <form className="card auth-card" noValidate onSubmit={handleSubmit}>
        <div>
          <p className="eyebrow">{isRecruiter ? 'RECRUITER REGISTRATION' : 'COMPANY REGISTRATION'}</p>
          <h2>{isRecruiter ? 'Recruiter Details' : 'Company Details'}</h2>
        </div>
        {registeredName && (
          <div className="credential-notice" role="status">
            <strong>Your registration has been registered successfully</strong>
            <span>{registeredName} has been submitted for review.</span>
          </div>
        )}
        {isRecruiter ? (
          <>
            <div className="form-grid">
              <label className="field">
                <span>Recruiter Name</span>
                <input className="input" value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Full name" />
              </label>
              <label className="field">
                <span>Company Name</span>
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Acme Tech Solutions" />
              </label>
              <label className="field">
                <span>Recruiter Email</span>
                <input className="input" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
              </label>
              <label className="field">
                <span>Recruiter Contact Number</span>
                <input className="input" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
              </label>
              <label className="field">
                <span>Organization Code (optional)</span>
                <input className="input" value={form.organizationCode} onChange={(e) => setForm({ ...form, organizationCode: e.target.value })} placeholder="e.g. jll-demo" />
              </label>
              <label className="field">
                <span>Experience Required</span>
                <input className="input" value={form.experienceRequired} onChange={(e) => setForm({ ...form, experienceRequired: e.target.value })} placeholder="e.g. Fresher / 1+ yr" />
              </label>
            </div>
            <label className="field">
              <span>Hiring Needs &amp; Roles</span>
              <textarea className="input textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            <label className="course-instructor-option">
              <input type="checkbox" checked={form.certificateRequired} onChange={(e) => setForm({ ...form, certificateRequired: e.target.checked })} />
              <span>Require verified course completion certificate</span>
            </label>
          </>
        ) : (
          <>
            <label className="field">
              <span>Company Name</span>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Acme Tech Solutions" />
            </label>
            <label className="field">
              <span>Address</span>
              <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street, City, State" />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Contact Person Name</span>
                <input className="input" value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
              </label>
              <label className="field">
                <span>Industry Served</span>
                <input className="input" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} placeholder="e.g. Software / IT" />
              </label>
              <label className="field">
                <span>Company Email</span>
                <input className="input" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
              </label>
              <label className="field">
                <span>Company Contact Number</span>
                <input className="input" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
              </label>
            </div>
            <label className="field">
              <span>Company Description</span>
              <textarea className="input textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
          </>
        )}
        {(validationError || mutation.error) && (
          <p className="notice notice-error" role="alert">
            {validationError || (mutation.error instanceof ApiError ? mutation.error.message : 'Unable to complete registration.')}
          </p>
        )}
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Submitting…' : isRecruiter ? 'Register Recruiter' : 'Register Company'}
        </Button>
        <p className="form-foot"><Link to="/company/login">Back to login</Link></p>
      </form>
    </section>
  );
}
