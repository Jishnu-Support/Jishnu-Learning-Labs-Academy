import { z } from 'zod';

const qualificationOptions = [
  '10th (SSLC)', '12th (HSC)', 'Diploma', 'ITI',
  'B.A.', 'B.Sc.', 'B.Com.', 'B.B.A.', 'B.C.A.', 'B.E.', 'B.Tech', 'B.Arch',
  'B.Ed', 'B.Pharm', 'B.Sc Nursing', 'B.Des', 'B.L./LL.B.', 'MBBS', 'BDS',
  'BAMS', 'BHMS', 'BPT', 'M.A.', 'M.Sc.', 'M.Com.', 'M.B.A.', 'M.C.A.',
  'M.E.', 'M.Tech', 'M.Arch', 'M.Ed', 'M.Pharm', 'LL.M.', 'MD', 'MS',
  'M.Phil', 'M.S.W.', 'Ph.D.', 'D.Sc.', 'Other',
] as const;

const profileBase = {
  name: z.string().trim().min(2).max(120),
  phone: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? null : value,
    z.string().trim().min(7).max(30).regex(/^\+?[0-9][0-9\s().-]*$/).nullable().optional(),
  ),
  email: z.string().trim().email().max(254),
  address: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? null : value,
    z.string().trim().min(3).max(500).nullable().optional(),
  ),
};

export const profileUpdateSchema = z.object({
  ...profileBase,
  organizationName: z.string().trim().min(2).max(160).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  aadhaarNumber: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? undefined : value,
    z.string().regex(/^\d{12}$/, 'Aadhaar number must contain exactly 12 digits').optional(),
  ),
  clearAadhaar: z.boolean().optional(),
  qualification: z.enum(qualificationOptions).nullable().optional(),
  qualificationOther: z.string().trim().max(120).nullable().optional(),
}).superRefine((value, context) => {
  if (value.qualification === 'Other' && !value.qualificationOther?.trim()) {
    context.addIssue({
      code: 'custom',
      path: ['qualificationOther'],
      message: 'Enter your qualification',
    });
  }
  if (value.clearAadhaar && value.aadhaarNumber) {
    context.addIssue({
      code: 'custom',
      path: ['aadhaarNumber'],
      message: 'Enter an Aadhaar number or remove the saved number, not both',
    });
  }
});

export const profilePasswordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
  confirmPassword: z.string().min(1).max(128),
}).refine((value) => value.newPassword === value.confirmPassword, {
  path: ['confirmPassword'],
  message: 'Passwords do not match',
});
