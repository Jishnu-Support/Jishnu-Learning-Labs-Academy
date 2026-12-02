import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { HttpError } from '../../utils/http-error.js';

type RegistrationFiles = Record<string, Express.Multer.File[]>;

export const studentRegistrationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
}).any();

export function registrationFilesByField(
  files: Express.Multer.File[] | RegistrationFiles | undefined,
): RegistrationFiles {
  if (!Array.isArray(files)) return files ?? {};
  return files.reduce<RegistrationFiles>((mapped, file) => {
    (mapped[file.fieldname] ??= []).push(file);
    return mapped;
  }, {});
}

export const mapStudentRegistrationUploadError: ErrorRequestHandler = (error, _req, _res, next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    next(new HttpError(413, 'Registration documents must be 5 MB or smaller'));
    return;
  }
  if (error instanceof multer.MulterError && (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE')) {
    next(new HttpError(400, 'The registration form contains an unsupported or duplicate document field'));
    return;
  }
  next(error);
};
