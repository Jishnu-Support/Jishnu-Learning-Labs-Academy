import { CodingLanguage, CourseDifficulty } from '@prisma/client';
import { z } from 'zod';

export const problemParamSchema = z.object({
  problemId: z.string().trim().min(1).max(64),
});

export const lessonParamSchema = z.object({
  lessonId: z.string().trim().min(1).max(64),
});

export const checkpointParamSchema = z.object({
  checkpointId: z.string().trim().min(1).max(64),
});

export const ticketParamSchema = z.object({
  ticketId: z.string().trim().min(1).max(64),
});

export const createCodingProblemSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(160),
  prompt: z.string().trim().min(5).max(10000),
  language: z.nativeEnum(CodingLanguage).default(CodingLanguage.JAVASCRIPT),
  starterCode: z.string().min(1).max(20000),
  testCases: z.array(z.object({
    input: z.string().max(2000),
    expectedOutput: z.string().max(2000),
  })).min(1).max(20),
  difficulty: z.nativeEnum(CourseDifficulty).default(CourseDifficulty.BEGINNER),
});

export const submitCodeSchema = z.object({
  language: z.nativeEnum(CodingLanguage).default(CodingLanguage.JAVASCRIPT),
  code: z.string().min(1).max(50000),
});

export const createVideoCheckpointSchema = z.object({
  triggerSec: z.coerce.number().int().min(1).max(86400),
  question: z.string().trim().min(3).max(500),
  options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
  correctIndex: z.coerce.number().int().min(0).max(5),
  hint: z.string().trim().max(500).optional(),
}).refine((val) => val.correctIndex < val.options.length, 'Correct option index is out of range');

export const verifyVideoCheckpointSchema = z.object({
  selectedIndex: z.coerce.number().int().min(0).max(5),
});

export const createDoubtTicketSchema = z.object({
  courseId: z.string().trim().min(1).max(64).optional(),
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(5000),
});

export const doubtReplySchema = z.object({
  body: z.string().trim().min(1).max(5000),
});
