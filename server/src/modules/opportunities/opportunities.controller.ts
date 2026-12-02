import type { Request, RequestHandler, Response } from 'express';
import { JobOpeningStatus } from '@prisma/client';
import { getOrganizationId } from '../../middleware/authenticate.js';
import {
  applicationParamsSchema,
  opportunityListQuerySchema,
  opportunityParamsSchema,
  studentOpportunityListQuerySchema,
} from './opportunities.schemas.js';
import * as service from './opportunities.service.js';

function jobOpeningId(req: Request) {
  return opportunityParamsSchema.parse(req.params).jobOpeningId;
}

function applicationId(req: Request) {
  return applicationParamsSchema.parse(req.params).applicationId;
}

function sendResume(res: Response, file: Awaited<ReturnType<typeof service.getApplicationResume>>) {
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': String(file.size),
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  file.stream.pipe(res);
}

export const listForStudent: RequestHandler = async (req, res) => {
  res.json({
    data: await service.listStudentOpportunities(
      getOrganizationId(req),
      req.auth!.userId,
      studentOpportunityListQuerySchema.parse(req.query),
    ),
  });
};

export const apply: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      application: await service.createApplication(
        getOrganizationId(req),
        req.auth!.userId,
        jobOpeningId(req),
        req.file,
        req.body,
      ),
    },
  });
};

export const studentApplications: RequestHandler = async (req, res) => {
  res.json({ data: { applications: await service.listStudentApplications(getOrganizationId(req), req.auth!.userId) } });
};

export const studentApplicationDetail: RequestHandler = async (req, res) => {
  res.json({
    data: {
      application: await service.getStudentApplicationDetail(
        getOrganizationId(req),
        req.auth!.userId,
        applicationId(req),
      ),
    },
  });
};

export const studentApplicationResume: RequestHandler = async (req, res) => {
  const file = await service.getStudentApplicationResume(
    getOrganizationId(req),
    req.auth!.userId,
    applicationId(req),
  );
  sendResume(res, file);
};

export const listForTutor: RequestHandler = async (req, res) => {
  res.json({ data: await service.listForTutor(getOrganizationId(req), req.auth!.userId) });
};

export const listTutorManaged: RequestHandler = async (req, res) => {
  res.json({ data: await service.listTutorManagedOpportunities(getOrganizationId(req), req.auth!.userId) });
};

export const tutorApplications: RequestHandler = async (req, res) => {
  res.json({ data: { applications: await service.listTutorApplications(getOrganizationId(req), req.auth!.userId) } });
};

export const applyForTutor: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      application: await service.createApplication(
        getOrganizationId(req),
        req.auth!.userId,
        jobOpeningId(req),
        req.file,
        req.body,
        req.auth!.role,
      ),
    },
  });
};

export const listManaged: RequestHandler = async (req, res) => {
  res.json({
    data: await service.listManagedOpportunities(
      req.auth!.organizationId,
      req.auth!.role,
      opportunityListQuerySchema.parse(req.query),
    ),
  });
};

export const detail: RequestHandler = async (req, res) => {
  res.json({
    data: {
      opening: await service.getManagedOpening(req.auth!.organizationId, req.auth!.role, jobOpeningId(req), req.auth!.userId),
    },
  });
};

export const create: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      opening: await service.createOpportunity(req.auth!.organizationId, req.auth!.userId, req.body),
    },
  });
};

export const update: RequestHandler = async (req, res) => {
  res.json({
    data: {
      opening: await service.updateOpportunity(
        req.auth!.organizationId,
        req.auth!.role,
        req.auth!.userId,
        jobOpeningId(req),
        req.body,
      ),
    },
  });
};

export const publish: RequestHandler = async (req, res) => {
  res.json({
    data: {
      opening: await service.setOpportunityStatus(
        req.auth!.organizationId,
        req.auth!.role,
        req.auth!.userId,
        jobOpeningId(req),
        JobOpeningStatus.PUBLISHED,
      ),
    },
  });
};

export const close: RequestHandler = async (req, res) => {
  res.json({
    data: {
      opening: await service.setOpportunityStatus(
        req.auth!.organizationId,
        req.auth!.role,
        req.auth!.userId,
        jobOpeningId(req),
        JobOpeningStatus.CLOSED,
      ),
    },
  });
};

export const remove: RequestHandler = async (req, res) => {
  await service.deleteOpportunity(
    req.auth!.organizationId,
    req.auth!.role,
    req.auth!.userId,
    jobOpeningId(req),
  );
  res.status(204).end();
};

export const applications: RequestHandler = async (req, res) => {
  res.json({ data: { applications: await service.listApplications(req.auth!.organizationId, req.auth!.role) } });
};

export const updateApplicationStatus: RequestHandler = async (req, res) => {
  res.json({
    data: {
      application: await service.updateApplicationStatus(
        req.auth!.organizationId,
        req.auth!.userId,
        applicationId(req),
        req.body.status,
        req.auth!.role,
      ),
    },
  });
};

export const applicationResume: RequestHandler = async (req, res) => {
  const file = await service.getApplicationResume(
    req.auth!.organizationId,
    req.auth!.role,
    req.auth!.userId,
    applicationId(req),
  );
  sendResume(res, file);
};

export const exportApplications: RequestHandler = async (req, res) => {
  const csv = await service.exportApplicationsCsv(req.auth!.organizationId, req.auth!.role);
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="job-applications.csv"',
  });
  res.send(csv);
};

