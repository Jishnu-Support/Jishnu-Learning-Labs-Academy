import { AssessmentAttemptStatus, AssessmentStatus, EnrollmentStatus, MediaStatus, MediaVisibility, PracticeSessionStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';

type StudentActor = { userId: string; organizationId: string };

function rangeStart(range: 'all' | 'week' | 'month') {
  if (range === 'all') return undefined;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (range === 'week') start.setDate(start.getDate() - 6);
  else start.setDate(1);
  return start;
}

export async function getStudentProgress(actor: StudentActor, range: 'all' | 'week' | 'month') {
  const since = rangeStart(range);
  const dateFilter = since ? { gte: since } : undefined;
  const enrollments = await prisma.enrollment.findMany({
    where: { organizationId: actor.organizationId, studentId: actor.userId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } },
    select: { courseId: true, status: true },
  });
  const courseIds = enrollments.map(({ courseId }) => courseId);
  const [mediaTotal, noteTotal, watchedMedia, viewedNotes, assessmentDone, assessmentTotal, practiceDone, practiceTotal, gamesDone, gamesTotal] = await Promise.all([
    courseIds.length ? prisma.mediaItem.count({
      where: { organizationId: actor.organizationId, courseId: { in: courseIds }, status: MediaStatus.READY, visibility: MediaVisibility.PUBLISHED, deletedAt: null },
    }) : 0,
    prisma.note.count({
      where: { organizationId: actor.organizationId, courseId: { in: courseIds }, published: true, deletedAt: null },
    }),
    prisma.watchProgress.count({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        completed: true,
        ...(dateFilter ? { updatedAt: dateFilter } : {}),
        media: { courseId: { in: courseIds }, status: MediaStatus.READY, visibility: MediaVisibility.PUBLISHED, deletedAt: null },
      },
    }),
    prisma.noteView.findMany({
      where: {
        organizationId: actor.organizationId,
        userId: actor.userId,
        ...(dateFilter ? { createdAt: dateFilter } : {}),
        note: { courseId: { in: courseIds }, published: true, deletedAt: null },
      },
      distinct: ['noteId'],
      select: { noteId: true },
    }),
    prisma.assessmentAttempt.count({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        status: AssessmentAttemptStatus.SUBMITTED,
        ...(dateFilter ? { submittedAt: dateFilter } : {}),
      },
    }),
    courseIds.length ? prisma.assessment.count({
      where: { organizationId: actor.organizationId, courseId: { in: courseIds }, status: AssessmentStatus.PUBLISHED },
    }) : 0,
    prisma.practiceSession.count({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        status: PracticeSessionStatus.COMPLETED,
        ...(dateFilter ? { completedAt: dateFilter } : {}),
      },
    }),
    prisma.practiceSession.count({
      where: { organizationId: actor.organizationId, studentId: actor.userId },
    }),
    prisma.learningGameProgress.count({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        ...(dateFilter ? { completedAt: dateFilter } : { completedAt: { not: null } }),
      },
    }),
    prisma.learningGame.count({
      where: { isActive: true, OR: [{ organizationId: null }, { organizationId: actor.organizationId }] },
    }),
  ]);
  const activeEnrollments = enrollments.length;
  const completedInRange = dateFilter
    ? await prisma.enrollment.count({
      where: { organizationId: actor.organizationId, studentId: actor.userId, status: EnrollmentStatus.COMPLETED, completedAt: dateFilter },
    })
    : enrollments.filter(({ status }) => status === EnrollmentStatus.COMPLETED).length;
  const checkDone = assessmentDone + practiceDone;
  const checkTotal = Math.max(assessmentTotal + practiceTotal, checkDone);
  const denominator = (value: number, total: number) => total === 0 ? 0 : Math.round((value / total) * 100);
  const lessonTotal = mediaTotal + noteTotal;
  const lessonDone = watchedMedia + viewedNotes.length;
  const pathDone = lessonDone + checkDone + gamesDone;
  const pathTotal = lessonTotal + checkTotal + gamesTotal;
  return {
    lesson: { completed: lessonDone, total: lessonTotal, percentage: denominator(lessonDone, lessonTotal) },
    check: { completed: checkDone, total: checkTotal, percentage: denominator(checkDone, checkTotal) },
    lab: { completed: gamesDone, total: gamesTotal, percentage: denominator(gamesDone, gamesTotal) },
    course: { completed: completedInRange, total: activeEnrollments, percentage: denominator(completedInRange, activeEnrollments) },
    path: { completed: pathDone, total: pathTotal, percentage: denominator(pathDone, pathTotal) },
  };
}

export async function getStudentAchievements(actor: StudentActor) {
  const [completedCourses, certificates, passedAssessments] = await Promise.all([
    prisma.enrollment.count({
      where: { organizationId: actor.organizationId, studentId: actor.userId, status: EnrollmentStatus.COMPLETED },
    }),
    prisma.certificate.findMany({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        course: { enrollments: { some: { organizationId: actor.organizationId, studentId: actor.userId, status: EnrollmentStatus.COMPLETED } } },
      },
      select: {
        id: true,
        courseId: true,
        certificateNo: true,
        verificationCode: true,
        issuedAt: true,
        isSample: true,
        course: { select: { id: true, code: true, title: true } },
        student: { select: { name: true, studentProfile: { select: { studentId: true } } } },
        organization: { select: { name: true } },
      },
      orderBy: { issuedAt: 'desc' },
    }),
    prisma.assessmentAttempt.count({
      where: { organizationId: actor.organizationId, studentId: actor.userId, passed: true, status: AssessmentAttemptStatus.SUBMITTED },
    }),
  ]);
  const assessmentResults = certificates.length
    ? await prisma.assessmentAttempt.findMany({
      where: {
        organizationId: actor.organizationId,
        studentId: actor.userId,
        status: AssessmentAttemptStatus.SUBMITTED,
        passed: true,
        assessment: { courseId: { in: certificates.map(({ courseId }) => courseId) } },
      },
      select: { percentage: true, assessment: { select: { courseId: true } } },
      orderBy: { submittedAt: 'desc' },
    })
    : [];
  const latestScoreByCourse = new Map<string, number>();
  for (const result of assessmentResults) {
    if (result.percentage !== null && !latestScoreByCourse.has(result.assessment.courseId)) {
      latestScoreByCourse.set(result.assessment.courseId, result.percentage);
    }
  }
  return {
    certificateCount: certificates.filter(({ isSample }) => !isSample).length,
    completedCourses,
    passedAssessments,
    certificates: certificates.map((certificate) => ({
      ...certificate,
      score: latestScoreByCourse.get(certificate.courseId) ?? null,
    })),
  };
}
