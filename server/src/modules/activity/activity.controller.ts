import type { RequestHandler } from 'express';
import { HttpError } from '../../utils/http-error.js';
import { getCurrentStreak } from './activity-days.service.js';

export const myStreak: RequestHandler = async (req, res) => {
  if (!req.auth) throw new HttpError(401, 'Authentication required');
  res.json({
    data: {
      streak: await getCurrentStreak({
        userId: req.auth.userId,
        organizationId: req.auth.organizationId,
        role: req.auth.role,
      }),
    },
  });
};
