import { AccountStatus, LearnerCategory, TutorProofType } from '@prisma/client';
import { z } from 'zod';
import { emailSchema } from '../../utils/validation-schemas.js';

const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);

export const superAdminPeopleListSchema = z.object({
  search: z.string().trim().max(120).optional(),
  organizationId: z.string().cuid().optional(),
  status: z.nativeEnum(AccountStatus).optional(),
  page,
  pageSize,
});

export const superAdminStudentListSchema = superAdminPeopleListSchema.extend({
  category: z.nativeEnum(LearnerCategory).optional(),
  courseId: z.string().cuid().optional(),
});

export const superAdminPeopleOptionsSchema = z.object({
  type: z.enum(['ORGANIZATION', 'SELF']).optional(),
  organizationId: z.string().cuid().optional(),
  category: z.nativeEnum(LearnerCategory).optional(),
  courseId: z.string().cuid().optional(),
});

const subjectList = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value.split(',').map((entry) => entry.trim());
  }
}, z.array(z.string().trim().min(1).max(100)).min(1).max(30));

export const superAdminTutorCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['ORGANIZATION', 'SELF']),
  organizationId: z.string().cuid().optional(),
  educationQualification: z.string().trim().min(2).max(200),
  subjectsHandled: subjectList,
  email: emailSchema,
  password: z.string().min(8).max(128),
}).superRefine((value, context) => {
  if (value.type === 'ORGANIZATION' && !value.organizationId) {
    context.addIssue({ code: 'custom', path: ['organizationId'], message: 'Choose an organization' });
  }
});

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || undefined);
const optionalIdentifier = (length: number) => z.union([
  z.literal(''),
  z.string().trim().regex(new RegExp(`^\\d{${length}}$`)),
]).optional().transform((value) => value || undefined);

export const superAdminStudentCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['ORGANIZATION', 'SELF']),
  organizationId: z.string().cuid().optional(),
  learnerCategory: z.nativeEnum(LearnerCategory),
  schoolName: optionalText(200),
  classGrade: optionalText(80),
  collegeName: optionalText(200),
  degreeDepartment: optionalText(200),
  yearOfStudy: optionalText(80),
  companyName: optionalText(200),
  designation: optionalText(200),
  fatherName: z.string().trim().min(2).max(120),
  motherName: z.string().trim().min(2).max(120),
  currentEducation: z.string().trim().min(2).max(200),
  courseId: z.string().cuid(),
  tutorId: z.string().cuid(),
  phone: z.string().trim().regex(/^\+?[0-9\s()-]{8,20}$/, 'Enter a valid phone number'),
  email: emailSchema,
  aadhaarNumber: optionalIdentifier(12),
  apaarId: z.union([z.literal(''), z.string().trim().min(4).max(32)]).optional().transform((value) => value || undefined),
  password: z.string().min(8).max(128),
}).superRefine((value, context) => {
  if (value.type === 'ORGANIZATION' && !value.organizationId) {
    context.addIssue({ code: 'custom', path: ['organizationId'], message: 'Choose an organization' });
  }
  if (value.learnerCategory === LearnerCategory.SCHOOL) {
    if (!value.schoolName) context.addIssue({ code: 'custom', path: ['schoolName'], message: 'Enter the school name' });
    if (!value.classGrade) context.addIssue({ code: 'custom', path: ['classGrade'], message: 'Enter the class or grade' });
    if (value.aadhaarNumber) context.addIssue({ code: 'custom', path: ['aadhaarNumber'], message: 'Aadhaar is not collected for School Students' });
  } else if (value.learnerCategory === LearnerCategory.COLLEGE) {
    if (!value.collegeName) context.addIssue({ code: 'custom', path: ['collegeName'], message: 'Enter the college name' });
    if (!value.degreeDepartment) context.addIssue({ code: 'custom', path: ['degreeDepartment'], message: 'Enter the degree or department' });
    if (!value.yearOfStudy) context.addIssue({ code: 'custom', path: ['yearOfStudy'], message: 'Enter the year of study' });
  } else {
    if (!value.companyName) context.addIssue({ code: 'custom', path: ['companyName'], message: 'Enter the company name' });
    if (!value.designation) context.addIssue({ code: 'custom', path: ['designation'], message: 'Enter the designation' });
  }
});

export const tutorProofParamsSchema = z.object({
  tutorId: z.string().cuid(),
  type: z.nativeEnum(TutorProofType),
});
