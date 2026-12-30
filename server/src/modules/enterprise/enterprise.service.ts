import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { AccountStatus, EnrollmentStatus, RegistrationLinkSource, Role, StudentStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import {
  bulkImportStudentsSchema,
  createParentLinkSchema,
  updateEnterpriseSettingsSchema,
} from './enterprise.schemas.js';

export async function getEnterpriseSettings(organizationId: string) {
  const [org, usedSeats] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, seatLimit: true, ssoEnabled: true, ssoProvider: true },
    }),
    prisma.user.count({
      where: { organizationId, role: Role.STUDENT, isActive: true },
    }),
  ]);
  if (!org) throw new HttpError(404, 'Organization not found');
  return { ...org, usedSeats };
}

export async function updateEnterpriseSettings(
  organizationId: string,
  input: z.infer<typeof updateEnterpriseSettingsSchema>,
) {
  return prisma.organization.update({
    where: { id: organizationId },
    data: {
      ...(input.seatLimit !== undefined ? { seatLimit: input.seatLimit } : {}),
      ...(input.ssoEnabled !== undefined ? { ssoEnabled: input.ssoEnabled } : {}),
      ...(input.ssoProvider !== undefined ? { ssoProvider: input.ssoProvider } : {}),
    },
    select: { id: true, seatLimit: true, ssoEnabled: true, ssoProvider: true },
  });
}

export async function bulkImportStudents(
  organizationId: string,
  actorId: string,
  input: z.infer<typeof bulkImportStudentsSchema>,
) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { seatLimit: true },
  });
  const currentSeats = await prisma.user.count({ where: { organizationId, role: Role.STUDENT, isActive: true } });

  const created: Array<{ email: string; studentId: string; temporaryPassword: string }> = [];
  let skippedCount = 0;

  for (const row of input.rows) {
    if (org?.seatLimit && currentSeats + created.length >= org.seatLimit) {
      throw new HttpError(409, `Organization seat limit (${org.seatLimit}) reached after importing ${created.length} students.`);
    }
    const existing = await prisma.user.findFirst({
      where: { organizationId, email: { equals: row.email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) {
      skippedCount += 1;
      continue;
    }
    const temporaryPassword = randomBytes(12).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    const studentId = `STU-${randomBytes(4).toString('hex').toUpperCase()}`;

    await prisma.user.create({
      data: {
        organizationId,
        email: row.email,
        name: row.name,
        phone: row.phone ?? null,
        passwordHash,
        role: Role.STUDENT,
        status: AccountStatus.APPROVED,
        mustChangePassword: true,
        studentProfile: {
          create: {
            organizationId,
            studentId,
            status: StudentStatus.APPROVED,
            linkSource: RegistrationLinkSource.DIRECT,
            registeredByUserId: actorId,
          },
        },
      },
    });
    created.push({ email: row.email, studentId, temporaryPassword });
  }

  await prisma.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'BULK_STUDENTS_IMPORTED',
      targetType: 'Organization',
      targetId: organizationId,
      metadata: { createdCount: created.length, skippedCount },
    },
  });

  return { createdCount: created.length, skippedCount, created };
}

export async function getAnalytics(organizationId: string) {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [totalStudents, totalEnrollments, paymentSum, activeDaysLast30, courses] = await Promise.all([
    prisma.user.count({ where: { organizationId, role: Role.STUDENT } }),
    prisma.enrollment.count({ where: { organizationId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } } }),
    prisma.payment.aggregate({ where: { organizationId, status: 'PAID' }, _sum: { amount: true } }),
    prisma.userActivityDay.count({ where: { organizationId, activityDate: { gte: thirtyDaysAgo } } }),
    prisma.course.findMany({
      where: { organizationId },
      take: 10,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        code: true,
        title: true,
        _count: { select: { enrollments: true } },
        lessons: {
          orderBy: { sortOrder: 'asc' },
          take: 12,
          select: {
            id: true,
            title: true,
            _count: { select: { progress: { where: { completed: true } } } },
          },
        },
      },
    }),
  ]);

  const courseFunnel = courses.map((course) => {
    const enrolled = course._count.enrollments;
    return {
      courseId: course.id,
      code: course.code,
      title: course.title,
      enrolled,
      lessons: course.lessons.map((lesson) => ({
        lessonId: lesson.id,
        title: lesson.title,
        completedCount: lesson._count.progress,
        completionRate: enrolled > 0 ? Math.round((lesson._count.progress / enrolled) * 100) : 0,
      })),
    };
  });

  return {
    totalStudents,
    totalEnrollments,
    totalRevenue: Number(paymentSum._sum.amount ?? 0),
    activeDaysLast30,
    courseFunnel,
  };
}

export async function createParentLink(organizationId: string, input: z.infer<typeof createParentLinkSchema>) {
  const student = await prisma.user.findFirst({
    where: { id: input.studentUserId, organizationId, role: Role.STUDENT },
    select: { id: true },
  });
  if (!student) throw new HttpError(404, 'Student not found');
  const accessCode = `PAR-${randomBytes(5).toString('hex').toUpperCase()}`;
  return prisma.parentStudentLink.upsert({
    where: {
      organizationId_studentUserId_parentEmail: {
        organizationId,
        studentUserId: student.id,
        parentEmail: input.parentEmail,
      },
    },
    create: {
      organizationId,
      studentUserId: student.id,
      parentName: input.parentName,
      parentEmail: input.parentEmail,
      accessCode,
    },
    update: { parentName: input.parentName },
  });
}

export async function listParentLinks(organizationId: string) {
  return prisma.parentStudentLink.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    include: { studentUser: { select: { id: true, name: true, email: true } } },
  });
}

export async function getParentDigest(accessCode: string) {
  const link = await prisma.parentStudentLink.findUnique({
    where: { accessCode: accessCode.trim() },
    include: {
      organization: { select: { id: true, name: true } },
      studentUser: { select: { id: true, name: true, email: true } },
    },
  });
  if (!link) throw new HttpError(404, 'Parent access code not found');

  const [enrollments, attendance, attempts] = await Promise.all([
    prisma.enrollment.findMany({
      where: { organizationId: link.organizationId, studentId: link.studentUserId },
      include: { course: { select: { id: true, code: true, title: true } } },
    }),
    prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: { organizationId: link.organizationId, studentId: link.studentUserId },
      _count: { _all: true },
    }),
    prisma.assessmentAttempt.findMany({
      where: { organizationId: link.organizationId, studentId: link.studentUserId, status: 'SUBMITTED' },
      orderBy: { submittedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        score: true,
        submittedAt: true,
        assessment: { select: { title: true, totalMarks: true } },
      },
    }),
  ]);

  return {
    parentName: link.parentName,
    studentName: link.studentUser.name,
    organizationName: link.organization.name,
    courses: enrollments.map((e) => ({ code: e.course.code, title: e.course.title, status: e.status })),
    attendanceSummary: attendance.map((a) => ({ status: a.status, count: a._count._all })),
    recentAssessments: attempts.map((a) => ({
      id: a.id,
      title: a.assessment.title,
      score: a.score,
      totalMarks: a.assessment.totalMarks,
      submittedAt: a.submittedAt,
    })),
  };
}
