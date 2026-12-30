import type { RequestHandler } from 'express';
import { getLocalStorageStats } from '../../utils/storage.js';
import { auditSessionQuerySchema } from './audit.schemas.js';
import * as service from './audit.service.js';

export const sessions: RequestHandler = async (req, res) => {
  res.json({ data: await service.listSessions(auditSessionQuerySchema.parse(req.query)) });
};

export const storageStats: RequestHandler = async (_req, res) => {
  res.json({ data: { storage: await getLocalStorageStats() } });
};
