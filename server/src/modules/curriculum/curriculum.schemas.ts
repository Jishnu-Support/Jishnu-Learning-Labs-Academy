import { CourseLessonType } from '@prisma/client';
import { z } from 'zod';

export const courseParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
});

export const sectionParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  sectionId: z.string().trim().min(1).max(64),
});

export const lessonParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  lessonId: z.string().trim().min(1).max(64),
});

export const questionParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  questionId: z.string().trim().min(1).max(64),
});

export const replyParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  replyId: z.string().trim().min(1).max(64),
});

export const studentNoteParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  noteId: z.string().trim().min(1).max(64),
});

export const createSectionSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
});

export const updateSectionSchema = createSectionSchema.partial();

export const createLessonSchema = z.object({
  sectionId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional(),
  lessonType: z.nativeEnum(CourseLessonType),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
  isFreePreview: z.boolean().optional().default(false),
  published: z.boolean().optional().default(true),
  mediaItemId: z.string().trim().min(1).max(64).optional().nullable(),
  noteId: z.string().trim().min(1).max(64).optional().nullable(),
  assessmentId: z.string().trim().min(1).max(64).optional().nullable(),
  textContent: z.string().trim().max(50000).optional().nullable(),
});

export const updateLessonSchema = createLessonSchema.partial();

export const updateLessonProgressSchema = z.object({
  completed: z.boolean().optional(),
  lastPositionSec: z.coerce.number().int().min(0).max(86400).optional(),
  playbackSpeed: z.coerce.number().min(0.5).max(3).optional(),
});

export const createQuestionSchema = z.object({
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(2).max(5000),
  timestampSec: z.coerce.number().int().min(0).max(86400).optional().nullable(),
});

export const createReplySchema = z.object({
  body: z.string().trim().min(1).max(5000),
});

export const createStudentNoteSchema = z.object({
  timestampSec: z.coerce.number().int().min(0).max(86400).optional().default(0),
  isBookmark: z.boolean().optional().default(false),
  content: z.string().trim().min(1).max(5000),
});
