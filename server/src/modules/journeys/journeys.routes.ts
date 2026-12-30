import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './journeys.controller.js';
import {
  assignmentParamSchema,
  awardBadgeSchema,
  createAssignmentSchema,
  createJourneySchema,
  gradeSubmissionSchema,
  interviewParamSchema,
  requestInterviewSchema,
  submissionParamSchema,
  submitAssignmentSchema,
  updateInterviewSchema,
} from './journeys.schemas.js';

const managers = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const allMembers = [...managers, Role.STUDENT] as const;

export const publicCredentialRouter = Router();
publicCredentialRouter.get('/verify/:code', controller.verifyCredential);

export const journeysRouter = Router();
journeysRouter.use(authenticate, requireOrganization);

journeysRouter.get('/tracks', requireRoles(...allMembers), controller.listJourneys);
journeysRouter.post('/tracks', requireRoles(...managers), validateBody(createJourneySchema), controller.createJourney);

journeysRouter.get('/assignments', requireRoles(...allMembers), controller.listAssignments);
journeysRouter.post('/assignments', requireRoles(...managers), validateBody(createAssignmentSchema), controller.createAssignment);
journeysRouter.post('/assignments/:assignmentId/submit', requireRoles(Role.STUDENT), validateParams(assignmentParamSchema), validateBody(submitAssignmentSchema), controller.submitAssignment);
journeysRouter.post('/submissions/:submissionId/grade', requireRoles(...managers), validateParams(submissionParamSchema), validateBody(gradeSubmissionSchema), controller.gradeSubmission);

journeysRouter.get('/badges', requireRoles(...allMembers), controller.listBadges);
journeysRouter.post('/badges', requireRoles(...managers), validateBody(awardBadgeSchema), controller.awardBadge);

journeysRouter.get('/mock-interviews', requireRoles(...allMembers), controller.listMockInterviews);
journeysRouter.post('/mock-interviews', requireRoles(Role.STUDENT), validateBody(requestInterviewSchema), controller.requestMockInterview);
journeysRouter.patch('/mock-interviews/:interviewId', requireRoles(...managers), validateParams(interviewParamSchema), validateBody(updateInterviewSchema), controller.updateMockInterview);

journeysRouter.get('/placement-shortlist', requireRoles(...managers), controller.placementShortlist);
