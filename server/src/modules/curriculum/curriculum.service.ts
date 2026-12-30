import { CourseStatus, EnrollmentStatus, Role } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { tryIssueStudentCertificate } from '../student-portal/student-portal.service.js';
import {
  createLessonSchema,
  createQuestionSchema,
  createSectionSchema,
  createStudentNoteSchema,
  updateLessonProgressSchema,
  updateLessonSchema,
  updateSectionSchema,
} from './curriculum.schemas.js';

async function assertCourseAccess(organizationId: string, courseId: string, userId: string, role: Role) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId },
    select: { id: true, title: true, code: true, status: true },
  });
  if (!course) throw new HttpError(404, 'Course not found');
  if (role === Role.STUDENT) {
    if (course.status !== CourseStatus.PUBLISHED) throw new HttpError(404, 'Course not found');
    const enrollment = await prisma.enrollment.findFirst({
      where: {
        organizationId,
        courseId,
        studentId: userId,
        status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
      },
      select: { id: true },
    });
    if (!enrollment) throw new HttpError(403, 'Enroll in this course to access its curriculum');
  }
  return course;
}

async function assertLessonInCourse(organizationId: string, courseId: string, lessonId: string) {
  const lesson = await prisma.courseLesson.findFirst({
    where: { id: lessonId, courseId, organizationId },
    select: { id: true, sectionId: true, published: true },
  });
  if (!lesson) throw new HttpError(404, 'Lesson not found');
  return lesson;
}

export async function getCourseCurriculum(organizationId: string, courseId: string, userId: string, role: Role) {
  const course = await assertCourseAccess(organizationId, courseId, userId, role);
  const includeUnpublished = role !== Role.STUDENT;

  const [sections, progressRows] = await Promise.all([
    prisma.courseSection.findMany({
      where: { organizationId, courseId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        lessons: {
          where: includeUnpublished ? undefined : { published: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            mediaItem: {
              select: {
                id: true,
                title: true,
                type: true,
                source: true,
                youtubeVideoId: true,
                status: true,
                durationSeconds: true,
              },
            },
            note: {
              select: { id: true, title: true, subject: true, originalName: true, mimeType: true },
            },
            assessment: {
              select: { id: true, title: true, durationMinutes: true, totalMarks: true, status: true },
            },
          },
        },
      },
    }),
    role === Role.STUDENT
      ? prisma.lessonProgress.findMany({
        where: { organizationId, courseId, studentUserId: userId },
        select: { lessonId: true, completed: true, lastPositionSec: true, playbackSpeed: true, updatedAt: true },
      })
      : Promise.resolve([]),
  ]);

  const progressMap = new Map(progressRows.map((row) => [row.lessonId, row]));
  const allLessons = sections.flatMap((section) => section.lessons);
  const completedLessons = allLessons.filter((lesson) => progressMap.get(lesson.id)?.completed).length;
  const totalLessons = allLessons.length;
  const completionPercent = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

  const latestProgress = [...progressRows].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];

  return {
    course,
    summary: {
      totalLessons,
      completedLessons,
      completionPercent,
      lastActiveLessonId: latestProgress?.lessonId ?? allLessons[0]?.id ?? null,
    },
    sections: sections.map((section) => ({
      ...section,
      lessons: section.lessons.map((lesson) => ({
        ...lesson,
        progress: progressMap.get(lesson.id) ?? {
          lessonId: lesson.id,
          completed: false,
          lastPositionSec: 0,
          playbackSpeed: 1,
        },
      })),
    })),
  };
}

export async function createSection(
  organizationId: string,
  courseId: string,
  userId: string,
  role: Role,
  input: z.infer<typeof createSectionSchema>,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  const existingCount = await prisma.courseSection.count({ where: { organizationId, courseId } });
  return prisma.courseSection.create({
    data: {
      organizationId,
      courseId,
      title: input.title,
      description: input.description ?? null,
      sortOrder: input.sortOrder ?? existingCount,
    },
  });
}

export async function updateSection(
  organizationId: string,
  courseId: string,
  sectionId: string,
  input: z.infer<typeof updateSectionSchema>,
) {
  const existing = await prisma.courseSection.findFirst({ where: { id: sectionId, courseId, organizationId } });
  if (!existing) throw new HttpError(404, 'Section not found');
  return prisma.courseSection.update({
    where: { id: existing.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
  });
}

export async function deleteSection(organizationId: string, courseId: string, sectionId: string) {
  const existing = await prisma.courseSection.findFirst({ where: { id: sectionId, courseId, organizationId } });
  if (!existing) throw new HttpError(404, 'Section not found');
  await prisma.courseSection.delete({ where: { id: existing.id } });
}

export async function createLesson(
  organizationId: string,
  courseId: string,
  userId: string,
  role: Role,
  input: z.infer<typeof createLessonSchema>,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  const section = await prisma.courseSection.findFirst({
    where: { id: input.sectionId, courseId, organizationId },
    select: { id: true },
  });
  if (!section) throw new HttpError(404, 'Section not found');
  const existingCount = await prisma.courseLesson.count({ where: { sectionId: section.id } });
  return prisma.courseLesson.create({
    data: {
      organizationId,
      courseId,
      sectionId: section.id,
      title: input.title,
      description: input.description ?? null,
      lessonType: input.lessonType,
      sortOrder: input.sortOrder ?? existingCount,
      durationSeconds: input.durationSeconds ?? 0,
      isFreePreview: input.isFreePreview,
      published: input.published,
      mediaItemId: input.mediaItemId ?? null,
      noteId: input.noteId ?? null,
      assessmentId: input.assessmentId ?? null,
      textContent: input.textContent ?? null,
    },
  });
}

export async function updateLesson(
  organizationId: string,
  courseId: string,
  lessonId: string,
  input: z.infer<typeof updateLessonSchema>,
) {
  const existing = await assertLessonInCourse(organizationId, courseId, lessonId);
  return prisma.courseLesson.update({
    where: { id: existing.id },
    data: {
      ...(input.sectionId !== undefined ? { sectionId: input.sectionId } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.lessonType !== undefined ? { lessonType: input.lessonType } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
      ...(input.isFreePreview !== undefined ? { isFreePreview: input.isFreePreview } : {}),
      ...(input.published !== undefined ? { published: input.published } : {}),
      ...(input.mediaItemId !== undefined ? { mediaItemId: input.mediaItemId } : {}),
      ...(input.noteId !== undefined ? { noteId: input.noteId } : {}),
      ...(input.assessmentId !== undefined ? { assessmentId: input.assessmentId } : {}),
      ...(input.textContent !== undefined ? { textContent: input.textContent } : {}),
    },
  });
}

export async function deleteLesson(organizationId: string, courseId: string, lessonId: string) {
  const existing = await assertLessonInCourse(organizationId, courseId, lessonId);
  await prisma.courseLesson.delete({ where: { id: existing.id } });
}

export async function upsertLessonProgress(
  organizationId: string,
  courseId: string,
  lessonId: string,
  userId: string,
  role: Role,
  input: z.infer<typeof updateLessonProgressSchema>,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  await assertLessonInCourse(organizationId, courseId, lessonId);
  const existing = await prisma.lessonProgress.findUnique({
    where: { lessonId_studentUserId: { lessonId, studentUserId: userId } },
  });
  const completed = input.completed ?? existing?.completed ?? false;
  const saved = await prisma.lessonProgress.upsert({
    where: { lessonId_studentUserId: { lessonId, studentUserId: userId } },
    create: {
      organizationId,
      courseId,
      lessonId,
      studentUserId: userId,
      completed,
      completedAt: completed ? new Date() : null,
      lastPositionSec: input.lastPositionSec ?? 0,
      playbackSpeed: input.playbackSpeed ?? 1,
    },
    update: {
      ...(input.completed !== undefined ? { completed: input.completed, completedAt: input.completed ? new Date() : null } : {}),
      ...(input.lastPositionSec !== undefined ? { lastPositionSec: input.lastPositionSec } : {}),
      ...(input.playbackSpeed !== undefined ? { playbackSpeed: input.playbackSpeed } : {}),
    },
  });
  if (role === Role.STUDENT && completed) {
    await tryIssueStudentCertificate(organizationId, userId, courseId).catch(() => null);
  }
  return saved;
}

export async function listLessonQuestions(organizationId: string, courseId: string, lessonId: string, userId: string, role: Role) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  await assertLessonInCourse(organizationId, courseId, lessonId);
  return prisma.lessonQuestion.findMany({
    where: { organizationId, courseId, lessonId },
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
    include: {
      authorUser: { select: { id: true, name: true, role: true } },
      replies: {
        orderBy: [{ isTopAnswer: 'desc' }, { createdAt: 'asc' }],
        include: { authorUser: { select: { id: true, name: true, role: true } } },
      },
    },
  });
}

export async function createLessonQuestion(
  organizationId: string,
  courseId: string,
  lessonId: string,
  userId: string,
  role: Role,
  input: z.infer<typeof createQuestionSchema>,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  await assertLessonInCourse(organizationId, courseId, lessonId);
  return prisma.lessonQuestion.create({
    data: {
      organizationId,
      courseId,
      lessonId,
      authorUserId: userId,
      title: input.title,
      body: input.body,
      timestampSec: input.timestampSec ?? null,
    },
    include: {
      authorUser: { select: { id: true, name: true, role: true } },
      replies: true,
    },
  });
}

export async function replyToQuestion(
  organizationId: string,
  courseId: string,
  questionId: string,
  userId: string,
  role: Role,
  body: string,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  const question = await prisma.lessonQuestion.findFirst({
    where: { id: questionId, courseId, organizationId },
    select: { id: true },
  });
  if (!question) throw new HttpError(404, 'Question not found');
  return prisma.lessonQuestionReply.create({
    data: {
      organizationId,
      questionId: question.id,
      authorUserId: userId,
      body,
    },
    include: { authorUser: { select: { id: true, name: true, role: true } } },
  });
}

export async function togglePinQuestion(organizationId: string, courseId: string, questionId: string) {
  const question = await prisma.lessonQuestion.findFirst({
    where: { id: questionId, courseId, organizationId },
    select: { id: true, pinned: true },
  });
  if (!question) throw new HttpError(404, 'Question not found');
  return prisma.lessonQuestion.update({
    where: { id: question.id },
    data: { pinned: !question.pinned },
    select: { id: true, pinned: true },
  });
}

export async function toggleTopAnswer(organizationId: string, courseId: string, replyId: string) {
  const reply = await prisma.lessonQuestionReply.findFirst({
    where: { id: replyId, organizationId, question: { courseId } },
    select: { id: true, isTopAnswer: true },
  });
  if (!reply) throw new HttpError(404, 'Reply not found');
  return prisma.lessonQuestionReply.update({
    where: { id: reply.id },
    data: { isTopAnswer: !reply.isTopAnswer },
    select: { id: true, isTopAnswer: true },
  });
}

export async function listStudentLessonNotes(
  organizationId: string,
  courseId: string,
  lessonId: string,
  userId: string,
  role: Role,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  await assertLessonInCourse(organizationId, courseId, lessonId);
  return prisma.studentLessonNote.findMany({
    where: { organizationId, courseId, lessonId, studentUserId: userId },
    orderBy: [{ timestampSec: 'asc' }, { createdAt: 'desc' }],
  });
}

export async function createStudentLessonNote(
  organizationId: string,
  courseId: string,
  lessonId: string,
  userId: string,
  role: Role,
  input: z.infer<typeof createStudentNoteSchema>,
) {
  await assertCourseAccess(organizationId, courseId, userId, role);
  await assertLessonInCourse(organizationId, courseId, lessonId);
  return prisma.studentLessonNote.create({
    data: {
      organizationId,
      courseId,
      lessonId,
      studentUserId: userId,
      timestampSec: input.timestampSec,
      isBookmark: input.isBookmark,
      content: input.content,
    },
  });
}

export async function deleteStudentLessonNote(
  organizationId: string,
  courseId: string,
  noteId: string,
  userId: string,
) {
  const note = await prisma.studentLessonNote.findFirst({
    where: { id: noteId, courseId, organizationId, studentUserId: userId },
  });
  if (!note) throw new HttpError(404, 'Note not found');
  await prisma.studentLessonNote.delete({ where: { id: note.id } });
}
