import { Router } from 'express';
import multer from 'multer';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { authenticate, requireRoles } from '../../middleware/authenticate.js';
import { HttpError } from '../../utils/http-error.js';
import { PLATFORM_ROLES } from '../../utils/roles.js';
import * as controller from './people.controller.js';

export const superAdminPeopleRouter = Router();
const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
}).fields([
  { name: 'degreeCertificate', maxCount: 1 },
  { name: 'aadhaarCard', maxCount: 1 },
]);
const mapProofUploadError: import('express').ErrorRequestHandler = (error, _req, _res, next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    next(new HttpError(413, 'Proof documents must be no larger than 5 MB each'));
    return;
  }
  next(error);
};
const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 30,
  keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip ?? 'unknown'),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

superAdminPeopleRouter.use(authenticate, requireRoles(...PLATFORM_ROLES));
superAdminPeopleRouter.get('/people/options', controller.options);
superAdminPeopleRouter.get('/tutors', controller.listTutors);
superAdminPeopleRouter.post('/tutors', createLimiter, proofUpload, mapProofUploadError, controller.createTutor);
superAdminPeopleRouter.get('/tutors/:tutorId/proofs/:type', controller.tutorProof);
superAdminPeopleRouter.get('/students', controller.listStudents);
superAdminPeopleRouter.post('/students', createLimiter, controller.createStudent);
