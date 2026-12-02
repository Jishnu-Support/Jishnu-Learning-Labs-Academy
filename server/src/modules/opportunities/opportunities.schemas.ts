import { z } from 'zod';
import { JobApplicationStatus, JobOpeningStatus } from '@prisma/client';

const opportunityFields = {
  title: z.string().trim().min(3).max(160),
  company: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(5000),
  externalUrl: z.string().trim().url().refine((value) => new URL(value).protocol === 'https:', 'Use a secure HTTPS job link'),
  closesAt: z.iso.datetime().nullable().optional(),
  category: z.string().trim().max(120).optional().default(''),
  jobType: z.enum(['Full-time', 'Part-time', 'Internship', 'Contract']).optional().default('Full-time'),
  workMode: z.enum(['On-site', 'Remote', 'Hybrid']).optional().default('On-site'),
  location: z.string().trim().max(160).optional().default(''),
  qualifications: z.string().trim().max(2000).optional().default(''),
  skills: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
  experienceLevel: z.enum(['Entry level', 'Mid level', 'Senior level', 'Lead / Director']).optional().default('Entry level'),
  vacancies: z.number().int().min(1).max(10000).optional().default(1),
  salary: z.string().trim().max(200).optional().default(''),
  applicationInstructions: z.string().trim().max(3000).optional().default(''),
  contactEmail: z.string().trim().email().max(254).optional().or(z.literal('').transform(() => '')).default(''),
  status: z.nativeEnum(JobOpeningStatus).optional().default(JobOpeningStatus.PUBLISHED),
};

export const createOpportunitySchema = z.object(opportunityFields);
export const updateOpportunitySchema = z.object(opportunityFields).partial().refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update',
);
export const opportunityListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'DRAFT', 'CLOSED']).optional().default('ALL'),
  organizationId: z.string().cuid().optional(),
  sort: z.enum(['posted-desc', 'posted-asc', 'title-asc', 'deadline-asc']).optional().default('posted-desc'),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(12),
});
export const studentOpportunityListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  location: z.string().trim().max(160).optional(),
  category: z.string().trim().max(120).optional(),
  jobType: z.enum(['Full-time', 'Part-time', 'Internship', 'Contract']).optional(),
  workMode: z.enum(['On-site', 'Remote', 'Hybrid']).optional(),
  sort: z.enum(['latest', 'deadline']).optional().default('latest'),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(12),
});

export const opportunityParamsSchema = z.object({ jobOpeningId: z.string().cuid() });
export const applicationParamsSchema = z.object({ applicationId: z.string().cuid() });
export const applicationInputSchema = z.object({
  applicantName: z.string().trim().min(2).max(120),
  applicantEmail: z.string().trim().email().max(254),
  contactNumber: z.string().trim().min(7).max(30).regex(/^[+()\d .-]+$/, 'Enter a valid contact number'),
  coverNote: z.string().trim().max(3000).optional().default(''),
});
export const applicationStatusSchema = z.object({ status: z.nativeEnum(JobApplicationStatus) });
