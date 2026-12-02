import { Role } from '@prisma/client';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../../utils/http-error.js';
import * as service from './student-dashboard.service.js';

const rangeSchema = z.enum(['all', 'week', 'month']);

function studentActor(req: Parameters<RequestHandler>[0]) {
  if (!req.auth) throw new HttpError(401, 'Authentication required');
  if (req.auth.role !== Role.STUDENT || !req.auth.organizationId) {
    throw new HttpError(403, 'A student account is required');
  }
  return { userId: req.auth.userId, organizationId: req.auth.organizationId };
}

export const progress: RequestHandler = async (req, res) => {
  const parsed = rangeSchema.safeParse(req.query.range ?? 'all');
  if (!parsed.success) throw new HttpError(400, 'Range must be all, week, or month');
  res.json({ data: await service.getStudentProgress(studentActor(req), parsed.data) });
};

export const achievements: RequestHandler = async (req, res) => {
  res.json({ data: await service.getStudentAchievements(studentActor(req)) });
};
