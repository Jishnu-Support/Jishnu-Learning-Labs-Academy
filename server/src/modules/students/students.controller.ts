import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import { HttpError } from '../../utils/http-error.js';
import { adminStudentRegistrationSchema } from '../auth/auth.schemas.js';
import * as authService from '../auth/auth.service.js';
import { registrationFilesByField } from './registration-documents.upload.js';
import { registrationDocumentFields, type RegistrationDocumentField } from './registration-documents.service.js';
import { revealMySensitiveSchema, revealStudentSensitiveSchema, studentListQuerySchema } from './students.schemas.js';
import { getStudentRegistrationDocument } from './registration-documents.service.js';
import * as studentsService from './students.service.js';

function studentId(req: Parameters<RequestHandler>[0]): string {
  const value = req.params.studentId;
  if (typeof value !== 'string') throw new HttpError(400, 'Invalid student ID');
  return value;
}

export const list: RequestHandler = async (req, res) => {
  res.json({
    data: await studentsService.listStudents(
      getOrganizationId(req),
      studentListQuerySchema.parse(req.query),
      req.auth!.role,
      req.auth!.userId,
    ),
  });
};

export const register: RequestHandler = async (req, res) => {
  const files = registrationFilesByField(req.files);
  const documents: Partial<Record<RegistrationDocumentField, Express.Multer.File>> = {};
  for (const field of registrationDocumentFields) {
    const file = files?.[field]?.[0];
    if (file) documents[field] = file;
  }
  const result = await authService.registerStudentByOrgAdmin(
    getOrganizationId(req),
    req.auth!.userId,
    {
      ...adminStudentRegistrationSchema.parse(req.body),
      receipt: files?.receipt?.[0],
      registrationDocuments: documents,
    },
  );
  const studentId = result.user.studentProfile?.studentId;
  if (!studentId) throw new HttpError(500, 'Student profile could not be created');
  res.status(201).json({
    data: {
      student: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        status: result.user.status,
        studentId,
      },
      temporaryPassword: result.temporaryPassword,
      registration: {
        reference: result.registrationPayment.id,
        paymentStatus: result.registrationPayment.status,
        amount: result.registrationPayment.amount.toNumber(),
        currency: result.registrationPayment.currency,
      },
      message: 'Student registered successfully. The account is pending approval.',
    },
  });
};

export const get: RequestHandler = async (req, res) => {
  res.json({
    data: {
      student: await studentsService.getStudent(getOrganizationId(req), studentId(req), req.auth!.role, req.auth!.userId),
    },
  });
};

export const suspend: RequestHandler = async (req, res) => {
  res.json({ data: { student: await studentsService.suspendStudent(getOrganizationId(req), studentId(req), req.auth!.userId) } });
};

export const reactivate: RequestHandler = async (req, res) => {
  res.json({ data: { student: await studentsService.reactivateStudent(getOrganizationId(req), studentId(req), req.auth!.userId) } });
};

export const myProfile: RequestHandler = async (req, res) => {
  res.json({ data: { profile: await studentsService.getMyStudentProfile(getOrganizationId(req), req.auth!.userId) } });
};

export const updateMyProfile: RequestHandler = async (req, res) => {
  res.json({
    data: {
      profile: await studentsService.updateMyStudentProfile(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.userId,
        req.body,
      ),
    },
  });
};

export const uploadMyPhoto: RequestHandler = async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Select an image file');
  res.json({
    data: {
      photo: await studentsService.uploadMyStudentPhoto(getOrganizationId(req), req.auth!.userId, req.file.buffer),
    },
  });
};

export const myPhoto: RequestHandler = async (req, res) => {
  const file = await studentsService.getMyStudentPhoto(getOrganizationId(req), req.auth!.userId);
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': String(file.size),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  file.stream.pipe(res);
};

export const studentPhoto: RequestHandler = async (req, res) => {
  if (req.auth!.role !== 'ORG_ADMIN' && req.auth!.role !== 'SUPER_ADMIN') {
    throw new HttpError(403, 'Only administrators can access student profile photos');
  }
  const file = await studentsService.getStudentPhoto(getOrganizationId(req), studentId(req));
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': String(file.size),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  file.stream.pipe(res);
};

export const registrationDocument: RequestHandler = async (req, res) => {
  const documentId = req.params.documentId;
  if (typeof documentId !== 'string') throw new HttpError(400, 'Invalid registration document ID');
  const file = await getStudentRegistrationDocument(
    getOrganizationId(req),
    studentId(req),
    documentId,
    req.auth!.userId,
  );
  const filename = encodeURIComponent(file.originalName).replace(/[!'()*]/g, (character) => (
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  ));
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': String(file.size),
    'Content-Disposition': `inline; filename*=UTF-8''${filename}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  file.stream.pipe(res);
};

export const revealMySensitive: RequestHandler = async (req, res) => {
  const input = revealMySensitiveSchema.parse(req.body);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    data: {
      identifier: await studentsService.revealStudentIdentifier(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.userId,
        req.auth!.role,
        input,
      ),
    },
  });
};

export const revealSensitive: RequestHandler = async (req, res) => {
  const input = revealStudentSensitiveSchema.parse(req.body);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    data: {
      identifier: await studentsService.revealStudentIdentifier(
        getOrganizationId(req),
        studentId(req),
        req.auth!.userId,
        req.auth!.role,
        input,
      ),
    },
  });
};
