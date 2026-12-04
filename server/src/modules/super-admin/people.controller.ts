import type { RequestHandler } from 'express';
import { TutorProofType } from '@prisma/client';
import * as service from './people.service.js';
import {
  superAdminPeopleListSchema,
  superAdminPeopleOptionsSchema,
  superAdminStudentCreateSchema,
  superAdminStudentListSchema,
  superAdminTutorCreateSchema,
  tutorProofParamsSchema,
} from './people.schemas.js';

export const options: RequestHandler = async (req, res) => {
  const input = superAdminPeopleOptionsSchema.parse(req.query);
  res.json({ data: await service.getPeopleOptions(input) });
};

export const listTutors: RequestHandler = async (req, res) => {
  const input = superAdminPeopleListSchema.parse(req.query);
  res.json({ data: await service.listSuperAdminTutors(input) });
};

export const createTutor: RequestHandler = async (req, res) => {
  const input = superAdminTutorCreateSchema.parse(req.body);
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const tutor = await service.createSuperAdminTutor(input, {
    degreeCertificate: files?.degreeCertificate?.[0],
    aadhaarCard: files?.aadhaarCard?.[0],
  }, req.auth!.userId);
  res.status(201).json({ data: { tutor, message: 'Tutor created successfully' } });
};

export const tutorProof: RequestHandler = async (req, res) => {
  const { tutorId, type } = tutorProofParamsSchema.parse(req.params);
  const proof = await service.readTutorProof(tutorId, type, req.auth!.userId);
  res.setHeader('Content-Type', proof.mimeType);
  res.setHeader('Content-Length', proof.size);
  res.setHeader('Content-Disposition', `inline; filename="${type === TutorProofType.AADHAAR_CARD ? 'aadhaar-proof' : 'degree-certificate'}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  proof.stream.on('error', (error) => {
    if (!res.headersSent) res.status(500);
    res.destroy(error);
  });
  proof.stream.pipe(res);
};

export const listStudents: RequestHandler = async (req, res) => {
  const input = superAdminStudentListSchema.parse(req.query);
  res.json({ data: await service.listSuperAdminStudents(input) });
};

export const createStudent: RequestHandler = async (req, res) => {
  const input = superAdminStudentCreateSchema.parse(req.body);
  const student = await service.createSuperAdminStudent(input, req.auth!.userId);
  res.status(201).json({ data: { student, message: 'Student created successfully' } });
};
