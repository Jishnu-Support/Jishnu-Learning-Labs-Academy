import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './curriculum.controller.js';
import {
  courseParamSchema,
  createLessonSchema,
  createQuestionSchema,
  createReplySchema,
  createSectionSchema,
  createStudentNoteSchema,
  lessonParamSchema,
  questionParamSchema,
  replyParamSchema,
  sectionParamSchema,
  studentNoteParamSchema,
  updateLessonProgressSchema,
  updateLessonSchema,
  updateSectionSchema,
} from './curriculum.schemas.js';

const editors = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const viewers = [...editors, Role.STUDENT] as const;

export const curriculumRouter = Router();
curriculumRouter.use(authenticate, requireOrganization);

curriculumRouter.get('/courses/:courseId', requireRoles(...viewers), validateParams(courseParamSchema), controller.getCurriculum);

curriculumRouter.post('/courses/:courseId/sections', requireRoles(...editors), validateParams(courseParamSchema), validateBody(createSectionSchema), controller.createSection);
curriculumRouter.patch('/courses/:courseId/sections/:sectionId', requireRoles(...editors), validateParams(sectionParamSchema), validateBody(updateSectionSchema), controller.updateSection);
curriculumRouter.delete('/courses/:courseId/sections/:sectionId', requireRoles(...editors), validateParams(sectionParamSchema), controller.deleteSection);

curriculumRouter.post('/courses/:courseId/lessons', requireRoles(...editors), validateParams(courseParamSchema), validateBody(createLessonSchema), controller.createLesson);
curriculumRouter.patch('/courses/:courseId/lessons/:lessonId', requireRoles(...editors), validateParams(lessonParamSchema), validateBody(updateLessonSchema), controller.updateLesson);
curriculumRouter.delete('/courses/:courseId/lessons/:lessonId', requireRoles(...editors), validateParams(lessonParamSchema), controller.deleteLesson);

curriculumRouter.put('/courses/:courseId/lessons/:lessonId/progress', requireRoles(Role.STUDENT), validateParams(lessonParamSchema), validateBody(updateLessonProgressSchema), controller.updateProgress);

curriculumRouter.get('/courses/:courseId/lessons/:lessonId/questions', requireRoles(...viewers), validateParams(lessonParamSchema), controller.listQuestions);
curriculumRouter.post('/courses/:courseId/lessons/:lessonId/questions', requireRoles(...viewers), validateParams(lessonParamSchema), validateBody(createQuestionSchema), controller.createQuestion);
curriculumRouter.post('/courses/:courseId/questions/:questionId/replies', requireRoles(...viewers), validateParams(questionParamSchema), validateBody(createReplySchema), controller.replyToQuestion);
curriculumRouter.post('/courses/:courseId/questions/:questionId/pin', requireRoles(...editors), validateParams(questionParamSchema), controller.togglePinQuestion);
curriculumRouter.post('/courses/:courseId/replies/:replyId/top-answer', requireRoles(...editors), validateParams(replyParamSchema), controller.toggleTopAnswer);

curriculumRouter.get('/courses/:courseId/lessons/:lessonId/notes', requireRoles(...viewers), validateParams(lessonParamSchema), controller.listStudentNotes);
curriculumRouter.post('/courses/:courseId/lessons/:lessonId/notes', requireRoles(...viewers), validateParams(lessonParamSchema), validateBody(createStudentNoteSchema), controller.createStudentNote);
curriculumRouter.delete('/courses/:courseId/notes/:noteId', requireRoles(...viewers), validateParams(studentNoteParamSchema), controller.deleteStudentNote);
