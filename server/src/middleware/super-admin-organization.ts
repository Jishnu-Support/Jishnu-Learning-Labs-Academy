import type { RequestHandler } from 'express';
import { OrganizationStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { isPlatformRole } from '../utils/roles.js';

export const selectActiveOrganizationForSuperAdmin: RequestHandler = async (req, _res, next) => {
  if (!req.auth || !isPlatformRole(req.auth.role)) return next(new HttpError(403, 'Company Admin or Super Admin access is required'));
  const organizationId = req.params.organizationId;
  if (typeof organizationId !== 'string') return next(new HttpError(400, 'Organization ID is required'));
  try {
    const organization = await prisma.organization.findFirst({
      where: {
        id: organizationId,
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true },
    });
    if (!organization) return next(new HttpError(404, 'Active organization not found'));
    req.auth = { ...req.auth, organizationId: organization.id };
    return next();
  } catch (error) {
    return next(error);
  }
};
