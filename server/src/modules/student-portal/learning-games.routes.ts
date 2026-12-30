import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './learning-games.controller.js';
import { createLearningGameSchema, gameIdParamsSchema, reorderLearningGamesSchema, updateLearningGameSchema } from './learning-games.schemas.js';

export const studentLearningGamesRouter = Router();
studentLearningGamesRouter.use(authenticate, requireOrganization, requireRoles(Role.STUDENT));
studentLearningGamesRouter.get('/', controller.listStudentGames);
studentLearningGamesRouter.post('/:gameId/open', validateParams(gameIdParamsSchema), controller.openStudentGame);
studentLearningGamesRouter.post('/:gameId/complete', validateParams(gameIdParamsSchema), controller.completeStudentGame);

export const organizationLearningGamesRouter = Router();
organizationLearningGamesRouter.use(authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.TUTOR));
organizationLearningGamesRouter.get('/', controller.listOrganizationGames);
organizationLearningGamesRouter.post('/', validateBody(createLearningGameSchema), controller.createOrganizationGame);
organizationLearningGamesRouter.put('/reorder', validateBody(reorderLearningGamesSchema), controller.reorderOrganizationGames);
organizationLearningGamesRouter.patch('/:gameId', validateParams(gameIdParamsSchema), validateBody(updateLearningGameSchema), controller.updateOrganizationGame);

export const globalLearningGamesRouter = Router();
globalLearningGamesRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
globalLearningGamesRouter.get('/', controller.listGlobalGames);
globalLearningGamesRouter.post('/', validateBody(createLearningGameSchema), controller.createGlobalGame);
globalLearningGamesRouter.put('/reorder', validateBody(reorderLearningGamesSchema), controller.reorderGlobalGames);
globalLearningGamesRouter.patch('/:gameId', validateParams(gameIdParamsSchema), validateBody(updateLearningGameSchema), controller.updateGlobalGame);
