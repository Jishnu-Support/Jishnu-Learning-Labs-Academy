import type { RequestHandler } from 'express';
import * as service from './admins.service.js';

export const listSuperAndOrgAdmins: RequestHandler = async (req, res, next) => {
  try {
    const organizationId = typeof req.query.organizationId === 'string' && req.query.organizationId.trim()
      ? req.query.organizationId.trim()
      : undefined;
    res.json(await service.listPlatformAndOrgAdmins(organizationId));
  } catch (error) {
    next(error);
  }
};

export const createSuperOrOrgAdmin: RequestHandler = async (req, res, next) => {
  try {
    const result = await service.createPlatformOrOrgAdmin(req.auth!.userId, req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const setSuperOrOrgAdminStatus: RequestHandler = async (req, res, next) => {
  try {
    const admin = await service.updatePlatformOrOrgAdminStatus(
      req.auth!.userId,
      String(req.params.adminId),
      req.body.active,
    );
    res.json({ admin });
  } catch (error) {
    next(error);
  }
};

export const listOrgCoAdmins: RequestHandler = async (req, res, next) => {
  try {
    const admins = await service.listOrgCoAdmins(req.auth!.organizationId!);
    res.json({ admins });
  } catch (error) {
    next(error);
  }
};

export const createOrgCoAdmin: RequestHandler = async (req, res, next) => {
  try {
    const result = await service.createOrgCoAdmin(
      req.auth!.userId,
      req.auth!.organizationId!,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const setOrgCoAdminStatus: RequestHandler = async (req, res, next) => {
  try {
    const admin = await service.updateOrgCoAdminStatus(
      req.auth!.userId,
      req.auth!.organizationId!,
      String(req.params.adminId),
      req.body.active,
    );
    res.json({ admin });
  } catch (error) {
    next(error);
  }
};

export const resetOrgUserPassword: RequestHandler = async (req, res, next) => {
  try {
    const result = await service.resetOrgUserPassword(
      req.auth!.userId,
      req.auth!.organizationId!,
      String(req.params.userId),
    );
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
};
