import type { RequestHandler } from 'express';
import { Role } from '@prisma/client';
import * as service from './company-placement.service.js';

export const publicRegister: RequestHandler = async (req, res, next) => {
  try {
    const result = await service.registerPublicCompany(req.body);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
};

export const listCompanies: RequestHandler = async (req, res, next) => {
  try {
    const companies = await service.listCompanyPartners(req.auth!.organizationId!);
    if (req.auth!.role === Role.COMPANY_PARTNER) {
      const partnerId = await service.getCompanyPartnerScope(req.auth!.organizationId!, req.auth!.userId);
      res.json({ data: { companies: companies.filter((c) => c.id === partnerId) } });
      return;
    }
    res.json({ data: { companies } });
  } catch (error) {
    next(error);
  }
};

export const createCompany: RequestHandler = async (req, res, next) => {
  try {
    const company = await service.createCompanyPartner(req.auth!.organizationId!, req.auth!.userId, req.body);
    res.status(201).json({ data: { company } });
  } catch (error) {
    next(error);
  }
};

export const createCompanyLogin: RequestHandler = async (req, res, next) => {
  try {
    const result = await service.createCompanyPartnerLogin(
      req.auth!.organizationId!,
      req.auth!.userId,
      String(req.params.companyId),
    );
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyStatus: RequestHandler = async (req, res, next) => {
  try {
    const company = await service.updateCompanyPartnerStatus(
      req.auth!.organizationId!,
      req.auth!.userId,
      String(req.params.companyId),
      req.body.status,
    );
    res.json({ data: { company } });
  } catch (error) {
    next(error);
  }
};

export const listCandidates: RequestHandler = async (req, res, next) => {
  try {
    res.json({ data: { candidates: await service.listEligibleCandidates(req.auth!.organizationId!) } });
  } catch (error) {
    next(error);
  }
};

export const listSelections: RequestHandler = async (req, res, next) => {
  try {
    let companyId = typeof req.query.companyId === 'string' && req.query.companyId.trim() ? req.query.companyId.trim() : undefined;
    if (req.auth!.role === Role.COMPANY_PARTNER) {
      companyId = await service.getCompanyPartnerScope(req.auth!.organizationId!, req.auth!.userId);
    }
    res.json({ data: { selections: await service.listPlacementSelections(req.auth!.organizationId!, companyId) } });
  } catch (error) {
    next(error);
  }
};

export const upsertSelection: RequestHandler = async (req, res, next) => {
  try {
    const body = { ...req.body };
    if (req.auth!.role === Role.COMPANY_PARTNER) {
      body.companyId = await service.getCompanyPartnerScope(req.auth!.organizationId!, req.auth!.userId);
    }
    const selection = await service.upsertPlacementSelection(req.auth!.organizationId!, req.auth!.userId, body);
    res.status(201).json({ data: { selection } });
  } catch (error) {
    next(error);
  }
};

export const studentSelections: RequestHandler = async (req, res, next) => {
  try {
    res.json({ data: { selections: await service.listStudentPlacements(req.auth!.organizationId!, req.auth!.userId) } });
  } catch (error) {
    next(error);
  }
};
