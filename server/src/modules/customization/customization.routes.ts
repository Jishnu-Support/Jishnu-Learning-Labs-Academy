import { Router } from 'express';
import multer from 'multer';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import * as controller from './customization.controller.js';
import {
  advertisementIdSchema,
  advertisementStatusSchema,
  courseVisibilityIdSchema,
  courseVisibilitySchema,
  fieldDefinitionIdSchema,
  fieldDefinitionSchema,
  organizationQuerySchema,
  publishFieldSchema,
} from './customization.schemas.js';

const advertisementBannerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

export const orgAdminCustomizationRouter = Router();
orgAdminCustomizationRouter.use(authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN));
orgAdminCustomizationRouter.get('/fields', validateQuery(organizationQuerySchema), controller.listFields);
orgAdminCustomizationRouter.post('/fields', validateQuery(organizationQuerySchema), validateBody(fieldDefinitionSchema), controller.upsertField);
orgAdminCustomizationRouter.patch('/fields/:fieldId/published', validateQuery(organizationQuerySchema), validateParams(fieldDefinitionIdSchema), validateBody(publishFieldSchema), controller.publishField);
orgAdminCustomizationRouter.delete('/fields/:fieldId', validateQuery(organizationQuerySchema), validateParams(fieldDefinitionIdSchema), controller.deleteField);
orgAdminCustomizationRouter.get('/course-visibility', validateQuery(organizationQuerySchema), controller.listCourseVisibility);
orgAdminCustomizationRouter.post('/course-visibility', validateQuery(organizationQuerySchema), validateBody(courseVisibilitySchema), controller.upsertCourseVisibility);
orgAdminCustomizationRouter.delete('/course-visibility/:visibilityId', validateQuery(organizationQuerySchema), validateParams(courseVisibilityIdSchema), controller.deleteCourseVisibility);
orgAdminCustomizationRouter.get('/advertisements', validateQuery(organizationQuerySchema), controller.listAdvertisements);
orgAdminCustomizationRouter.post('/advertisements', advertisementBannerUpload.single('banner'), validateQuery(organizationQuerySchema), controller.upsertAdvertisement);
orgAdminCustomizationRouter.patch('/advertisements/:advertisementId', advertisementBannerUpload.single('banner'), validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), controller.upsertAdvertisement);
orgAdminCustomizationRouter.post('/advertisements/:advertisementId/status', validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), validateBody(advertisementStatusSchema), controller.setAdvertisementStatus);
orgAdminCustomizationRouter.delete('/advertisements/:advertisementId', validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), controller.deleteAdvertisement);

export const superAdminCustomizationRouter = Router();
superAdminCustomizationRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
superAdminCustomizationRouter.get('/fields', validateQuery(organizationQuerySchema), controller.listFields);
superAdminCustomizationRouter.post('/fields', validateQuery(organizationQuerySchema), validateBody(fieldDefinitionSchema), controller.upsertField);
superAdminCustomizationRouter.patch('/fields/:fieldId/published', validateQuery(organizationQuerySchema), validateParams(fieldDefinitionIdSchema), validateBody(publishFieldSchema), controller.publishField);
superAdminCustomizationRouter.delete('/fields/:fieldId', validateQuery(organizationQuerySchema), validateParams(fieldDefinitionIdSchema), controller.deleteField);
superAdminCustomizationRouter.get('/course-visibility', validateQuery(organizationQuerySchema), controller.listCourseVisibility);
superAdminCustomizationRouter.post('/course-visibility', validateQuery(organizationQuerySchema), validateBody(courseVisibilitySchema), controller.upsertCourseVisibility);
superAdminCustomizationRouter.delete('/course-visibility/:visibilityId', validateQuery(organizationQuerySchema), validateParams(courseVisibilityIdSchema), controller.deleteCourseVisibility);
superAdminCustomizationRouter.get('/advertisements', validateQuery(organizationQuerySchema), controller.listAdvertisements);
superAdminCustomizationRouter.post('/advertisements', advertisementBannerUpload.single('banner'), validateQuery(organizationQuerySchema), controller.upsertAdvertisement);
superAdminCustomizationRouter.patch('/advertisements/:advertisementId', advertisementBannerUpload.single('banner'), validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), controller.upsertAdvertisement);
superAdminCustomizationRouter.post('/advertisements/:advertisementId/status', validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), validateBody(advertisementStatusSchema), controller.setAdvertisementStatus);
superAdminCustomizationRouter.delete('/advertisements/:advertisementId', validateQuery(organizationQuerySchema), validateParams(advertisementIdSchema), controller.deleteAdvertisement);

export const publicCustomizationRouter = Router();
publicCustomizationRouter.get('/registration-fields', controller.publicRegistrationFields);

export const studentCustomizationRouter = Router();
studentCustomizationRouter.use(authenticate, requireOrganization, requireRoles(Role.STUDENT));
studentCustomizationRouter.get('/advertisements', controller.studentAdvertisements);
studentCustomizationRouter.get('/advertisements/:advertisementId/banner', validateParams(advertisementIdSchema), controller.studentAdvertisementBanner);

