import { EnrollmentStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

export async function canAccessContent(input: {
  organizationId: string;
  userId: string;
  role: Role;
  courseId: string | null;
  published: boolean;
  freePreview?: boolean;
}): Promise<boolean> {
  if (input.role !== Role.STUDENT) return true;
  if (!input.published) return false;
  if (!input.courseId) return true;
  const profile = await prisma.studentProfile.findFirst({
    where: { organizationId: input.organizationId, userId: input.userId },
    select: { learnerCategory: true },
  });
  if (!profile) return false;
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId: input.organizationId,
      studentId: input.userId,
      courseId: input.courseId,
      status: EnrollmentStatus.ACTIVE,
      ...(profile.learnerCategory ? {
        course: {
          OR: [
            { eligibleLearnerCategories: { has: profile.learnerCategory } },
            { learnerCategory: profile.learnerCategory },
          ],
        },
      } : {}),
    },
    select: { id: true },
  });
  if (!enrollment) return false;
  const organization = await prisma.organization.findFirst({
    where: { id: input.organizationId },
    select: { paymentsEnabled: true },
  });
  if (!organization?.paymentsEnabled || input.freePreview) return true;
  return Boolean(await prisma.subscription.findFirst({
    where: {
      organizationId: input.organizationId,
      studentId: input.userId,
      courseId: input.courseId,
      status: 'ACTIVE',
      endsAt: { gt: new Date() },
    },
    select: { id: true },
  }));
}

export async function assertActiveCourseEnrollment(organizationId: string, userId: string, courseId: string): Promise<void> {
  const profile = await prisma.studentProfile.findFirst({
    where: { organizationId, userId },
    select: { learnerCategory: true },
  });
  if (!profile) throw new HttpError(404, 'Student profile not found');
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId,
      studentId: userId,
      courseId,
      ...(profile.learnerCategory ? {
        course: {
          OR: [
            { eligibleLearnerCategories: { has: profile.learnerCategory } },
            { learnerCategory: profile.learnerCategory },
          ],
        },
      } : {}),
    },
    select: { status: true },
  });
  if (enrollment?.status === EnrollmentStatus.COMPLETED) {
    throw new HttpError(403, 'Course completed. Access to course materials is no longer available.');
  }
  if (enrollment?.status !== EnrollmentStatus.ACTIVE) {
    throw new HttpError(404, 'Course enrollment not found');
  }
}

export async function requireContentAccess(input: Parameters<typeof canAccessContent>[0]): Promise<void> {
  if (input.role === Role.STUDENT && input.courseId) {
    const enrollment = await prisma.enrollment.findFirst({
      where: {
        organizationId: input.organizationId,
        studentId: input.userId,
        courseId: input.courseId,
      },
      select: { status: true },
    });
    if (enrollment?.status === EnrollmentStatus.COMPLETED) {
      throw new HttpError(403, 'Course completed. Access to course materials is no longer available.');
    }
  }
  if (!await canAccessContent(input)) {
    throw new HttpError(402, 'A current course subscription is required. Open Pay My Fee to unlock access.');
  }
}
