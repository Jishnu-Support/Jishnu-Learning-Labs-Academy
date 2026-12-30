import { z } from 'zod';

export const createCompanyOrOrgAdminSchema = z.object({
  role: z.enum(['SUPER_ADMIN', 'COMPANY_ADMIN', 'ORG_ADMIN']),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores, and hyphens').optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  organizationId: z.string().trim().min(1).optional(),
});

export const createOrgCoAdminSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(5).max(30).optional(),
});

export const updateAdminStatusSchema = z.object({
  active: z.boolean(),
});

export const adminIdParamSchema = z.object({
  adminId: z.string().trim().min(1),
});
