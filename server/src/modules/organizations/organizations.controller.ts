import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import * as service from './organizations.service.js';
import {
  organizationSearchSchema, publicBrandQuerySchema, ratingSettingsSchema, superAdminCreateOrganizationSchema,
} from './organizations.schemas.js';

export const register: RequestHandler = async (req, res) => {
  const organization = await service.register(req.body);
  res.status(201).json({
    data: {
      organization,
      message: organization.status === 'PENDING'
        ? 'Registration received. The organization is waiting for Super Admin approval.'
        : 'Organization registered and activated. Save the organization code to sign in.',
    },
  });
};

export const listOrganizations: RequestHandler = async (req, res) => {
  const parsed = organizationSearchSchema.safeParse(req.query);
  if (!parsed.success) throw parsed.error;
  const organizations = await service.listOrganizations(parsed.data.search);
  res.json({ data: { organizations } });
};

export const createOrganization: RequestHandler = async (req, res) => {
  const input = superAdminCreateOrganizationSchema.parse(req.body);
  const result = await service.createOrganizationBySuperAdmin(input, req.auth!.userId);
  res.status(201).json({
    data: {
      organization: result.organization,
      message: 'Organization created successfully',
    },
  });
};

export const listPending: RequestHandler = async (_req, res) => {
  const organizations = await service.listOrganizations().then((items) => items.filter(({ status }) => status === 'PENDING'));
  res.json({ data: { organizations } });
};

export const listPublicOrganizations: RequestHandler = async (_req, res) => {
  res.json({ data: await service.listPublicOrganizations() });
};

export const setDefaultOrganization: RequestHandler = async (req, res) => {
  const organization = await service.setDefaultOrganization(req.params.organizationId as string, req.auth!.userId);
  res.json({ data: { organization } });
};

export const publicBrand: RequestHandler = async (req, res) => {
  const parsed = publicBrandQuerySchema.safeParse(req.query);
  if (!parsed.success) throw parsed.error;
  const result = await service.getPublicBrand(parsed.data.orgCode);
  res.json({ data: result });
};

export const approve: RequestHandler = async (req, res) => {
  const organization = await service.approve(req.params.organizationId as string, req.auth!.userId);
  res.json({ data: { organization } });
};

export const suspend: RequestHandler = async (req, res) => {
  const organization = await service.suspend(req.params.organizationId as string, req.auth!.userId);
  res.json({ data: { organization } });
};

export const reactivate: RequestHandler = async (req, res) => {
  const organization = await service.reactivate(req.params.organizationId as string, req.auth!.userId);
  res.json({ data: { organization } });
};

export const reject: RequestHandler = async (req, res) => {
  const organization = await service.reject(req.params.organizationId as string, req.auth!.userId, req.body.reason);
  res.json({ data: { organization } });
};

export const setPlatformOwner: RequestHandler = async (req, res) => {
  const organization = await service.setPlatformOwner(req.params.organizationId as string, req.auth!.userId);
  res.json({ data: { organization } });
};

export const getRatingSettings: RequestHandler = async (req, res) => {
  res.json({ data: { settings: await service.getRatingSettings(getOrganizationId(req)) } });
};

export const updateRatingSettings: RequestHandler = async (req, res) => {
  const input = ratingSettingsSchema.parse(req.body);
  res.json({
    data: {
      settings: await service.updateRatingSettings(getOrganizationId(req), req.auth!.userId, input.ratingRequiresActivity),
    },
  });
};
