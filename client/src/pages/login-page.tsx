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
type Portal = 'student' | 'tutor' | 'org-admin' | 'super-admin';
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
  'super-admin': {
    title: 'Platform administration.',
    subtitle: 'Sign in with your Super Admin username or email.',
    endpoint: '/auth/super-admin/login',
    role: 'SUPER_ADMIN',
    identifierLabel: 'Username or email',
  },
};

const demoAccounts: Record<Portal, { identifier: string; organizationCode?: string }> = {
  student: { identifier: 'STU-1003', organizationCode: 'jll-demo' },
  tutor: { identifier: 'STF-1001', organizationCode: 'jll-demo' },
  'org-admin': { identifier: 'orgadmin@jll-demo.local', organizationCode: 'jll-demo' },
  'super-admin': {
    identifier: import.meta.env.VITE_DEMO_SUPER_ADMIN_USERNAME
      ?? import.meta.env.VITE_DEMO_SUPER_ADMIN_EMAIL
      ?? 'JIT_Admin',
  },
};

function routeForRole(role: Role): string {
  if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
  if (role === 'ORG_ADMIN') return '/org-admin';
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
      if (portal !== 'super-admin' && !selfStudentLogin && !values.organizationCode?.trim()) {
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
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      window.dispatchEvent(new Event(INTRO_LOGIN_SUCCESS_EVENT));
      const destination = data.user.mustChangePassword ? '/change-password' : (returnTo ?? routeForRole(data.user.role));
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
        <div><p className="eyebrow">{portal.toUpperCase().replace('-', ' ')} PORTAL</p><h2>Sign in</h2></div>
        {showDemoCredentials && (
          <section className="demo-credentials" aria-label="Development demo credentials">
            <h3>Development demo account</h3>
            {portal !== 'super-admin' && <p><strong>Organization code:</strong> {demoAccount.organizationCode}</p>}
            <p><strong>{identifierLabel}:</strong> {demoAccount.identifier}</p>
            <p><strong>Password:</strong> {demoPassword}</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (portal === 'student') setStudentLoginType('organization');
                form.setValue('organizationCode', demoAccount.organizationCode ?? '');
                form.setValue('identifier', demoAccount.identifier);
                form.setValue('password', demoPassword);
              }}
            >
              Fill demo credentials
            </Button>
          </section>
        )}
        {portal === 'student' && (
          <label className="field">
            <span>Student account type</span>
            <select
              className="input"
              value={studentLoginType}
              onChange={(event) => {
                const nextType = event.target.value === 'self' ? 'self' : 'organization';
                setStudentLoginType(nextType);
                form.setValue('organizationCode', nextType === 'self' ? 'SELF' : '', { shouldValidate: true });
              }}
            >
              <option value="organization">Organization</option>
              <option value="self">Self / Independent</option>
            </select>
          </label>
        )}
        {portal !== 'super-admin' && !selfStudentLogin && (
          <Field label="Organization Code" autoComplete="organization" {...form.register('organizationCode')} error={form.formState.errors.organizationCode?.message} />
        )}
        <Field
          label={identifierLabel}
          type={portal === 'org-admin' ? 'email' : 'text'}
          autoComplete="username"
          {...form.register('identifier')}
          error={form.formState.errors.identifier?.message}
        />
        <Field label="Password" type="password" autoComplete="current-password" {...form.register('password')} error={form.formState.errors.password?.message} />
        {mutation.error && <p className="notice notice-error" role="alert">{mutation.error instanceof ApiError ? mutation.error.message : 'Unable to sign in. Please try again.'}</p>}
        <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Signing in…' : 'Sign in'}</Button>
        {details.registration && !selfStudentLogin && <p className="form-foot">New to the organization? <Link to={details.registration}>Register as {portal}</Link></p>}
        <p className="form-foot"><Link to="/organizations/register">Register an organization</Link></p>
        <div className="portal-links">
          <Link to="/student/login">Student</Link>
          <Link to="/tutor/login">Tutor</Link>
          <Link to="/org-admin/login">Org Admin</Link>
          <Link to="/super-admin/login">Super Admin</Link>
        </div>
      </form>
    </section>
  );
}
