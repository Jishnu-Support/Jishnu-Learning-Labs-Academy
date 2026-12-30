import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './interactive.controller.js';
import {
  checkpointParamSchema,
  createCodingProblemSchema,
  createDoubtTicketSchema,
  createVideoCheckpointSchema,
  doubtReplySchema,
  lessonParamSchema,
  problemParamSchema,
  submitCodeSchema,
  ticketParamSchema,
  verifyVideoCheckpointSchema,
} from './interactive.schemas.js';

const mentors = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const allMembers = [...mentors, Role.STUDENT] as const;

export const interactiveRouter = Router();
interactiveRouter.use(authenticate, requireOrganization);

interactiveRouter.get('/coding-problems', requireRoles(...allMembers), controller.listProblems);
interactiveRouter.post('/coding-problems', requireRoles(...mentors), validateBody(createCodingProblemSchema), controller.createProblem);
interactiveRouter.post('/coding-problems/:problemId/submit', requireRoles(...allMembers), validateParams(problemParamSchema), validateBody(submitCodeSchema), controller.submitSolution);

interactiveRouter.get('/lessons/:lessonId/checkpoints', requireRoles(...allMembers), validateParams(lessonParamSchema), controller.listCheckpoints);
interactiveRouter.post('/lessons/:lessonId/checkpoints', requireRoles(...mentors), validateParams(lessonParamSchema), validateBody(createVideoCheckpointSchema), controller.createCheckpoint);
interactiveRouter.delete('/checkpoints/:checkpointId', requireRoles(...mentors), validateParams(checkpointParamSchema), controller.deleteCheckpoint);
interactiveRouter.post('/checkpoints/:checkpointId/verify', requireRoles(...allMembers), validateParams(checkpointParamSchema), validateBody(verifyVideoCheckpointSchema), controller.verifyCheckpoint);

interactiveRouter.get('/adaptive-recommendations', requireRoles(Role.STUDENT), controller.adaptiveRecommendations);

interactiveRouter.get('/doubts', requireRoles(...allMembers), controller.listDoubts);
interactiveRouter.post('/doubts', requireRoles(Role.STUDENT), validateBody(createDoubtTicketSchema), controller.createDoubt);
interactiveRouter.post('/doubts/:ticketId/assign', requireRoles(...mentors), validateParams(ticketParamSchema), controller.assignDoubt);
interactiveRouter.post('/doubts/:ticketId/reply', requireRoles(...allMembers), validateParams(ticketParamSchema), validateBody(doubtReplySchema), controller.replyDoubt);
interactiveRouter.post('/doubts/:ticketId/resolve', requireRoles(...allMembers), validateParams(ticketParamSchema), controller.resolveDoubt);
