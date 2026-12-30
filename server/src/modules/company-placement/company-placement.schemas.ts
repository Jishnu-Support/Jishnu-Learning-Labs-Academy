import { z } from 'zod';

export const registerCompanySchema = z.object({
  organizationCode: z.string().trim().min(2).max(64).optional(),
  name: z.string().trim().min(2).max(160),
  address: z.string().trim().max(300).optional(),
  industry: z.string().trim().max(120).optional(),
  website: z.string().trim().url().max(300).optional().or(z.literal('')),
  contactName: z.string().trim().min(2).max(120),
  contactEmail: z.string().trim().email().max(160),
  contactPhone: z.string().trim().max(30).optional(),
  description: z.string().trim().max(2000).optional(),
  experienceRequired: z.string().trim().max(300).optional(),
  certificateRequired: z.boolean().optional().default(true),
});

export const companyStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'REJECTED']),
});

export const placementSelectionSchema = z.object({
  companyId: z.string().min(1),
  studentId: z.string().min(1),
  roleTitle: z.string().trim().max(160).optional(),
  status: z.enum(['SHORTLISTED', 'INTERVIEWING', 'SELECTED', 'OFFERED', 'HIRED', 'DECLINED']).default('SHORTLISTED'),
  notes: z.string().trim().max(1000).optional(),
});
