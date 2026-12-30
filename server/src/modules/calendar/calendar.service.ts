import { AssessmentStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { isPlatformRole } from '../../utils/roles.js';

export type CalendarEventKind = 'SESSION' | 'ASSESSMENT' | 'ASSIGNMENT' | 'INTERVIEW' | 'PAYMENT';

export type CalendarEvent = {
  id: string;
  kind: CalendarEventKind;
  title: string;
  subtitle: string;
  startAt: string;
  endAt: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  deliveryMode?: string | null;
  venue?: string | null;
  link: string;
};

export async function listCalendarEvents(
  actor: { userId: string; role: Role; organizationId: string | null },
  range?: { from?: Date; to?: Date },
): Promise<CalendarEvent[]> {
  const from = range?.from ?? new Date(Date.now() - 30 * 86_400_000);
  const to = range?.to ?? new Date(Date.now() + 90 * 86_400_000);
  const platform = isPlatformRole(actor.role);
  const orgFilter = platform ? {} : { organizationId: actor.organizationId! };

  let studentCourseIds: string[] | null = null;
  if (actor.role === Role.STUDENT && actor.organizationId) {
    const enrollments = await prisma.enrollment.findMany({
      where: { organizationId: actor.organizationId, studentId: actor.userId, status: { in: ['ACTIVE', 'COMPLETED'] } },
      select: { courseId: true },
    });
    studentCourseIds = enrollments.map((e) => e.courseId);
  }

  const courseScope = studentCourseIds ? { courseId: { in: studentCourseIds } } : {};

  const [sessions, assessments, assignments, interviews, subscriptions] = await Promise.all([
    prisma.expertSession.findMany({
      where: {
        ...orgFilter,
        ...courseScope,
        status: { not: 'CANCELLED' },
        startsAt: { gte: from, lte: to },
        ...(actor.role === Role.TUTOR ? { hostId: actor.userId } : {}),
      },
      select: {
        id: true,
        title: true,
        startsAt: true,
        durationMinutes: true,
        deliveryMode: true,
        venue: true,
        course: { select: { id: true, code: true, title: true } },
      },
      orderBy: { startsAt: 'asc' },
      take: 150,
    }),
    prisma.assessment.findMany({
      where: {
        ...orgFilter,
        ...courseScope,
        status: AssessmentStatus.PUBLISHED,
        OR: [
          { opensAt: { gte: from, lte: to } },
          { closesAt: { gte: from, lte: to } },
        ],
      },
      select: {
        id: true,
        title: true,
        opensAt: true,
        closesAt: true,
        course: { select: { id: true, code: true, title: true } },
      },
      take: 100,
    }),
    prisma.cohortAssignment.findMany({
      where: {
        ...orgFilter,
        dueAt: { gte: from, lte: to },
        ...(studentCourseIds ? { courseId: { in: studentCourseIds } } : {}),
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        courseId: true,
      },
      take: 100,
    }),
    prisma.mockInterview.findMany({
      where: {
        ...orgFilter,
        scheduledFor: { gte: from, lte: to },
        ...(actor.role === Role.STUDENT ? { studentUserId: actor.userId } : {}),
      },
      select: {
        id: true,
        targetRole: true,
        scheduledFor: true,
        status: true,
        studentUser: { select: { name: true } },
      },
      take: 100,
    }),
    actor.role === Role.STUDENT && actor.organizationId
      ? prisma.subscription.findMany({
          where: {
            organizationId: actor.organizationId,
            studentId: actor.userId,
            status: 'ACTIVE',
            endsAt: { gte: from, lte: to },
          },
          select: {
            id: true,
            endsAt: true,
            course: { select: { id: true, code: true, title: true } },
          },
          take: 50,
        })
      : Promise.resolve([]),
  ]);

  const rolePrefix = platform ? '/super-admin' : actor.role === Role.ORG_ADMIN ? '/org-admin' : actor.role === Role.TUTOR ? '/tutor' : '/student';
  const events: CalendarEvent[] = [];

  for (const s of sessions) {
    events.push({
      id: `session-${s.id}`,
      kind: 'SESSION',
      title: s.title,
      subtitle: `${s.deliveryMode}${s.venue ? ` · ${s.venue}` : ''} · ${s.durationMinutes}m`,
      startAt: s.startsAt.toISOString(),
      endAt: new Date(s.startsAt.getTime() + s.durationMinutes * 60_000).toISOString(),
      courseCode: s.course?.code ?? null,
      courseTitle: s.course?.title ?? null,
      deliveryMode: s.deliveryMode,
      venue: s.venue,
      link: actor.role === Role.STUDENT && s.course
        ? `/student/courses/${encodeURIComponent(s.course.id)}/sessions`
        : platform
          ? '/super-admin/courses'
          : `${rolePrefix}/sessions`,
    });
  }

  for (const a of assessments) {
    const start = a.closesAt ?? a.opensAt;
    if (!start) continue;
    events.push({
      id: `assessment-${a.id}`,
      kind: 'ASSESSMENT',
      title: `${a.title}${a.closesAt ? ' (Due)' : ''}`,
      subtitle: 'Assessment schedule',
      startAt: start.toISOString(),
      endAt: a.closesAt?.toISOString() ?? null,
      courseCode: a.course.code,
      courseTitle: a.course.title,
      link: actor.role === Role.STUDENT
        ? `/student/courses/${encodeURIComponent(a.course.id)}/assessment`
        : platform
          ? '/super-admin/courses'
          : `${rolePrefix}/learning/assessments`,
    });
  }

  for (const asg of assignments) {
    events.push({
      id: `assignment-${asg.id}`,
      kind: 'ASSIGNMENT',
      title: `${asg.title} (Due)`,
      subtitle: 'Cohort assignment deadline',
      startAt: asg.dueAt.toISOString(),
      endAt: null,
      courseCode: null,
      courseTitle: null,
      link: platform ? '/super-admin/organizations' : `${rolePrefix}/placement`,
    });
  }

  for (const mi of interviews) {
    events.push({
      id: `interview-${mi.id}`,
      kind: 'INTERVIEW',
      title: `Mock Interview: ${mi.targetRole}`,
      subtitle: `${mi.studentUser.name} · ${mi.status}`,
      startAt: mi.scheduledFor.toISOString(),
      endAt: null,
      courseCode: null,
      courseTitle: null,
      link: platform ? '/super-admin/organizations' : `${rolePrefix}/placement`,
    });
  }

  for (const sub of subscriptions) {
    events.push({
      id: `payment-${sub.id}`,
      kind: 'PAYMENT',
      title: `Fee Renewal: ${sub.course.title}`,
      subtitle: 'Subscription renewal due',
      startAt: sub.endsAt.toISOString(),
      endAt: null,
      courseCode: sub.course.code,
      courseTitle: sub.course.title,
      link: `/student/payments?courseId=${encodeURIComponent(sub.course.id)}`,
    });
  }

  events.sort((a, b) => a.startAt.localeCompare(b.startAt));
  return events;
}
