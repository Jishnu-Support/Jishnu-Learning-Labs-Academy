import type { Request, RequestHandler } from 'express';
import type { Response } from 'express';
import { LearnerCategory } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import * as service from './customization.service.js';
import { advertisementSchema, advertisementStatusSchema } from './customization.schemas.js';

function actor(req: Request) {
  if (!req.auth) throw new HttpError(401, 'Authentication required');
  return { organizationId: req.auth.organizationId, userId: req.auth.userId, role: req.auth.role };
}

function param(req: Request, key: string) {
  const value = req.params[key];
  if (typeof value !== 'string') throw new HttpError(400, `Invalid ${key}`);
  return value;
}

function parseAdvertisementInput(body: Record<string, unknown>) {
  const normalized = {
    ...body,
    originalPrice: body.originalPrice === '' || body.originalPrice == null ? null : Number(body.originalPrice),
    offerPrice: body.offerPrice === '' || body.offerPrice == null ? null : Number(body.offerPrice),
    discountPercent: body.discountPercent === '' || body.discountPercent == null ? null : Number(body.discountPercent),
  };
  return advertisementSchema.parse(normalized);
}

export const listFields: RequestHandler = async (req, res) => {
  res.json({ data: { fields: await service.listFields(actor(req), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const upsertField: RequestHandler = async (req, res) => {
  res.json({ data: { field: await service.upsertField(actor(req), req.body, typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const publishField: RequestHandler = async (req, res) => {
  res.json({ data: { field: await service.setFieldPublished(actor(req), param(req, 'fieldId'), req.body.published, typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const deleteField: RequestHandler = async (req, res) => {
  await service.deleteField(actor(req), param(req, 'fieldId'), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined);
  res.status(204).end();
};

export const listCourseVisibility: RequestHandler = async (req, res) => {
  res.json({ data: { courses: await service.listCourseVisibility(actor(req), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const upsertCourseVisibility: RequestHandler = async (req, res) => {
  res.json({ data: { visibility: await service.upsertCourseVisibility(actor(req), req.body, typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const deleteCourseVisibility: RequestHandler = async (req, res) => {
  await service.deleteCourseVisibility(actor(req), param(req, 'visibilityId'), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined);
  res.status(204).end();
};

export const listAdvertisements: RequestHandler = async (req, res) => {
  res.json({ data: { advertisements: await service.listAdvertisements(actor(req), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const upsertAdvertisement: RequestHandler = async (req, res) => {
  const organizationId = typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined;
  const existingId = req.params.advertisementId;
  const input = parseAdvertisementInput(req.body);
  res.json({ data: { advertisement: await service.upsertAdvertisement(actor(req), input, organizationId, typeof existingId === 'string' ? existingId : undefined, req.file) } });
};

export const setAdvertisementStatus: RequestHandler = async (req, res) => {
  const { status } = advertisementStatusSchema.parse(req.body);
  res.json({ data: { advertisement: await service.setAdvertisementStatus(actor(req), param(req, 'advertisementId'), status, typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined) } });
};

export const deleteAdvertisement: RequestHandler = async (req, res) => {
  await service.deleteAdvertisement(actor(req), param(req, 'advertisementId'), typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined);
  res.status(204).end();
};

export const publicRegistrationFields: RequestHandler = async (req, res) => {
  const organizationId = typeof req.query.organizationId === 'string' ? req.query.organizationId : '';
  const category = typeof req.query.category === 'string' && ['SCHOOL', 'COLLEGE', 'PROFESSIONAL'].includes(req.query.category)
    ? req.query.category as LearnerCategory
    : undefined;
  if (!organizationId) throw new HttpError(400, 'Organization is required');
  res.json({ data: { fields: await service.getPublishedRegistrationFields(organizationId, category) } });
};

export const studentAdvertisements: RequestHandler = async (req, res) => {
  if (!req.auth?.organizationId) throw new HttpError(403, 'Organization-scoped account required');
  const profile = await prisma.studentProfile.findUnique({
    where: { userId: req.auth!.userId },
    select: { learnerCategory: true },
  });
  if (!profile?.learnerCategory) throw new HttpError(400, 'Student learner category is unavailable');
  res.json({
    data: {
      advertisements: await service.listActiveStudentAdvertisements(req.auth.organizationId, profile.learnerCategory),
    },
  });
};

function sendBanner(res: Response, file: Awaited<ReturnType<typeof service.getStudentAdvertisementBanner>>) {
  const extension = file.filename.toLowerCase().split('.').pop();
  const contentType = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
  res.set({
    'Content-Type': contentType,
    'Content-Length': String(file.size),
    'Cache-Control': 'private, max-age=300',
  });
  file.stream.pipe(res);
}

export const studentAdvertisementBanner: RequestHandler = async (req, res) => {
  if (!req.auth?.organizationId) throw new HttpError(403, 'Organization-scoped account required');
  const profile = await prisma.studentProfile.findUnique({
    where: { userId: req.auth.userId },
    select: { learnerCategory: true },
  });
  if (!profile?.learnerCategory) throw new HttpError(400, 'Student learner category is unavailable');
  const file = await service.getStudentAdvertisementBanner(
    req.auth.organizationId,
    profile.learnerCategory,
    param(req, 'advertisementId'),
  );
  sendBanner(res, file);
};

