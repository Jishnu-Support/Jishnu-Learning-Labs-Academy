import { z } from 'zod';
import {
  CourseAdvertisementAudience,
  CourseAdvertisementOfferType,
  CourseAdvertisementStatus,
  LearnerCategory,
  RegistrationFieldType,
} from '@prisma/client';

export const organizationQuerySchema = z.object({ organizationId: z.string().cuid().optional() });

export const fieldDefinitionSchema = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{1,63}$/, 'Use a stable lowercase field key'),
  label: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
  placeholder: z.string().trim().max(200).default(''),
  type: z.nativeEnum(RegistrationFieldType),
  options: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  required: z.boolean().default(false),
  enabled: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(10000).default(0),
  learnerCategory: z.nativeEnum(LearnerCategory).nullable().optional(),
});

export const fieldDefinitionIdSchema = z.object({ fieldId: z.string().cuid() });
export const publishFieldSchema = z.object({ published: z.boolean().default(true) });

export const courseVisibilitySchema = z.object({
  courseId: z.string().cuid(),
  learnerCategory: z.nativeEnum(LearnerCategory),
  enabled: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(10000).default(0),
});

export const courseVisibilityIdSchema = z.object({ visibilityId: z.string().cuid() });

export const advertisementSchema = z.object({
  courseId: z.string().cuid(),
  title: z.string().trim().min(2).max(160),
  shortDescription: z.string().trim().min(2).max(500),
  fullDescription: z.string().trim().max(5000).default(''),
  offerType: z.nativeEnum(CourseAdvertisementOfferType),
  originalPrice: z.number().positive().nullable().optional(),
  offerPrice: z.number().positive().nullable().optional(),
  discountPercent: z.number().int().min(0).max(100).nullable().optional(),
  startAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  audience: z.nativeEnum(CourseAdvertisementAudience).default(CourseAdvertisementAudience.ALL),
  ctaText: z.string().trim().min(2).max(40).default('View Course'),
  status: z.nativeEnum(CourseAdvertisementStatus).default(CourseAdvertisementStatus.DRAFT),
}).refine((value) => value.expiresAt > value.startAt, {
  message: 'Expiry must be after the start date',
  path: ['expiresAt'],
});

export const advertisementIdSchema = z.object({ advertisementId: z.string().cuid() });
export const advertisementStatusSchema = z.object({ status: z.nativeEnum(CourseAdvertisementStatus) });

