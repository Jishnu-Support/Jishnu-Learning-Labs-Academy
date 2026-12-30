import { z } from 'zod';

const questionTypes = ['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE', 'MATCH', 'FILL_BLANK', 'FILL_IN_BLANK', 'SHORT_ANSWER', 'ONE_WORD', 'TWO_WORD', 'DESCRIPTIVE', 'SCENARIO', 'PRACTICAL_APPLICATION'] as const;
const difficulties = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;

const questionObject = z.object({
  courseId: z.string().cuid(),
  topicId: z.string().cuid().nullable().optional(),
  type: z.enum(questionTypes),
  prompt: z.string().trim().min(2).max(4000),
  options: z.unknown().nullable().optional(),
  correctAnswer: z.unknown(),
  topic: z.string().trim().min(1).max(120),
  difficulty: z.enum(difficulties),
  marks: z.number().int().min(1).max(100),
  explanation: z.string().trim().max(4000).nullable().optional(),
  rubric: z.string().trim().max(4000).nullable().optional(),
  maxWords: z.number().int().min(1).max(5000).nullable().optional(),
  published: z.boolean().default(true),
});

function validateQuestion(
  value: { type: typeof questionTypes[number]; options?: unknown; correctAnswer: unknown },
  context: z.RefinementCtx,
) {
  const stringOptions = Array.isArray(value.options) && value.options.length >= 2 &&
    value.options.every((option) => typeof option === 'string');
  if (['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE'].includes(value.type) && !stringOptions) {
    context.addIssue({ code: 'custom', message: 'Select at least two options', path: ['options'] });
  }
  if (value.type === 'MCQ_SINGLE' && stringOptions && (
    typeof value.correctAnswer !== 'string' || !(value.options as string[]).includes(value.correctAnswer)
  )) context.addIssue({ code: 'custom', message: 'Choose one of the listed options', path: ['correctAnswer'] });
  if (value.type === 'MCQ_MULTIPLE' && stringOptions && (
    !Array.isArray(value.correctAnswer) || !value.correctAnswer.length ||
    !value.correctAnswer.every((answer) => typeof answer === 'string' && (value.options as string[]).includes(answer))
  )) context.addIssue({ code: 'custom', message: 'Choose one or more listed options', path: ['correctAnswer'] });
  if (value.type === 'TRUE_FALSE' && !['True', 'False', 'true', 'false', true, false].includes(value.correctAnswer as string | boolean)) {
    context.addIssue({ code: 'custom', message: 'True/False answer must be true or false', path: ['correctAnswer'] });
  }
  if (value.type === 'MATCH') {
    const validPairs = Array.isArray(value.options) && value.options.length > 0 &&
      value.options.every((pair) => Boolean(pair) && typeof pair === 'object' &&
        'left' in pair && typeof pair.left === 'string' && 'right' in pair && typeof pair.right === 'string');
    if (!validPairs || !value.correctAnswer || typeof value.correctAnswer !== 'object' || Array.isArray(value.correctAnswer)) {
      context.addIssue({ code: 'custom', message: 'Match questions need left/right pairs and a correct-pair object', path: ['options'] });
    } else {
      const pairs = value.options as Array<{ left: string; right: string }>;
      const expected = value.correctAnswer as Record<string, unknown>;
      const left = new Set(pairs.map((pair) => pair.left));
      const right = new Set(pairs.map((pair) => pair.right));
      if (Object.keys(expected).length !== left.size || Object.keys(expected).some((key) => !left.has(key) || typeof expected[key] !== 'string' || !right.has(expected[key] as string))) {
        context.addIssue({ code: 'custom', message: 'Correct pairs must map each left item to a listed right item', path: ['correctAnswer'] });
      }
    }
  }
  if ((value.type === 'FILL_BLANK' || value.type === 'FILL_IN_BLANK' || value.type === 'SHORT_ANSWER' ||
      value.type === 'ONE_WORD' || value.type === 'TWO_WORD' || value.type === 'DESCRIPTIVE' ||
      value.type === 'SCENARIO' || value.type === 'PRACTICAL_APPLICATION') &&
      !(typeof value.correctAnswer === 'string' || (Array.isArray(value.correctAnswer) && value.correctAnswer.length > 0))) {
    context.addIssue({ code: 'custom', message: 'Provide accepted answer text', path: ['correctAnswer'] });
  }
}

export const questionSchema = questionObject.superRefine(validateQuestion);
export const generateAssessmentQuestionsSchema = z.object({
  courseId: z.string().cuid(),
  topic: z.string().trim().min(1).max(120),
  count: z.number().int().min(1).max(25),
  difficulty: z.enum(difficulties),
  marksPerQuestion: z.number().int().min(1).max(100),
});
export const generatedAssessmentQuestionSchema = z.object({
  prompt: z.string().trim().min(2).max(4000),
  options: z.array(z.string().trim().min(1).max(500)).length(4),
  correctAnswer: z.string().trim().min(1).max(500),
  explanation: z.string().trim().max(4000),
  topic: z.string().trim().min(1).max(120),
  difficulty: z.enum(difficulties),
  marks: z.number().int().min(1).max(100),
}).superRefine((question, context) => {
  if (new Set(question.options).size !== question.options.length) {
    context.addIssue({ code: 'custom', message: 'Each question must have four distinct options', path: ['options'] });
  }
  if (!question.options.includes(question.correctAnswer)) {
    context.addIssue({ code: 'custom', message: 'The correct answer must match one of the options', path: ['correctAnswer'] });
  }
});

export const questionIdSchema = z.object({ questionId: z.string().trim().min(1).max(120) });
export const questionImportIdSchema = z.object({ importId: z.string().min(1).max(64) });
export const createQuestionImportSchema = z.object({
  courseId: z.string().cuid(),
  questionOnlyConfirmed: z.preprocess(
    (value) => value === 'true' ? true : value === 'false' ? false : value,
    z.boolean().default(false),
  ),
});
export const questionImportListQuerySchema = z.object({ courseId: z.string().cuid().optional() });
export const assessmentIdSchema = z.object({ assessmentId: z.string().trim().min(1).max(120) });
export const teacherAssessmentListSchema = z.object({
  courseId: z.string().cuid().optional(),
  kind: z.enum(['MOCK_TEST', 'FINAL_REVIEW']).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'CLOSED']).optional(),
});
export const createAssessmentFromImportSchema = z.object({
  courseId: z.string().cuid(),
  title: z.string().trim().min(2).max(200),
  kind: z.enum(['MOCK_TEST', 'FINAL_REVIEW']),
  questionImportId: z.string().min(1).max(64),
});
export const addQuestionImportToAssessmentSchema = z.object({
  questionImportId: z.string().min(1).max(64),
});
export const studentAssessmentListSchema = z.object({
  type: z.enum(['mock', 'final']).optional(),
  state: z.enum(['upcoming', 'open', 'completed']).optional(),
});
export const studentAssessmentCourseParamsSchema = z.object({ courseId: z.string().cuid() });
export const publishAssessmentSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  opensAt: z.iso.datetime().optional(),
  closesAt: z.iso.datetime().optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
}).superRefine((value, context) => {
  const hasSchedule = value.opensAt !== undefined || value.closesAt !== undefined || value.durationMinutes !== undefined;
  if (hasSchedule && (!value.opensAt || !value.closesAt || value.durationMinutes === undefined)) {
    context.addIssue({ code: 'custom', message: 'Opening time, closing time, and duration are required to publish a scheduled test' });
  }
  if (value.opensAt && value.closesAt && value.closesAt <= value.opensAt) {
    context.addIssue({ code: 'custom', message: 'Closing time must be after opening time', path: ['closesAt'] });
  }
  if (value.opensAt && value.closesAt && value.durationMinutes !== undefined &&
      value.durationMinutes * 60_000 > new Date(value.closesAt).getTime() - new Date(value.opensAt).getTime()) {
    context.addIssue({ code: 'custom', message: 'Duration cannot exceed the opening window', path: ['durationMinutes'] });
  }
});
export const assessmentScheduleSchema = z.object({
  opensAt: z.iso.datetime().optional(),
  closesAt: z.iso.datetime(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
}).superRefine((value, context) => {
  if (value.opensAt && value.closesAt <= value.opensAt) {
    context.addIssue({ code: 'custom', message: 'Closing time must be after opening time', path: ['closesAt'] });
  }
  if (value.opensAt && value.durationMinutes !== undefined &&
      value.durationMinutes * 60_000 > new Date(value.closesAt).getTime() - new Date(value.opensAt).getTime()) {
    context.addIssue({ code: 'custom', message: 'Duration cannot exceed the opening window', path: ['durationMinutes'] });
  }
});
export const assessmentQuestionIdSchema = z.object({ assessmentId: z.string().trim().min(1).max(120), questionId: z.string().trim().min(1).max(120) });
export const attemptIdSchema = z.object({ attemptId: z.string().cuid() });
export const questionImportPageParamsSchema = z.object({
  importId: z.string().min(1).max(64),
  pageNumber: z.coerce.number().int().min(1).max(2000),
});
export const attemptQuestionDocumentPageParamsSchema = z.object({
  attemptId: z.string().cuid(),
  pageNumber: z.coerce.number().int().min(1).max(2000),
});
export const practiceSessionIdSchema = z.object({ sessionId: z.string().cuid() });
export const practiceSetIdSchema = z.object({ setId: z.string().cuid() });

export const questionListQuerySchema = z.object({
  courseId: z.string().cuid().optional(),
  topicId: z.string().cuid().optional(),
  difficulty: z.enum(difficulties).optional(),
  type: z.enum(questionTypes).optional(),
  search: z.string().trim().max(120).optional(),
});
export const practiceSetListQuerySchema = z.object({ courseId: z.string().cuid().optional() });

export const createQuestionSchema = questionSchema;
export const importedQuestionDraftSchema = z.object({
  type: z.enum(questionTypes),
  prompt: z.string().trim().min(2).max(4000),
  options: z.unknown().nullable().optional(),
  correctAnswer: z.unknown().optional(),
  topic: z.string().trim().min(1).max(120),
  difficulty: z.enum(difficulties),
  marks: z.number().int().min(1).max(100),
  explanation: z.string().trim().max(4000).nullable().optional(),
});
export const updateQuestionImportSchema = z.object({
  questions: z.array(importedQuestionDraftSchema).min(1).max(100),
});
export const updateQuestionSchema = questionObject.partial().omit({ courseId: true }).refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update',
);

const assessmentQuestionObject = questionObject.omit({ courseId: true, published: true }).extend({
  sourceQuestionId: z.string().cuid().optional(),
  order: z.number().int().min(0).optional(),
});
const assessmentQuestionSchema = assessmentQuestionObject.superRefine(validateQuestion);

const assessmentFields = {
  courseId: z.string().cuid(),
  title: z.string().trim().min(2).max(200),
  instructions: z.string().trim().max(5000).default(''),
  totalMarks: z.number().int().min(1).max(10000),
  passMark: z.number().int().min(0).max(10000),
  durationMinutes: z.number().int().min(1).max(1440),
  questionImportId: z.string().min(1).max(64).nullable().optional(),
  opensAt: z.iso.datetime().nullable().optional(),
  closesAt: z.iso.datetime().nullable().optional(),
  maxAttempts: z.number().int().min(1).max(20).default(1),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  resultReleaseMode: z.enum(['IMMEDIATE', 'MANUAL']).default('IMMEDIATE'),
  answerReviewAllowed: z.boolean().default(true),
  weight: z.number().positive().nullable().optional(),
  kind: z.enum(['MOCK_TEST', 'FINAL_REVIEW']).default('MOCK_TEST'),
  sequenceOrder: z.number().int().min(0).max(1000).default(0),
  sequentialUnlock: z.boolean().default(true),
  unlockMode: z.enum(['SUBMIT', 'PASS']).default('SUBMIT'),
  passingPercentage: z.number().int().min(0).max(100).default(0),
  manuallyLocked: z.boolean().default(false),
  finalUnlockMode: z.enum(['ALL_MOCKS_COMPLETED', 'ALL_MOCKS_PASSED', 'MANUAL_APPROVAL']).default('ALL_MOCKS_COMPLETED'),
  questions: z.array(assessmentQuestionSchema).max(200).default([]),
};

export const createAssessmentSchema = z.object(assessmentFields).superRefine((value, context) => {
  if (value.passMark > value.totalMarks) context.addIssue({ code: 'custom', message: 'Pass mark cannot exceed total marks', path: ['passMark'] });
  if (value.opensAt && value.closesAt && value.closesAt <= value.opensAt) context.addIssue({ code: 'custom', message: 'Closing time must be after opening time', path: ['closesAt'] });
  if (value.closesAt && !value.opensAt) context.addIssue({ code: 'custom', message: 'An opening time is required when a closing time is set', path: ['opensAt'] });
});

export const updateAssessmentSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  instructions: z.string().trim().max(5000).optional(),
  totalMarks: z.number().int().min(1).max(10000).optional(),
  passMark: z.number().int().min(0).max(10000).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  questionImportId: z.string().min(1).max(64).nullable().optional(),
  opensAt: z.iso.datetime().nullable().optional(),
  closesAt: z.iso.datetime().nullable().optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  shuffleQuestions: z.boolean().optional(),
  shuffleOptions: z.boolean().optional(),
  resultReleaseMode: z.enum(['IMMEDIATE', 'MANUAL']).optional(),
  answerReviewAllowed: z.boolean().optional(),
  weight: z.number().positive().nullable().optional(),
  kind: z.enum(['MOCK_TEST', 'FINAL_REVIEW']).optional(),
  sequenceOrder: z.number().int().min(0).max(1000).optional(),
  sequentialUnlock: z.boolean().optional(),
  unlockMode: z.enum(['SUBMIT', 'PASS']).optional(),
  passingPercentage: z.number().int().min(0).max(100).optional(),
  manuallyLocked: z.boolean().optional(),
  finalUnlockMode: z.enum(['ALL_MOCKS_COMPLETED', 'ALL_MOCKS_PASSED', 'MANUAL_APPROVAL']).optional(),
}).refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update',
);

export const addAssessmentQuestionSchema = assessmentQuestionSchema;
export const updateAssessmentQuestionSchema = assessmentQuestionObject.partial().omit({ sourceQuestionId: true, order: true }).refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update',
);
export const reorderAssessmentQuestionsSchema = z.object({
  questionIds: z.array(z.string().cuid()).min(1).max(200),
}).refine((value) => new Set(value.questionIds).size === value.questionIds.length, 'Question IDs must be unique');
export const regradeSchema = z.object({ questionId: z.string().cuid(), correctAnswer: z.unknown() });
export const assessmentProgressOverrideSchema = z.object({
  studentId: z.string().cuid(),
  unlocked: z.boolean(),
  reason: z.string().trim().min(3).max(500),
  restoreSequence: z.boolean().default(false),
});
export const assessmentProgressListSchema = z.object({
  courseId: z.string().cuid().optional(),
  studentId: z.string().cuid().optional(),
});
export const answerSchema = z.object({ questionId: z.string().cuid(), answer: z.unknown() });
export const practiceStartSchema = z.object({
  courseId: z.string().cuid(),
  topicId: z.string().cuid().optional(),
  difficulty: z.enum(difficulties).optional(),
  type: z.enum(questionTypes).optional(),
  count: z.number().int().min(1).max(50).default(10),
  timeLimitSeconds: z.number().int().min(60).max(7200).optional(),
});
const practiceSetFields = {
  courseId: z.string().cuid(),
  title: z.string().trim().min(2).max(200),
  topic: z.string().trim().min(1).max(120),
  difficulty: z.enum(difficulties),
  questionIds: z.array(z.string().cuid()).min(1).max(100),
  timeLimitMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  published: z.boolean().default(false),
};
export const createPracticeSetSchema = z.object(practiceSetFields).refine(
  (value) => new Set(value.questionIds).size === value.questionIds.length,
  'Question IDs must be unique',
);
export const updatePracticeSetSchema = z.object({
  title: practiceSetFields.title.optional(),
  topic: practiceSetFields.topic.optional(),
  difficulty: practiceSetFields.difficulty.optional(),
  questionIds: practiceSetFields.questionIds.optional(),
  timeLimitMinutes: practiceSetFields.timeLimitMinutes,
  published: practiceSetFields.published.optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update')
  .refine((value) => !value.questionIds || new Set(value.questionIds).size === value.questionIds.length, 'Question IDs must be unique');
export const eventSchema = z.object({
  eventType: z.enum(['TAB_SWITCH', 'COPY', 'PASTE', 'CONTEXT_MENU']),
  details: z.record(z.string(), z.string().max(100)).optional(),
});
