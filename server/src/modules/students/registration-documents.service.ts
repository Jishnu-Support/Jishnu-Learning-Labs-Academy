import { LearnerCategory, Role, StudentRegistrationDocumentType } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { localDiskStorage } from '../notes/storage.service.js';

export const registrationDocumentFields = [
  'aadhaarCard',
  'schoolTenthMarksheet',
  'schoolCourseCertificate',
  'schoolStudentIdCard',
  'collegeTenthMarksheet',
  'collegeTwelfthMarksheet',
  'collegeIdCard',
  'professionalTenthCertificate',
  'professionalTwelfthCertificate',
  'professionalDegreeCertificate',
] as const;

export type RegistrationDocumentField = typeof registrationDocumentFields[number];
type StoredRegistrationDocument = {
  type: StudentRegistrationDocumentType;
  storageKey: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
};

const fieldTypes: Record<RegistrationDocumentField, StudentRegistrationDocumentType> = {
  aadhaarCard: StudentRegistrationDocumentType.AADHAAR_CARD,
  schoolTenthMarksheet: StudentRegistrationDocumentType.SCHOOL_10TH_MARKSHEET,
  schoolCourseCertificate: StudentRegistrationDocumentType.SCHOOL_COURSE_CERTIFICATE,
  schoolStudentIdCard: StudentRegistrationDocumentType.SCHOOL_STUDENT_ID_CARD,
  collegeTenthMarksheet: StudentRegistrationDocumentType.COLLEGE_10TH_MARKSHEET,
  collegeTwelfthMarksheet: StudentRegistrationDocumentType.COLLEGE_12TH_MARKSHEET,
  collegeIdCard: StudentRegistrationDocumentType.COLLEGE_ID_CARD,
  professionalTenthCertificate: StudentRegistrationDocumentType.PROFESSIONAL_10TH_CERTIFICATE,
  professionalTwelfthCertificate: StudentRegistrationDocumentType.PROFESSIONAL_12TH_CERTIFICATE,
  professionalDegreeCertificate: StudentRegistrationDocumentType.PROFESSIONAL_DEGREE_CERTIFICATE,
};

function requiredFields(category: LearnerCategory): RegistrationDocumentField[] {
  const categoryFields = category === LearnerCategory.SCHOOL
    ? ['schoolStudentIdCard']
    : category === LearnerCategory.COLLEGE
      ? ['collegeTenthMarksheet', 'collegeTwelfthMarksheet', 'collegeIdCard']
      : ['professionalTenthCertificate', 'professionalTwelfthCertificate', 'professionalDegreeCertificate'];
  return ['aadhaarCard', ...categoryFields] as RegistrationDocumentField[];
}

function normalizedName(name: string): string {
  const leafName = name.replace(/\\/g, '/').split('/').pop() ?? '';
  return Array.from(leafName)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .slice(0, 255) || 'document';
}

export async function saveStudentRegistrationDocuments(
  files: Partial<Record<RegistrationDocumentField, Express.Multer.File>>,
  category: LearnerCategory,
): Promise<StoredRegistrationDocument[]> {
  const allowedFields = new Set<RegistrationDocumentField>([
    ...requiredFields(category),
    ...(category === LearnerCategory.SCHOOL ? ['schoolTenthMarksheet' as const, 'schoolCourseCertificate' as const] : []),
  ]);
  for (const field of registrationDocumentFields) {
    if (files[field] && !allowedFields.has(field)) {
      throw new HttpError(400, 'A document was provided for a different student category');
    }
  }
  const documentLabels: Record<RegistrationDocumentField, string> = {
    aadhaarCard: 'Aadhaar Card',
    schoolTenthMarksheet: '10th Marksheet',
    schoolCourseCertificate: 'Course Certificate',
    schoolStudentIdCard: 'Student ID Card',
    collegeTenthMarksheet: '10th Marksheet',
    collegeTwelfthMarksheet: '12th Marksheet',
    collegeIdCard: 'College ID Card',
    professionalTenthCertificate: '10th Marksheet',
    professionalTwelfthCertificate: '12th Marksheet',
    professionalDegreeCertificate: 'Degree Certificate',
  };
  const missing = requiredFields(category).filter((field) => !files[field]);
  if (missing.length) {
    throw new HttpError(400, `Upload all required registration documents: ${missing.map((field) => documentLabels[field]).join(', ')}`);
  }

  const saved: StoredRegistrationDocument[] = [];
  try {
    for (const field of registrationDocumentFields) {
      const file = files[field];
      if (!file) continue;
      if (file.size > 5 * 1024 * 1024) throw new HttpError(413, 'Registration documents must be 5 MB or smaller');
      const detected = await fileTypeFromBuffer(file.buffer);
      if (!detected || !['pdf', 'png', 'jpg'].includes(detected.ext)) {
        throw new HttpError(400, 'Registration documents must be valid PDF, JPG, or PNG files');
      }
      const expectedMime = detected.ext === 'pdf' ? 'application/pdf' : detected.ext === 'png' ? 'image/png' : 'image/jpeg';
      const submittedExtension = file.originalname.split('.').pop()?.toLowerCase();
      const expectedExtension = detected.ext === 'jpg' ? ['jpg', 'jpeg'] : [detected.ext];
      if (file.mimetype !== expectedMime || !submittedExtension || !expectedExtension.includes(submittedExtension)) {
        throw new HttpError(400, 'Registration document extension and file contents must match');
      }
      const storageKey = await localDiskStorage.save(file.buffer, `.${detected.ext}`);
      saved.push({
        type: fieldTypes[field],
        storageKey,
        originalName: normalizedName(file.originalname),
        mimeType: expectedMime,
        fileSize: file.size,
      });
    }
    return saved;
  } catch (error) {
    await Promise.all(saved.map(({ storageKey }) => localDiskStorage.remove(storageKey)));
    throw error;
  }
}

export async function removeStudentRegistrationDocuments(documents: StoredRegistrationDocument[]): Promise<void> {
  await Promise.all(documents.map(({ storageKey }) => localDiskStorage.remove(storageKey)));
}

export async function getStudentRegistrationDocument(
  organizationId: string | null,
  studentId: string,
  documentId: string,
  actorId: string,
) {
  if (!organizationId) throw new HttpError(403, 'An organization-scoped account is required');
  const document = await prisma.studentRegistrationDocument.findFirst({
    where: {
      id: documentId,
      organizationId,
      studentProfile: {
        is: {
          organizationId,
          studentId,
          user: { is: { organizationId, role: Role.STUDENT } },
        },
      },
    },
    select: { id: true, storageKey: true, originalName: true, mimeType: true, studentProfileId: true },
  });
  if (!document) throw new HttpError(404, 'Student registration document not found');
  await prisma.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'STUDENT_REGISTRATION_DOCUMENT_ACCESSED',
      targetType: 'StudentRegistrationDocument',
      targetId: document.id,
      metadata: { studentProfileId: document.studentProfileId },
    },
  });
  const file = await localDiskStorage.open(document.storageKey);
  return { ...file, mimeType: document.mimeType, originalName: document.originalName };
}

export function registrationDocumentCreateInput(
  organizationId: string,
  studentProfileId: string,
  documents: StoredRegistrationDocument[],
) {
  return documents.map((document) => ({
    organizationId,
    studentProfileId,
    ...document,
  }));
}
