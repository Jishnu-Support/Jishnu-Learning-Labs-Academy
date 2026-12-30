import { randomBytes } from 'node:crypto';
import { EnrollmentStatus, MockInterviewStatus, Role } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import {
  awardBadgeSchema,
  createAssignmentSchema,
  createJourneySchema,
  gradeSubmissionSchema,
  requestInterviewSchema,
  updateInterviewSchema,
} from './journeys.schemas.js';

export async function listJourneys(organizationId: string, userId: string, role: Role) {
  const [journeys, enrollments] = await Promise.all([
    prisma.learningJourney.findMany({
      where: { organizationId, ...(role === Role.STUDENT ? { published: true } : {}) },
      orderBy: { createdAt: 'desc' },
      include: {
        steps: {
          orderBy: { sortOrder: 'asc' },
          include: { course: { select: { id: true, code: true, title: true, difficulty: true, plannedHours: true } } },
        },
      },
    }),
    role === Role.STUDENT
      ? prisma.enrollment.findMany({
        where: { organizationId, studentId: userId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } },
        select: { courseId: true, status: true },
      })
      : Promise.resolve([]),
  ]);

  const statusMap = new Map(enrollments.map((e) => [e.courseId, e.status]));

  return journeys.map((j) => ({
    ...j,
    steps: j.steps.map((s) => ({
      ...s,
      enrollmentStatus: statusMap.get(s.courseId) ?? null,
    })),
  }));
}

export async function createJourney(organizationId: string, input: z.infer<typeof createJourneySchema>) {
  return prisma.learningJourney.create({
    data: {
      organizationId,
      title: input.title,
      roleTrack: input.roleTrack,
      description: input.description ?? null,
      steps: {
        create: input.steps.map((step, index) => ({
          courseId: step.courseId,
          stageLabel: step.stageLabel,
          sortOrder: index,
          prerequisite: step.prerequisite,
        })),
      },
    },
    include: { steps: { include: { course: { select: { id: true, code: true, title: true } } } } },
  });
}

export async function listAssignments(organizationId: string, userId: string, role: Role) {
  return prisma.cohortAssignment.findMany({
    where: { organizationId },
    orderBy: { dueAt: 'asc' },
    include: {
      course: { select: { id: true, code: true, title: true } },
      submissions: {
        where: role === Role.STUDENT ? { studentUserId: userId } : undefined,
        include: { studentUser: { select: { id: true, name: true, email: true } } },
      },
    },
  });
}

export async function createAssignment(organizationId: string, input: z.infer<typeof createAssignmentSchema>) {
  const course = await prisma.course.findFirst({ where: { id: input.courseId, organizationId }, select: { id: true } });
  if (!course) throw new HttpError(404, 'Course not found');
  return prisma.cohortAssignment.create({
    data: {
      organizationId,
      courseId: course.id,
      title: input.title,
      instructions: input.instructions,
      dueAt: new Date(input.dueAt),
      maxScore: input.maxScore,
    },
  });
}

export async function submitAssignment(organizationId: string, assignmentId: string, studentUserId: string, submissionText: string) {
  const assignment = await prisma.cohortAssignment.findFirst({ where: { id: assignmentId, organizationId } });
  if (!assignment) throw new HttpError(404, 'Assignment not found');
  return prisma.cohortSubmission.upsert({
    where: { assignmentId_studentUserId: { assignmentId: assignment.id, studentUserId } },
    create: { organizationId, assignmentId: assignment.id, studentUserId, submissionText },
    update: { submissionText },
  });
}

export async function gradeSubmission(organizationId: string, submissionId: string, input: z.infer<typeof gradeSubmissionSchema>) {
  const sub = await prisma.cohortSubmission.findFirst({ where: { id: submissionId, organizationId } });
  if (!sub) throw new HttpError(404, 'Submission not found');
  return prisma.cohortSubmission.update({
    where: { id: sub.id },
    data: { score: input.score, feedback: input.feedback ?? null, gradedAt: new Date() },
  });
}

export async function listBadges(organizationId: string, userId: string, role: Role) {
  return prisma.skillBadge.findMany({
    where: { organizationId, ...(role === Role.STUDENT ? { studentUserId: userId } : {}) },
    orderBy: { issuedAt: 'desc' },
    include: { studentUser: { select: { id: true, name: true } } },
  });
}

export async function awardBadge(organizationId: string, input: z.infer<typeof awardBadgeSchema>) {
  const student = await prisma.user.findFirst({ where: { id: input.studentUserId, organizationId }, select: { id: true } });
  if (!student) throw new HttpError(404, 'Student not found');
  const verifyCode = `BADGE-${randomBytes(5).toString('hex').toUpperCase()}`;
  return prisma.skillBadge.create({
    data: {
      organizationId,
      studentUserId: student.id,
      title: input.title,
      skillTag: input.skillTag,
      verifyCode,
    },
  });
}

export async function verifyPublicCredential(code: string) {
  const trimmed = code.trim();
  const badge = await prisma.skillBadge.findUnique({
    where: { verifyCode: trimmed },
    include: {
      studentUser: { select: { name: true } },
      organization: { select: { name: true } },
    },
  });
  if (badge) {
    return {
      type: 'SKILL_BADGE',
      valid: true,
      title: badge.title,
      skillTag: badge.skillTag,
      recipientName: badge.studentUser.name,
      organizationName: badge.organization.name,
      issuedAt: badge.issuedAt,
      code: badge.verifyCode,
    };
  }
  const cert = await prisma.certificate.findFirst({
    where: { OR: [{ certificateNo: trimmed }, { verificationCode: trimmed }] },
    include: {
      student: { select: { name: true } },
      course: { select: { title: true, code: true } },
      organization: { select: { name: true } },
    },
  });
  if (cert) {
    return {
      type: 'CERTIFICATE',
      valid: true,
      title: `${cert.course.code} · ${cert.course.title}`,
      recipientName: cert.issuedStudentName ?? cert.student.name,
      organizationName: cert.organization.name,
      issuedAt: cert.issuedAt,
      code: cert.verificationCode || cert.certificateNo,
    };
  }
  throw new HttpError(404, 'Credential verification code not found');
}

export async function listMockInterviews(organizationId: string, userId: string, role: Role) {
  return prisma.mockInterview.findMany({
    where: { organizationId, ...(role === Role.STUDENT ? { studentUserId: userId } : {}) },
    orderBy: { scheduledFor: 'desc' },
    include: {
      studentUser: { select: { id: true, name: true, email: true } },
      mentorUser: { select: { id: true, name: true } },
    },
  });
}

export async function requestMockInterview(organizationId: string, studentUserId: string, input: z.infer<typeof requestInterviewSchema>) {
  return prisma.mockInterview.create({
    data: {
      organizationId,
      studentUserId,
      targetRole: input.targetRole,
      scheduledFor: new Date(input.scheduledFor),
      status: MockInterviewStatus.REQUESTED,
    },
  });
}

export async function updateMockInterview(
  organizationId: string,
  interviewId: string,
  mentorUserId: string,
  input: z.infer<typeof updateInterviewSchema>,
) {
  const interview = await prisma.mockInterview.findFirst({ where: { id: interviewId, organizationId } });
  if (!interview) throw new HttpError(404, 'Mock interview not found');
  return prisma.mockInterview.update({
    where: { id: interview.id },
    data: {
      mentorUserId,
      status: input.status,
      ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl } : {}),
      ...(input.score !== undefined ? { score: input.score } : {}),
      ...(input.feedback !== undefined ? { feedback: input.feedback } : {}),
    },
  });
}

export async function getPlacementShortlist(organizationId: string) {
  const [badges, completedEnrollments, interviews] = await Promise.all([
    prisma.skillBadge.groupBy({
      by: ['studentUserId'],
      where: { organizationId },
      _count: { _all: true },
    }),
    prisma.enrollment.findMany({
      where: { organizationId, status: EnrollmentStatus.COMPLETED },
      include: { student: { select: { id: true, name: true, email: true } } },
    }),
    prisma.mockInterview.findMany({
      where: { organizationId, status: MockInterviewStatus.COMPLETED, score: { not: null } },
      select: { studentUserId: true, score: true, targetRole: true, studentUser: { select: { id: true, name: true, email: true } } },
    }),
  ]);

  const badgeCountByUser = new Map(badges.map((b) => [b.studentUserId, b._count._all]));
  const candidates = new Map<string, { studentId: string; name: string; email: string; completedCourses: number; badges: number; bestInterviewScore: number | null; targetRole: string | null }>();

  for (const e of completedEnrollments) {
    const existing = candidates.get(e.studentId) ?? {
      studentId: e.studentId,
      name: e.student.name,
      email: e.student.email,
      completedCourses: 0,
      badges: badgeCountByUser.get(e.studentId) ?? 0,
      bestInterviewScore: null,
      targetRole: null,
    };
    existing.completedCourses += 1;
    candidates.set(e.studentId, existing);
  }
  for (const i of interviews) {
    const existing = candidates.get(i.studentUserId) ?? {
      studentId: i.studentUserId,
      name: i.studentUser.name,
      email: i.studentUser.email,
      completedCourses: 0,
      badges: badgeCountByUser.get(i.studentUserId) ?? 0,
      bestInterviewScore: null,
      targetRole: i.targetRole,
    };
    if (i.score !== null && (existing.bestInterviewScore === null || i.score > existing.bestInterviewScore)) {
      existing.bestInterviewScore = i.score;
      existing.targetRole = i.targetRole;
    }
    candidates.set(i.studentUserId, existing);
  }

  return [...candidates.values()].sort((a, b) => (b.bestInterviewScore ?? 0) - (a.bestInterviewScore ?? 0) || b.completedCourses - a.completedCourses);
}
