import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Field } from '../components/field';
import { BrandLogo } from '../components/brand-logo';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';
import { INTRO_LOGIN_SUCCESS_EVENT, LAST_ORGANIZATION_CODE_KEY } from '../lib/brand-config';
import type { Role } from '../types';

const loginSchema = z.object({
  organizationCode: z.string().optional(),
  identifier: z.string().optional(),
  password: z.string().min(1, 'Enter your password'),
});
type Portal = 'student' | 'tutor' | 'org-admin' | 'company' | 'super-admin';
type Props = { portal: Portal };

const portalDetails: Record<Portal, {
  title: string;
  subtitle: string;
  endpoint: string;
  role: Role;
  identifierLabel: string;
  registration?: string;
}> = {
  student: {
    title: 'Your learning starts here.',
    subtitle: 'Sign in with your Student ID and organization code.',
    endpoint: '/auth/students/login',
    role: 'STUDENT',
    identifierLabel: 'Student ID',
    registration: '/student/register',
  },
  tutor: {
    title: 'Welcome to your organization.',
    subtitle: 'Sign in with your organization code and Tutor ID or email.',
    endpoint: '/auth/tutors/login',
    role: 'TUTOR',
    identifierLabel: 'Tutor ID or email',
    registration: '/tutor/register',
  },
  'org-admin': {
    title: 'Manage your organization.',
    subtitle: 'Sign in with your organization code and email.',
    endpoint: '/auth/org-admin/login',
    role: 'ORG_ADMIN',
    identifierLabel: 'Email address',
  },
  company: {
    title: 'Hire certified talent.',
    subtitle: 'Sign in with your organization code and recruiter email.',
    endpoint: '/auth/company/login',
    role: 'COMPANY_PARTNER',
    identifierLabel: 'Email address',
  },
  'super-admin': {
    title: 'Company administration.',
    subtitle: 'Sign in with your Company Super Admin or Company Admin username or email.',
    endpoint: '/auth/super-admin/login',
    role: 'SUPER_ADMIN',
    identifierLabel: 'Username or email',
  },
};

const demoAccounts: Record<Portal, { identifier: string; organizationCode?: string }> = {
  student: { identifier: 'STU-1003', organizationCode: 'jll-demo' },
  tutor: { identifier: 'STF-1001', organizationCode: 'jll-demo' },
  'org-admin': { identifier: 'orgadmin@jll-demo.local', organizationCode: 'jll-demo' },
  company: { identifier: 'hr@partner.local', organizationCode: 'jll-demo' },
  'super-admin': {
    identifier: import.meta.env.VITE_DEMO_SUPER_ADMIN_USERNAME
      ?? import.meta.env.VITE_DEMO_SUPER_ADMIN_EMAIL
      ?? 'JIT_Admin',
  },
};

function routeForRole(role: Role): string {
  if (role === 'SUPER_ADMIN' || role === 'COMPANY_ADMIN') return '/super-admin/dashboard';
  if (role === 'ORG_ADMIN') return '/org-admin';
  if (role === 'COMPANY_PARTNER') return '/company';
  if (role === 'TUTOR') return '/tutor';
  return `/${role.toLowerCase()}`;
}

export function LoginPage({ portal }: Props) {
  const details = portalDetails[portal];
  const [studentLoginType, setStudentLoginType] = useState<'organization' | 'self'>('organization');
  const selfStudentLogin = portal === 'student' && studentLoginType === 'self';
  const identifierLabel = selfStudentLogin ? 'Student ID or email' : details.identifierLabel;
  const subtitle = selfStudentLogin
    ? 'Sign in with your Student ID or email. No organization code is needed.'
    : details.subtitle;
  const demoAccount = demoAccounts[portal];
  const demoPassword = (portal === 'super-admin'
    ? import.meta.env.VITE_DEMO_SUPER_ADMIN_PASSWORD
    : import.meta.env.VITE_DEMO_PASSWORD) ?? '';
  const showDemoCredentials = import.meta.env.DEV
    && import.meta.env.VITE_SHOW_DEMO_LOGINS === 'true'
    && Boolean(demoPassword);
  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema.superRefine((values, context) => {
      if (portal !== 'super-admin' && portal !== 'tutor' && !selfStudentLogin && !values.organizationCode?.trim()) {
        context.addIssue({ code: 'custom', path: ['organizationCode'], message: 'Enter your organization code' });
      }
      if (!values.identifier?.trim()) {
        context.addIssue({ code: 'custom', path: ['identifier'], message: `Enter your ${identifierLabel.toLowerCase()}` });
      } else if (portal === 'org-admin' && !z.string().email().safeParse(values.identifier).success) {
        context.addIssue({ code: 'custom', path: ['identifier'], message: 'Enter a valid email address' });
      }
    })),
    defaultValues: { organizationCode: '', identifier: '', password: '' },
  });
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const returnTo = (() => {
    const param = new URLSearchParams(location.search).get('returnTo');
    if (param && param.startsWith('/')) return param;
    const stateTarget = typeof location.state === 'object' && location.state && 'returnTo' in location.state
      ? String((location.state as { returnTo?: string }).returnTo)
      : null;
    if (stateTarget && stateTarget.startsWith('/')) return stateTarget;
    return null;
  })();
  const [sessionNotice, setSessionNotice] = useState<string | null>(() => {
    try {
      const value = window.sessionStorage.getItem('jll:session-expired-reason');
      if (value) window.sessionStorage.removeItem('jll:session-expired-reason');
      return value;
    } catch {
      return null;
    }
  });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof loginSchema>) => {
      const body: Record<string, string> = { password: values.password };
      if (portal !== 'super-admin' && values.organizationCode) body.organizationCode = values.organizationCode;
      if (portal === 'student' && values.identifier) body.studentId = values.identifier;
      else if (portal === 'tutor' && values.identifier) body.identifier = values.identifier;
      else if (portal === 'super-admin' && values.identifier) body.identifier = values.identifier;
      else if (values.identifier) body.email = values.identifier;
      return api<{ user: { role: Role; mustChangePassword: boolean } }>(details.endpoint, { method: 'POST', body: JSON.stringify(body) });
    },
    onSuccess: async (data, values) => {
      if (portal !== 'super-admin' && values.organizationCode) {
        try {
          window.localStorage.setItem(LAST_ORGANIZATION_CODE_KEY, values.organizationCode.trim());
        } catch {
          // Remembering an organization is optional when storage is unavailable.
        }
      }
      await queryClient.setQueryData(['me'], data.user);
      setSessionNotice(null);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      window.dispatchEvent(new Event(INTRO_LOGIN_SUCCESS_EVENT));
      const destination = data.user.mustChangePassword ? '/change-password' : routeForRole(data.user.role);
      navigate(destination, { replace: true });
    },
  });
  const submit = form.handleSubmit((values) => mutation.mutate(values));
  return (
    <section className="auth-layout">
      <div className="auth-story">
        <div className="auth-brand-card"><BrandLogo className="auth-logo" /></div>
        <p className="eyebrow">JISHNU LEARNING LABS</p>
        <h1>{details.title}</h1>
        <p>{subtitle}</p>
        <div className="story-rule" />
        <p className="story-note">A focused place to learn, practice, and move forward.</p>
      </div>
      <form className="card auth-card" onSubmit={submit}>
        <nav className="portal-switcher" aria-label="Choose portal">
          <Link className={portal === 'student' ? 'active' : ''} to={`/student/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Student</Link>
          <Link className={portal === 'tutor' ? 'active' : ''} to={`/tutor/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Tutor</Link>
          <Link className={portal === 'org-admin' ? 'active' : ''} to={`/org-admin/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Org Admin</Link>
          <Link className={portal === 'company' ? 'active' : ''} to={`/company/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Recruiters</Link>
          <Link className={portal === 'super-admin' ? 'active' : ''} to={`/super-admin/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Company</Link>
        </nav>
        <div>
          <p className="eyebrow">{portal === 'super-admin' ? 'COMPANY PORTAL' : portal === 'company' ? 'RECRUITERS PORTAL' : `${portal.toUpperCase().replace('-', ' ')} PORTAL`}</p>
          <h2>Sign in</h2>
        </div>
        {sessionNotice && <p className="notice notice-warning" role="status">{sessionNotice}</p>}
        {showDemoCredentials && (
          <details className="demo-credentials" aria-label="Development demo credentials">
            <summary className="demo-credentials-summary">
              <span>Demo account ({demoAccount.identifier})</span>
              <Button
                type="button"
                variant="secondary"
                onClick={(event) => {
                  event.preventDefault();
                  if (portal === 'student') setStudentLoginType('organization');
                  form.setValue('organizationCode', demoAccount.organizationCode ?? '');
                  form.setValue('identifier', demoAccount.identifier);
                  form.setValue('password', demoPassword);
                }}
              >
                Fill demo credentials
              </Button>
            </summary>
            <div className="demo-credentials-body">
              {portal !== 'super-admin' && <p><strong>Organization code:</strong> {demoAccount.organizationCode}</p>}
              <p><strong>{identifierLabel}:</strong> {demoAccount.identifier}</p>
              <p><strong>Password:</strong> {demoPassword}</p>
            </div>
          </details>
        )}
        {portal === 'student' && (
          <div className="login-mode-toggle" role="group" aria-label="Student account type">
            <button
              type="button"
              className={`tab-button${studentLoginType === 'organization' ? ' active' : ''}`}
              onClick={() => {
                setStudentLoginType('organization');
                form.setValue('organizationCode', '', { shouldValidate: true });
              }}
            >
              Organization Student
            </button>
            <button
              type="button"
              className={`tab-button${studentLoginType === 'self' ? ' active' : ''}`}
              onClick={() => {
                setStudentLoginType('self');
                form.setValue('organizationCode', 'SELF', { shouldValidate: true });
              }}
            >
              Independent Learner
            </button>
          </div>
        )}
        {portal !== 'super-admin' && !selfStudentLogin && (
          <Field
            label={portal === 'tutor' ? 'Organization Code (optional for independent tutors)' : 'Organization Code'}
            placeholder="e.g. jll-demo"
            autoComplete="organization"
            {...form.register('organizationCode')}
            error={form.formState.errors.organizationCode?.message}
          />
        )}
        {selfStudentLogin && (
          <p className="muted login-helper-note">Signing in as an independent learner — no organization code required.</p>
        )}
        <Field
          label={identifierLabel}
          type={portal === 'org-admin' || portal === 'company' ? 'email' : 'text'}
          autoComplete="username"
          {...form.register('identifier')}
          error={form.formState.errors.identifier?.message}
        />
        <Field label="Password" type="password" autoComplete="current-password" {...form.register('password')} error={form.formState.errors.password?.message} />
        {mutation.error && <p className="notice notice-error" role="alert">{mutation.error instanceof ApiError ? mutation.error.message : 'Unable to sign in. Please try again.'}</p>}
        <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Signing in…' : 'Sign in'}</Button>
        {details.registration && !selfStudentLogin && <p className="form-foot">New to the organization? <Link to={details.registration}>Register as {portal}</Link></p>}
        <p className="form-foot"><Link to="/organizations/register">Register a new organization</Link> · <Link to="/companies/register">Company registration</Link> · <Link to="/recruiters/register">Recruiter registration</Link></p>
      </form>
    </section>
  );
}
