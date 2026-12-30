import { z } from 'zod';
import { LearnerCategory } from '@prisma/client';
import { emailSchema, organizationCodeSchema, phoneSchema } from '../../utils/validation-schemas.js';

export const organizationRegistrationSchema = z.object({
  organizationName: z.string().trim().min(2).max(160),
  organizationCode: organizationCodeSchema.optional().or(z.literal('')).transform((value) => value || undefined),
  organizationHeadName: z.string().trim().min(2).max(120),
  contactNumber: phoneSchema,
  email: emailSchema,
  address: z.string().trim().min(2).max(240),
  city: z.string().trim().min(2).max(120),
  state: z.string().trim().min(2).max(120),
  country: z.string().trim().min(2).max(120),
  registrationNumber: z.string().trim().max(120).optional(),
  website: z.string().trim().url().max(255).optional().or(z.literal('')).transform((value) => value || undefined),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  makeDefault: z.boolean().optional().default(false),
});

export const superAdminCreateOrganizationSchema = z.object({
  organizationName: z.string().trim().min(2, 'Enter the organization name').max(160),
  organizationId: z.string().trim().min(2, 'Enter the organization ID').max(64)
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value), 'Use letters, numbers, and single hyphens only'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  email: emailSchema,
  description: z.string().trim().min(1, 'Enter a description').max(2000),
  offeredCourses: z.object({
    catalogCourseIds: z.array(z.string().cuid()).max(100),
    customCourses: z.array(z.object({
      name: z.string().trim().min(2).max(160),
      category: z.nativeEnum(LearnerCategory),
      description: z.string().trim().max(5000).optional(),
      durationHours: z.number().int().min(1).max(10000).optional(),
    }).strict()).max(100),
  }).strict().refine(
    (value) => value.catalogCourseIds.length + value.customCourses.length > 0,
    'Select or add at least one course',
  ),
}).strict();

export const organizationParamSchema = z.object({
  organizationId: z.string().trim().min(1).max(64),
});

export const organizationSearchSchema = z.object({
  search: z.string().trim().max(120).optional(),
});

export const publicBrandQuerySchema = z.object({
  orgCode: organizationCodeSchema.optional(),
});

export const platformOwnerActionSchema = z.object({}).strict();
export const defaultOrganizationActionSchema = z.object({}).strict();

export const rejectionSchema = z.object({
  reason: z.string().trim().min(1, 'Provide a rejection reason').max(1000),
});

export const ratingSettingsSchema = z.object({
  ratingRequiresActivity: z.boolean(),
}).strict();
