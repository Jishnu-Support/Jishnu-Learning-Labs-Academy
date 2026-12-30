import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/http-error.js';
import { mapStudentRegistrationUploadError, studentRegistrationUpload } from '../students/registration-documents.upload.js';
import * as controller from './auth.controller.js';
import {
  adminStudentRegistrationSchema,
  changePasswordSchema,
  createInviteSchema,
  individualTutorRegistrationSchema,
  portalLoginSchema,
  tutorLoginSchema,
  tutorOrganizationLinkSchema,
  tutorRegistrationSchema,
  studentLoginSchema,
  studentRegistrationSchema,
  superAdminLoginSchema,
  registrationStatusSchema,
} from './auth.schemas.js';

export const authRouter = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});
const registrationOptionsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const registrationStatusLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
}).fields([{ name: 'receipt', maxCount: 1 }, { name: 'resume', maxCount: 1 }]);

const registrationReceiptUpload: RequestHandler = (req, res, next) => {
  receiptUpload(req, res, (error?: unknown) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, 'Registration receipts must be 5 MB or smaller'));
      return;
    }
    next(error);
  });
};

authRouter.post(
  '/students/register',
  authLimiter,
  studentRegistrationUpload,
  mapStudentRegistrationUploadError,
  validateBody(studentRegistrationSchema),
  controller.registerStudent,
);
authRouter.get('/registration-courses', registrationOptionsLimiter, controller.registrationCourses);
authRouter.get('/registration-options', registrationOptionsLimiter, controller.registrationOptions);
authRouter.post('/students/registration-status', registrationStatusLimiter, validateBody(registrationStatusSchema), controller.studentRegistrationStatus);
authRouter.post('/instructors/register', authLimiter, controller.deprecatedInstructorRegistration);
authRouter.post('/tutors/register', authLimiter, registrationReceiptUpload, validateBody(tutorRegistrationSchema), controller.registerTutor);
authRouter.post('/tutors/individual', authLimiter, validateBody(individualTutorRegistrationSchema), controller.registerIndividualTutor);
authRouter.get('/tutors/organization-links', authenticate, requireRoles(Role.TUTOR), controller.listTutorOrgLinks);
authRouter.post('/tutors/organization-links', authenticate, requireRoles(Role.TUTOR), validateBody(tutorOrganizationLinkSchema), controller.requestTutorOrgLink);
authRouter.post('/tutors/organization-links/:linkId/activate', authenticate, requireRoles(Role.TUTOR), controller.activateTutorOrgLink);
authRouter.post(
  '/tutors/students/register',
  authenticate,
  requireOrganization,
  requireRoles(Role.TUTOR),
  studentRegistrationUpload,
  mapStudentRegistrationUploadError,
  validateBody(adminStudentRegistrationSchema),
  controller.registerStudentByTutor,
);
authRouter.get('/invites/:token', registrationStatusLimiter, controller.resolveInvite);
authRouter.get('/invites', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), controller.listInvites);
authRouter.post('/invites', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), validateBody(createInviteSchema), controller.createInvite);
authRouter.delete('/invites/:inviteId', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), controller.revokeInvite);
authRouter.get('/org-admin/tutor-links', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN), controller.listOrgTutorLinks);
authRouter.post('/org-admin/tutor-links/:linkId/approve', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN), controller.approveOrgTutorLink);
authRouter.post('/org-admin/tutor-links/:linkId/reject', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN), controller.rejectOrgTutorLink);
authRouter.post('/students/login', loginLimiter, validateBody(studentLoginSchema), controller.studentLogin);
authRouter.post('/instructors/login', authLimiter, controller.deprecatedInstructorLogin);
authRouter.post('/tutors/login', loginLimiter, validateBody(tutorLoginSchema), controller.tutorLogin);
authRouter.post('/org-admin/login', loginLimiter, validateBody(portalLoginSchema), controller.orgAdminLogin);
authRouter.post('/company/login', loginLimiter, validateBody(portalLoginSchema), controller.companyPartnerLogin);
authRouter.post('/super-admin/login', loginLimiter, validateBody(superAdminLoginSchema), controller.superAdminLogin);
authRouter.post('/refresh', authLimiter, controller.refresh);
authRouter.post('/logout', authenticate, controller.logout);
authRouter.get('/me', authenticate, controller.me);
authRouter.post('/change-password', authenticate, validateBody(changePasswordSchema), controller.changePassword);
