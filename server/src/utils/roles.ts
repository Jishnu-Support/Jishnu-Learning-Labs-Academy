import { Role } from '@prisma/client';

export const PLATFORM_ROLES = [Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;

export function isPlatformRole(role: Role | string | null | undefined): boolean {
  return role === Role.SUPER_ADMIN || role === Role.COMPANY_ADMIN;
}
