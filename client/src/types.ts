export type Role = 'STUDENT' | 'TUTOR' | 'ORG_ADMIN' | 'COMPANY_ADMIN' | 'COMPANY_PARTNER' | 'SUPER_ADMIN';
export type AccountStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export type StudentStatus = AccountStatus;

export function isPlatformRole(role?: Role | string | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'COMPANY_ADMIN';
}

export function roleLabel(role: Role): string {
  if (role === 'TUTOR') return 'Tutor';
  if (role === 'ORG_ADMIN') return 'Organization Admin';
  if (role === 'COMPANY_ADMIN') return 'Company Admin';
  if (role === 'COMPANY_PARTNER') return 'Hiring Partner';
  if (role === 'SUPER_ADMIN') return 'Company Super Admin';
  return 'Student';
}
