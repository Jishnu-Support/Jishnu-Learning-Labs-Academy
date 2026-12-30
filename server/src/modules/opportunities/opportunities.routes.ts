import { Router } from 'express';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { HttpError } from '../../utils/http-error.js';
import * as controller from './opportunities.controller.js';
import {
  applicationInputSchema, applicationParamsSchema, applicationStatusSchema, createOpportunitySchema,
  opportunityParamsSchema, updateOpportunitySchema,
} from './opportunities.schemas.js';

const resumeUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const uploadResume: RequestHandler = (req, res, next) => {
  resumeUpload.single('resume')(req, res, (error?: unknown) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, 'Resume files must be 5 MB or smaller'));
      return;
    }
    next(error);
  });
};

export const studentOpportunitiesRouter = Router();
studentOpportunitiesRouter.use(authenticate, requireOrganization, requireRoles(Role.STUDENT));
studentOpportunitiesRouter.get('/', controller.listForStudent);
studentOpportunitiesRouter.get('/applications', controller.studentApplications);
studentOpportunitiesRouter.get('/applications/:applicationId', validateParams(applicationParamsSchema), controller.studentApplicationDetail);
studentOpportunitiesRouter.get('/applications/:applicationId/resume', validateParams(applicationParamsSchema), controller.studentApplicationResume);
studentOpportunitiesRouter.post(
  '/:jobOpeningId/applications',
  validateParams(opportunityParamsSchema),
  uploadResume,
  validateBody(applicationInputSchema),
  controller.apply,
);

export const tutorOpportunitiesRouter = Router();
tutorOpportunitiesRouter.use(authenticate, requireOrganization, requireRoles(Role.TUTOR));
tutorOpportunitiesRouter.get('/', controller.listForTutor);
tutorOpportunitiesRouter.get('/applications', controller.tutorApplications);
tutorOpportunitiesRouter.get('/managed/openings', controller.listTutorManaged);
tutorOpportunitiesRouter.post('/managed/openings', validateBody(createOpportunitySchema), controller.create);
tutorOpportunitiesRouter.get('/managed/openings/:jobOpeningId', validateParams(opportunityParamsSchema), controller.detail);
tutorOpportunitiesRouter.patch('/managed/openings/:jobOpeningId', validateParams(opportunityParamsSchema), validateBody(updateOpportunitySchema), controller.update);
tutorOpportunitiesRouter.post('/managed/openings/:jobOpeningId/publish', validateParams(opportunityParamsSchema), controller.publish);
tutorOpportunitiesRouter.post('/managed/openings/:jobOpeningId/close', validateParams(opportunityParamsSchema), controller.close);
tutorOpportunitiesRouter.delete('/managed/openings/:jobOpeningId', validateParams(opportunityParamsSchema), controller.remove);
tutorOpportunitiesRouter.post(
  '/:jobOpeningId/applications',
  validateParams(opportunityParamsSchema),
  uploadResume,
  validateBody(applicationInputSchema),
  controller.applyForTutor,
);

export const orgAdminOpportunitiesRouter = Router();
orgAdminOpportunitiesRouter.use(authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN));
orgAdminOpportunitiesRouter.get('/', controller.listManaged);
orgAdminOpportunitiesRouter.post('/', validateBody(createOpportunitySchema), controller.create);
orgAdminOpportunitiesRouter.get('/export-applications.csv', controller.exportApplications);
orgAdminOpportunitiesRouter.get('/applications', controller.applications);
orgAdminOpportunitiesRouter.get('/applications/:applicationId/resume', validateParams(applicationParamsSchema), controller.applicationResume);
orgAdminOpportunitiesRouter.get('/:jobOpeningId', validateParams(opportunityParamsSchema), controller.detail);
orgAdminOpportunitiesRouter.patch('/:jobOpeningId', validateParams(opportunityParamsSchema), validateBody(updateOpportunitySchema), controller.update);
orgAdminOpportunitiesRouter.post('/:jobOpeningId/publish', validateParams(opportunityParamsSchema), controller.publish);
orgAdminOpportunitiesRouter.post('/:jobOpeningId/close', validateParams(opportunityParamsSchema), controller.close);
orgAdminOpportunitiesRouter.delete('/:jobOpeningId', validateParams(opportunityParamsSchema), controller.remove);
orgAdminOpportunitiesRouter.patch(
  '/applications/:applicationId/status',
  validateParams(applicationParamsSchema),
  validateBody(applicationStatusSchema),
  controller.updateApplicationStatus,
);

export const superAdminOpportunitiesRouter = Router();
superAdminOpportunitiesRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
superAdminOpportunitiesRouter.get('/', controller.listManaged);
superAdminOpportunitiesRouter.post('/', validateBody(createOpportunitySchema), controller.create);
superAdminOpportunitiesRouter.get('/export-applications.csv', controller.exportApplications);
superAdminOpportunitiesRouter.get('/applications', controller.applications);
superAdminOpportunitiesRouter.get('/applications/:applicationId/resume', validateParams(applicationParamsSchema), controller.applicationResume);
superAdminOpportunitiesRouter.patch(
  '/applications/:applicationId/status',
  validateParams(applicationParamsSchema),
  validateBody(applicationStatusSchema),
  controller.updateApplicationStatus,
);
superAdminOpportunitiesRouter.get('/:jobOpeningId', validateParams(opportunityParamsSchema), controller.detail);
superAdminOpportunitiesRouter.patch('/:jobOpeningId', validateParams(opportunityParamsSchema), validateBody(updateOpportunitySchema), controller.update);
superAdminOpportunitiesRouter.post('/:jobOpeningId/publish', validateParams(opportunityParamsSchema), controller.publish);
superAdminOpportunitiesRouter.post('/:jobOpeningId/close', validateParams(opportunityParamsSchema), controller.close);
superAdminOpportunitiesRouter.delete('/:jobOpeningId', validateParams(opportunityParamsSchema), controller.remove);
