import { randomBytes } from 'node:crypto';
import { extname } from 'node:path';
import bcrypt from 'bcrypt';
import { AccountStatus, CourseStatus, EnrollmentStatus, LearnerCategory, OrganizationStatus, Prisma, Role, StudentStatus, TutorProofType } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import type { Express } from 'express';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { encryptStudentIdentifier } from '../students/student-identifiers.crypto.js';
import type {
  superAdminPeopleListSchema,
  superAdminPeopleOptionsSchema,
  superAdminStudentCreateSchema,
  superAdminStudentListSchema,
  superAdminTutorCreateSchema,
} from './people.schemas.js';
import { tutorProofStorage } from './tutor-proof.storage.js';
import type { z } from 'zod';

type PeopleListInput = z.infer<typeof superAdminPeopleListSchema>;
type StudentListInput = z.infer<typeof superAdminStudentListSchema>;
type PeopleOptionsInput = z.infer<typeof superAdminPeopleOptionsSchema>;
type TutorCreateInput = z.infer<typeof superAdminTutorCreateSchema>;
type StudentCreateInput = z.infer<typeof superAdminStudentCreateSchema>;
type ProofUploads = Partial<Record<'degreeCertificate' | 'aadhaarCard', Express.Multer.File>>;

const activeOrganizationStatuses = [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED];
const schoolCourseTitles = [
  'Tamil',
  'English',
  'Maths',
  'Social',
  'Science',
  'Biology',
  'Physics',
  'Chemistry',
  'Commerce',
  'Accountancy',
  'Economics',
  'Computer Application',
  'Computer Science',
  'History',
];

async function systemOrganization() {
  const organization = await prisma.organization.findFirst({
    where: { code: 'SELF', isSystem: true, isPlatformOwner: false },
    select: { id: true, name: true, code: true },
  });
  if (!organization) throw new HttpError(503, 'The SELF system organization is not configured');
  return organization;
}

async function resolveOrganization(type: 'ORGANIZATION' | 'SELF', organizationId?: string) {
  if (type === 'SELF') return systemOrganization();
  if (!organizationId) throw new HttpError(400, 'Choose an organization');
  const organization = await prisma.organization.findFirst({
    where: { id: organizationId, isSystem: false, status: { in: activeOrganizationStatuses } },
    select: { id: true, name: true, code: true },
  });
  if (!organization) throw new HttpError(404, 'Active organization not found');
  return organization;
}

export async function getPeopleOptions(input: PeopleOptionsInput) {
  const [organizations, selfOrganization] = await Promise.all([
    prisma.organization.findMany({
      where: { isSystem: false, status: { in: activeOrganizationStatuses } },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    }),
    systemOrganization(),
  ]);
  if (!input.type) {
    const allCourses = await prisma.course.findMany({
      where: {
        status: CourseStatus.PUBLISHED,
        ...(input.category ? { eligibleLearnerCategories: { has: input.category } } : {}),
        ...(input.category === LearnerCategory.SCHOOL
          ? { title: { in: schoolCourseTitles, mode: 'insensitive' as const } }
          : {}),
      },
      select: {
        id: true,
        organizationId: true,
        code: true,
        title: true,
        category: true,
        learnerCategory: true,
        eligibleLearnerCategories: true,
        organization: { select: { name: true, isSystem: true } },
      },
      orderBy: { title: 'asc' },
    });
    return {
      organizations,
      selfOrganizationId: selfOrganization.id,
      courses: allCourses.map(({ organization, ...course }) => ({
        ...course,
        organizationName: organization.isSystem ? 'Independent' : organization.name,
      })),
      tutors: [],
    };
  }
  if (input.type === 'ORGANIZATION' && !input.organizationId) {
    return { organizations, selfOrganizationId: selfOrganization.id, courses: [], tutors: [] };
  }
  const organization = await resolveOrganization(input.type, input.organizationId);
  const courses = input.category
    ? await prisma.course.findMany({
      where: {
        organizationId: organization.id,
        status: CourseStatus.PUBLISHED,
        eligibleLearnerCategories: { has: input.category },
        ...(input.category === LearnerCategory.SCHOOL
          ? { title: { in: schoolCourseTitles, mode: 'insensitive' as const } }
          : {}),
      },
      select: { id: true, organizationId: true, code: true, title: true, category: true, learnerCategory: true, eligibleLearnerCategories: true },
      orderBy: { title: 'asc' },
    })
    : [];
  if (!input.courseId) return { organizations, selfOrganizationId: selfOrganization.id, courses, tutors: [] };
  if (!courses.some(({ id }) => id === input.courseId)) {
    throw new HttpError(400, 'Choose a course available for this learner category');
  }
  const tutors = await prisma.user.findMany({
    where: {
      organizationId: organization.id,
      role: Role.TUTOR,
      status: AccountStatus.APPROVED,
      isActive: true,
      instructedCourses: { some: { organizationId: organization.id, courseId: input.courseId } },
    },
    select: {
      id: true,
      name: true,
      tutorProfile: { select: { expertise: true, educationQualification: true } },
    },
    orderBy: { name: 'asc' },
  });
  return {
    organizations,
    selfOrganizationId: selfOrganization.id,
    courses,
    tutors: tutors.map(({ tutorProfile, ...tutor }) => ({
      ...tutor,
      subjects: tutorProfile?.expertise ?? [],
      education: tutorProfile?.educationQualification ?? '',
    })),
  };
}

export async function listSuperAdminTutors(input: PeopleListInput) {
  const term = input.search?.trim();
  const where: Prisma.TutorProfileWhereInput = {
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    user: {
      is: {
        role: Role.TUTOR,
        ...(input.status ? { status: input.status } : {}),
      },
    },
    ...(term ? {
      OR: [
        { tutorId: { contains: term, mode: 'insensitive' } },
        { educationQualification: { contains: term, mode: 'insensitive' } },
        { expertise: { has: term } },
        { user: { is: { name: { contains: term, mode: 'insensitive' } } } },
        { user: { is: { email: { contains: term, mode: 'insensitive' } } } },
      ],
    } : {}),
  };
  const [total, profiles] = await prisma.$transaction([
    prisma.tutorProfile.count({ where }),
    prisma.tutorProfile.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { tutorId: 'asc' }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        organizationId: true,
        tutorId: true,
        expertise: true,
        educationQualification: true,
        proofDocuments: { select: { id: true, type: true } },
        organization: { select: { name: true, isSystem: true } },
        user: { select: { id: true, name: true, email: true, status: true, isActive: true, createdAt: true } },
      },
    }),
  ]);
  return {
    tutors: profiles.map(({ organization, ...profile }) => ({
      ...profile,
      organizationName: organization.isSystem ? 'Independent' : organization.name,
    })),
    pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total / input.pageSize) },
  };
}

function proofMimeType(file: Express.Multer.File) {
  const extension = extname(file.originalname).toLowerCase();
  const allowedExtensions = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
  if (!allowedExtensions.has(extension)) throw new HttpError(400, 'Proof documents must be PDF, JPG, or PNG files');
  return fileTypeFromBuffer(file.buffer).then((detected) => {
    if (!detected || detected.mime !== file.mimetype) {
      throw new HttpError(400, 'Proof document content does not match its file type');
    }
    const extensionMatches = detected.mime === 'application/pdf'
      ? extension === '.pdf'
      : detected.mime === 'image/jpeg'
        ? extension === '.jpg' || extension === '.jpeg'
        : detected.mime === 'image/png' && extension === '.png';
    if (!extensionMatches) throw new HttpError(400, 'Proof document extension does not match its content');
    return { extension, mimeType: detected.mime };
  });
}

async function createTutorId(organizationId: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const tutorId = `TUT-${randomBytes(5).toString('hex').toUpperCase()}`;
    if (!(await prisma.tutorProfile.findUnique({
      where: { organizationId_tutorId: { organizationId, tutorId } },
      select: { id: true },
    }))) return tutorId;
  }
  throw new HttpError(503, 'Unable to generate a Tutor ID. Please try again.');
}

export async function createSuperAdminTutor(
  input: TutorCreateInput,
  uploads: ProofUploads,
  actorId: string,
) {
  const organization = await resolveOrganization(input.type, input.organizationId);
  if (input.type === 'SELF' && (!uploads.degreeCertificate || !uploads.aadhaarCard)) {
    throw new HttpError(400, 'Self Tutors must upload both a Degree Certificate and Aadhaar Card');
  }
  if (input.type === 'ORGANIZATION' && (uploads.degreeCertificate || uploads.aadhaarCard)) {
    throw new HttpError(400, 'Proof uploads are only accepted for Self Tutors');
  }
  const email = input.email.trim().toLowerCase();
  const duplicate = await prisma.user.findFirst({
    where: { organizationId: organization.id, role: Role.TUTOR, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (duplicate) throw new HttpError(409, 'Email is already in use in this organization');

  const files: Array<{ type: TutorProofType; file: Express.Multer.File; extension: string; mimeType: string }> = [];
  if (uploads.degreeCertificate) {
    files.push({ type: TutorProofType.DEGREE_CERTIFICATE, file: uploads.degreeCertificate, ...(await proofMimeType(uploads.degreeCertificate)) });
  }
  if (uploads.aadhaarCard) {
    files.push({ type: TutorProofType.AADHAAR_CARD, file: uploads.aadhaarCard, ...(await proofMimeType(uploads.aadhaarCard)) });
  }

  const storedKeys: string[] = [];
  try {
    const storedProofs: Array<{
      type: TutorProofType;
      file: Express.Multer.File;
      extension: string;
      mimeType: string;
      storageKey: string;
    }> = [];
    for (const entry of files) {
      const storageKey = await tutorProofStorage.save(entry.file.buffer, entry.extension);
      storedKeys.push(storageKey);
      storedProofs.push({ ...entry, storageKey });
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const tutorId = await createTutorId(organization.id);
    const subjectSet = new Set(input.subjectsHandled.map((subject) => subject.toLocaleLowerCase()));
    const courses = await prisma.course.findMany({
      where: { organizationId: organization.id, status: CourseStatus.PUBLISHED },
      select: { id: true, title: true, code: true, category: true },
    });
    const matchedCourseIds = courses
      .filter((course) => subjectSet.has(course.title.toLocaleLowerCase())
        || subjectSet.has(course.code.toLocaleLowerCase())
        || subjectSet.has(course.category.toLocaleLowerCase()))
      .map(({ id }) => id);

    const tutor = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          name: input.name,
          passwordHash,
          role: Role.TUTOR,
          status: AccountStatus.APPROVED,
          isActive: true,
          tutorProfile: {
            create: {
              organizationId: organization.id,
              tutorId,
              expertise: input.subjectsHandled,
              educationQualification: input.educationQualification,
            },
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          tutorProfile: { select: { id: true, tutorId: true, expertise: true, educationQualification: true } },
        },
      });
      if (matchedCourseIds.length) {
        await tx.courseInstructor.createMany({
          data: matchedCourseIds.map((courseId) => ({ organizationId: organization.id, courseId, instructorId: user.id })),
          skipDuplicates: true,
        });
      }
      const proofDocuments = [];
      for (const proof of storedProofs) {
        proofDocuments.push(await tx.tutorProofDocument.create({
          data: {
            organizationId: organization.id,
            tutorId: user.id,
            type: proof.type,
            storageKey: proof.storageKey,
            mimeType: proof.mimeType,
            size: proof.file.size,
          },
          select: { id: true, type: true },
        }));
      }
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          actorId,
          action: 'TUTOR_CREATED_BY_SUPER_ADMIN',
          targetType: 'TutorProfile',
          targetId: user.tutorProfile?.id ?? user.id,
          metadata: { tutorId, isIndependent: input.type === 'SELF', subjectsHandled: input.subjectsHandled },
        },
      });
      return { ...user, organization: { id: organization.id, name: organization.name }, proofDocuments };
    });
    return tutor;
  } catch (error) {
    const cleanup = await Promise.allSettled(storedKeys.map((key) => tutorProofStorage.remove(key)));
    if (cleanup.some((result) => result.status === 'rejected')) {
      logger.error({ tutorProofCount: storedKeys.length }, 'Unable to remove a tutor proof after account creation failed');
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'Email or Tutor ID is already in use in this organization');
    }
    throw error;
  }
}

export async function readTutorProof(tutorId: string, type: TutorProofType, actorId: string) {
  const proof = await prisma.tutorProofDocument.findFirst({
    where: { tutorId, type, tutor: { is: { user: { is: { role: Role.TUTOR } } } } },
    select: { id: true, organizationId: true, storageKey: true, mimeType: true, size: true },
  });
  if (!proof) throw new HttpError(404, 'Tutor proof not found');
  await prisma.auditLog.create({
    data: {
      organizationId: proof.organizationId,
      actorId,
      action: 'TUTOR_PROOF_ACCESSED_BY_SUPER_ADMIN',
      targetType: 'TutorProofDocument',
      targetId: proof.id,
      metadata: { type },
    },
  });
  return { ...await tutorProofStorage.open(proof.storageKey), mimeType: proof.mimeType, size: proof.size };
}

async function nextStudentId(organizationId: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const studentId = `STU-${randomBytes(6).toString('hex').toUpperCase()}`;
    if (!(await prisma.studentProfile.findUnique({
      where: { organizationId_studentId: { organizationId, studentId } },
      select: { id: true },
    }))) return studentId;
  }
  throw new HttpError(503, 'Unable to generate a Student ID. Please try again.');
}

export async function createSuperAdminStudent(input: StudentCreateInput, actorId: string) {
  const organization = await resolveOrganization(input.type, input.organizationId);
  const email = input.email.trim().toLowerCase();
  const duplicate = await prisma.user.findFirst({
    where: { organizationId: organization.id, role: Role.STUDENT, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (duplicate) throw new HttpError(409, 'Email is already in use in this organization');
  const course = await prisma.course.findFirst({
    where: {
      id: input.courseId,
      organizationId: organization.id,
      status: CourseStatus.PUBLISHED,
      eligibleLearnerCategories: { has: input.learnerCategory },
      ...(input.learnerCategory === LearnerCategory.SCHOOL
        ? { title: { in: schoolCourseTitles, mode: 'insensitive' as const } }
        : {}),
    },
    select: { id: true, title: true },
  });
  if (!course) throw new HttpError(400, 'Choose a course available for this learner category');
  const tutor = await prisma.user.findFirst({
    where: {
      id: input.tutorId,
      organizationId: organization.id,
      role: Role.TUTOR,
      status: AccountStatus.APPROVED,
      isActive: true,
      instructedCourses: { some: { organizationId: organization.id, courseId: course.id } },
    },
    select: { id: true, name: true },
  });
  if (!tutor) throw new HttpError(400, 'Choose an approved, active Tutor who teaches this course');
  if (input.aadhaarNumber && !env.ENABLE_AADHAAR_FIELD) {
    throw new HttpError(503, 'Aadhaar collection is disabled for this deployment');
  }
  const aadhaarEncrypted = input.aadhaarNumber ? encryptStudentIdentifier(input.aadhaarNumber) : null;
  const apaarEncrypted = input.apaarId ? encryptStudentIdentifier(input.apaarId) : null;
  const passwordHash = await bcrypt.hash(input.password, 12);
  const studentId = await nextStudentId(organization.id);
  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          name: input.name,
          phone: input.phone,
          passwordHash,
          role: Role.STUDENT,
          status: AccountStatus.APPROVED,
          isActive: true,
        },
        select: { id: true, name: true, email: true, phone: true, status: true },
      });
      const studentProfile = await tx.studentProfile.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          studentId,
          fatherName: input.fatherName,
          motherName: input.motherName,
          currentEducation: input.currentEducation,
          learnerCategory: input.learnerCategory,
          currentCourse: course.title,
          interestedCourse: course.title,
          institutionName: input.learnerCategory === LearnerCategory.SCHOOL ? input.schoolName : null,
          educationYear: input.learnerCategory === LearnerCategory.SCHOOL
            ? input.classGrade
            : input.learnerCategory === LearnerCategory.COLLEGE ? input.yearOfStudy : null,
          collegeName: input.learnerCategory === LearnerCategory.COLLEGE ? input.collegeName : null,
          educationLevel: input.learnerCategory === LearnerCategory.COLLEGE ? input.degreeDepartment : null,
          organizationName: input.learnerCategory === LearnerCategory.PROFESSIONAL ? input.companyName : null,
          professionalDesignation: input.learnerCategory === LearnerCategory.PROFESSIONAL ? input.designation : null,
          aadhaarEncrypted,
          aadhaarLast4: input.aadhaarNumber?.slice(-4) ?? null,
          apaarIdEncrypted: apaarEncrypted,
          apaarIdLast4: input.apaarId?.slice(-4) ?? null,
          piiConsentAt: input.aadhaarNumber || input.apaarId ? new Date() : null,
          selectedTutorId: tutor.id,
          status: StudentStatus.APPROVED,
          approvedById: actorId,
          approvedAt: new Date(),
        },
        select: { id: true, studentId: true, learnerCategory: true, status: true },
      });
      await tx.enrollment.create({
        data: {
          organizationId: organization.id,
          courseId: course.id,
          studentId: user.id,
          selectedTutorId: tutor.id,
          status: EnrollmentStatus.ACTIVE,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          actorId,
          action: 'STUDENT_CREATED_BY_SUPER_ADMIN',
          targetType: 'StudentProfile',
          targetId: studentProfile.id,
          metadata: { studentId, learnerCategory: input.learnerCategory, courseId: course.id, tutorId: tutor.id },
        },
      });
      return {
        ...user,
        studentProfile,
        organization: { id: organization.id, name: organization.name },
        course: { id: course.id, title: course.title },
        tutor,
        aadhaarNumber: input.aadhaarNumber ? `XXXX-XXXX-${input.aadhaarNumber.slice(-4)}` : null,
      };
    });
    return created;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'Email or Student ID is already in use in this organization');
    }
    throw error;
  }
}

export async function listSuperAdminStudents(input: StudentListInput) {
  const term = input.search?.trim();
  const enrollmentStudentIds = input.courseId
    ? await prisma.enrollment.findMany({
      where: {
        courseId: input.courseId,
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
        status: EnrollmentStatus.ACTIVE,
      },
      select: { studentId: true },
    }).then((items) => items.map(({ studentId }) => studentId))
    : null;
  if (enrollmentStudentIds && enrollmentStudentIds.length === 0) {
    return { students: [], pagination: { page: input.page, pageSize: input.pageSize, total: 0, totalPages: 0 } };
  }
  const where: Prisma.StudentProfileWhereInput = {
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    ...(input.category ? { learnerCategory: input.category } : {}),
    ...(enrollmentStudentIds ? { userId: { in: enrollmentStudentIds } } : {}),
    user: {
      is: {
        role: Role.STUDENT,
        ...(input.status ? { status: input.status } : {}),
      },
    },
    ...(term ? {
      OR: [
        { studentId: { contains: term, mode: 'insensitive' } },
        { user: { is: { name: { contains: term, mode: 'insensitive' } } } },
        { user: { is: { email: { contains: term, mode: 'insensitive' } } } },
      ],
    } : {}),
  };
  const [total, profiles] = await prisma.$transaction([
    prisma.studentProfile.count({ where }),
    prisma.studentProfile.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { studentId: 'asc' }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        organizationId: true,
        studentId: true,
        learnerCategory: true,
        currentCourse: true,
        user: { select: { id: true, name: true, email: true, status: true, isActive: true, createdAt: true } },
        organization: { select: { name: true, isSystem: true } },
      },
    }),
  ]);
  const enrollments = profiles.length ? await prisma.enrollment.findMany({
    where: {
      studentId: { in: profiles.map(({ user }) => user.id) },
      status: EnrollmentStatus.ACTIVE,
      ...(input.courseId ? { courseId: input.courseId } : {}),
    },
    orderBy: { enrolledAt: 'desc' },
    select: {
      studentId: true,
      course: { select: { id: true, title: true, code: true } },
      selectedTutor: { select: { name: true } },
    },
  }) : [];
  const enrollmentByStudent = new Map<string, (typeof enrollments)[number]>();
  for (const enrollment of enrollments) {
    if (!enrollmentByStudent.has(enrollment.studentId)) enrollmentByStudent.set(enrollment.studentId, enrollment);
  }
  return {
    students: profiles.map(({ organization, user, ...profile }) => {
      const enrollment = enrollmentByStudent.get(user.id);
      return {
        ...profile,
        name: user.name,
        email: user.email,
        status: user.status,
        isActive: user.isActive,
        organizationName: organization.isSystem ? 'Independent' : organization.name,
        course: enrollment?.course ?? null,
        tutor: enrollment?.selectedTutor ?? null,
      };
    }),
    pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total / input.pageSize) },
  };
}
