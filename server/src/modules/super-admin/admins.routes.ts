import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './admins.controller.js';
import {
  adminIdParamSchema,
  createCompanyOrOrgAdminSchema,
  createOrgCoAdminSchema,
  updateAdminStatusSchema,
} from './admins.schemas.js';

export const superAdminAdminsRouter = Router();
superAdminAdminsRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN));
superAdminAdminsRouter.get('/', controller.listSuperAndOrgAdmins);
superAdminAdminsRouter.post('/', validateBody(createCompanyOrOrgAdminSchema), controller.createSuperOrOrgAdmin);
superAdminAdminsRouter.patch(
  '/:adminId/status',
  validateParams(adminIdParamSchema),
  validateBody(updateAdminStatusSchema),
  controller.setSuperOrOrgAdminStatus,
);

export const orgAdminAdminsRouter = Router();
orgAdminAdminsRouter.use(authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN));
orgAdminAdminsRouter.get('/', controller.listOrgCoAdmins);
orgAdminAdminsRouter.post('/', validateBody(createOrgCoAdminSchema), controller.createOrgCoAdmin);
orgAdminAdminsRouter.patch(
  '/:adminId/status',
  validateParams(adminIdParamSchema),
  validateBody(updateAdminStatusSchema),
  controller.setOrgCoAdminStatus,
);
orgAdminAdminsRouter.post('/users/:userId/reset-password', controller.resetOrgUserPassword);
