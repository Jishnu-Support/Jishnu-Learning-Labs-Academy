import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import * as controller from './enterprise.controller.js';
import {
  bulkImportStudentsSchema,
  createParentLinkSchema,
  updateEnterpriseSettingsSchema,
} from './enterprise.schemas.js';

const managers = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const admins = [Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;

export const publicParentRouter = Router();
publicParentRouter.get('/parent-digest', controller.parentDigest);

export const enterpriseRouter = Router();
enterpriseRouter.use(authenticate, requireOrganization);

enterpriseRouter.get('/settings', requireRoles(...admins), controller.getSettings);
enterpriseRouter.put('/settings', requireRoles(...admins), validateBody(updateEnterpriseSettingsSchema), controller.updateSettings);
enterpriseRouter.post('/bulk-import-students', requireRoles(...admins), validateBody(bulkImportStudentsSchema), controller.bulkImportStudents);
enterpriseRouter.get('/analytics', requireRoles(...managers), controller.analytics);
enterpriseRouter.get('/parent-links', requireRoles(...managers), controller.listParentLinks);
enterpriseRouter.post('/parent-links', requireRoles(...managers), validateBody(createParentLinkSchema), controller.createParentLink);
