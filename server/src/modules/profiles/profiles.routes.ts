import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import { profileUpdateSchema } from './profiles.schemas.js';
import * as service from './profiles.service.js';

export const profilesRouter = Router();
profilesRouter.use(authenticate, requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN));
profilesRouter.get('/me', async (req, res) => {
  res.json({ data: { profile: await service.getProfile(req.auth!.userId, req.auth!.role) } });
});
profilesRouter.put('/me', validateBody(profileUpdateSchema), async (req, res) => {
  res.json({
    data: {
      profile: await service.updateProfile(req.auth!.userId, req.auth!.role, req.auth!.organizationId, req.body),
    },
  });
});
