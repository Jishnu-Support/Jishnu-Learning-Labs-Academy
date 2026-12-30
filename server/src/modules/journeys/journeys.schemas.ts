import { MockInterviewStatus } from '@prisma/client';
import { z } from 'zod';

export const assignmentParamSchema = z.object({
  assignmentId: z.string().trim().min(1).max(64),
});

export const submissionParamSchema = z.object({
  submissionId: z.string().trim().min(1).max(64),
});

export const interviewParamSchema = z.object({
  interviewId: z.string().trim().min(1).max(64),
});

export const createJourneySchema = z.object({
  title: z.string().trim().min(2).max(160),
  roleTrack: z.string().trim().min(2).max(120),
  description: z.string().trim().max(3000).optional(),
  steps: z.array(z.object({
    courseId: z.string().trim().min(1).max(64),
    stageLabel: z.string().trim().min(1).max(80),
    prerequisite: z.boolean().optional().default(true),
  })).min(1).max(20),
});

export const createAssignmentSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(160),
  instructions: z.string().trim().min(5).max(5000),
  dueAt: z.string().datetime(),
  maxScore: z.coerce.number().int().min(1).max(1000).default(100),
});

export const submitAssignmentSchema = z.object({
  submissionText: z.string().trim().min(2).max(10000),
});

export const gradeSubmissionSchema = z.object({
  score: z.coerce.number().int().min(0).max(1000),
  feedback: z.string().trim().max(3000).optional(),
});

export const awardBadgeSchema = z.object({
  studentUserId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(120),
  skillTag: z.string().trim().min(1).max(60),
});

export const requestInterviewSchema = z.object({
  targetRole: z.string().trim().min(2).max(120),
  scheduledFor: z.string().datetime(),
});

export const updateInterviewSchema = z.object({
  status: z.nativeEnum(MockInterviewStatus),
  meetingUrl: z.string().trim().url().optional().or(z.literal('')).transform((v) => v || undefined),
  score: z.coerce.number().int().min(0).max(100).optional(),
  feedback: z.string().trim().max(3000).optional(),
});
