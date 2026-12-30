import { z } from 'zod';
import { LearnerCategory, RegistrationPaymentMethod, StudentGender, StudentProfessionalRole } from '@prisma/client';
import { emailSchema, organizationCodeSchema } from '../../utils/validation-schemas.js';
import { env } from '../../config/env.js';
import { aadhaarNumberSchema, apaarIdSchema } from '../students/students.schemas.js';

const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const registrationPhone = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number');
const normalizedAadhaar = z.preprocess(
  (value) => typeof value === 'string' ? value.replace(/[\s-]/g, '') : value,
  aadhaarNumberSchema,
);
const normalizedApaarId = z.preprocess(
  (value) => typeof value === 'string' ? value.replace(/[\s-]/g, '') : value,
  apaarIdSchema,
);
const optionalAadhaar = z.union([z.literal(''), normalizedAadhaar]).optional().transform((value) => value || undefined);
const optionalApaarId = z.union([z.literal(''), normalizedApaarId]).optional().transform((value) => value || undefined);
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || undefined);
const optionalPassedOutYear = z.preprocess(
  (value) => value === '' || value === undefined ? undefined : Number(value),
  z.number().int().min(1950).max(new Date().getFullYear() + 1).optional(),
);
const formBoolean = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean());
const registrationFields = {
  organizationCode: organizationCodeSchema,
  name: z.string().trim().min(2, 'Enter your full name').max(120),
  email: emailSchema,
  phone: registrationPhone,
  password,
  fatherName: z.string().trim().max(120).optional().default(''),
  motherName: z.string().trim().max(120).optional().default(''),
  aadhaarNumber: optionalAadhaar,
  apaarId: optionalApaarId,
  learnerCategory: z.nativeEnum(LearnerCategory),
  interestedCourseId: z.string().cuid('Choose an available course'),
  piiConsent: formBoolean.optional().default(false),
  termsAccepted: formBoolean.refine((value) => value, 'Accept the Terms & Conditions to continue'),
  paymentMethod: z.nativeEnum(RegistrationPaymentMethod),
  transactionReference: z.string().trim().min(1, 'Enter the transaction or reference number').max(120),
  reportedPaid: formBoolean.refine((value) => value, 'Confirm that you have paid to continue'),
};
const studentCategoryFields = {
  gender: z.nativeEnum(StudentGender),
  registerNumber: optionalText(80),
  collegeName: optionalText(200),
  pursuingYear: z.enum(['1', '2', '3', '4', '5', '6']).optional(),
  passedOutYear: optionalPassedOutYear,
  professionalRole: z.nativeEnum(StudentProfessionalRole).optional(),
  organizationName: optionalText(200),
};

function validateRegistrationPrivacy(
  value: { aadhaarNumber?: string; apaarId?: string; piiConsent: boolean },
  context: z.RefinementCtx,
) {
  if (value.aadhaarNumber && !env.ENABLE_AADHAAR_FIELD) {
    context.addIssue({ code: 'custom', path: ['aadhaarNumber'], message: 'Aadhaar collection is disabled for this deployment' });
  }
  if ((value.aadhaarNumber || value.apaarId) && !env.PII_ENCRYPTION_KEY) {
    context.addIssue({ code: 'custom', path: ['piiConsent'], message: 'Identity collection is currently unavailable' });
  }
  if ((value.aadhaarNumber || value.apaarId) && !value.piiConsent) {
    context.addIssue({ code: 'custom', path: ['piiConsent'], message: 'Consent is required before saving identification numbers' });
  }
}

function validateStudentCategory(
  value: {
    learnerCategory: LearnerCategory;
    gender: StudentGender;
    registerNumber?: string;
    collegeName?: string;
    pursuingYear?: string;
    passedOutYear?: number;
    professionalRole?: StudentProfessionalRole;
    organizationName?: string;
  },
  context: z.RefinementCtx,
) {
  if (value.learnerCategory === LearnerCategory.COLLEGE) {
    if (!value.registerNumber) context.addIssue({ code: 'custom', path: ['registerNumber'], message: 'Enter your college register number' });
    if (!value.collegeName) context.addIssue({ code: 'custom', path: ['collegeName'], message: 'Enter your college name' });
    if (!value.pursuingYear) context.addIssue({ code: 'custom', path: ['pursuingYear'], message: 'Choose your pursuing year' });
  } else if (value.registerNumber || value.collegeName || value.pursuingYear) {
    context.addIssue({ code: 'custom', path: ['learnerCategory'], message: 'College details are only valid for College Students' });
  }
  if (value.learnerCategory === LearnerCategory.PROFESSIONAL) {
    if (value.passedOutYear === undefined) context.addIssue({ code: 'custom', path: ['passedOutYear'], message: 'Enter your passed out year' });
    if (!value.professionalRole) context.addIssue({ code: 'custom', path: ['professionalRole'], message: 'Choose your current role' });
    if (value.professionalRole === StudentProfessionalRole.EMPLOYEE && !value.organizationName) {
      context.addIssue({ code: 'custom', path: ['organizationName'], message: 'Enter your organization name' });
    }
  } else if (value.passedOutYear !== undefined || value.professionalRole || value.organizationName) {
    context.addIssue({ code: 'custom', path: ['learnerCategory'], message: 'Professional details are only valid for Professionals' });
  }
  if (
    value.professionalRole !== StudentProfessionalRole.EMPLOYEE &&
    value.professionalRole !== StudentProfessionalRole.ENTREPRENEUR &&
    value.organizationName
  ) {
    context.addIssue({ code: 'custom', path: ['organizationName'], message: 'Organization name is only required for employees or entrepreneurs' });
  }
}

function validateStudentDocumentConsent(
  value: { piiConsent: boolean },
  context: z.RefinementCtx,
) {
  if (!env.ENABLE_AADHAAR_FIELD || !env.PII_ENCRYPTION_KEY) {
    context.addIssue({
      code: 'custom',
      path: ['piiConsent'],
      message: 'Student registration requires enabled private Aadhaar document storage',
    });
  }
  if (!value.piiConsent) {
    context.addIssue({ code: 'custom', path: ['piiConsent'], message: 'Consent is required to store registration documents securely' });
  }
}

const studentRegistrationObject = z.object({
  ...registrationFields,
  ...studentCategoryFields,
  customFieldValues: z.record(z.string(), z.unknown()).optional().default({}),
  organizationId: z.string().trim().min(1).max(64).optional(),
  organizationCode: organizationCodeSchema.optional(),
  referralCode: z.string().trim().min(2).max(64).optional(),
  inviteToken: z.string().trim().min(8).max(256).optional(),
  aadhaarNumber: optionalAadhaar,
  apaarId: optionalApaarId,
  studentId: z.string().trim().min(1).max(40).optional(),
});

export const registrationOptionsQuerySchema = z.object({
  organizationCode: organizationCodeSchema,
  role: z.enum(['STUDENT', 'TUTOR']).default('STUDENT'),
  category: z.nativeEnum(LearnerCategory).optional(),
});

export const registrationCoursesQuerySchema = z.object({
  category: z.nativeEnum(LearnerCategory).optional(),
});

export const registrationStatusSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i),
});

export const studentRegistrationSchema = studentRegistrationObject
  .superRefine(validateRegistrationPrivacy)
  .superRefine(validateStudentCategory)
  .superRefine(validateStudentDocumentConsent);

export const adminStudentRegistrationSchema = studentRegistrationObject
  .omit({ organizationId: true, organizationCode: true, referralCode: true, inviteToken: true, password: true, studentId: true })
  .superRefine(validateRegistrationPrivacy)
  .superRefine(validateStudentCategory)
  .superRefine(validateStudentDocumentConsent);

export const tutorRegistrationSchema = z.object({
  ...registrationFields,
  organizationId: z.string().trim().min(1).max(64).optional(),
  organizationCode: organizationCodeSchema.optional(),
  inviteToken: z.string().trim().min(8).max(256).optional(),
  tutorId: z.string().trim().max(40).optional(),
}).superRefine(validateRegistrationPrivacy);

export const individualTutorRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: registrationPhone,
  email: emailSchema,
  password,
  qualification: z.string().trim().max(160).optional(),
  organizationId: z.string().trim().min(1).max(64).optional(),
  organizationCode: organizationCodeSchema.optional(),
  inviteToken: z.string().trim().min(8).max(256).optional(),
});

export const tutorOrganizationLinkSchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  organizationCode: organizationCodeSchema.optional(),
  inviteToken: z.string().trim().min(8).max(256).optional(),
}).refine(
  (value) => Boolean(value.organizationId || value.organizationCode || value.inviteToken),
  'Select an organization, enter an organization code, or provide an invitation link',
);

export const createInviteSchema = z.object({
  targetRole: z.enum(['STUDENT', 'TUTOR']).default('STUDENT'),
  maxUses: z.coerce.number().int().positive().max(1000).optional(),
  expiresInDays: z.coerce.number().int().positive().max(365).optional(),
});

export const studentLoginSchema = z.object({
  organizationCode: organizationCodeSchema,
  studentId: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});

export const portalLoginSchema = z.object({
  organizationCode: organizationCodeSchema,
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const tutorLoginSchema = z.object({
  organizationCode: organizationCodeSchema.optional(),
  identifier: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});

export const superAdminLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(254).optional(),
  email: emailSchema.optional(),
  password: z.string().min(1).max(128),
}).transform(({ identifier, email, password: loginPassword }) => ({
  identifier: identifier ?? email ?? '',
  password: loginPassword,
})).refine((value) => Boolean(value.identifier), {
  message: 'Enter your username or email address',
  path: ['identifier'],
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});
