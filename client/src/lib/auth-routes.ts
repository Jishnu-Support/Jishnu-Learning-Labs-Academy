import type { Role } from '../types';

export function roleHomeRoute(role: Role): string {
  if (role === 'SUPER_ADMIN' || role === 'COMPANY_ADMIN') return '/super-admin/dashboard';
  if (role === 'ORG_ADMIN') return '/org-admin';
  if (role === 'COMPANY_PARTNER') return '/company';
  if (role === 'TUTOR') return '/tutor';
  return '/student';
}

export function loginRouteFor(pathname: string, search = '', includeReturnTo = true): string {
  const returnTo = `${pathname}${search}`;
  const base = pathname.startsWith('/super-admin') ? '/super-admin/login'
    : pathname.startsWith('/org-admin') ? '/org-admin/login'
      : pathname.startsWith('/company') ? '/company/login'
        : pathname.startsWith('/tutor') ? '/tutor/login'
          : '/student/login';
  if (!includeReturnTo) return base;
  const params = new URLSearchParams({ returnTo });
  return `${base}?${params.toString()}`;
}
