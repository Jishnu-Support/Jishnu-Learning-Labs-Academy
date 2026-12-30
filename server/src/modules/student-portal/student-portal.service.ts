import { isPlatformRole } from '../../utils/roles.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import type { Express } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import {
  AssessmentAttemptStatus, AssessmentStatus, AttendanceMark, DocumentConversionStatus, EnrollmentStatus, ExpertSessionStatus,
  LibraryItemScope, LibraryKind, SessionMeetingPlatform,
  MediaSource, MediaStatus, MediaType, MediaVisibility, NotificationType, ResultReleaseMode, Role,
} from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { logger } from '../../config/logger.js';
import { HttpError } from '../../utils/http-error.js';
import { notifyAfterCommit, notifyCourseStudents, notifyUsers } from '../notifications/notifications.service.js';
import { env } from '../../config/env.js';
import { localDiskStorage } from '../notes/storage.service.js';
import { assertActiveCourseEnrollment, canAccessContent, requireContentAccess } from './content-access.service.js';
import { countDocumentPages, renderDocumentPage, validateLibraryFile } from './library-document.service.js';
import { enqueueLibraryConversion } from './library-conversion.worker.js';
import { isValidMeetingUrl } from './student-portal.schemas.js';
import { getSessionBucket } from './session-bucket.js';

type Actor = { organizationId: string | null; userId: string; role: Role };
const maxLibraryCoverBytes = 5 * 1024 * 1024;

function tenantId(actor: Actor) {
  if (!actor.organizationId) throw new HttpError(403, 'An organization-scoped account is required');
  return actor.organizationId;
}

function requireManager(role: Role) {
  if (role !== Role.ORG_ADMIN && role !== Role.TUTOR && !isPlatformRole(role)) {
    throw new HttpError(403, 'Tutor, Org Admin, or Super Admin access is required');
  }
}

async function canManageCourse(actor: Actor, courseId: string) {
  const organizationId = tenantId(actor);
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      organizationId,
      ...(actor.role === Role.TUTOR ? { instructors: { some: { instructorId: actor.userId } } } : {}),
    },
    select: { id: true },
  });
  if (!course) throw new HttpError(404, 'Course not found or not assigned to this Tutor');
}

async function canAccessCourse(organizationId: string, userId: string, courseId: string, selectedTutorId?: string) {
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId,
      studentId: userId,
      courseId,
      status: EnrollmentStatus.ACTIVE,
    },
    select: { id: true, selectedTutorId: true },
  });
  if (!enrollment) return false;
  if (!selectedTutorId || enrollment.selectedTutorId === selectedTutorId) return true;
  if (enrollment.selectedTutorId) return false;
  return Boolean(await prisma.courseInstructor.findFirst({
    where: { organizationId, courseId, instructorId: selectedTutorId },
    select: { instructorId: true },
  }));
}

async function canAccessSessionContent(input: {
  organizationId: string; userId: string; role: Role; courseId: string | null; freePreview: boolean;
}) {
  if (input.role !== Role.STUDENT || !input.courseId) return true;
  const enrolled = await canAccessContent({ ...input, published: true, freePreview: true });
  if (!enrolled || input.freePreview) return enrolled;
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

async function requireSessionContentAccess(input: {
  organizationId: string; userId: string; role: Role; courseId: string | null; freePreview: boolean;
}) {
  await requireContentAccess({ ...input, published: true, freePreview: true });
  if (input.role !== Role.STUDENT || !input.courseId || input.freePreview) return;
  const subscription = await prisma.subscription.findFirst({
    where: {
      organizationId: input.organizationId,
      studentId: input.userId,
      courseId: input.courseId,
      status: 'ACTIVE',
      endsAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (!subscription) {
    throw new HttpError(402, 'An active course subscription or free preview is required to join this session');
  }
}

function sessionTabWhere(tab: 'LIVE' | 'UPCOMING' | 'PAST' | undefined, now: Date, includeDraft = false) {
  const visibleStatuses = {
    in: includeDraft
      ? [ExpertSessionStatus.DRAFT, ExpertSessionStatus.SCHEDULED, ExpertSessionStatus.LIVE]
      : [ExpertSessionStatus.SCHEDULED, ExpertSessionStatus.LIVE],
  };
  if (tab === 'LIVE') return {
    status: visibleStatuses,
    startsAt: { lte: now, gte: new Date(now.getTime() - 240 * 60_000) },
  };
  if (tab === 'UPCOMING') return { status: visibleStatuses, startsAt: { gt: now } };
  if (tab === 'PAST') return {
    OR: [
      { status: { in: [ExpertSessionStatus.CANCELLED, ExpertSessionStatus.COMPLETED] } },
      { status: visibleStatuses, startsAt: { lte: now } },
    ],
  };
  return { status: { not: ExpertSessionStatus.DRAFT } };
}

export async function listSessions(
  actor: Actor,
  tab?: 'LIVE' | 'UPCOMING' | 'PAST',
  courseId?: string,
  filters: { tutorId?: string; status?: ExpertSessionStatus } = {},
) {
  const organizationId = tenantId(actor);
  if (actor.role === Role.STUDENT && courseId) {
    await assertActiveCourseEnrollment(organizationId, actor.userId, courseId);
  }
  const now = new Date();
  const [studentEnrollments, studentProfile] = actor.role === Role.STUDENT
    ? await prisma.enrollment.findMany({
      where: { organizationId, studentId: actor.userId, status: EnrollmentStatus.ACTIVE },
      select: { courseId: true, selectedTutorId: true },
    }).then(async (enrollments) => [
      enrollments,
      await prisma.studentProfile.findFirst({
        where: { organizationId, userId: actor.userId },
        select: { selectedTutorId: true },
      }),
    ] as const)
    : [[], null] as const;
  const enrollmentByCourse = new Map(studentEnrollments.map((enrollment) => [enrollment.courseId, enrollment]));
  const where = {
    organizationId,
    AND: [sessionTabWhere(tab, now, actor.role !== Role.STUDENT)],
    ...(courseId ? { courseId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.tutorId ? { hostId: filters.tutorId } : {}),
    ...(actor.role === Role.STUDENT ? { status: { in: [ExpertSessionStatus.SCHEDULED, ExpertSessionStatus.LIVE] } } : {}),
    ...(actor.role === Role.TUTOR ? { hostId: actor.userId } : {}),
    ...(actor.role === Role.STUDENT ? {
      OR: [
        { courseId: { in: studentEnrollments.map(({ courseId }) => courseId) } },
        { courseId: null, batch: { students: { some: { studentId: actor.userId, organizationId } } } },
      ],
    } : actor.role === Role.TUTOR ? {
      course: { instructors: { some: { instructorId: actor.userId } } },
    } : {}),
  };
  const sessions = await prisma.expertSession.findMany({
    where,
    select: {
      id: true, title: true, description: true, startsAt: true, durationMinutes: true, status: true, courseId: true, freePreview: true, meetingUrl: true,
      meetingPlatform: true, meetingLink: true, meetingId: true, passcode: true, recordingUrl: true, audienceType: true, batchId: true,
      course: { select: { id: true, code: true, title: true } },
      host: { select: { id: true, name: true, role: true } },
      attendances: actor.role === Role.STUDENT ? {
        where: { studentId: actor.userId }, select: { studentId: true, status: true, joinedAt: true },
      } : { select: { studentId: true, status: true, joinedAt: true } },
    },
    orderBy: { startsAt: 'asc' },
  });
  const tutorHostedSessions = actor.role === Role.STUDENT
    ? sessions.filter((session) => session.courseId && session.host.role === Role.TUTOR)
    : [];
  const courseTutorAssignments = tutorHostedSessions.length
    ? await prisma.courseInstructor.findMany({
      where: {
        organizationId,
        courseId: { in: tutorHostedSessions.flatMap((session) => session.courseId ? [session.courseId] : []) },
        instructorId: { in: tutorHostedSessions.map((session) => session.host.id) },
      },
      select: { courseId: true, instructorId: true },
    })
    : [];
  const assignedTutorKeys = new Set(courseTutorAssignments.map(({ courseId: id, instructorId }) => `${id}:${instructorId}`));
  const studentBatchIds = actor.role === Role.STUDENT && sessions.some((session) => session.batchId)
    ? new Set((await prisma.batchStudent.findMany({
      where: { organizationId, studentId: actor.userId, batchId: { in: sessions.flatMap((session) => session.batchId ? [session.batchId] : []) } },
      select: { batchId: true },
    })).map(({ batchId }) => batchId))
    : new Set<string>();
  const visibleSessions = actor.role === Role.STUDENT
    ? sessions.filter((session) => {
      if (session.batchId && !studentBatchIds.has(session.batchId)) return false;
      if (!session.courseId || session.host.role !== Role.TUTOR || session.audienceType === 'ALL') return true;
      const selectedTutorId = enrollmentByCourse.get(session.courseId)?.selectedTutorId ?? studentProfile?.selectedTutorId;
      return selectedTutorId === session.host.id &&
        assignedTutorKeys.has(`${session.courseId}:${session.host.id}`);
    })
    : sessions;
  let tutorAttendanceKeys: Set<string> | null = null;
  if (actor.role === Role.TUTOR && visibleSessions.length) {
    const courseIds = visibleSessions.flatMap((session) => session.courseId ? [session.courseId] : []);
    const studentIds = [...new Set(visibleSessions.flatMap((session) => session.attendances.map(({ studentId }) => studentId)))];
    const selectedEnrollments = await prisma.enrollment.findMany({
      where: {
        organizationId,
        courseId: { in: courseIds },
        studentId: { in: studentIds },
        status: EnrollmentStatus.ACTIVE,
        OR: [{ selectedTutorId: actor.userId }, { selectedTutorId: null }],
      },
      select: { courseId: true, studentId: true },
    });
    tutorAttendanceKeys = new Set(selectedEnrollments.map(({ courseId: id, studentId }) => `${id}:${studentId}`));
  }
  const withAccess = actor.role === Role.STUDENT
    ? await Promise.all(visibleSessions.map(async (session) => ({
      session,
      locked: !await canAccessSessionContent({
        organizationId,
        userId: actor.userId,
        role: actor.role,
        courseId: session.courseId,
        freePreview: session.freePreview,
      }),
    })))
    : visibleSessions.map((session) => ({ session, locked: false }));
  return withAccess.filter(({ session }) => {
    if (actor.role === Role.STUDENT && !(['SCHEDULED', 'LIVE'] as ExpertSessionStatus[]).includes(session.status)) return false;
    const bucket = getSessionBucket(session.startsAt, session.durationMinutes, now);
    if (tab === 'LIVE') return bucket === 'LIVE';
    if (tab === 'UPCOMING') return bucket === 'UPCOMING';
    if (tab === 'PAST') return session.status === ExpertSessionStatus.CANCELLED ||
      session.status === ExpertSessionStatus.COMPLETED || bucket === 'PAST';
    return true;
  }).map(({ session, locked }) => {
    const host = actor.role === Role.TUTOR
      ? { id: actor.userId, name: session.host.id === actor.userId ? 'You' : 'Course Tutor' }
      : session.host;
    const attendances = actor.role === Role.TUTOR && tutorAttendanceKeys && session.courseId && session.audienceType !== 'ALL'
      ? session.attendances.filter(({ studentId }) => tutorAttendanceKeys?.has(`${session.courseId}:${studentId}`) === true)
      : session.attendances;
    const safeSession = actor.role === Role.STUDENT && locked
      ? { ...session, meetingUrl: null, meetingLink: null, meetingId: null, passcode: null }
      : session;
    return {
      ...safeSession,
      host,
      attendances,
      locked,
      ...(tab === 'PAST' || actor.role !== Role.STUDENT ? { recordingUrl: session.recordingUrl } : { recordingUrl: null }),
      joinAvailable: session.status !== ExpertSessionStatus.CANCELLED &&
        !locked &&
        now >= new Date(session.startsAt.getTime() - 10 * 60_000) &&
        now < new Date(session.startsAt.getTime() + session.durationMinutes * 60_000),
    };
  });
}

type SessionInput = {
  courseId: string;
  batchId?: string | null;
  title: string;
  authorName?: string;
  materialSubType?: string;
  description: string;
  startsAt: string;
  durationMinutes: number;
  freePreview?: boolean;
  status?: 'DRAFT' | 'SCHEDULED';
  meetingPlatform?: SessionMeetingPlatform;
  deliveryMode?: 'ONLINE' | 'OFFLINE' | 'HYBRID';
  venue?: string | null;
  meetingLink?: string | null;
  meetingUrl?: string | null;
  meetingId?: string | null;
  passcode?: string | null;
  recordingUrl?: string | null;
  audienceType?: 'ALL' | 'SELECTED_TUTOR';
};

async function notifySessionAudience(session: {
  id: string; organizationId: string; courseId: string | null; hostId: string; title: string;
  startsAt: Date; audienceType: string; status: ExpertSessionStatus; batchId?: string | null; updatedAt?: Date;
}, changed: boolean) {
  if (!session.courseId || session.status === ExpertSessionStatus.DRAFT) return;
  const enrollments = await prisma.enrollment.findMany({
    where: {
      organizationId: session.organizationId,
      courseId: session.courseId,
      status: EnrollmentStatus.ACTIVE,
      ...(session.audienceType === 'SELECTED_TUTOR' ? { selectedTutorId: session.hostId } : {}),
    },
    select: { studentId: true },
  });
  const batchStudents = session.batchId ? new Set((await prisma.batchStudent.findMany({
    where: { organizationId: session.organizationId, batchId: session.batchId },
    select: { studentId: true },
  })).map(({ studentId }) => studentId)) : null;
  const recipients = enrollments.map(({ studentId }) => studentId).filter((studentId) => !batchStudents || batchStudents.has(studentId));
  if (!recipients.length) return;
  const verb = changed ? 'updated' : 'scheduled';
  await notifyUsers(session.organizationId, enrollments.map(({ studentId }) => studentId), {
    type: NotificationType.SESSION_SCHEDULED,
    courseId: session.courseId,
    title: `Expert Session ${verb}`,
    body: `${session.title} is ${verb} for ${session.startsAt.toLocaleString()}.`,
    link: `/student/courses/${session.courseId}/sessions`,
    dedupeKey: `expert-session:${session.id}:${verb}:${session.status}:${session.updatedAt?.getTime() ?? session.startsAt.getTime()}`,
  });
}

export async function createSession(actor: Actor, input: SessionInput) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  await canManageCourse(actor, input.courseId);
  if (input.batchId && !await prisma.batch.findFirst({
    where: { id: input.batchId, organizationId, expertSessions: { some: { courseId: input.courseId } } },
    select: { id: true },
  })) throw new HttpError(400, 'Batch must belong to the selected course and organization');
  const startsAt = new Date(input.startsAt);
  if (startsAt.getTime() <= Date.now()) throw new HttpError(400, 'Schedule the class for a future time');
  const meetingPlatform = input.meetingPlatform ?? (input.meetingUrl ? SessionMeetingPlatform.GOOGLE_MEET : SessionMeetingPlatform.PLATFORM_ROOM);
  const status = input.status ?? ExpertSessionStatus.SCHEDULED;
  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.expertSession.create({
      data: {
        organizationId,
        hostId: actor.userId,
        courseId: input.courseId,
        title: input.title,
        description: input.description,
        startsAt,
        durationMinutes: input.durationMinutes,
        freePreview: input.freePreview ?? false,
        status,
        batchId: input.batchId ?? null,
        meetingPlatform,
        deliveryMode: input.deliveryMode ?? 'ONLINE',
        venue: input.venue?.trim() || null,
        meetingLink: input.meetingLink ?? input.meetingUrl ?? null,
        meetingUrl: input.meetingLink ?? input.meetingUrl ?? null,
        meetingId: input.meetingId ?? null,
        passcode: input.passcode ?? null,
        recordingUrl: input.recordingUrl ?? null,
        audienceType: input.audienceType ?? (actor.role === Role.TUTOR ? 'SELECTED_TUTOR' : 'ALL'),
        roomName: `jll-${randomBytes(24).toString('base64url')}`,
      },
    });
    await tx.auditLog.create({
      data: { organizationId, actorId: actor.userId, action: status === ExpertSessionStatus.DRAFT ? 'EXPERT_SESSION_DRAFTED' : 'EXPERT_SESSION_SCHEDULED', targetType: 'ExpertSession', targetId: created.id, metadata: { courseId: input.courseId, startsAt } },
    });
    return created;
  });
  if (status === ExpertSessionStatus.SCHEDULED) {
    await notifyAfterCommit(() => notifySessionAudience(session, false), 'Expert Session notification');
  }
  return session;
}

async function managedSession(actor: Actor, sessionId: string) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  const session = await prisma.expertSession.findFirst({
    where: {
      id: sessionId,
      organizationId,
      ...(actor.role === Role.TUTOR ? { hostId: actor.userId } : {}),
    },
  });
  if (!session) throw new HttpError(404, 'Expert Session not found');
  return session;
}

export async function authorizeLiveSessionConnection(actor: Actor, sessionId: string): Promise<void> {
  const organizationId = tenantId(actor);
  const now = Date.now();
  if (actor.role === Role.TUTOR) {
    const session = await managedSession(actor, sessionId);
    if (session.status !== ExpertSessionStatus.LIVE ||
      now < session.startsAt.getTime() - 10 * 60_000 ||
      now > session.startsAt.getTime() + session.durationMinutes * 60_000) {
      throw new HttpError(409, 'The live room is unavailable outside its scheduled time window');
    }
    return;
  }
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'You cannot join this live session');

  const session = await prisma.expertSession.findFirst({
    where: {
      id: sessionId,
      organizationId,
      status: { in: [ExpertSessionStatus.SCHEDULED, ExpertSessionStatus.LIVE] },
    },
    select: {
      id: true, courseId: true, batchId: true, hostId: true, startsAt: true, durationMinutes: true, freePreview: true,
      audienceType: true, meetingPlatform: true,
    },
  });
  if (!session) throw new HttpError(404, 'Expert Session not found');
  if (now < session.startsAt.getTime() - 10 * 60_000 ||
    now >= session.startsAt.getTime() + session.durationMinutes * 60_000) {
    throw new HttpError(409, 'The live room is unavailable outside its scheduled time window');
  }
  if (session.courseId) {
    await assertActiveCourseEnrollment(organizationId, actor.userId, session.courseId);
    if (session.audienceType !== 'ALL' && !await canAccessCourse(organizationId, actor.userId, session.courseId, session.hostId)) {
      throw new HttpError(404, 'Expert Session not found in your enrolled courses');
    }
    await requireSessionContentAccess({
      organizationId,
      userId: actor.userId,
      role: actor.role,
      courseId: session.courseId,
      freePreview: session.freePreview,
    });
  } else if (!session.batchId || !await prisma.batchStudent.findFirst({
    where: { organizationId, studentId: actor.userId, batchId: session.batchId },
    select: { studentId: true },
  })) {
    throw new HttpError(404, 'Expert Session not found in your batch');
  }
  const attendance = await prisma.attendanceRecord.findFirst({
    where: {
      organizationId,
      sessionId,
      studentId: actor.userId,
      status: { in: [AttendanceMark.PRESENT, AttendanceMark.LATE] },
    },
    select: { id: true },
  });
  if (!attendance) throw new HttpError(403, 'Join the session before connecting to its live room');
}

export async function updateSession(actor: Actor, sessionId: string, input: Partial<SessionInput>) {
  const session = await managedSession(actor, sessionId);
  const recordingOnly = Object.keys(input).length === 1 && Object.hasOwn(input, 'recordingUrl');
  if (recordingOnly) {
    if (!(['COMPLETED', 'CANCELLED'] as ExpertSessionStatus[]).includes(session.status)) {
      throw new HttpError(409, 'A recording link can be added after the session ends');
    }
  } else if (!(['DRAFT', 'SCHEDULED'] as ExpertSessionStatus[]).includes(session.status) ||
      session.startsAt.getTime() <= Date.now()) {
    throw new HttpError(409, 'Only upcoming draft or scheduled sessions can be edited');
  }
  if (input.courseId) await canManageCourse(actor, input.courseId);
  const batchId = input.batchId === undefined ? session.batchId : input.batchId;
  const courseId = input.courseId ?? session.courseId;
  if (batchId && (!courseId || !await prisma.batch.findFirst({
    where: { id: batchId, organizationId: session.organizationId, expertSessions: { some: { courseId } } },
    select: { id: true },
  }))) throw new HttpError(400, 'Batch must belong to the selected course and organization');
  if (input.startsAt && new Date(input.startsAt).getTime() <= Date.now()) {
    throw new HttpError(400, 'Schedule the class for a future time');
  }
  const meetingLink = input.meetingLink ?? input.meetingUrl;
  const meetingPlatform = input.meetingPlatform ?? session.meetingPlatform;
  const resolvedMeetingLink = meetingLink ?? session.meetingLink;
  if (!recordingOnly && meetingPlatform !== SessionMeetingPlatform.PLATFORM_ROOM &&
      (!resolvedMeetingLink || (input.meetingPlatform && input.meetingPlatform !== session.meetingPlatform && !meetingLink))) {
    throw new HttpError(400, 'Meeting link is required for this platform');
  }
  if (!recordingOnly && meetingPlatform !== SessionMeetingPlatform.PLATFORM_ROOM && resolvedMeetingLink &&
      !isValidMeetingUrl(meetingPlatform, resolvedMeetingLink)) {
    throw new HttpError(400, 'Enter a secure meeting link for the selected platform');
  }
  const updated = await prisma.expertSession.update({
    where: { id: session.id },
    data: {
      ...(input.courseId ? { courseId: input.courseId } : {}),
      ...(input.batchId !== undefined ? { batchId: input.batchId } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
      ...(input.freePreview !== undefined ? { freePreview: input.freePreview } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.meetingPlatform ? { meetingPlatform: input.meetingPlatform } : {}),
      ...(meetingPlatform === SessionMeetingPlatform.PLATFORM_ROOM && input.meetingPlatform === SessionMeetingPlatform.PLATFORM_ROOM
        ? { meetingLink: null, meetingUrl: null }
        : meetingLink !== undefined ? { meetingLink, meetingUrl: meetingLink } : {}),
      ...(input.meetingId !== undefined ? { meetingId: input.meetingId } : {}),
      ...(input.passcode !== undefined ? { passcode: input.passcode } : {}),
      ...(input.recordingUrl !== undefined ? { recordingUrl: input.recordingUrl } : {}),
      ...(input.audienceType ? { audienceType: input.audienceType } : {}),
      ...(input.startsAt ? { startsAt: new Date(input.startsAt) } : {}),
    },
  });
  await prisma.auditLog.create({
    data: { organizationId: session.organizationId, actorId: actor.userId, action: 'EXPERT_SESSION_UPDATED', targetType: 'ExpertSession', targetId: session.id, metadata: { changedFields: Object.keys(input) } },
  });
  if (!recordingOnly && updated.status === ExpertSessionStatus.SCHEDULED) {
    await notifyAfterCommit(() => notifySessionAudience(updated, true), 'Expert Session update notification');
  }
  return updated;
}

export async function changeSessionStatus(
  actor: Actor,
  sessionId: string,
  status: 'CANCELLED' | 'LIVE' | 'COMPLETED',
) {
  const session = await managedSession(actor, sessionId);
  if (status === ExpertSessionStatus.LIVE && session.status !== ExpertSessionStatus.SCHEDULED) {
    throw new HttpError(409, 'Only a scheduled session can be started');
  }
  if (status === ExpertSessionStatus.LIVE && actor.role === Role.TUTOR) {
    const now = Date.now();
    if (now < session.startsAt.getTime() - 10 * 60_000 ||
        now > session.startsAt.getTime() + session.durationMinutes * 60_000) {
      throw new HttpError(409, 'Tutors can start a session from 10 minutes before its scheduled time until it ends');
    }
  }
  if (status === ExpertSessionStatus.CANCELLED && session.status === ExpertSessionStatus.COMPLETED) {
    throw new HttpError(409, 'Completed sessions cannot be cancelled');
  }
  if (status === ExpertSessionStatus.COMPLETED &&
      (!(['LIVE', 'SCHEDULED'] as ExpertSessionStatus[]).includes(session.status) ||
        Date.now() < session.startsAt.getTime() + session.durationMinutes * 60_000)) {
    throw new HttpError(409, 'Only a session that has ended can be completed');
  }
  const updated = await prisma.expertSession.update({ where: { id: session.id }, data: { status } });
  await prisma.auditLog.create({
    data: { organizationId: session.organizationId, actorId: actor.userId, action: status === ExpertSessionStatus.LIVE ? 'EXPERT_SESSION_STARTED' : 'EXPERT_SESSION_CANCELLED', targetType: 'ExpertSession', targetId: session.id, metadata: {} },
  });
  if (status === ExpertSessionStatus.CANCELLED) {
    await notifyAfterCommit(() => notifySessionAudience(updated, true), 'Expert Session cancellation notification');
  }
  return updated;
}

export async function joinSession(actor: Actor, sessionId: string) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can join as attendees');
  const organizationId = tenantId(actor);
  const session = await prisma.expertSession.findFirst({
    where: {
      id: sessionId,
      organizationId,
      status: { in: [ExpertSessionStatus.SCHEDULED, ExpertSessionStatus.LIVE] },
      OR: [
        { courseId: { in: (await prisma.enrollment.findMany({
          where: { organizationId, studentId: actor.userId, status: EnrollmentStatus.ACTIVE },
          select: { courseId: true },
        })).map(({ courseId }) => courseId) } },
        { courseId: null, batch: { students: { some: { studentId: actor.userId, organizationId } } } },
      ],
    },
    include: {
      host: { select: { role: true } },
      course: { select: { id: true } },
    },
  });
  if (!session) throw new HttpError(404, 'Expert Session not found in your enrolled courses');
  if (session.batchId && !await prisma.batchStudent.findFirst({
    where: { organizationId, batchId: session.batchId, studentId: actor.userId },
    select: { studentId: true },
  })) throw new HttpError(404, 'Expert Session not found in your assigned batch');
  if (session.courseId && session.host.role === Role.TUTOR && session.audienceType !== 'ALL' &&
      !await canAccessCourse(organizationId, actor.userId, session.courseId, session.hostId)) {
    throw new HttpError(404, 'Expert Session not found in your enrolled courses');
  }
  await requireSessionContentAccess({
    organizationId,
    userId: actor.userId,
    role: actor.role,
    courseId: session.courseId,
    freePreview: session.freePreview,
  });
  const now = new Date();
  if (now < new Date(session.startsAt.getTime() - 10 * 60_000) ||
      now >= new Date(session.startsAt.getTime() + session.durationMinutes * 60_000)) {
    throw new HttpError(409, 'Joining is available from 10 minutes before the class until it ends');
  }
  const status = now.getTime() > session.startsAt.getTime() ? AttendanceMark.LATE : AttendanceMark.PRESENT;
  const attendance = await prisma.attendanceRecord.upsert({
    where: { organizationId_sessionId_studentId: { organizationId, sessionId, studentId: actor.userId } },
    create: { organizationId, sessionId, courseId: session.courseId, studentId: actor.userId, status, joinedAt: now },
    update: {},
  });
  await prisma.auditLog.create({
    data: { organizationId, actorId: actor.userId, action: 'EXPERT_SESSION_JOINED', targetType: 'ExpertSession', targetId: session.id, metadata: { attendanceId: attendance.id } },
  });
  if (session.courseId) await tryIssueStudentCertificate(organizationId, actor.userId, session.courseId);
  const student = await prisma.user.findFirst({
    where: { id: actor.userId, organizationId },
    select: { name: true },
  });
  return {
    sessionId: session.id,
    platform: session.meetingPlatform,
    meetingLink: session.meetingLink,
    meetingId: session.meetingId,
    passcode: session.passcode,
    ...(session.meetingPlatform === SessionMeetingPlatform.PLATFORM_ROOM
      ? { roomName: session.roomName, jitsiDomain: env.JITSI_DOMAIN, displayName: student?.name ?? 'Student', moderator: false }
      : {}),
  };
}

export async function hostSession(actor: Actor, sessionId: string) {
  const session = await managedSession(actor, sessionId);
  if (session.meetingPlatform === SessionMeetingPlatform.PLATFORM_ROOM && actor.role === Role.ORG_ADMIN) {
    throw new HttpError(403, 'Only the session tutor or a Super Admin can open the platform room');
  }
  if (session.status !== ExpertSessionStatus.LIVE) throw new HttpError(409, 'Start the session before hosting');
  const now = Date.now();
  if (now < session.startsAt.getTime() - 10 * 60_000 ||
      now > session.startsAt.getTime() + session.durationMinutes * 60_000) {
    throw new HttpError(409, 'Hosting is available from 10 minutes before the class until it ends');
  }
  const host = await prisma.user.findFirst({
    where: { id: actor.userId, organizationId: session.organizationId },
    select: { name: true },
  });
  return {
    sessionId: session.id,
    platform: session.meetingPlatform,
    meetingLink: session.meetingLink,
    meetingId: session.meetingId,
    passcode: session.passcode,
    ...(session.meetingPlatform === SessionMeetingPlatform.PLATFORM_ROOM
      ? { roomName: session.roomName, jitsiDomain: env.JITSI_DOMAIN, displayName: host?.name ?? 'Tutor', moderator: true }
      : {}),
  };
}

export async function markSessionHostJoined(actor: Actor, sessionId: string) {
  if (actor.role !== Role.TUTOR && !isPlatformRole(actor.role)) {
    throw new HttpError(403, 'Only the session tutor or a Super Admin can open the platform room');
  }
  const session = await managedSession(actor, sessionId);
  if (session.meetingPlatform !== SessionMeetingPlatform.PLATFORM_ROOM || session.status !== ExpertSessionStatus.LIVE) {
    throw new HttpError(409, 'The platform room is not available');
  }
  const now = Date.now();
  if (now < session.startsAt.getTime() - 10 * 60_000 || now >= session.startsAt.getTime() + session.durationMinutes * 60_000) {
    throw new HttpError(409, 'The platform room is unavailable outside its scheduled time window');
  }
  await prisma.expertSession.updateMany({
    where: { id: session.id, organizationId: session.organizationId, hostJoinedAt: null },
    data: { hostJoinedAt: new Date() },
  });
  return { sessionId: session.id, ready: true };
}

export async function listSessionAttendees(actor: Actor, sessionId: string) {
  const session = await managedSession(actor, sessionId);
  return prisma.enrollment.findMany({
    where: {
      organizationId: session.organizationId,
      courseId: session.courseId ?? undefined,
      status: EnrollmentStatus.ACTIVE,
      ...(actor.role === Role.TUTOR && session.courseId && session.audienceType !== 'ALL' ? { selectedTutorId: actor.userId } : {}),
      ...(session.batchId ? {
        student: { is: { studentBatches: { some: { batchId: session.batchId } } } },
      } : session.courseId ? {} : {
        student: {
          is: {
            studentBatches: { some: { batchId: session.batchId ?? '' } },
            ...(actor.role === Role.TUTOR ? {
              enrollments: {
                some: {
                  organizationId: session.organizationId,
                  status: EnrollmentStatus.ACTIVE,
                  selectedTutorId: actor.userId,
                  course: { instructors: { some: { organizationId: session.organizationId, instructorId: actor.userId } } },
                },
              },
            } : {}),
          },
        },
      }),
    },
    select: {
      student: {
        select: {
          id: true, name: true, studentProfile: { select: { studentId: true } },
          attendanceRecords: { where: { sessionId: session.id }, select: { status: true, joinedAt: true } },
        },
      },
    },
    orderBy: { student: { name: 'asc' } },
  });
}

export async function markAttendance(actor: Actor, sessionId: string, studentId: string, status: AttendanceMark) {
  const session = await managedSession(actor, sessionId);
  if (!session.courseId) throw new HttpError(409, 'Manual attendance requires a course session');
  if (!await canAccessCourse(session.organizationId, studentId, session.courseId, actor.role === Role.TUTOR ? actor.userId : undefined)) {
    throw new HttpError(404, 'Student is not actively enrolled in this course');
  }
  const result = await prisma.attendanceRecord.upsert({
    where: { organizationId_sessionId_studentId: { organizationId: session.organizationId, sessionId, studentId } },
    create: { organizationId: session.organizationId, sessionId, courseId: session.courseId, studentId, markedById: actor.userId, status },
    update: { markedById: actor.userId, status, markedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: { organizationId: session.organizationId, actorId: actor.userId, action: 'ATTENDANCE_MARKED', targetType: 'AttendanceRecord', targetId: result.id, metadata: { sessionId, studentId, status } },
  });
  if (session.courseId && (status === AttendanceMark.PRESENT || status === AttendanceMark.LATE)) {
    await tryIssueStudentCertificate(session.organizationId, studentId, session.courseId);
  }
  return result;
}

export async function bulkMarkAttendance(actor: Actor, sessionId: string, studentIds: string[], status: AttendanceMark) {
  const results = [];
  for (const studentId of studentIds) {
    results.push(await markAttendance(actor, sessionId, studentId, status));
  }
  return { count: results.length, status };
}

export async function studentAttendance(actor: Actor, courseId?: string) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can view their attendance');
  const organizationId = tenantId(actor);
  if (courseId) await assertActiveCourseEnrollment(organizationId, actor.userId, courseId);
  const enrollments = await prisma.enrollment.findMany({
    where: { organizationId, studentId: actor.userId, status: EnrollmentStatus.ACTIVE },
    select: { courseId: true, course: { select: { id: true, code: true, title: true, minimumAttendancePercent: true } } },
  });
  const courseIds = enrollments.map(({ courseId: enrolledCourseId }) => enrolledCourseId);
  if (!courseIds.length) return { courses: [], sessions: [] };
  const sessions = await prisma.expertSession.findMany({
    where: { organizationId, courseId: { in: courseIds }, status: { not: ExpertSessionStatus.CANCELLED }, startsAt: { lte: new Date() } },
    include: { course: { select: { id: true, code: true, title: true } }, attendances: { where: { studentId: actor.userId }, select: { status: true, joinedAt: true } } },
    orderBy: { startsAt: 'desc' },
  });
  const finishedSessions = sessions.filter((session) => session.startsAt.getTime() + session.durationMinutes * 60_000 <= Date.now());
  const perCourse = enrollments.map(({ course }) => {
    const courseSessions = finishedSessions.filter((session) => session.courseId === course.id);
    const present = courseSessions.filter((session) => {
      const attendance = session.attendances[0]?.status;
      return attendance === AttendanceMark.PRESENT || attendance === AttendanceMark.LATE;
    }).length;
    const total = courseSessions.length;
    const percentage = total ? Math.round((present / total) * 100) : 0;
    return { ...course, total, present, percentage, low: total > 0 && percentage < course.minimumAttendancePercent };
  });
  return {
    courses: perCourse,
    sessions: finishedSessions.filter((session) => !courseId || session.courseId === courseId).map(({ attendances, ...session }) => ({
      ...session,
      status: attendances[0]?.status ?? AttendanceMark.ABSENT,
      joinedAt: attendances[0]?.joinedAt ?? null,
    })),
  };
}

function librarySummary(item: {
  id: string; scope: LibraryItemScope; organizationId: string | null; kind: LibraryKind; category: string; subject: string | null;
  title: string; authorName?: string | null; materialSubType?: string | null; description: string; published: boolean; conversionStatus: DocumentConversionStatus; freePreview?: boolean; createdAt: Date;
  course: { id: string; code: string; title: string } | null; savedBy: Array<{ studentId: string }>;
  coverStorageKey?: string | null; storageKey?: string | null; originalName?: string | null;
  platformCourseAssignments?: Array<{ course: { id: string; code: string; title: string } }>;
  tutorAssignments?: Array<{ tutor: { id: string; name: string; tutorProfile: { tutorId: string } | null } }>;
  batchAssignments?: Array<{ batch: { id: string; name: string } }>;
}) {
  return {
    id: item.id, scope: item.scope, organizationId: item.organizationId, kind: item.kind, category: item.category,
    subject: item.subject, title: item.title,
    authorName: item.authorName ?? null,
    materialSubType: item.materialSubType ?? null,
    description: item.description, published: item.published, conversionStatus: item.conversionStatus,
    freePreview: item.freePreview ?? false, createdAt: item.createdAt,
    course: item.course,
    assignedCourses: item.platformCourseAssignments?.map(({ course }) => course) ?? [],
    assignedTutors: item.tutorAssignments?.map(({ tutor }) => ({
      id: tutor.id, name: tutor.name, tutorId: tutor.tutorProfile?.tutorId ?? null,
    })) ?? [],
    assignedBatches: item.batchAssignments?.map(({ batch }) => batch) ?? [],
    saved: item.savedBy.length > 0,
    hasDocument: Boolean(item.storageKey),
    documentName: item.originalName,
    hasCover: Boolean(item.coverStorageKey),
  };
}

export async function listLibrary(actor: Actor, input: {
  search?: string; courseId?: string; category?: string; kind?: LibraryKind; saved?: 'true' | 'false';
}) {
  const organizationId = tenantId(actor);
  if (actor.role === Role.STUDENT && input.kind && input.kind !== LibraryKind.BOOK) return { items: [] };
  if (actor.role === Role.STUDENT && input.courseId) {
    await assertActiveCourseEnrollment(organizationId, actor.userId, input.courseId);
  }
  if (actor.role === Role.TUTOR && input.courseId) await canManageCourse(actor, input.courseId);
  const student = actor.role === Role.STUDENT;
  const tutor = actor.role === Role.TUTOR;
  const studentProfile = student ? await prisma.studentProfile.findFirst({
    where: { organizationId, userId: actor.userId },
    select: { learnerCategory: true },
  }) : null;
  if (student && !studentProfile) throw new HttpError(404, 'Student profile not found');
  const courseIds = student
    ? (await prisma.enrollment.findMany({
      where: {
        organizationId,
        studentId: actor.userId,
        status: EnrollmentStatus.ACTIVE,
        ...(studentProfile?.learnerCategory ? {
          course: {
            OR: [
              { eligibleLearnerCategories: { has: studentProfile.learnerCategory } },
              { learnerCategory: studentProfile.learnerCategory },
            ],
          },
        } : {}),
      },
      select: { courseId: true },
    })).map(({ courseId }) => courseId)
    : undefined;
  const tutorCourseIds = tutor
    ? (await prisma.courseInstructor.findMany({
      where: { organizationId, instructorId: actor.userId },
      select: { courseId: true },
    })).map(({ courseId }) => courseId)
    : undefined;
  const tutorBatchIds = tutor
    ? (await prisma.batchInstructor.findMany({
      where: { organizationId, instructorId: actor.userId },
      select: { batchId: true },
    })).map(({ batchId }) => batchId)
    : [];
  const visibilityConditions = student
    ? [{
      OR: [
        { scope: LibraryItemScope.ORGANIZATION, organizationId, kind: LibraryKind.BOOK, published: true, courseId: { in: courseIds } },
        { scope: LibraryItemScope.PLATFORM, kind: LibraryKind.BOOK, published: true, platformCourseAssignments: { some: { organizationId, courseId: { in: courseIds } } } },
      ],
    }]
    : tutor
      ? [{
        OR: [
          { scope: LibraryItemScope.ORGANIZATION, organizationId, createdById: actor.userId },
          {
            scope: LibraryItemScope.ORGANIZATION, organizationId, published: true,
            OR: [
              { courseId: { in: tutorCourseIds } },
              { tutorAssignments: { some: { organizationId, tutorId: actor.userId } } },
              ...(tutorBatchIds.length ? [{ batchAssignments: { some: { organizationId, batchId: { in: tutorBatchIds } } } }] : []),
            ],
          },
          {
            scope: LibraryItemScope.PLATFORM, published: true,
            OR: [
              { platformCourseAssignments: { some: { organizationId, courseId: { in: tutorCourseIds } } } },
              { tutorAssignments: { some: { organizationId, tutorId: actor.userId } } },
              ...(tutorBatchIds.length ? [{ batchAssignments: { some: { organizationId, batchId: { in: tutorBatchIds } } } }] : []),
            ],
          },
        ],
      }]
      : [{
        OR: [
          { scope: LibraryItemScope.ORGANIZATION, organizationId },
          {
            scope: LibraryItemScope.PLATFORM,
            OR: [
              { platformCourseAssignments: { some: { organizationId } } },
              { tutorAssignments: { some: { organizationId } } },
              { batchAssignments: { some: { organizationId } } },
            ],
          },
        ],
      }];
  const searchConditions = input.search
    ? [{
      OR: [
        { title: { contains: input.search, mode: 'insensitive' as const } },
        { description: { contains: input.search, mode: 'insensitive' as const } },
        { subject: { contains: input.search, mode: 'insensitive' as const } },
      ],
    }]
    : [];
  const courseFilter = input.courseId
    ? [{
      OR: [
        { scope: LibraryItemScope.ORGANIZATION, organizationId, courseId: input.courseId },
        { scope: LibraryItemScope.PLATFORM, platformCourseAssignments: { some: { organizationId, courseId: input.courseId } } },
      ],
    }]
    : [];
  const items = await prisma.libraryItem.findMany({
    where: {
      deletedAt: null,
      ...(input.category ? { category: input.category } : {}),
      ...(student ? { kind: LibraryKind.BOOK } : input.kind ? { kind: input.kind } : {}),
      AND: [...visibilityConditions, ...searchConditions, ...courseFilter],
      ...(student && input.saved === 'true' ? { savedBy: { some: { organizationId, studentId: actor.userId } } } : {}),
      ...(student && input.saved === 'false' ? { savedBy: { none: { organizationId, studentId: actor.userId } } } : {}),
    },
    include: {
      course: { select: { id: true, code: true, title: true } },
      platformCourseAssignments: {
        where: { organizationId },
        include: { course: { select: { id: true, code: true, title: true } } },
      },
      tutorAssignments: {
        where: { organizationId },
        include: { tutor: { select: { id: true, name: true, tutorProfile: { select: { tutorId: true } } } } },
      },
      batchAssignments: {
        where: { organizationId },
        include: { batch: { select: { id: true, name: true } } },
      },
      savedBy: student ? { where: { organizationId, studentId: actor.userId }, select: { studentId: true } } : false,
    },
    orderBy: [{ scope: 'asc' }, { category: 'asc' }, { title: 'asc' }],
  });
  const summaries = items.map((item) => ({
    ...librarySummary({ ...item, savedBy: item.savedBy ?? [] }),
    canManage: item.scope === LibraryItemScope.ORGANIZATION && (
      actor.role === Role.ORG_ADMIN || isPlatformRole(actor.role) ||
      actor.role === Role.TUTOR && item.createdById === actor.userId
    ),
  }));
  return {
    items: student ? await Promise.all(summaries.map(async (item) => {
      const applicableCourseId = item.scope === LibraryItemScope.PLATFORM
        ? item.assignedCourses.find((course) => courseIds?.includes(course.id))?.id ?? null
        : item.course?.id ?? null;
      return {
        ...item,
        locked: applicableCourseId
          ? !await canAccessContent({
            organizationId, userId: actor.userId, role: actor.role,
            courseId: applicableCourseId, published: item.published, freePreview: item.freePreview,
          })
          : false,
      };
    })) : summaries,
  };
}

async function canAccessLibraryItem(actor: Actor, itemId: string) {
  const organizationId = actor.organizationId;
  const item = await prisma.libraryItem.findUnique({
    where: { id: itemId },
    include: {
      course: { select: { id: true, code: true, title: true } },
      savedBy: {
        where: organizationId ? { organizationId, studentId: actor.userId } : { studentId: actor.userId },
        select: { studentId: true },
      },
      platformCourseAssignments: {
        where: organizationId ? { organizationId } : {},
        include: { course: { select: { id: true, code: true, title: true } } },
      },
      tutorAssignments: {
        where: organizationId ? { organizationId } : {},
        include: { tutor: { select: { id: true, name: true, tutorProfile: { select: { tutorId: true } } } } },
      },
      batchAssignments: {
        where: organizationId ? { organizationId } : {},
        include: { batch: { select: { id: true, name: true } } },
      },
    },
  });
  if (!item || item.deletedAt) throw new HttpError(404, 'Library item not found');
  if (item.scope === LibraryItemScope.ORGANIZATION && item.organizationId !== organizationId) {
    throw new HttpError(404, 'Library item not found');
  }
  if (actor.role === Role.STUDENT && item.kind !== LibraryKind.BOOK) {
    throw new HttpError(404, 'Reference book not found');
  }
  if (item.scope === LibraryItemScope.PLATFORM && !isPlatformRole(actor.role) &&
      (!organizationId || !item.platformCourseAssignments.length && !item.tutorAssignments.length && !item.batchAssignments.length)) {
    throw new HttpError(404, 'Library item not found');
  }
  if (item.scope === LibraryItemScope.PLATFORM && isPlatformRole(actor.role) && organizationId &&
      !item.platformCourseAssignments.length && !item.tutorAssignments.length && !item.batchAssignments.length) {
    throw new HttpError(404, 'Library item not assigned to this organization');
  }
  if (actor.role === Role.STUDENT || actor.role === Role.TUTOR) {
    if (!item.published && !(actor.role === Role.TUTOR && item.scope === LibraryItemScope.ORGANIZATION && item.createdById === actor.userId)) {
      throw new HttpError(404, 'Library item not found');
    }
    if (!organizationId) throw new HttpError(403, 'An organization-scoped account is required');
    const assignedCourseIds = item.scope === LibraryItemScope.ORGANIZATION
      ? item.courseId ? [item.courseId] : []
      : item.platformCourseAssignments.map(({ courseId }) => courseId);
    if (actor.role === Role.STUDENT) {
      const profile = await prisma.studentProfile.findFirst({
        where: { organizationId, userId: actor.userId },
        select: { learnerCategory: true },
      });
      if (!profile) throw new HttpError(404, 'Student profile not found');
      const activeEnrollments = await prisma.enrollment.findMany({
        where: {
          organizationId, studentId: actor.userId, status: EnrollmentStatus.ACTIVE,
          ...(profile.learnerCategory ? { course: { learnerCategory: profile.learnerCategory } } : {}),
        },
        select: { courseId: true },
      });
      const activeCourseIds = activeEnrollments.map(({ courseId }) => courseId);
      const matchingCourseId = assignedCourseIds.find((courseId) => activeCourseIds.includes(courseId));
      if (!matchingCourseId) throw new HttpError(404, 'Reference book is not linked to one of your enrolled courses');
      await requireContentAccess({
        organizationId, userId: actor.userId, role: actor.role,
        courseId: matchingCourseId, published: item.published, freePreview: item.freePreview,
      });
    } else {
      const courseAccess = assignedCourseIds.length
        ? await prisma.courseInstructor.findFirst({
          where: { organizationId, courseId: { in: assignedCourseIds }, instructorId: actor.userId },
          select: { courseId: true },
        })
        : null;
      const tutorAssignment = item.tutorAssignments.some(({ tutorId }) => tutorId === actor.userId);
      const batchAssignment = item.batchAssignments.length
        ? await prisma.batchInstructor.findFirst({
          where: {
            organizationId,
            instructorId: actor.userId,
            batchId: { in: item.batchAssignments.map(({ batchId }) => batchId) },
          },
          select: { batchId: true },
        })
        : null;
      const ownDraft = item.scope === LibraryItemScope.ORGANIZATION && item.createdById === actor.userId && !item.published;
      if (!ownDraft && !courseAccess && !tutorAssignment && !batchAssignment) {
        throw new HttpError(404, 'Library item is not assigned to your courses or groups');
      }
    }
  }
  return item;
}

type LibraryCreateInput = {
  courseId?: string | null;
  kind: LibraryKind;
  category: string;
  subject?: string;
  title: string;
  authorName?: string;
  materialSubType?: string;
  description: string;
  contentText?: string;
  externalUrl?: string;
  freePreview?: boolean;
  published?: boolean;
};

async function createLibraryRecord(
  actor: Actor,
  scope: LibraryItemScope,
  organizationId: string | null,
  input: LibraryCreateInput,
  file?: Express.Multer.File,
  cover?: Express.Multer.File,
) {
  if ((input.kind === LibraryKind.BOOK || input.kind === LibraryKind.DOCUMENT) && !file) {
    throw new HttpError(400, 'Upload a PDF, DOCX, PPTX, JPG, JPEG, or PNG file for books and documents');
  }
  if (input.kind !== LibraryKind.LINK && !file && !input.contentText) {
    throw new HttpError(400, 'Add readable content or upload a supported file');
  }
  if (scope === LibraryItemScope.PLATFORM && input.courseId) {
    throw new HttpError(400, 'Platform materials must be assigned to organization courses separately');
  }
  if (scope === LibraryItemScope.ORGANIZATION && !organizationId) {
    throw new HttpError(403, 'An organization-scoped account is required');
  }
  if (input.kind === LibraryKind.BOOK && input.published && !input.courseId) {
    throw new HttpError(400, 'Link this reference book to a course before publishing it');
  }
  if (input.courseId && organizationId) await canManageCourse(actor, input.courseId);
  const uploadedFile = file ? validateLibraryFile(file) : undefined;
  if (cover) {
    if (input.kind !== LibraryKind.BOOK) throw new HttpError(400, 'Cover images are only supported for reference books');
    if (cover.size > maxLibraryCoverBytes) throw new HttpError(413, 'Reference book cover images must be 5 MB or smaller');
  }
  const detectedCover = cover ? await fileTypeFromBuffer(cover.buffer) : undefined;
  if (cover) {
    if (!detectedCover || !['image/jpeg', 'image/png', 'image/webp'].includes(detectedCover.mime)) {
      throw new HttpError(400, 'Reference book covers must be valid JPG, PNG, or WEBP images');
    }
    const submittedExtension = extname(cover.originalname).toLowerCase();
    const expectedExtensions = detectedCover.ext === 'jpg' ? ['.jpg', '.jpeg'] : [`.${detectedCover.ext}`];
    if (cover.mimetype !== detectedCover.mime || !expectedExtensions.includes(submittedExtension)) {
      throw new HttpError(400, 'Reference book cover extension and file contents must match');
    }
  }
  const originalName = file
    ? basename(uploadedFile!.originalName.replaceAll('\\', '/')).replace(/[\r\n"]/g, '').slice(0, 255)
    : null;
  if (file && !originalName) throw new HttpError(400, 'The uploaded file must have a valid filename');
  const coverOriginalName = cover
    ? basename(cover.originalname.replaceAll('\\', '/')).replace(/[\r\n"]/g, '').slice(0, 255)
    : null;
  if (cover && !coverOriginalName) throw new HttpError(400, 'The reference book cover must have a valid filename');
  let storageKey: string | null = null;
  let coverStorageKey: string | null = null;
  const conversionStatus = uploadedFile && ['.doc', '.docx', '.pptx'].includes(uploadedFile.extension)
    ? DocumentConversionStatus.PENDING
    : DocumentConversionStatus.READY;
  try {
    storageKey = uploadedFile ? await localDiskStorage.save(uploadedFile.buffer, uploadedFile.extension) : null;
    coverStorageKey = cover
      ? await localDiskStorage.save(cover.buffer, `.${detectedCover!.ext}`)
      : null;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.libraryItem.create({
        data: {
          kind: input.kind,
          category: input.category,
          subject: input.subject?.trim() || null,
          title: input.title,
          authorName: input.authorName?.trim() || null,
          materialSubType: input.materialSubType ?? null,
          description: input.description,
          contentText: uploadedFile ? null : input.contentText ?? null,
          externalUrl: input.externalUrl ?? null,
          freePreview: input.freePreview ?? false,
          published: input.published ?? false,
          scope,
          organizationId,
          createdById: actor.userId,
          courseId: input.courseId ?? null,
          storageKey,
          conversionStatus,
          originalName,
          mimeType: uploadedFile?.mimeType ?? null,
          coverStorageKey,
          coverOriginalName,
          coverMimeType: detectedCover?.mime ?? null,
        },
        include: { course: { select: { id: true, code: true, title: true } }, savedBy: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: actor.userId,
          action: 'LIBRARY_ITEM_CREATED',
          targetType: 'LibraryItem',
          targetId: created.id,
          metadata: { kind: input.kind, category: input.category, scope, hasFile: Boolean(file) },
        },
      });
      return created;
    });
    if (conversionStatus === DocumentConversionStatus.PENDING) enqueueLibraryConversion(item.id);
    if (item.published && item.courseId && organizationId) {
      await notifyAfterCommit(() => notifyCourseStudents(organizationId, item.courseId!, {
        type: NotificationType.CONTENT_PUBLISHED,
        courseId: item.courseId!,
        title: 'New library item',
        body: `${item.title} is available in the Library.`,
        link: '/student/library',
        dedupeKey: `library-item:${item.id}:published`,
      }), 'Library publication notification');
    }
    return librarySummary(item);
  } catch (error) {
    if (storageKey) {
      try {
        await localDiskStorage.remove(storageKey);
      } catch (cleanupError) {
        logger.error({ err: cleanupError, storageKey }, 'Unable to remove an unreferenced Library PDF');
      }
    }
    if (coverStorageKey) {
      try {
        await localDiskStorage.remove(coverStorageKey);
      } catch (cleanupError) {
        logger.error({ err: cleanupError, coverStorageKey }, 'Unable to remove an unreferenced reference book cover');
      }
    }
    throw error;
  }
}

export async function createLibraryItem(actor: Actor, input: LibraryCreateInput, file?: Express.Multer.File, cover?: Express.Multer.File) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  return createLibraryRecord(actor, LibraryItemScope.ORGANIZATION, organizationId, input, file, cover);
}

export async function createPlatformLibraryItem(actor: Actor, input: LibraryCreateInput, file?: Express.Multer.File, cover?: Express.Multer.File) {
  if (!isPlatformRole(actor.role) || actor.organizationId !== null) {
    throw new HttpError(403, 'Platform materials can only be created by a platform Super Admin');
  }
  return createLibraryRecord(actor, LibraryItemScope.PLATFORM, null, input, file, cover);
}

export async function updateLibraryItem(actor: Actor, itemId: string, input: {
  published?: boolean; freePreview?: boolean; title?: string; description?: string; category?: string;
  subject?: string | null; courseId?: string | null;
}) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  if (input.courseId) await canManageCourse(actor, input.courseId);
  const item = await prisma.libraryItem.findFirst({
    where: {
      id: itemId, organizationId, scope: LibraryItemScope.ORGANIZATION, deletedAt: null,
      ...(actor.role === Role.TUTOR ? { createdById: actor.userId } : {}),
    },
    select: { id: true, courseId: true, kind: true, published: true },
  });
  if (!item) throw new HttpError(404, 'Library item not found');
  const resultingCourseId = input.courseId === undefined ? item.courseId : input.courseId;
  const resultingPublished = input.published === undefined ? item.published : input.published;
  if (item.kind === LibraryKind.BOOK && resultingPublished && !resultingCourseId) {
    throw new HttpError(400, 'Link this reference book to a course before publishing it');
  }
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.libraryItem.update({
      where: { id: item.id },
      data: input,
      include: { course: { select: { id: true, code: true, title: true } }, savedBy: true },
    });
    await tx.auditLog.create({
      data: { organizationId, actorId: actor.userId, action: input.published === undefined ? 'LIBRARY_ITEM_UPDATED' : input.published ? 'LIBRARY_ITEM_PUBLISHED' : 'LIBRARY_ITEM_UNPUBLISHED', targetType: 'LibraryItem', targetId: item.id, metadata: { changedFields: Object.keys(input) } },
    });
    return result;
  });
  const notificationCourseId = input.courseId === undefined ? item.courseId : input.courseId;
  if (input.published && notificationCourseId) {
    const courseId = notificationCourseId;
    await notifyAfterCommit(() => notifyCourseStudents(organizationId, courseId, {
      type: NotificationType.CONTENT_PUBLISHED, courseId, title: 'New library item',
      body: `${updated.title} is available in the Library.`, link: '/student/library',
      dedupeKey: `library-item:${item.id}:published`,
    }), 'Library publication notification');
  }
  return librarySummary(updated);
}

export async function deleteLibraryItem(actor: Actor, itemId: string) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  const item = await prisma.libraryItem.findFirst({
    where: {
      id: itemId, organizationId, scope: LibraryItemScope.ORGANIZATION, deletedAt: null,
      ...(actor.role === Role.TUTOR ? { createdById: actor.userId } : {}),
    },
    select: { id: true },
  });
  if (!item) throw new HttpError(404, 'Library item not found');
  await prisma.$transaction(async (tx) => {
    await tx.libraryItem.update({ where: { id: item.id }, data: { deletedAt: new Date(), published: false } });
    await tx.auditLog.create({
      data: { organizationId, actorId: actor.userId, action: 'LIBRARY_ITEM_DELETED', targetType: 'LibraryItem', targetId: item.id, metadata: { softDelete: true } },
    });
  });
}

export async function getLibraryItem(actor: Actor, itemId: string) {
  const item = await canAccessLibraryItem(actor, itemId);
  return {
    ...librarySummary(item),
    canManage: item.scope === LibraryItemScope.ORGANIZATION && (
      actor.role === Role.ORG_ADMIN || isPlatformRole(actor.role) ||
      actor.role === Role.TUTOR && item.createdById === actor.userId
    ),
    externalUrl: item.kind === LibraryKind.LINK ? item.externalUrl : null,
  };
}

export async function viewLibraryContent(actor: Actor, itemId: string) {
  const item = await canAccessLibraryItem(actor, itemId);
  if (!item.mimeType || !item.originalName) throw new HttpError(404, 'Library document not found');
  const isOfficeDocument = item.mimeType === 'application/msword' ||
    item.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    item.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (!isOfficeDocument || item.conversionStatus !== DocumentConversionStatus.FAILED || !item.storageKey || !item.originalName) {
    throw new HttpError(410, 'Original document downloads are disabled. Use the secure page viewer.');
  }
  return {
    item: { originalName: item.originalName, mimeType: item.mimeType },
    file: await localDiskStorage.open(item.storageKey),
  };
}

async function readStoredLibraryFile(item: {
  storageKey: string | null;
  renderedStorageKey: string | null;
  mimeType: string | null;
  conversionStatus: DocumentConversionStatus;
}) {
  if (!item.storageKey || !item.mimeType) throw new HttpError(404, 'Library document not found');
  const isOfficeDocument = item.mimeType === 'application/msword' ||
    item.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    item.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (isOfficeDocument && item.conversionStatus !== DocumentConversionStatus.READY) {
    throw new HttpError(409, item.conversionStatus === DocumentConversionStatus.PENDING
      ? 'Preview is still processing'
      : 'Preview not available');
  }
  const storageKey = isOfficeDocument ? item.renderedStorageKey : item.storageKey;
  if (!storageKey) throw new HttpError(404, 'Rendered document not found');
  const opened = await localDiskStorage.open(storageKey);
  const chunks: Buffer[] = [];
  for await (const chunk of opened.stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return {
    buffer: Buffer.concat(chunks),
    mimeType: isOfficeDocument ? 'application/pdf' : item.mimeType,
  };
}

async function libraryWatermark(actor: Actor) {
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: {
      name: true,
      studentProfile: { select: { studentId: true } },
      tutorProfile: { select: { tutorId: true } },
    },
  });
  if (!user) throw new HttpError(404, 'Viewer identity not found');
  const identifier = actor.role === Role.STUDENT
    ? user.studentProfile?.studentId
    : actor.role === Role.TUTOR
      ? user.tutorProfile?.tutorId
      : actor.role;
  return `${user.name} · ${identifier ?? actor.userId}`;
}

export async function getLibraryViewer(actor: Actor, itemId: string) {
  const item = await canAccessLibraryItem(actor, itemId);
  const document = item.storageKey ? await readStoredLibraryFile(item) : undefined;
  let pageCount: number;
  try {
    pageCount = await countDocumentPages({
      buffer: document?.buffer,
      mimeType: document?.mimeType,
      contentText: item.contentText,
    });
  } catch (error) {
    logger.warn({ err: error, itemId: item.id }, 'Unable to inspect a Library document for secure viewing');
    throw new HttpError(422, 'This document could not be prepared for secure viewing');
  }
  await prisma.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorId: actor.userId,
      action: 'LIBRARY_ITEM_VIEWED',
      targetType: 'LibraryItem',
      targetId: item.id,
      metadata: { kind: item.kind, scope: item.scope },
    },
  });
  return { itemId: item.id, pageCount, pageMimeType: 'image/png' };
}

export async function renderLibraryPage(actor: Actor, itemId: string, pageNumber: number) {
  const item = await canAccessLibraryItem(actor, itemId);
  const document = item.storageKey ? await readStoredLibraryFile(item) : undefined;
  try {
    return await renderDocumentPage({
      buffer: document?.buffer,
      mimeType: document?.mimeType,
      contentText: item.contentText,
      pageNumber,
      watermark: await libraryWatermark(actor),
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logger.warn({ err: error, itemId: item.id, pageNumber }, 'Unable to render a Library page');
    throw new HttpError(422, 'This document page could not be rendered');
  }
}

export async function viewLibraryCover(actor: Actor, itemId: string) {
  const item = await canAccessLibraryItem(actor, itemId);
  if (item.kind !== LibraryKind.BOOK || !item.coverStorageKey || !item.coverMimeType || !item.coverOriginalName) {
    throw new HttpError(404, 'Reference book cover not found');
  }
  return {
    item: { id: item.id, originalName: item.coverOriginalName, mimeType: item.coverMimeType },
    file: await localDiskStorage.open(item.coverStorageKey),
  };
}

export async function saveLibraryItem(actor: Actor, itemId: string, saved: boolean) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can save Library items');
  const organizationId = tenantId(actor);
  await canAccessLibraryItem(actor, itemId);
  if (saved) {
    await prisma.savedLibraryItem.upsert({
      where: { organizationId_itemId_studentId: { organizationId, itemId, studentId: actor.userId } },
      create: { organizationId, itemId, studentId: actor.userId },
      update: {},
    });
  } else {
    await prisma.savedLibraryItem.deleteMany({ where: { organizationId, itemId, studentId: actor.userId } });
  }
  return { itemId, saved };
}

function requirePlatformSuperAdmin(actor: Actor) {
  if (!isPlatformRole(actor.role) || actor.organizationId !== null) {
    throw new HttpError(403, 'Platform Library management is restricted to Super Admin');
  }
}

export async function listPlatformLibrary(actor: Actor, input: { search?: string; category?: string; kind?: LibraryKind }) {
  requirePlatformSuperAdmin(actor);
  const items = await prisma.libraryItem.findMany({
    where: {
      scope: LibraryItemScope.PLATFORM,
      deletedAt: null,
      ...(input.category ? { category: input.category } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.search ? {
        OR: [
          { title: { contains: input.search, mode: 'insensitive' } },
          { description: { contains: input.search, mode: 'insensitive' } },
          { subject: { contains: input.search, mode: 'insensitive' } },
        ],
      } : {}),
    },
    include: {
      course: { select: { id: true, code: true, title: true } },
      savedBy: false,
      platformCourseAssignments: {
        include: {
          organization: { select: { id: true, name: true } },
          course: { select: { id: true, code: true, title: true } },
        },
      },
      tutorAssignments: {
        include: {
          organization: { select: { id: true, name: true } },
          tutor: { select: { id: true, name: true, tutorProfile: { select: { tutorId: true } } } },
        },
      },
      batchAssignments: {
        include: {
          organization: { select: { id: true, name: true } },
          batch: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [{ category: 'asc' }, { title: 'asc' }],
  });
  return {
    items: items.map((item) => {
      const summary = librarySummary({ ...item, savedBy: [] });
      const organizations = new Map<string, { id: string; name: string }>();
      for (const assignment of item.platformCourseAssignments) organizations.set(assignment.organization.id, assignment.organization);
      for (const assignment of item.tutorAssignments) organizations.set(assignment.organization.id, assignment.organization);
      for (const assignment of item.batchAssignments) organizations.set(assignment.organization.id, assignment.organization);
      return {
        ...summary,
        canManage: true,
        assignments: {
          courses: item.platformCourseAssignments.map(({ organization, course }) => ({ organization, course })),
          tutors: item.tutorAssignments.map(({ organization, tutor }) => ({
            organization,
            tutor: { id: tutor.id, name: tutor.name, tutorId: tutor.tutorProfile?.tutorId ?? null },
          })),
          batches: item.batchAssignments.map(({ organization, batch }) => ({ organization, batch })),
        },
        assignedOrganizations: [...organizations.values()],
      };
    }),
  };
}

export async function getLibraryAssignmentTargets(actor: Actor, organizationId: string) {
  if (!isPlatformRole(actor.role) && actor.organizationId !== organizationId) {
    throw new HttpError(403, 'You can manage assignments only within your organization');
  }
  if (actor.role === Role.TUTOR) {
    const [courses, batches] = await Promise.all([
      prisma.course.findMany({
        where: { organizationId, instructors: { some: { instructorId: actor.userId } } },
        select: { id: true, code: true, title: true },
        orderBy: { title: 'asc' },
      }),
      prisma.batch.findMany({
        where: { organizationId, instructors: { some: { instructorId: actor.userId } } },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { courses, tutors: [], batches };
  }
  const [courses, tutors, batches] = await Promise.all([
    prisma.course.findMany({
      where: { organizationId },
      select: { id: true, code: true, title: true },
      orderBy: { title: 'asc' },
    }),
    prisma.user.findMany({
      where: { organizationId, role: Role.TUTOR, isActive: true },
      select: { id: true, name: true, tutorProfile: { select: { tutorId: true } } },
      orderBy: { name: 'asc' },
    }),
    prisma.batch.findMany({
      where: { organizationId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  return {
    courses,
    tutors: tutors.map(({ id, name, tutorProfile }) => ({ id, name, tutorId: tutorProfile?.tutorId ?? null })),
    batches,
  };
}

export async function updatePlatformLibraryItem(actor: Actor, itemId: string, input: {
  published?: boolean; freePreview?: boolean; title?: string; description?: string; category?: string; subject?: string | null;
}) {
  requirePlatformSuperAdmin(actor);
  const item = await prisma.libraryItem.findFirst({
    where: { id: itemId, scope: LibraryItemScope.PLATFORM, deletedAt: null },
    select: { id: true },
  });
  if (!item) throw new HttpError(404, 'Platform Library item not found');
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.libraryItem.update({
      where: { id: item.id },
      data: input,
      include: { course: { select: { id: true, code: true, title: true } }, savedBy: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId: null,
        actorId: actor.userId,
        action: input.published === undefined ? 'LIBRARY_ITEM_UPDATED' : input.published ? 'LIBRARY_ITEM_PUBLISHED' : 'LIBRARY_ITEM_UNPUBLISHED',
        targetType: 'LibraryItem',
        targetId: item.id,
        metadata: { scope: LibraryItemScope.PLATFORM, changedFields: Object.keys(input) },
      },
    });
    return result;
  });
  return librarySummary(updated);
}

export async function deletePlatformLibraryItem(actor: Actor, itemId: string) {
  requirePlatformSuperAdmin(actor);
  const item = await prisma.libraryItem.findFirst({
    where: { id: itemId, scope: LibraryItemScope.PLATFORM, deletedAt: null },
    select: { id: true },
  });
  if (!item) throw new HttpError(404, 'Platform Library item not found');
  await prisma.$transaction(async (tx) => {
    await tx.libraryItem.update({ where: { id: item.id }, data: { deletedAt: new Date(), published: false } });
    await tx.auditLog.create({
      data: {
        organizationId: null, actorId: actor.userId, action: 'LIBRARY_ITEM_DELETED',
        targetType: 'LibraryItem', targetId: item.id, metadata: { scope: LibraryItemScope.PLATFORM, softDelete: true },
      },
    });
  });
}

export async function setPlatformLibraryAssignments(actor: Actor, itemId: string, input: {
  organizationId: string; courseIds: string[]; tutorIds: string[]; batchIds: string[];
}) {
  requirePlatformSuperAdmin(actor);
  const [item, organization, courses, tutors, batches] = await Promise.all([
    prisma.libraryItem.findFirst({
      where: { id: itemId, scope: LibraryItemScope.PLATFORM, deletedAt: null },
      select: { id: true },
    }),
    prisma.organization.findUnique({ where: { id: input.organizationId }, select: { id: true, status: true } }),
    prisma.course.findMany({
      where: { organizationId: input.organizationId, id: { in: input.courseIds } },
      select: { id: true },
    }),
    prisma.user.findMany({
      where: { organizationId: input.organizationId, id: { in: input.tutorIds }, role: Role.TUTOR },
      select: { id: true },
    }),
    prisma.batch.findMany({
      where: { organizationId: input.organizationId, id: { in: input.batchIds } },
      select: { id: true },
    }),
  ]);
  if (!item) throw new HttpError(404, 'Platform Library item not found');
  if (!organization || !['ACTIVE', 'APPROVED'].includes(organization.status)) {
    throw new HttpError(404, 'Active organization not found');
  }
  if (courses.length !== input.courseIds.length || tutors.length !== input.tutorIds.length || batches.length !== input.batchIds.length) {
    throw new HttpError(400, 'Every assignment must belong to the selected organization and match the requested role');
  }
  await prisma.$transaction(async (tx) => {
    await tx.libraryItemCourseAssignment.deleteMany({ where: { organizationId: input.organizationId, itemId } });
    await tx.libraryItemTutorAssignment.deleteMany({ where: { organizationId: input.organizationId, itemId } });
    await tx.libraryItemBatchAssignment.deleteMany({ where: { organizationId: input.organizationId, itemId } });
    if (input.courseIds.length) {
      await tx.libraryItemCourseAssignment.createMany({
        data: input.courseIds.map((courseId) => ({ organizationId: input.organizationId, itemId, courseId })),
      });
    }
    if (input.tutorIds.length) {
      await tx.libraryItemTutorAssignment.createMany({
        data: input.tutorIds.map((tutorId) => ({ organizationId: input.organizationId, itemId, tutorId })),
      });
    }
    if (input.batchIds.length) {
      await tx.libraryItemBatchAssignment.createMany({
        data: input.batchIds.map((batchId) => ({ organizationId: input.organizationId, itemId, batchId })),
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorId: actor.userId,
        action: 'LIBRARY_ITEM_ASSIGNED',
        targetType: 'LibraryItem',
        targetId: itemId,
        metadata: {
          scope: LibraryItemScope.PLATFORM,
          courseCount: input.courseIds.length,
          tutorCount: input.tutorIds.length,
          batchCount: input.batchIds.length,
        },
      },
    });
  });
  return { itemId, organizationId: input.organizationId };
}

export async function setOrganizationLibraryAssignments(actor: Actor, itemId: string, input: {
  courseId?: string | null; tutorIds: string[]; batchIds: string[];
}) {
  requireManager(actor.role);
  const organizationId = tenantId(actor);
  if (actor.role === Role.TUTOR && input.tutorIds.length) {
    throw new HttpError(403, 'Tutors cannot assign materials to other Tutors');
  }
  if (input.courseId) await canManageCourse(actor, input.courseId);
  const item = await prisma.libraryItem.findFirst({
    where: {
      id: itemId, organizationId, scope: LibraryItemScope.ORGANIZATION, deletedAt: null,
      ...(actor.role === Role.TUTOR ? { createdById: actor.userId } : {}),
    },
    select: { id: true },
  });
  if (!item) throw new HttpError(404, 'Organization Library item not found');
  const [tutors, batches] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, id: { in: input.tutorIds }, role: Role.TUTOR },
      select: { id: true },
    }),
    prisma.batch.findMany({ where: { organizationId, id: { in: input.batchIds } }, select: { id: true } }),
  ]);
  if (tutors.length !== input.tutorIds.length || batches.length !== input.batchIds.length) {
    throw new HttpError(400, 'Every assignment must belong to this organization and match the requested role');
  }
  if (actor.role === Role.TUTOR && input.batchIds.length) {
    const assignedBatches = await prisma.batchInstructor.findMany({
      where: { organizationId, instructorId: actor.userId, batchId: { in: input.batchIds } },
      select: { batchId: true },
    });
    if (assignedBatches.length !== input.batchIds.length) throw new HttpError(403, 'Tutors may assign materials only to their own groups');
  }
  await prisma.$transaction(async (tx) => {
    await tx.libraryItem.update({
      where: { id: itemId },
      data: { ...(input.courseId === undefined ? {} : { courseId: input.courseId }) },
    });
    await tx.libraryItemTutorAssignment.deleteMany({ where: { organizationId, itemId } });
    await tx.libraryItemBatchAssignment.deleteMany({ where: { organizationId, itemId } });
    if (input.tutorIds.length) {
      await tx.libraryItemTutorAssignment.createMany({
        data: input.tutorIds.map((tutorId) => ({ organizationId, itemId, tutorId })),
      });
    }
    if (input.batchIds.length) {
      await tx.libraryItemBatchAssignment.createMany({
        data: input.batchIds.map((batchId) => ({ organizationId, itemId, batchId })),
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId, actorId: actor.userId, action: 'LIBRARY_ITEM_ASSIGNED',
        targetType: 'LibraryItem', targetId: itemId,
        metadata: { scope: LibraryItemScope.ORGANIZATION, courseId: input.courseId ?? null, tutorCount: input.tutorIds.length, batchCount: input.batchIds.length },
      },
    });
  });
  return { itemId, courseId: input.courseId ?? null, tutorIds: input.tutorIds, batchIds: input.batchIds };
}

export async function getLibraryUsage(actor: Actor, itemId: string) {
  if (actor.role !== Role.ORG_ADMIN && !isPlatformRole(actor.role)) {
    throw new HttpError(403, 'Only organization admins and Super Admin can view Library usage');
  }
  const organizationId = actor.organizationId;
  const item = await prisma.libraryItem.findUnique({
    where: { id: itemId },
    select: { id: true, scope: true, organizationId: true, deletedAt: true },
  });
  if (!item || item.deletedAt) throw new HttpError(404, 'Library item not found');
  if (item.scope === LibraryItemScope.ORGANIZATION && item.organizationId !== organizationId) {
    throw new HttpError(404, 'Library item not found');
  }
  if (item.scope === LibraryItemScope.PLATFORM && organizationId) {
    const assigned = await prisma.libraryItemCourseAssignment.findFirst({
      where: { itemId, organizationId },
      select: { itemId: true },
    }) ?? await prisma.libraryItemTutorAssignment.findFirst({
      where: { itemId, organizationId },
      select: { itemId: true },
    }) ?? await prisma.libraryItemBatchAssignment.findFirst({
      where: { itemId, organizationId },
      select: { itemId: true },
    });
    if (!assigned) throw new HttpError(404, 'Library item not found for this organization');
  }
  const rows = await prisma.auditLog.groupBy({
    by: ['organizationId'],
    where: {
      targetType: 'LibraryItem',
      targetId: itemId,
      action: 'LIBRARY_ITEM_VIEWED',
      ...(organizationId ? { organizationId } : {}),
    },
    _count: { _all: true },
    orderBy: { organizationId: 'asc' },
  });
  return {
    totalViews: rows.reduce((total, row) => total + row._count._all, 0),
    organizations: rows.map((row) => ({ organizationId: row.organizationId, views: row._count._all })),
  };
}

const certificateInclude = {
  student: { select: { name: true, studentProfile: { select: { studentId: true } } } },
  course: { select: { id: true, title: true, code: true } },
  organization: { select: { name: true } },
} as const;

function certificateResponse<T extends { issuedStudentName: string | null; student: { name: string } }>(certificate: T) {
  const { issuedStudentName, student, ...details } = certificate;
  return { ...details, student: { ...student, name: issuedStudentName ?? student.name } };
}

export async function issueStudentCertificate(actor: Actor, courseId: string) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can issue certificates');
  const organizationId = tenantId(actor);
  const issuedAt = new Date();
  const certificate = await prisma.$transaction(async (tx) => {
    const existing = await tx.certificate.findFirst({
      where: { organizationId, courseId, studentId: actor.userId, isSample: false },
      include: certificateInclude,
    });
    if (existing) {
      await tx.enrollment.updateMany({
        where: { organizationId, courseId, studentId: actor.userId, status: { not: EnrollmentStatus.COMPLETED } },
        data: { status: EnrollmentStatus.COMPLETED, completedAt: existing.issuedAt },
      });
      return existing;
    }

    const enrollment = await tx.enrollment.findFirst({
      where: {
        organizationId,
        courseId,
        studentId: actor.userId,
        status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
      },
      include: {
        course: {
          select: {
            minimumAttendancePercent: true,
            requiresAssessmentPass: true,
            topics: { select: { covered: true } },
          },
        },
        student: { select: { name: true } },
      },
    });
    if (!enrollment) throw new HttpError(404, 'Course enrollment not found');
    if (enrollment.course.topics.length === 0 || enrollment.course.topics.some((topic) => !topic.covered)) {
      throw new HttpError(409, 'All course syllabus topics must be covered before a certificate can be issued');
    }

    const requiredMedia = await tx.mediaItem.findMany({
      where: {
        organizationId,
        courseId,
        deletedAt: null,
        status: MediaStatus.READY,
        visibility: MediaVisibility.PUBLISHED,
        source: MediaSource.UPLOAD,
        type: { in: [MediaType.VIDEO, MediaType.AUDIO] },
      },
      select: { id: true },
    });
    if (requiredMedia.length) {
      const completedMedia = await tx.watchProgress.findMany({
        where: {
          organizationId,
          studentId: actor.userId,
          mediaId: { in: requiredMedia.map(({ id }) => id) },
          completed: true,
        },
        select: { mediaId: true },
      });
      if (completedMedia.length !== requiredMedia.length) {
        throw new HttpError(409, 'Watch every published course video and listen to each audio item before completing the course');
      }
    }

    const sessions = await tx.expertSession.findMany({
      where: {
        organizationId,
        courseId,
        status: { not: ExpertSessionStatus.CANCELLED },
        startsAt: { lte: issuedAt },
      },
      select: {
        startsAt: true,
        durationMinutes: true,
        attendances: { where: { studentId: actor.userId }, select: { status: true } },
      },
    });
    const finishedSessions = sessions.filter((session) =>
      session.startsAt.getTime() + session.durationMinutes * 60_000 <= issuedAt.getTime());
    const attendedSessions = finishedSessions.filter((session) =>
      session.attendances[0]?.status === AttendanceMark.PRESENT ||
      session.attendances[0]?.status === AttendanceMark.LATE).length;
    const attendancePercent = finishedSessions.length === 0
      ? 100
      : Math.round((attendedSessions / finishedSessions.length) * 100);
    if (attendancePercent < enrollment.course.minimumAttendancePercent) {
      throw new HttpError(409, `Attendance must be at least ${enrollment.course.minimumAttendancePercent}% to issue a certificate`);
    }

    if (enrollment.course.requiresAssessmentPass) {
      const assessments = await tx.assessment.findMany({
        where: {
          organizationId,
          courseId,
          status: { in: [AssessmentStatus.PUBLISHED, AssessmentStatus.CLOSED] },
        },
        select: { id: true },
      });
      if (!assessments.length) {
        throw new HttpError(409, 'A published assessment is required before a certificate can be issued');
      }
      const passedAttempts = await tx.assessmentAttempt.findMany({
        where: {
          organizationId,
          studentId: actor.userId,
          assessmentId: { in: assessments.map(({ id }) => id) },
          status: { in: [AssessmentAttemptStatus.SUBMITTED, AssessmentAttemptStatus.EXPIRED] },
          passed: true,
        },
        select: { assessmentId: true },
      });
      const passedAssessmentIds = new Set(passedAttempts.map(({ assessmentId }) => assessmentId));
      if (assessments.some(({ id }) => !passedAssessmentIds.has(id))) {
        throw new HttpError(409, 'You must pass every published course assessment before a certificate can be issued');
      }
    }

    const certificateNo = `JLL-${issuedAt.getUTCFullYear()}-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    const created = await tx.certificate.create({
      data: {
        organizationId,
        courseId,
        studentId: actor.userId,
        issuedStudentName: enrollment.student.name,
        issuedById: actor.userId,
        certificateNo,
        verificationCode: randomUUID(),
        issuedAt,
      },
      include: certificateInclude,
    });
    await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { status: EnrollmentStatus.COMPLETED, completedAt: issuedAt },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: actor.userId,
        action: 'CERTIFICATE_ISSUED',
        targetType: 'Certificate',
        targetId: created.id,
        metadata: { courseId, certificateNo },
      },
    });
    return created;
  });
  return certificateResponse(certificate);
}

export async function tryIssueStudentCertificate(organizationId: string, studentId: string, courseId: string) {
  try {
    return await issueStudentCertificate({ organizationId, userId: studentId, role: Role.STUDENT }, courseId);
  } catch (error) {
    if (error instanceof HttpError && error.status === 409) return null;
    throw error;
  }
}

export async function studentCertificates(actor: Actor) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can view certificates');
  const organizationId = tenantId(actor);
  const activeEnrollments = await prisma.enrollment.findMany({
    where: { organizationId, studentId: actor.userId, status: EnrollmentStatus.ACTIVE },
    select: { courseId: true },
  });
  for (const enrollment of activeEnrollments) {
    await tryIssueStudentCertificate(organizationId, actor.userId, enrollment.courseId);
  }
  const certificates = await prisma.certificate.findMany({
    where: { organizationId, studentId: actor.userId },
    select: {
      id: true, certificateNo: true, verificationCode: true, issuedAt: true, issuedStudentName: true, isSample: true,
      ...certificateInclude,
    },
    orderBy: { issuedAt: 'desc' },
  });
  return certificates.map(certificateResponse);
}

export async function studentCompletedCourses(actor: Actor) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can view completed courses');
  const certificates = await studentCertificates(actor);
  const organizationId = tenantId(actor);
  const enrollments = await prisma.enrollment.findMany({
    where: { organizationId, studentId: actor.userId, status: EnrollmentStatus.COMPLETED },
    select: {
      id: true,
      completedAt: true,
      selectedTutor: { select: { id: true, name: true } },
      course: {
        select: {
          id: true,
          code: true,
          title: true,
          description: true,
          thumbnailUrl: true,
          plannedHours: true,
          instructors: { select: { instructor: { select: { id: true, name: true } } }, orderBy: { assignedAt: 'asc' } },
        },
      },
    },
    orderBy: [{ completedAt: 'desc' }, { enrolledAt: 'desc' }],
  });
  const certificateByCourse = new Map<string, (typeof certificates)[number]>();
  for (const certificate of certificates) {
    const current = certificateByCourse.get(certificate.course.id);
    if (!current || (current.isSample && !certificate.isSample)) {
      certificateByCourse.set(certificate.course.id, certificate);
    }
  }
  return {
    courses: enrollments.flatMap((enrollment) => {
      const certificate = certificateByCourse.get(enrollment.course.id);
      if (!certificate) return [];
      const { instructors, ...course } = enrollment.course;
      return [{
        enrollmentId: enrollment.id,
        completedAt: enrollment.completedAt ?? certificate.issuedAt,
        course,
        progressPercent: 100,
        tutor: enrollment.selectedTutor ?? instructors[0]?.instructor ?? null,
        certificate,
      }];
    }),
  };
}

export async function publicCertificate(verificationCode: string) {
  const certificate = await prisma.certificate.findFirst({
    where: { verificationCode, isSample: false },
    select: {
      certificateNo: true, issuedAt: true, issuedStudentName: true, isSample: true,
      student: { select: { name: true } },
      course: { select: { title: true, code: true } },
      organization: { select: { name: true } },
    },
  });
  if (!certificate) throw new HttpError(404, 'Certificate could not be verified');
  const { issuedStudentName, student, ...details } = certificate;
  return { ...details, student: { name: issuedStudentName ?? student.name } };
}

export async function studentKnowledge(actor: Actor) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can view learning progress');
  const organizationId = tenantId(actor);
  const [attempts, practice, ratings, media] = await prisma.$transaction([
    prisma.assessmentAttempt.findMany({
      where: { organizationId, studentId: actor.userId, status: { in: ['SUBMITTED', 'EXPIRED'] } },
      select: { id: true, score: true, percentage: true, passed: true, submittedAt: true, assessment: { select: { title: true, course: { select: { title: true, code: true } } } } },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    }),
    prisma.practiceSession.findMany({
      where: { organizationId, studentId: actor.userId },
      select: { id: true, score: true, totalQuestions: true, answeredCount: true, status: true, createdAt: true, course: { select: { title: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.gameRating.findMany({ where: { organizationId, studentId: actor.userId }, select: { gameKey: true, rating: true } }),
    prisma.watchProgress.findMany({
      where: { organizationId, studentId: actor.userId },
      select: { completed: true, media: { select: { title: true, course: { select: { title: true } } } } },
    }),
  ]);
  return {
    attempts,
    practice,
    ratings,
    media: { completed: media.filter((item) => item.completed).length, total: media.length },
  };
}

export async function studentReports(actor: Actor, courseId?: string) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can view their reports');
  const organizationId = tenantId(actor);
  const enrollment = courseId ? await prisma.enrollment.findFirst({
    where: {
      organizationId,
      studentId: actor.userId,
      courseId,
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
    },
    select: { enrolledAt: true },
  }) : null;
  if (courseId && !enrollment) throw new HttpError(404, 'Course enrollment not found');
  const attempts = await prisma.assessmentAttempt.findMany({
    where: {
      organizationId,
      studentId: actor.userId,
      status: { in: [AssessmentAttemptStatus.SUBMITTED, AssessmentAttemptStatus.EXPIRED] },
      submittedAt: { not: null },
      score: { not: null },
      assessment: {
        ...(courseId ? { courseId } : {}),
        OR: [
          { resultReleaseMode: ResultReleaseMode.IMMEDIATE },
          { resultsReleasedAt: { not: null } },
        ],
      },
    },
    select: {
      score: true,
      submittedAt: true,
      assessment: {
        select: {
          id: true,
          totalMarks: true,
          course: { select: { title: true } },
        },
      },
    },
    orderBy: { submittedAt: 'asc' },
  });
  return {
    studentReports: attempts.flatMap((attempt) => {
      if (attempt.score === null || attempt.submittedAt === null) return [];
      const { totalMarks, course } = attempt.assessment;
      return [{
        date: attempt.submittedAt,
        subject: course.title,
        marks: attempt.score,
        totalMarks,
        percentage: totalMarks > 0 ? (attempt.score / totalMarks) * 100 : 0,
        ...(enrollment ? {
          week: Math.max(1, Math.floor((attempt.submittedAt.getTime() - enrollment.enrolledAt.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1),
        } : {}),
      }];
    }),
  };
}

export async function rateKnowledgeGame(actor: Actor, input: { gameKey: string; rating: number }) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can rate learning games');
  const organizationId = tenantId(actor);
  const rating = await prisma.gameRating.upsert({
    where: { organizationId_studentId_gameKey: { organizationId, studentId: actor.userId, gameKey: input.gameKey } },
    create: { organizationId, studentId: actor.userId, gameKey: input.gameKey, rating: input.rating },
    update: { rating: input.rating },
  });
  return { gameKey: rating.gameKey, rating: rating.rating };
}
