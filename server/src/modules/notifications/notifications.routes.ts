import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRoles } from '../../middleware/authenticate.js';
import { Role } from '@prisma/client';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './notifications.controller.js';
import {
  notificationCampaignParamSchema, notificationCampaignSchema, notificationCampaignUpdateSchema,
  notificationParamSchema, notificationPreferenceSchema,
} from './notifications.schemas.js';

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);
notificationsRouter.get('/', controller.list);
notificationsRouter.get('/events', controller.stream);
notificationsRouter.post('/read-all', controller.markAllRead);
notificationsRouter.get('/preferences', controller.preferences);
notificationsRouter.put('/preferences', validateBody(notificationPreferenceSchema), controller.updatePreferences);
notificationsRouter.post('/:notificationId/read', validateParams(notificationParamSchema), controller.markRead);
notificationsRouter.delete('/:notificationId', validateParams(notificationParamSchema), controller.remove);
notificationsRouter.get('/campaigns', requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), controller.listCampaigns);
notificationsRouter.get('/campaigns/organizations', requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN), controller.listCampaignOrganizations);
notificationsRouter.post('/campaigns', requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), validateBody(notificationCampaignSchema), controller.createCampaign);
notificationsRouter.put(
  '/campaigns/:campaignId',
  requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN),
  validateParams(notificationCampaignParamSchema),
  validateBody(notificationCampaignUpdateSchema),
  controller.updateCampaign,
);
notificationsRouter.delete(
  '/campaigns/:campaignId',
  requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN),
  validateParams(notificationCampaignParamSchema),
  controller.deleteCampaign,
);
