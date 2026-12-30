import { isPlatformRole } from '../../utils/roles.js';
import {
  AccountStatus,
  AssessmentStatus,
  CourseStatus,
  EnrollmentStatus,
  ExpertSessionStatus,
  LearnerCategory,
  NotificationType,
  Prisma,
  Role,
  SyllabusStatus,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { basename, extname } from 'node:path';
import type { Express } from 'express';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { localDiskStorage } from '../notes/storage.service.js';
import { notifyAfterCommit, notifyCourseStudents } from '../notifications/notifications.service.js';

type CourseInput = {
  code: string;
  title: string;
  description?: string | null;
  thumbnailUrl?: string | null;
  category: string;
  learnerCategory?: LearnerCategory;
  eligibleLearnerCategories?: LearnerCategory[];
  plannedHours: number;
  registrationMonthlyFee?: number | null;
  startDate: string;
  endDate: string;
  minimumAttendancePercent: number;
  requiresAssessmentPass: boolean;
  requirePaymentBeforeAccess?: boolean;
  instructorIds: string[];
  registrationVisibilityEnabled?: boolean;
};
type CourseUpdate = Partial<CourseInput>;
type ListInput = { search?: string; status?: CourseStatus; category?: LearnerCategory };

function courseInclude(organizationId: string, role: Role, userId: string): Prisma.CourseInclude {
  return {
    organization: { select: { currency: true } },
    instructors: {
      where: role === Role.TUTOR ? { instructorId: userId } : {},
      select: { instructor: { select: { id: true, name: true } } },
      orderBy: { assignedAt: 'asc' },
    },
    topics: { orderBy: { order: 'asc' } },
    notes: {
      where: { deletedAt: null },
      select: { id: true, title: true, subject: true, published: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    },
    _count: {
      select: {
        enrollments: role === Role.TUTOR
          ? { where: { organizationId, status: EnrollmentStatus.ACTIVE, selectedTutorId: userId } }
          : true,
        notes: true,
      },
    },
  };
}

function courseWhere(organizationId: string, userId: string, role: Role, input: ListInput = {}): Prisma.CourseWhereInput {
  return {
    organizationId,
    ...(role === Role.TUTOR ? { instructors: { some: { instructorId: userId } } } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.category ? { eligibleLearnerCategories: { has: input.category } } : {}),
    ...(input.search ? {
      OR: [
        { code: { contains: input.search, mode: 'insensitive' } },
        { title: { contains: input.search, mode: 'insensitive' } },
        { category: { contains: input.search, mode: 'insensitive' } },
      ],
    } : {}),
  };
}

function isoDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

async function validateInstructors(organizationId: string, instructorIds: string[]) {
  const distinctIds = [...new Set(instructorIds)];
  if (distinctIds.length !== instructorIds.length) throw new HttpError(400, 'Tutor IDs must be unique');
  const instructors = await prisma.user.findMany({
    where: {
      id: { in: distinctIds },
      organizationId,
      role: Role.TUTOR,
      status: AccountStatus.APPROVED,
      isActive: true,
    },
    select: { id: true },
  });
  if (instructors.length !== distinctIds.length) {
    throw new HttpError(400, 'Select only active, approved Tutors from your organization');
  }
}

async function assertUniqueCourseTitle(
  organizationId: string,
  title: string,
  learnerCategories: LearnerCategory[],
  excludeCourseId?: string,
) {
  const duplicate = await prisma.course.findFirst({
    where: {
      organizationId,
      ...(excludeCourseId ? { id: { not: excludeCourseId } } : {}),
      title: { equals: title, mode: 'insensitive' },
      OR: [
        { learnerCategory: { in: learnerCategories } },
        { eligibleLearnerCategories: { hasSome: learnerCategories } },
      ],
    },
    select: { id: true },
  });
  if (duplicate) throw new HttpError(409, 'A course with this name already exists in this learner category');
}

async function uniqueGeneratedCourseCode(organizationId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = `ORG-${randomBytes(8).toString('hex').toUpperCase()}`;
    if (!(await prisma.course.findUnique({
      where: { organizationId_code: { organizationId, code } },
      select: { id: true },
    }))) return code;
  }
  throw new HttpError(503, 'Unable to generate a course code. Please try again.');
}

function defaultCourseDates() {
  const startDate = new Date();
  startDate.setUTCHours(0, 0, 0, 0);
  const endDate = new Date(startDate);
  endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
  return { startDate, endDate };
}

export async function listSharedCourseCatalog() {
  const self = await prisma.organization.findFirst({
    where: { code: 'SELF', isSystem: true, isPlatformOwner: false },
    select: { id: true },
  });
  if (!self) throw new HttpError(503, 'The shared course catalog is not configured');
  return prisma.course.findMany({
    where: { organizationId: self.id, status: CourseStatus.PUBLISHED },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      learnerCategory: true,
      eligibleLearnerCategories: true,
      plannedHours: true,
    },
    orderBy: [{ learnerCategory: 'asc' }, { title: 'asc' }],
  });
}

export async function createSimpleOrganizationCourse(
  organizationId: string,
  actorId: string,
  input: { title: string; category: LearnerCategory; description?: string; durationHours?: number },
) {
  await assertUniqueCourseTitle(organizationId, input.title, [input.category]);
  const { startDate, endDate } = defaultCourseDates();
  const code = await uniqueGeneratedCourseCode(organizationId);
  return prisma.$transaction(async (tx) => {
    const course = await tx.course.create({
      data: {
        organizationId,
        createdById: actorId,
        code,
        title: input.title,
        description: input.description || null,
        category: input.category,
        learnerCategory: input.category,
        eligibleLearnerCategories: [input.category],
        plannedHours: input.durationHours ?? 30,
        startDate,
        endDate,
        status: CourseStatus.PUBLISHED,
      },
      include: courseInclude(organizationId, Role.ORG_ADMIN, actorId),
    });
    await audit(tx, organizationId, actorId, 'COURSE_CREATED', 'Course', course.id, { code, source: 'ORG_ADMIN_MY_COURSES' });
    return course;
  });
}

export async function copySharedCatalogCourse(organizationId: string, actorId: string, catalogCourseId: string) {
  const self = await prisma.organization.findFirst({
    where: { code: 'SELF', isSystem: true, isPlatformOwner: false },
    select: { id: true },
  });
  if (!self) throw new HttpError(503, 'The shared course catalog is not configured');
  const source = await prisma.course.findFirst({
    where: { id: catalogCourseId, organizationId: self.id, status: CourseStatus.PUBLISHED },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      learnerCategory: true,
      eligibleLearnerCategories: true,
      plannedHours: true,
    },
  });
  if (!source) throw new HttpError(404, 'Shared catalog course not found');
  await assertUniqueCourseTitle(organizationId, source.title, source.eligibleLearnerCategories);
  const { startDate, endDate } = defaultCourseDates();
  const code = await uniqueGeneratedCourseCode(organizationId);
  return prisma.$transaction(async (tx) => {
    const course = await tx.course.create({
      data: {
        organizationId,
        createdById: actorId,
        catalogSourceId: source.id,
        code,
        title: source.title,
        description: source.description,
        category: source.category,
        learnerCategory: source.learnerCategory,
        eligibleLearnerCategories: source.eligibleLearnerCategories,
        plannedHours: source.plannedHours,
        startDate,
        endDate,
        status: CourseStatus.PUBLISHED,
      },
      include: courseInclude(organizationId, Role.ORG_ADMIN, actorId),
    });
    await audit(tx, organizationId, actorId, 'COURSE_CREATED', 'Course', course.id, {
      code,
      source: 'SHARED_CATALOG',
      catalogCourseId: source.id,
    });
    return course;
  });
}

async function managedCourse(organizationId: string, userId: string, role: Role, courseId: string) {
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      organizationId,
      ...(role === Role.TUTOR ? { instructors: { some: { instructorId: userId } } } : {}),
    },
    include: courseInclude(organizationId, role, userId),
  });
  if (!course) {
    if (role === Role.TUTOR) {
      const tenantCourse = await prisma.course.findFirst({
        where: { id: courseId, organizationId },
        select: { id: true },
      });
      if (tenantCourse) throw new HttpError(403, 'You are not assigned to this course');
    }
    if (role === Role.ORG_ADMIN) {
      const otherTenantCourse = await prisma.course.findUnique({ where: { id: courseId }, select: { organizationId: true } });
      if (otherTenantCourse && otherTenantCourse.organizationId !== organizationId) {
        throw new HttpError(403, 'You cannot manage courses from another organization');
      }
    }
    throw new HttpError(404, 'Course not found');
  }
  return course;
}

async function audit(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Prisma.InputJsonValue = {},
) {
  await tx.auditLog.create({
    data: { organizationId, actorId, action, targetType, targetId, metadata },
  });
}

export async function listCourses(organizationId: string, userId: string, role: Role, input: ListInput) {
  return prisma.course.findMany({
    where: courseWhere(organizationId, userId, role, input),
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    include: courseInclude(organizationId, role, userId),
  });
}

export async function listPlatformCourses(input: ListInput) {
  return prisma.course.findMany({
    where: {
      ...(input.status ? { status: input.status } : {}),
      ...(input.category ? { eligibleLearnerCategories: { has: input.category } } : {}),
      ...(input.search ? {
        OR: [
          { code: { contains: input.search, mode: 'insensitive' } },
          { title: { contains: input.search, mode: 'insensitive' } },
          { category: { contains: input.search, mode: 'insensitive' } },
          { organization: { is: { name: { contains: input.search, mode: 'insensitive' } } } },
        ],
      } : {}),
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    include: {
      organization: { select: { id: true, name: true, code: true, currency: true } },
      instructors: {
        select: { instructor: { select: { id: true, name: true } } },
        orderBy: { assignedAt: 'asc' },
      },
      topics: { orderBy: { order: 'asc' } },
      notes: {
        where: { deletedAt: null },
        select: { id: true, title: true, subject: true, published: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      },
      _count: { select: { enrollments: true, notes: true } },
    },
  });
}

export async function listAssignableInstructors(organizationId: string, actorId: string, role: Role) {
  return prisma.user.findMany({
    where: {
      organizationId,
      role: Role.TUTOR,
      status: AccountStatus.APPROVED,
      isActive: true,
      ...(role === Role.TUTOR ? { id: actorId } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}

export async function getManagedCourse(organizationId: string, userId: string, role: Role, courseId: string) {
  return managedCourse(organizationId, userId, role, courseId);
}

export async function listCourseCertificates(organizationId: string, userId: string, role: Role, courseId: string) {
  await managedCourse(organizationId, userId, role, courseId);
  return prisma.certificate.findMany({
    where: {
      organizationId,
      courseId,
      ...(role === Role.TUTOR ? {
        student: {
          enrollments: {
            some: {
              organizationId,
              courseId,
              selectedTutorId: userId,
            },
          },
        },
      } : {}),
    },
    select: {
      id: true,
      certificateNo: true,
      issuedStudentName: true,
      issuedAt: true,
      student: {
        select: { name: true, studentProfile: { select: { studentId: true } } },
      },
    },
    orderBy: { issuedAt: 'desc' },
  });
}

export async function getCourseSyllabus(organizationId: string, userId: string, role: Role, courseId: string) {
  if (role !== Role.TUTOR && role !== Role.ORG_ADMIN) throw new HttpError(403, 'Only Tutors and organization administrators can manage syllabi');
  await managedCourse(organizationId, userId, role, courseId);
  return prisma.courseSyllabus.findUnique({
    where: { organizationId_courseId: { organizationId, courseId } },
    select: { id: true, courseId: true, content: true, documentOriginalName: true, status: true, updatedAt: true },
  });
}

export async function saveCourseSyllabus(
  organizationId: string,
  userId: string,
  role: Role,
  courseId: string,
  input: { content: string; status: SyllabusStatus },
) {
  if (role !== Role.TUTOR && role !== Role.ORG_ADMIN) throw new HttpError(403, 'Only Tutors and organization administrators can manage syllabi');
  const course = await managedCourse(organizationId, userId, role, courseId);
  const current = await prisma.courseSyllabus.findUnique({
    where: { organizationId_courseId: { organizationId, courseId } },
    select: { id: true, status: true, documentStorageKey: true },
  });
  if (!input.content.trim() && !current?.documentStorageKey) {
    throw new HttpError(400, 'Add syllabus content or upload a PDF before saving or publishing');
  }
  const syllabus = await prisma.$transaction(async (tx) => {
    const updated = await tx.courseSyllabus.upsert({
      where: { organizationId_courseId: { organizationId, courseId } },
      create: { organizationId, courseId, content: input.content, status: input.status },
      update: { content: input.content, status: input.status },
      select: { id: true, courseId: true, content: true, documentOriginalName: true, status: true, updatedAt: true },
    });
    const action = input.status === SyllabusStatus.PUBLISHED
      ? 'COURSE_SYLLABUS_PUBLISHED'
      : current?.status === SyllabusStatus.PUBLISHED
        ? 'COURSE_SYLLABUS_UNPUBLISHED'
        : 'COURSE_SYLLABUS_SAVED';
    await audit(tx, organizationId, userId, action, 'CourseSyllabus', updated.id, {
      courseId,
      status: input.status,
    });
    return updated;
  });
  if (input.status === SyllabusStatus.PUBLISHED) {
    await notifyAfterCommit(() => notifyCourseStudents(organizationId, courseId, {
      type: NotificationType.CONTENT_PUBLISHED,
      title: 'Course syllabus published',
      body: `The syllabus for ${course.title} is now available.`,
      link: `/student/courses/${courseId}/syllabus`,
      groupKey: `course:${courseId}:content`,
      dedupeKey: `course-syllabus:${syllabus.id}:${syllabus.updatedAt.toISOString()}`,
    }), 'course syllabus publication');
  }
  return syllabus;
}

async function removeSyllabusFile(storageKey: string, courseId: string) {
  try {
    await localDiskStorage.remove(storageKey);
  } catch (error) {
    logger.error({ err: error, courseId }, 'Could not remove replaced course syllabus file');
  }
}

export async function uploadCourseSyllabusDocument(
  organizationId: string,
  userId: string,
  role: Role,
  courseId: string,
  file: Express.Multer.File | undefined,
) {
  if (role !== Role.TUTOR && role !== Role.ORG_ADMIN) throw new HttpError(403, 'Only Tutors and organization administrators can manage syllabi');
  if (!file) throw new HttpError(400, 'Choose a PDF syllabus file to upload');
  await managedCourse(organizationId, userId, role, courseId);
  const extension = extname(file.originalname).toLowerCase();
  if (extension !== '.pdf' || file.mimetype.toLowerCase() !== 'application/pdf'
    || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new HttpError(400, 'Upload a valid PDF file with a matching extension and MIME type');
  }
  if (file.size > 20 * 1024 * 1024) throw new HttpError(413, 'Syllabus PDFs must be 20 MB or smaller');
  const originalName = basename(file.originalname.replaceAll('\\', '/')).replace(/[\r\n"]/g, '').slice(0, 255);
  if (!originalName) throw new HttpError(400, 'The uploaded file must have a valid filename');

  const current = await prisma.courseSyllabus.findUnique({
    where: { organizationId_courseId: { organizationId, courseId } },
    select: { id: true, documentStorageKey: true },
  });
  const storageKey = await localDiskStorage.save(file.buffer, '.pdf');
  let syllabus;
  try {
    syllabus = await prisma.$transaction(async (tx) => {
      const updated = await tx.courseSyllabus.upsert({
        where: { organizationId_courseId: { organizationId, courseId } },
        create: {
          organizationId,
          courseId,
          content: '',
          status: SyllabusStatus.DRAFT,
          documentStorageKey: storageKey,
          documentOriginalName: originalName,
          documentMimeType: 'application/pdf',
        },
        update: {
          status: SyllabusStatus.DRAFT,
          documentStorageKey: storageKey,
          documentOriginalName: originalName,
          documentMimeType: 'application/pdf',
        },
        select: { id: true, courseId: true, content: true, documentOriginalName: true, status: true, updatedAt: true },
      });
      await audit(tx, organizationId, userId, 'COURSE_SYLLABUS_DOCUMENT_UPLOADED', 'CourseSyllabus', updated.id, {
        courseId,
        originalName,
      });
      return updated;
    });
  } catch (error) {
    await removeSyllabusFile(storageKey, courseId);
    throw error;
  }
  if (current?.documentStorageKey) await removeSyllabusFile(current.documentStorageKey, courseId);
  return syllabus;
}

export async function removeCourseSyllabusDocument(organizationId: string, userId: string, role: Role, courseId: string) {
  if (role !== Role.TUTOR && role !== Role.ORG_ADMIN) throw new HttpError(403, 'Only Tutors and organization administrators can manage syllabi');
  await managedCourse(organizationId, userId, role, courseId);
  const current = await prisma.courseSyllabus.findUnique({
    where: { organizationId_courseId: { organizationId, courseId } },
    select: { id: true, content: true, status: true, documentStorageKey: true },
  });
  if (!current?.documentStorageKey) throw new HttpError(404, 'No syllabus document is uploaded');
  const syllabus = await prisma.$transaction(async (tx) => {
    const updated = await tx.courseSyllabus.update({
      where: { organizationId_courseId: { organizationId, courseId } },
      data: {
        documentStorageKey: null,
        documentOriginalName: null,
        documentMimeType: null,
        ...(!current.content.trim() ? { status: SyllabusStatus.DRAFT } : {}),
      },
      select: { id: true, courseId: true, content: true, documentOriginalName: true, status: true, updatedAt: true },
    });
    await audit(tx, organizationId, userId, 'COURSE_SYLLABUS_DOCUMENT_REMOVED', 'CourseSyllabus', updated.id, { courseId });
    return updated;
  });
  await removeSyllabusFile(current.documentStorageKey, courseId);
  return syllabus;
}

export async function openCourseSyllabusDocument(organizationId: string, userId: string, role: Role, courseId: string) {
  let syllabus;
  if (role === Role.STUDENT) {
    const enrollment = await prisma.enrollment.findFirst({
      where: {
        organizationId,
        courseId,
        studentId: userId,
        status: EnrollmentStatus.ACTIVE,
        course: { organizationId, status: CourseStatus.PUBLISHED },
      },
      select: { id: true },
    });
    if (!enrollment) throw new HttpError(404, 'Course enrollment not found');
    syllabus = await prisma.courseSyllabus.findFirst({
      where: { organizationId, courseId, status: SyllabusStatus.PUBLISHED },
      select: { documentStorageKey: true, documentOriginalName: true, documentMimeType: true },
    });
  } else {
    if (role !== Role.TUTOR && role !== Role.ORG_ADMIN) throw new HttpError(403, 'Only Tutors and organization administrators can view syllabi');
    await managedCourse(organizationId, userId, role, courseId);
    syllabus = await prisma.courseSyllabus.findUnique({
      where: { organizationId_courseId: { organizationId, courseId } },
      select: { documentStorageKey: true, documentOriginalName: true, documentMimeType: true },
    });
  }
  if (!syllabus?.documentStorageKey || !syllabus.documentOriginalName || syllabus.documentMimeType !== 'application/pdf') {
    throw new HttpError(404, 'Syllabus document not found');
  }
  return {
    ...(await localDiskStorage.open(syllabus.documentStorageKey)),
    originalName: syllabus.documentOriginalName,
    mimeType: syllabus.documentMimeType,
  };
}

export async function getStudentCourseSyllabus(organizationId: string, studentId: string, courseId: string) {
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId,
      courseId,
      studentId,
      status: EnrollmentStatus.ACTIVE,
      course: { organizationId, status: CourseStatus.PUBLISHED },
    },
    select: { id: true },
  });
  if (!enrollment) throw new HttpError(404, 'Course enrollment not found');
  return prisma.courseSyllabus.findFirst({
    where: { organizationId, courseId, status: SyllabusStatus.PUBLISHED },
    select: { courseId: true, content: true, documentOriginalName: true, status: true, updatedAt: true },
  });
}

export async function createCourse(organizationId: string, actorId: string, role: Role, input: CourseInput) {
  if (isoDate(input.endDate) < isoDate(input.startDate)) throw new HttpError(400, 'End date must be on or after the start date');
  if (role !== Role.ORG_ADMIN && !isPlatformRole(role) && input.registrationMonthlyFee !== undefined) {
    throw new HttpError(403, 'Only an organization administrator can set the registration fee');
  }
  if (role === Role.TUTOR && input.instructorIds.some((id) => id !== actorId)) {
    throw new HttpError(403, 'Only an organization administrator can assign other Tutors');
  }
  const learnerCategory = input.learnerCategory ?? input.eligibleLearnerCategories?.[0] ?? LearnerCategory.PROFESSIONAL;
  const eligibleLearnerCategories = input.eligibleLearnerCategories ?? [learnerCategory];
  if (input.registrationVisibilityEnabled && !eligibleLearnerCategories.includes(learnerCategory)) {
    throw new HttpError(400, 'The course must be eligible for its registration category');
  }
  if (input.registrationVisibilityEnabled && (input.registrationMonthlyFee == null || input.registrationMonthlyFee <= 0)) {
    throw new HttpError(400, 'A positive registration fee is required for a registration course');
  }
  await assertUniqueCourseTitle(organizationId, input.title, eligibleLearnerCategories);
  await validateInstructors(organizationId, input.instructorIds);
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.course.create({
        data: {
          organizationId,
          createdById: isPlatformRole(role) ? null : actorId,
          createdBySuperAdminId: isPlatformRole(role) ? actorId : null,
          status: input.registrationVisibilityEnabled ? CourseStatus.PUBLISHED : CourseStatus.DRAFT,
          code: input.code,
          title: input.title,
          description: input.description ?? null,
          thumbnailUrl: input.thumbnailUrl ?? null,
          category: input.category,
          learnerCategory,
          eligibleLearnerCategories,
          plannedHours: input.plannedHours,
          registrationMonthlyFee: input.registrationMonthlyFee ?? null,
          startDate: isoDate(input.startDate),
          endDate: isoDate(input.endDate),
          minimumAttendancePercent: input.minimumAttendancePercent,
          requiresAssessmentPass: input.requiresAssessmentPass,
          requirePaymentBeforeAccess: input.requirePaymentBeforeAccess ?? false,
        },
      });
      await tx.courseInstructor.createMany({
        data: input.instructorIds.map((instructorId) => ({ organizationId, courseId: created.id, instructorId })),
      });
      if (input.registrationVisibilityEnabled) {
        await tx.registrationCourseVisibility.create({
          data: { organizationId, courseId: created.id, learnerCategory, enabled: true, displayOrder: 0 },
        });
      }
      const course = await tx.course.findUniqueOrThrow({ where: { id: created.id }, include: courseInclude(organizationId, role, actorId) });
      await audit(tx, organizationId, actorId, 'COURSE_CREATED', 'Course', course.id, { code: course.code });
      return course;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'A course with this code already exists in your organization');
    }
    throw error;
  }
}

export async function updateCourse(
  organizationId: string,
  actorId: string,
  role: Role,
  courseId: string,
  input: CourseUpdate,
) {
  const existing = await managedCourse(organizationId, actorId, role, courseId);
  if (existing.status === CourseStatus.ARCHIVED) throw new HttpError(409, 'Archived courses cannot be edited');
  const audienceChanged = (input.category !== undefined && input.category !== existing.category)
    || (input.learnerCategory !== undefined && input.learnerCategory !== existing.learnerCategory)
    || (input.eligibleLearnerCategories !== undefined
      && [...input.eligibleLearnerCategories].sort().join(',') !== [...existing.eligibleLearnerCategories].sort().join(','));
  if (audienceChanged) {
    const activeEnrollments = await prisma.enrollment.count({
      where: { organizationId, courseId, status: EnrollmentStatus.ACTIVE },
    });
    if (activeEnrollments > 0) throw new HttpError(409, 'Course category cannot be changed while students are enrolled');
  }
  if (input.title !== undefined || input.learnerCategory !== undefined || input.eligibleLearnerCategories !== undefined) {
    await assertUniqueCourseTitle(
      organizationId,
      input.title ?? existing.title,
      input.eligibleLearnerCategories
        ?? (input.learnerCategory !== undefined ? [input.learnerCategory] : existing.eligibleLearnerCategories),
      courseId,
    );
  }
  if (role !== Role.ORG_ADMIN && !isPlatformRole(role) && input.instructorIds !== undefined) {
    throw new HttpError(403, 'Only an organization administrator can reassign course Tutors');
  }
  if (role !== Role.ORG_ADMIN && !isPlatformRole(role) && input.eligibleLearnerCategories !== undefined) {
    throw new HttpError(403, 'Only an organization administrator can change course learner categories');
  }
  if (role !== Role.ORG_ADMIN && !isPlatformRole(role) && input.registrationMonthlyFee !== undefined) {
    throw new HttpError(403, 'Only an organization administrator can set the registration fee');
  }
  const nextStartDate = input.startDate ? isoDate(input.startDate) : existing.startDate;
  const nextEndDate = input.endDate ? isoDate(input.endDate) : existing.endDate;
  if (nextEndDate < nextStartDate) throw new HttpError(400, 'End date must be on or after the start date');
  const nextHours = input.plannedHours ?? existing.plannedHours;
  const currentTopicHours = existing.topics.reduce((total, topic) => total + topic.plannedHours, 0);
  if (nextHours < currentTopicHours) throw new HttpError(409, 'Course planned hours cannot be less than the sum of its topic hours');
  if (input.instructorIds) await validateInstructors(organizationId, input.instructorIds);

  try {
    return await prisma.$transaction(async (tx) => {
      if (input.instructorIds) {
        await tx.courseInstructor.deleteMany({ where: { organizationId, courseId } });
        await tx.courseInstructor.createMany({
          data: input.instructorIds.map((instructorId) => ({ organizationId, courseId, instructorId })),
        });
      }
      const course = await tx.course.update({
        where: { id: courseId },
        data: {
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.thumbnailUrl !== undefined ? { thumbnailUrl: input.thumbnailUrl } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.requirePaymentBeforeAccess !== undefined ? { requirePaymentBeforeAccess: input.requirePaymentBeforeAccess } : {}),
          ...(input.eligibleLearnerCategories !== undefined ? {
            eligibleLearnerCategories: input.eligibleLearnerCategories,
            learnerCategory: input.learnerCategory ?? input.eligibleLearnerCategories[0]!,
          } : input.learnerCategory !== undefined ? {
            learnerCategory: input.learnerCategory,
            eligibleLearnerCategories: [input.learnerCategory],
          } : {}),
          ...(input.plannedHours !== undefined ? { plannedHours: input.plannedHours } : {}),
          ...(input.registrationMonthlyFee !== undefined ? { registrationMonthlyFee: input.registrationMonthlyFee } : {}),
          ...(input.startDate !== undefined ? { startDate: nextStartDate } : {}),
          ...(input.endDate !== undefined ? { endDate: nextEndDate } : {}),
          ...(input.minimumAttendancePercent !== undefined ? { minimumAttendancePercent: input.minimumAttendancePercent } : {}),
          ...(input.requiresAssessmentPass !== undefined ? { requiresAssessmentPass: input.requiresAssessmentPass } : {}),
        },
        include: courseInclude(organizationId, role, actorId),
      });
      await audit(tx, organizationId, actorId, 'COURSE_UPDATED', 'Course', course.id, { changedFields: Object.keys(input) });
      return course;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'A course with this code already exists in your organization');
    }
    throw error;
  }
}

export async function archiveCourse(organizationId: string, actorId: string, role: Role, courseId: string) {
  const existing = await managedCourse(organizationId, actorId, role, courseId);
  if (existing.status === CourseStatus.ARCHIVED) throw new HttpError(409, 'Course is already archived');
  const activeEnrollments = await prisma.enrollment.count({
    where: { organizationId, courseId, status: EnrollmentStatus.ACTIVE },
  });
  if (activeEnrollments > 0) throw new HttpError(409, 'This course has active student enrollments and cannot be removed');
  return prisma.$transaction(async (tx) => {
    const course = await tx.course.update({ where: { id: courseId }, data: { status: CourseStatus.ARCHIVED }, include: courseInclude(organizationId, role, actorId) });
    await tx.registrationCourseVisibility.updateMany({
      where: { organizationId, courseId },
      data: { enabled: false },
    });
    await audit(tx, organizationId, actorId, 'COURSE_ARCHIVED', 'Course', course.id);
    return course;
  });
}

export async function publishCourse(organizationId: string, actorId: string, role: Role, courseId: string) {
  const existing = await managedCourse(organizationId, actorId, role, courseId);
  if (existing.status !== CourseStatus.DRAFT) throw new HttpError(409, 'Only draft courses can be published');
  if (existing.topics.length === 0) throw new HttpError(409, 'Add at least one topic before publishing');
  return prisma.$transaction(async (tx) => {
    const course = await tx.course.update({ where: { id: courseId }, data: { status: CourseStatus.PUBLISHED }, include: courseInclude(organizationId, role, actorId) });
    await audit(tx, organizationId, actorId, 'COURSE_PUBLISHED', 'Course', course.id);
    return course;
  });
}

export async function createTopic(
  organizationId: string,
  actorId: string,
  role: Role,
  courseId: string,
  input: { title: string; plannedHours: number },
) {
  const course = await managedCourse(organizationId, actorId, role, courseId);
  if (course.status === CourseStatus.ARCHIVED) throw new HttpError(409, 'Archived courses cannot be changed');
  const currentHours = course.topics.reduce((total, topic) => total + topic.plannedHours, 0);
  if (currentHours + input.plannedHours > course.plannedHours) {
    throw new HttpError(409, 'Topic hours cannot exceed the course planned hours');
  }
  const order = course.topics.reduce((max, topic) => Math.max(max, topic.order), 0) + 1;
  return prisma.$transaction(async (tx) => {
    const topic = await tx.courseTopic.create({
      data: { organizationId, courseId, title: input.title, plannedHours: input.plannedHours, order },
    });
    await audit(tx, organizationId, actorId, 'COURSE_TOPIC_CREATED', 'CourseTopic', topic.id, { courseId });
    return topic;
  });
}

export async function reorderTopics(
  organizationId: string,
  actorId: string,
  role: Role,
  courseId: string,
  topicIds: string[],
) {
  const course = await managedCourse(organizationId, actorId, role, courseId);
  if (course.status === CourseStatus.ARCHIVED) throw new HttpError(409, 'Archived courses cannot be changed');
  const existingIds = course.topics.map((topic) => topic.id);
  if (existingIds.length !== topicIds.length || topicIds.some((id) => !existingIds.includes(id))) {
    throw new HttpError(400, 'Reorder must include every course topic exactly once');
  }
  await prisma.$transaction(async (tx) => {
    await tx.courseTopic.updateMany({
      where: { organizationId, courseId },
      data: { order: { multiply: -1 } },
    });
    for (const [index, id] of topicIds.entries()) {
      await tx.courseTopic.update({ where: { id }, data: { order: index + 1 } });
    }
    await audit(tx, organizationId, actorId, 'COURSE_TOPICS_REORDERED', 'Course', courseId, { topicIds });
  });
  return managedCourse(organizationId, actorId, role, courseId);
}

export async function setTopicCovered(
  organizationId: string,
  actorId: string,
  role: Role,
  courseId: string,
  topicId: string,
  covered: boolean,
) {
  const course = await managedCourse(organizationId, actorId, role, courseId);
  if (course.status === CourseStatus.ARCHIVED) throw new HttpError(409, 'Archived courses cannot be changed');
  const topic = course.topics.find((item) => item.id === topicId);
  if (!topic) throw new HttpError(404, 'Course topic not found');
  if (topic.covered === covered) return topic;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.courseTopic.update({
      where: { id: topicId },
      data: { covered, coveredAt: covered ? new Date() : null },
    });
    await audit(tx, organizationId, actorId, covered ? 'COURSE_TOPIC_COVERED' : 'COURSE_TOPIC_UNCOVERED', 'CourseTopic', topicId, { courseId });
    return updated;
  });
}

export async function listEnrollments(organizationId: string, actorId: string, role: Role, courseId: string, search?: string) {
  await managedCourse(organizationId, actorId, role, courseId);
  return prisma.enrollment.findMany({
    where: {
      organizationId,
      courseId,
      ...(role === Role.TUTOR ? { status: EnrollmentStatus.ACTIVE, selectedTutorId: actorId } : {}),
      ...(search ? {
        student: {
          OR: [
            { studentProfile: { studentId: { contains: search, mode: 'insensitive' } } },
            { name: { contains: search, mode: 'insensitive' } },
          ],
        },
      } : {}),
    },
    orderBy: [{ enrolledAt: 'desc' }, { id: 'asc' }],
    take: 100,
    select: {
      id: true,
      status: true,
      enrolledAt: true,
      completedAt: true,
      student: {
        select: {
          name: true,
          studentProfile: { select: { studentId: true } },
        },
      },
    },
  });
}

export async function approveEnrollment(
  organizationId: string,
  actorId: string,
  role: Role,
  courseId: string,
  enrollmentId: string,
) {
  await managedCourse(organizationId, actorId, role, courseId);
  const enrollment = await prisma.enrollment.findFirst({ where: { id: enrollmentId, organizationId, courseId } });
  if (!enrollment) throw new HttpError(404, 'Enrollment not found');
  if (enrollment.status !== EnrollmentStatus.PENDING) throw new HttpError(409, 'Enrollment is not pending approval');
  return prisma.$transaction(async (tx) => {
    const updated = await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { status: EnrollmentStatus.ACTIVE },
      select: { id: true, status: true, enrolledAt: true },
    });
    await audit(tx, organizationId, actorId, 'COURSE_ENROLLMENT_APPROVED', 'Enrollment', enrollment.id, { courseId });
    return updated;
  });
}

async function getStudentLearnerCategory(organizationId: string, studentId: string) {
  const profile = await prisma.studentProfile.findFirst({
    where: { organizationId, userId: studentId },
    select: { learnerCategory: true },
  });
  if (!profile) throw new HttpError(404, 'Student profile not found');
  return profile.learnerCategory;
}

function requireStudentLearnerCategory(learnerCategory: LearnerCategory | null): LearnerCategory {
  if (!learnerCategory) {
    throw new HttpError(403, 'Your registered learner category is missing. Contact your organization administrator.');
  }
  return learnerCategory;
}

export async function browseStudentCourses(
  organizationId: string,
  studentId: string,
  input: { search?: string; category?: LearnerCategory },
) {
  const learnerCategory = requireStudentLearnerCategory(await getStudentLearnerCategory(organizationId, studentId));
  if (input.category && learnerCategory !== input.category) {
    throw new HttpError(403, 'Requested category does not match your learner profile');
  }
  return prisma.course.findMany({
    where: {
      organizationId,
      status: CourseStatus.PUBLISHED,
      eligibleLearnerCategories: { has: learnerCategory },
      NOT: {
        registrationCourseVisibility: {
          some: {
            organizationId,
            learnerCategory,
            enabled: false,
          },
        },
      },
      ...(input.search ? {
        OR: [
          { code: { contains: input.search, mode: 'insensitive' } },
          { title: { contains: input.search, mode: 'insensitive' } },
          { category: { contains: input.search, mode: 'insensitive' } },
        ],
      } : {}),
    },
    orderBy: [{ title: 'asc' }, { id: 'asc' }],
    include: {
      organization: { select: { currency: true } },
      instructors: { select: { instructor: { select: { name: true } } }, orderBy: { assignedAt: 'asc' } },
      _count: { select: { topics: true } },
      enrollments: {
        where: { studentId },
        select: { id: true, status: true },
        take: 1,
      },
    },
  }).then((courses) => courses.map((course) => ({
    ...course,
    registrationMonthlyFee: course.registrationMonthlyFee?.toNumber() ?? null,
  })));
}

export async function listStudentEnrollments(organizationId: string, studentId: string) {
  const learnerCategory = await getStudentLearnerCategory(organizationId, studentId);
  const now = new Date();
  const enrollments = await prisma.enrollment.findMany({
    where: {
      organizationId,
      studentId,
      AND: [
        ...(learnerCategory ? [{ course: { eligibleLearnerCategories: { has: learnerCategory } } }] : []),
        {
          OR: [
            { status: EnrollmentStatus.ACTIVE, course: { status: CourseStatus.PUBLISHED } },
            { status: EnrollmentStatus.COMPLETED },
          ],
        },
      ],
    },
    orderBy: { enrolledAt: 'desc' },
    include: {
      course: {
        include: {
          instructors: { select: { instructor: { select: { name: true } } }, orderBy: { assignedAt: 'asc' } },
          topics: { orderBy: { order: 'asc' } },
          subscriptions: {
            where: { organizationId, studentId },
            select: {
              status: true,
              endsAt: true,
              tutor: { select: { id: true, name: true } },
            },
            orderBy: { endsAt: 'desc' },
            take: 1,
          },
          expertSessions: {
            where: {
              organizationId,
              OR: [
                { status: ExpertSessionStatus.LIVE },
                { status: ExpertSessionStatus.SCHEDULED, startsAt: { gt: now } },
              ],
            },
            select: { id: true, title: true, startsAt: true, durationMinutes: true, status: true },
            orderBy: { startsAt: 'asc' },
            take: 1,
          },
          _count: { select: { topics: true } },
        },
      },
      selectedTutor: { select: { id: true, name: true, tutorProfile: { select: { expertise: true, photoStorageKey: true } } } },
      pendingTutor: { select: { id: true, name: true } },
    },
  });
  return enrollments.map((enrollment) => {
    const coveredTopics = enrollment.course.topics.filter((topic) => topic.covered).length;
    const subscription = enrollment.course.subscriptions[0];
    const subscriptionStatus = !subscription
      ? 'NOT_SUBSCRIBED'
      : subscription.status === 'ACTIVE' && subscription.endsAt <= now
        ? 'EXPIRED'
        : subscription.status;
    return {
      id: enrollment.id,
      status: enrollment.status,
      enrolledAt: enrollment.enrolledAt,
      completedAt: enrollment.completedAt,
      selectedTutor: enrollment.selectedTutor ? {
        id: enrollment.selectedTutor.id,
        name: enrollment.selectedTutor.name,
        expertise: enrollment.selectedTutor.tutorProfile?.expertise ?? [],
        hasPhoto: Boolean(enrollment.selectedTutor.tutorProfile?.photoStorageKey),
      } : enrollment.course.subscriptions[0]?.tutor ?? null,
      pendingTutor: enrollment.pendingTutor,
      course: {
        ...enrollment.course,
        subscriptions: undefined,
        expertSessions: undefined,
        progressPercent: enrollment.course.topics.length === 0
          ? 0
          : Math.round((coveredTopics / enrollment.course.topics.length) * 100),
        learnedHours: enrollment.course.topics.reduce((total, topic) => total + (topic.covered ? topic.plannedHours : 0), 0),
        subscriptionStatus,
        nextSession: enrollment.status === EnrollmentStatus.ACTIVE ? enrollment.course.expertSessions[0] ?? null : null,
      },
    };
  });
}

export async function getStudentCourse(organizationId: string, studentId: string, courseId: string) {
  const learnerCategory = await getStudentLearnerCategory(organizationId, studentId);
  const courseAccess: Prisma.CourseWhereInput = learnerCategory
    ? {
      eligibleLearnerCategories: { has: learnerCategory },
      OR: [
        { status: CourseStatus.PUBLISHED },
        { enrollments: { some: { studentId, status: EnrollmentStatus.COMPLETED } } },
      ],
    }
    : {
      OR: [
        { status: CourseStatus.PUBLISHED, enrollments: { some: { studentId, status: EnrollmentStatus.ACTIVE } } },
        { enrollments: { some: { studentId, status: EnrollmentStatus.COMPLETED } } },
      ],
    };
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      organizationId,
      ...courseAccess,
      NOT: learnerCategory ? {
        registrationCourseVisibility: {
          some: { organizationId, learnerCategory, enabled: false },
        },
      } : {},
    },
    include: {
      instructors: { select: { instructor: { select: { id: true, name: true } } }, orderBy: { assignedAt: 'asc' } },
      topics: { orderBy: { order: 'asc' } },
      enrollments: {
        where: { studentId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.PENDING, EnrollmentStatus.COMPLETED] } },
        select: {
          id: true, status: true, enrolledAt: true, completedAt: true, selectedTutorId: true, pendingTutorId: true,
          selectedTutor: { select: { id: true, name: true } },
          pendingTutor: { select: { id: true, name: true } },
        },
        take: 1,
      },
      notes: {
        where: { organizationId, published: true, deletedAt: null },
        select: { id: true, title: true, subject: true, description: true, originalName: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      },
    },
  });
  if (!course) throw new HttpError(404, 'Course not found');
  const activeEnrollment = course.enrollments.some((enrollment) => enrollment.status === EnrollmentStatus.ACTIVE);
  const completedEnrollment = course.enrollments.some((enrollment) => enrollment.status === EnrollmentStatus.COMPLETED);
  let paymentLocked = false;
  if (course.requirePaymentBeforeAccess && !course.isFree && (activeEnrollment || completedEnrollment)) {
    const paidFee = await prisma.payment.findFirst({
      where: { organizationId, studentId, courseId, status: 'PAID' },
      select: { id: true },
    });
    paymentLocked = !paidFee;
  }
  const canViewContent = (activeEnrollment || completedEnrollment) && !paymentLocked;
  const coveredTopics = course.topics.filter((topic) => topic.covered).length;
  return {
    ...course,
    description: course.description,
    paymentLocked,
    topics: canViewContent ? course.topics : [],
    notes: canViewContent && activeEnrollment ? await prisma.note.findMany({
      where: {
        organizationId,
        courseId,
        published: true,
        deletedAt: null,
        savedBy: { some: { organizationId, studentId } },
      },
      select: { id: true, title: true, subject: true, description: true, originalName: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    }) : [],
    progressPercent: course.topics.length === 0 ? 0 : Math.round((coveredTopics / course.topics.length) * 100),
    assessments: completedEnrollment || paymentLocked ? [] : await prisma.assessment.findMany({
      where: { organizationId, courseId, status: AssessmentStatus.PUBLISHED },
      select: { id: true, title: true, instructions: true, totalMarks: true, passMark: true, durationMinutes: true, opensAt: true, closesAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  };
}

export async function enrollStudent(organizationId: string, studentId: string, actorId: string, courseId: string, selectedTutorId?: string) {
  const learnerCategory = requireStudentLearnerCategory(await getStudentLearnerCategory(organizationId, studentId));
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      organizationId,
      status: CourseStatus.PUBLISHED,
      NOT: {
        registrationCourseVisibility: {
          some: { organizationId, learnerCategory, enabled: false },
        },
      },
    },
    select: { id: true, code: true, eligibleLearnerCategories: true },
  });
  if (!course) throw new HttpError(404, 'Course not found');
  if (!course.eligibleLearnerCategories.includes(learnerCategory)) {
    throw new HttpError(403, 'This course is not available for your learner category');
  }
  if (selectedTutorId) {
    const validTutor = await prisma.courseInstructor.findFirst({
      where: { organizationId, courseId, instructorId: selectedTutorId },
      select: { courseId: true },
    });
    if (!validTutor) throw new HttpError(400, 'Selected tutor is not assigned to this course');
  }
  const existing = await prisma.enrollment.findUnique({
    where: { organizationId_courseId_studentId: { organizationId, courseId, studentId } },
  });
  if (existing && existing.status !== EnrollmentStatus.DROPPED) throw new HttpError(409, 'You are already enrolled in this course');
  const status = env.REQUIRE_ENROLLMENT_APPROVAL ? EnrollmentStatus.PENDING : EnrollmentStatus.ACTIVE;
  try {
    return await prisma.$transaction(async (tx) => {
      const enrollment = existing
        ? await tx.enrollment.update({
          where: { id: existing.id },
          data: { status, enrolledAt: new Date(), completedAt: null, ...(selectedTutorId ? { selectedTutorId } : {}) },
          select: { id: true, status: true, enrolledAt: true, selectedTutorId: true },
        })
        : await tx.enrollment.create({
          data: { organizationId, courseId, studentId, status, ...(selectedTutorId ? { selectedTutorId } : {}) },
          select: { id: true, status: true, enrolledAt: true, selectedTutorId: true },
        });
      await audit(tx, organizationId, actorId, 'COURSE_ENROLLED', 'Enrollment', enrollment.id, { courseId, status, selectedTutorId });
      return enrollment;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'You are already enrolled in this course');
    }
    throw error;
  }
}

export async function dropStudentCourse(organizationId: string, studentId: string, actorId: string, courseId: string) {
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId,
      courseId,
      studentId,
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.PENDING] },
      course: { status: CourseStatus.PUBLISHED },
    },
  });
  if (!enrollment) throw new HttpError(404, 'Active course enrollment not found');
  return prisma.$transaction(async (tx) => {
    const updated = await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { status: EnrollmentStatus.DROPPED, completedAt: null },
      select: { id: true, status: true, enrolledAt: true },
    });
    await audit(tx, organizationId, actorId, 'COURSE_DROPPED', 'Enrollment', enrollment.id, { courseId });
    return updated;
  });
}
