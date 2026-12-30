import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import { profilePasswordChangeSchema, profileUpdateSchema } from './profiles.schemas.js';
import * as service from './profiles.service.js';

export const profilesRouter = Router();
profilesRouter.use(authenticate, requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
profilesRouter.get('/me', async (req, res) => {
  res.json({
    data: {
      profile: await service.getProfile(req.auth!.userId, req.auth!.role, req.auth!.organizationId),
    },
  });
});
profilesRouter.put('/me', validateBody(profileUpdateSchema), async (req, res) => {
  res.json({
    data: {
      profile: await service.updateProfile(
        req.auth!.userId,
        req.auth!.role,
        req.auth!.organizationId,
        req.body,
      ),
    },
  });
});
profilesRouter.post('/me/password', validateBody(profilePasswordChangeSchema), async (req, res) => {
  await service.changeProfilePassword(
    req.auth!.userId,
    req.auth!.role,
    req.auth!.organizationId,
    req.auth!.sessionId,
    req.body,
  );
  res.json({ data: { message: 'Password changed successfully' } });
});
