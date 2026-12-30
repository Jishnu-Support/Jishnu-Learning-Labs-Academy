import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './approvals.controller.js';
import { decisionSchema, studentParamSchema, userParamSchema } from './approvals.schemas.js';

export const approvalsRouter = Router();
approvalsRouter.use(authenticate, requireRoles(Role.TUTOR), requireOrganization);
approvalsRouter.get('/', (_req, res) => res.status(403).json({ error: { message: 'Tutors cannot review Student registrations' } }));
approvalsRouter.get('/pending', (_req, res) => res.status(403).json({ error: { message: 'Tutors cannot review Student registrations' } }));

export const orgAdminApprovalsRouter = Router();
orgAdminApprovalsRouter.use(authenticate, requireRoles(Role.ORG_ADMIN), requireOrganization);
orgAdminApprovalsRouter.get('/students/registrations', controller.listStudentRegistrations);
orgAdminApprovalsRouter.get('/students/registrations/pending', controller.listPendingStudents);
orgAdminApprovalsRouter.post('/students/registrations/:studentId/approve', validateParams(studentParamSchema), controller.approveStudent);
orgAdminApprovalsRouter.post('/students/registrations/:studentId/reject', validateParams(studentParamSchema), validateBody(decisionSchema), controller.rejectStudent);
orgAdminApprovalsRouter.get('/tutors/registrations', controller.listTutorRegistrations);
orgAdminApprovalsRouter.get('/tutors/pending', controller.listPendingTutor);
orgAdminApprovalsRouter.post('/tutors/:userId/approve', validateParams(userParamSchema), controller.approveTutor);
orgAdminApprovalsRouter.post(
  '/tutors/:userId/reject',
  validateParams(userParamSchema),
  validateBody(decisionSchema),
  controller.rejectTutor,
);

export const superAdminApprovalsRouter = Router();
superAdminApprovalsRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
superAdminApprovalsRouter.get('/students', controller.listStudentRegistrations);
superAdminApprovalsRouter.get('/tutors', controller.listTutorRegistrations);
superAdminApprovalsRouter.post('/students/:studentId/approve', validateParams(studentParamSchema), controller.approveStudent);
superAdminApprovalsRouter.post('/students/:studentId/reject', validateParams(studentParamSchema), validateBody(decisionSchema), controller.rejectStudent);
superAdminApprovalsRouter.post('/tutors/:userId/approve', validateParams(userParamSchema), controller.approveTutor);
superAdminApprovalsRouter.post('/tutors/:userId/reject', validateParams(userParamSchema), validateBody(decisionSchema), controller.rejectTutor);
