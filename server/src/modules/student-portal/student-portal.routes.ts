import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { selectActiveOrganizationForSuperAdmin } from '../../middleware/super-admin-organization.js';
import { logger } from '../../config/logger.js';
import { env } from '../../config/env.js';
import * as controller from './student-portal.controller.js';
import {
  courseIdSchema, createLibraryItemSchema, createSessionSchema, gameRatingSchema, libraryItemIdSchema,
  libraryPageParamsSchema, organizationIdSchema, sessionAttendanceParamsSchema, sessionIdSchema,
  updateLibraryItemSchema, updateSessionSchema,
  verificationCodeSchema,
} from './student-portal.schemas.js';

const managers = [Role.TUTOR, Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const libraryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 2 } }).fields([
  { name: 'file', maxCount: 1 },
  { name: 'cover', maxCount: 1 },
]);
const libraryPageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 120,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const libraryUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 10,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const student = Router();
student.use(authenticate, requireOrganization, requireRoles(Role.STUDENT));
student.get('/sessions', controller.listSessions);
student.post('/sessions/:sessionId/join', validateParams(sessionIdSchema), controller.joinSession);
student.get('/attendance', controller.studentAttendance);
student.get('/library', controller.listLibrary);
student.get('/library/:itemId', validateParams(libraryItemIdSchema), controller.getLibraryItem);
student.get('/library/:itemId/content', validateParams(libraryItemIdSchema), controller.viewLibraryContent);
student.get('/library/:itemId/viewer', validateParams(libraryItemIdSchema), controller.getLibraryViewer);
student.get('/library/:itemId/pages/:pageNumber', libraryPageLimiter, validateParams(libraryPageParamsSchema), controller.viewLibraryPage);
student.get('/library/:itemId/cover', validateParams(libraryItemIdSchema), controller.viewLibraryCover);
student.put('/library/:itemId/saved', validateParams(libraryItemIdSchema), controller.saveLibraryItem);
student.delete('/library/:itemId/saved', validateParams(libraryItemIdSchema), controller.saveLibraryItem);
student.get('/certificates', controller.studentCertificates);
student.get('/completed-courses', controller.studentCompletedCourses);
student.post('/courses/:courseId/certificate', validateParams(courseIdSchema), controller.issueStudentCertificate);
student.get('/knowledge', controller.studentKnowledge);
student.get('/reports', controller.studentReports);
student.put('/knowledge/ratings', validateBody(gameRatingSchema), controller.rateKnowledgeGame);

const managerRoutes = Router();
managerRoutes.get('/sessions', controller.listSessions);
managerRoutes.post('/sessions', validateBody(createSessionSchema), controller.createSession);
managerRoutes.patch('/sessions/:sessionId', validateParams(sessionIdSchema), validateBody(updateSessionSchema), controller.updateSession);
managerRoutes.post('/sessions/:sessionId/cancel', validateParams(sessionIdSchema), controller.cancelSession);
managerRoutes.post('/sessions/:sessionId/start', validateParams(sessionIdSchema), controller.startSession);
managerRoutes.post('/sessions/:sessionId/complete', validateParams(sessionIdSchema), controller.completeSession);
managerRoutes.post('/sessions/:sessionId/host', validateParams(sessionIdSchema), controller.hostSession);
managerRoutes.post('/sessions/:sessionId/host-joined', validateParams(sessionIdSchema), controller.markSessionHostJoined);
managerRoutes.get('/sessions/:sessionId/attendees', validateParams(sessionIdSchema), controller.attendees);
managerRoutes.put('/sessions/:sessionId/attendance/:studentId', validateParams(sessionAttendanceParamsSchema), controller.markAttendance);
managerRoutes.post('/sessions/:sessionId/attendance/bulk', validateParams(sessionIdSchema), controller.bulkMarkAttendance);
managerRoutes.get('/library', controller.listLibrary);
managerRoutes.get('/library/targets', controller.libraryAssignmentTargets);
managerRoutes.post('/library', libraryUploadLimiter, libraryUpload, validateBody(createLibraryItemSchema), controller.createLibraryItem);
managerRoutes.get('/library/:itemId', validateParams(libraryItemIdSchema), controller.getLibraryItem);
managerRoutes.get('/library/:itemId/content', validateParams(libraryItemIdSchema), controller.viewLibraryContent);
managerRoutes.get('/library/:itemId/viewer', validateParams(libraryItemIdSchema), controller.getLibraryViewer);
managerRoutes.get('/library/:itemId/pages/:pageNumber', libraryPageLimiter, validateParams(libraryPageParamsSchema), controller.viewLibraryPage);
managerRoutes.get('/library/:itemId/cover', validateParams(libraryItemIdSchema), controller.viewLibraryCover);
managerRoutes.get('/library/:itemId/usage', validateParams(libraryItemIdSchema), controller.libraryUsage);
managerRoutes.patch('/library/:itemId', validateParams(libraryItemIdSchema), validateBody(updateLibraryItemSchema), controller.updateLibraryItem);
managerRoutes.put('/library/:itemId/assignments', validateParams(libraryItemIdSchema), controller.assignOrganizationLibraryItem);
managerRoutes.delete('/library/:itemId', validateParams(libraryItemIdSchema), controller.deleteLibraryItem);

const manager = Router();
const logSessionCreationAuthorizationFailure: RequestHandler = (req, _res, next) => {
  const auth = req.auth;
  if (req.method === 'POST' && req.path === '/sessions' && auth) {
    const reason = !auth.organizationId
      ? 'organization_scope_missing'
      : managers.some((role) => role === auth.role) ? null : 'role_not_allowed';
    if (reason) {
      logger.warn({
        userId: auth.userId,
        role: auth.role,
        organizationId: auth.organizationId,
        reason,
      }, 'Expert Session creation authorization denied');
    }
  }
  next();
};
manager.use(authenticate, logSessionCreationAuthorizationFailure, requireOrganization, requireRoles(...managers), managerRoutes);

export const studentPortalRouter = Router();
studentPortalRouter.use('/student', student);
studentPortalRouter.use('/manage', manager);

export const superAdminStudentPortalRouter = Router({ mergeParams: true });
superAdminStudentPortalRouter.use(
  authenticate,
  requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN),
  selectActiveOrganizationForSuperAdmin,
);
superAdminStudentPortalRouter.use('/manage', managerRoutes);

export const superAdminPlatformLibraryRouter = Router();
superAdminPlatformLibraryRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
superAdminPlatformLibraryRouter.get('/', controller.listPlatformLibrary);
superAdminPlatformLibraryRouter.post('/', libraryUploadLimiter, libraryUpload, validateBody(createLibraryItemSchema), controller.createPlatformLibraryItem);
superAdminPlatformLibraryRouter.get('/organizations/:organizationId/targets', validateParams(organizationIdSchema), controller.platformLibraryAssignmentTargets);
superAdminPlatformLibraryRouter.get('/:itemId', validateParams(libraryItemIdSchema), controller.getPlatformLibraryItem);
superAdminPlatformLibraryRouter.get('/:itemId/content', validateParams(libraryItemIdSchema), controller.viewLibraryContent);
superAdminPlatformLibraryRouter.get('/:itemId/viewer', validateParams(libraryItemIdSchema), controller.getPlatformLibraryViewer);
superAdminPlatformLibraryRouter.get('/:itemId/pages/:pageNumber', libraryPageLimiter, validateParams(libraryPageParamsSchema), controller.viewPlatformLibraryPage);
superAdminPlatformLibraryRouter.get('/:itemId/cover', validateParams(libraryItemIdSchema), controller.viewPlatformLibraryCover);
superAdminPlatformLibraryRouter.get('/:itemId/usage', validateParams(libraryItemIdSchema), controller.platformLibraryUsage);
superAdminPlatformLibraryRouter.patch('/:itemId', validateParams(libraryItemIdSchema), validateBody(updateLibraryItemSchema), controller.updatePlatformLibraryItem);
superAdminPlatformLibraryRouter.put('/:itemId/assignments', validateParams(libraryItemIdSchema), controller.assignPlatformLibraryItem);
superAdminPlatformLibraryRouter.delete('/:itemId', validateParams(libraryItemIdSchema), controller.deletePlatformLibraryItem);

export const publicStudentPortalRouter = Router();
publicStudentPortalRouter.get('/certificates/:verificationCode', validateParams(verificationCodeSchema), controller.publicCertificate);
