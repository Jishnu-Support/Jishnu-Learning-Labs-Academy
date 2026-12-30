import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import * as service from './enterprise.service.js';

export const getSettings: RequestHandler = async (req, res) => {
  res.json({ data: { settings: await service.getEnterpriseSettings(getOrganizationId(req)) } });
};

export const updateSettings: RequestHandler = async (req, res) => {
  res.json({ data: { settings: await service.updateEnterpriseSettings(getOrganizationId(req), req.body) } });
};

export const bulkImportStudents: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await service.bulkImportStudents(getOrganizationId(req), req.auth!.userId, req.body),
  });
};

export const analytics: RequestHandler = async (req, res) => {
  res.json({ data: await service.getAnalytics(getOrganizationId(req)) });
};

export const createParentLink: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: { link: await service.createParentLink(getOrganizationId(req), req.body) },
  });
};

export const listParentLinks: RequestHandler = async (req, res) => {
  res.json({ data: { links: await service.listParentLinks(getOrganizationId(req)) } });
};

export const parentDigest: RequestHandler = async (req, res) => {
  const code = typeof req.query.accessCode === 'string' ? req.query.accessCode : '';
  res.json({ data: { digest: await service.getParentDigest(code) } });
};
