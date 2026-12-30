import { z } from 'zod';
import { emailSchema } from '../../utils/validation-schemas.js';

export const updateEnterpriseSettingsSchema = z.object({
  seatLimit: z.coerce.number().int().min(1).max(1000000).nullable().optional(),
  ssoEnabled: z.boolean().optional(),
  ssoProvider: z.string().trim().max(60).nullable().optional(),
});

export const bulkImportStudentsSchema = z.object({
  rows: z.array(z.object({
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    phone: z.string().trim().min(7).max(20).optional(),
  })).min(1).max(500),
});

export const createParentLinkSchema = z.object({
  studentUserId: z.string().trim().min(1).max(64),
  parentName: z.string().trim().min(2).max(120),
  parentEmail: emailSchema,
});
