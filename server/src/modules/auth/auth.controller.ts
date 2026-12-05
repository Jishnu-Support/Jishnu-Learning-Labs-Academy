import type { Request, RequestHandler, Response } from 'express';
import type { Express } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { verifyAccessToken } from '../../utils/tokens.js';
import { registrationFilesByField } from '../students/registration-documents.upload.js';
import { registrationDocumentFields, type RegistrationDocumentField } from '../students/registration-documents.service.js';
import * as authService from './auth.service.js';
import { registrationCoursesQuerySchema, registrationOptionsQuerySchema, registrationStatusSchema } from './auth.schemas.js';

const accessCookie = 'accessToken';
const refreshCookie = 'refreshToken';
const cookieBase = { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' };
const refreshCookieOptions = { ...cookieBase, maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000 };

function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(accessCookie, accessToken, cookieBase);
  res.cookie(refreshCookie, refreshToken, refreshCookieOptions);
}

function requestMeta(req: Request) {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}

function registrationFile(req: Request, field: 'receipt' | 'resume'): Express.Multer.File | undefined {
  const files = registrationFilesByField(req.files);
  return files?.[field]?.[0];
}

function registrationDocuments(req: Request): Partial<Record<RegistrationDocumentField, Express.Multer.File>> {
  const files = registrationFilesByField(req.files);
  const documents: Partial<Record<RegistrationDocumentField, Express.Multer.File>> = {};
  for (const field of registrationDocumentFields) {
    const file = files?.[field]?.[0];
    if (file) documents[field] = file;
  }
  return documents;
}

function loginResponse(res: Response, credentials: Awaited<ReturnType<typeof authService.loginStudent>>): void {
  setAuthCookies(res, credentials.accessToken, credentials.refreshToken);
  const expiresAt = verifyAccessToken(credentials.accessToken).exp;
  res.json({
    data: {
      accessTokenExpiresAt: typeof expiresAt === 'number' ? expiresAt * 1000 : null,
      user: {
        id: credentials.user.id,
        organizationId: credentials.user.organizationId,
        email: credentials.user.email,
        name: credentials.user.name,
        role: credentials.user.role,
        mustChangePassword: credentials.user.mustChangePassword,
      },
    },
  });
}

export const registerStudent: RequestHandler = async (req, res) => {
  let customFieldValues: Record<string, unknown> = {};
  if (typeof req.body.customFieldValues === 'string') {
    try {
      const parsed: unknown = JSON.parse(req.body.customFieldValues);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        customFieldValues = parsed as Record<string, unknown>;
      } else {
        throw new Error('Custom fields must be an object');
      }
    } catch {
      throw new HttpError(400, 'Custom field values are invalid');
    }
  } else if (req.body.customFieldValues && typeof req.body.customFieldValues === 'object') {
    customFieldValues = req.body.customFieldValues as Record<string, unknown>;
  }
  const customFieldFiles: Record<string, Express.Multer.File> = {};
  if (Array.isArray(req.files)) {
    for (const file of req.files) {
      if (file.fieldname.startsWith('custom_')) {
        customFieldFiles[file.fieldname.replace(/^custom_/, '')] = file;
      }
    }
  }
  const result = await authService.registerStudent({
    ...req.body,
    customFieldValues,
    customFieldFiles,
    receipt: registrationFile(req, 'receipt'),
    registrationDocuments: registrationDocuments(req),
  });
  const studentId = result.user.studentProfile?.studentId;
  if (!studentId) throw new HttpError(500, 'Student profile could not be created');
  res.status(201).json({
    data: {
      user: result.user,
      registrationAccessToken: result.registrationAccessToken,
      registration: {
        reference: result.registrationPayment.id,
        studentId,
        course: result.course,
        organization: result.organization,
        paymentMethod: result.registrationPayment.paymentMethod,
        paymentStatus: result.registrationPayment.status,
        demoPaymentCompleted: Boolean(
          result.registrationPayment.reportedPaid
          && result.registrationPayment.transactionReference?.startsWith('DEMO-SIM-'),
        ),
        transactionReference: result.registrationPayment.transactionReference,
        amount: result.registrationPayment.amount.toNumber(),
        currency: result.registrationPayment.currency,
        createdAt: result.registrationPayment.createdAt,
      },
      message: 'Registration submitted successfully. Your account is pending administrator approval.',
    },
  });
};

export const registrationOptions: RequestHandler = async (req, res) => {
  const { organizationCode, category } = registrationOptionsQuerySchema.parse(req.query);
  const options = await authService.getRegistrationOptions(organizationCode, category);
  res.json({ data: options });
};

export const registrationCourses: RequestHandler = async (req, res) => {
  const { category } = registrationCoursesQuerySchema.parse(req.query);
  res.json({ data: await authService.getPublicRegistrationCourses(category) });
};

export const studentRegistrationStatus: RequestHandler = async (req, res) => {
  const { token } = registrationStatusSchema.parse(req.body);
  res.json({ data: await authService.getStudentRegistrationStatus(token) });
};

export const deprecatedInstructorRegistration: RequestHandler = () => {
  throw new HttpError(410, 'Instructor registration is no longer supported. Register as a Tutor instead.');
};

export const registerTutor: RequestHandler = async (req, res) => {
  const user = await authService.registerTutor({
    ...req.body,
    receipt: registrationFile(req, 'receipt'),
    resume: registrationFile(req, 'resume'),
  });
  res.status(201).json({
    data: {
      user,
      tutorId: user.tutorProfile?.tutorId,
      message: 'Tutor registration submitted successfully. Your account is pending administrator approval.',
    },
  });
};

export const studentLogin: RequestHandler = async (req, res) => {
  loginResponse(res, await authService.loginStudent(req.body, requestMeta(req)));
};

export const deprecatedInstructorLogin: RequestHandler = () => {
  throw new HttpError(410, 'Instructor login is no longer supported. Sign in through the Tutor portal.');
};

export const orgAdminLogin: RequestHandler = async (req, res) => {
  loginResponse(res, await authService.loginOrgAdmin(req.body, requestMeta(req)));
};

export const tutorLogin: RequestHandler = async (req, res) => {
  loginResponse(res, await authService.loginTutor(req.body, requestMeta(req)));
};

export const superAdminLogin: RequestHandler = async (req, res) => {
  loginResponse(res, await authService.loginSuperAdmin(req.body, requestMeta(req)));
};

export const refresh: RequestHandler = async (req, res) => {
  const credentials = await authService.refreshSession(req.cookies?.refreshToken as string | undefined);
  loginResponse(res, credentials);
};

export const logout: RequestHandler = async (req, res) => {
  if (req.auth) await authService.logoutSession(req.auth.sessionId, req.auth.organizationId);
  res.clearCookie(accessCookie, cookieBase);
  res.clearCookie(refreshCookie, cookieBase);
  res.status(204).end();
};

export const me: RequestHandler = async (req, res) => {
  if (!req.auth) {
    res.status(401).json({ error: { message: 'Authentication required' } });
    return;
  }

  try {
    const user = await prisma.user.findFirst({
      where: { id: req.auth.userId, organizationId: req.auth.organizationId },
      select: {
        id: true,
        organizationId: true,
        email: true,
        name: true,
        role: true,
        status: true,
        mustChangePassword: true,
        organization: { select: { name: true, code: true, isPlatformOwner: true, isSystem: true, profileCompleted: true } },
        studentProfile: { select: { studentId: true } },
      },
    });

    if (!user) {
      res.status(401).json({ error: { message: 'Session expired. Please sign in again.' } });
      return;
    }

    const { studentProfile, ...safeUser } = user;
    res.json({
      data: {
        accessTokenExpiresAt: req.auth.accessTokenExpiresAt,
        user: {
          ...safeUser,
          organization: safeUser.organization ?? null,
          studentId: user.role === 'STUDENT' ? studentProfile?.studentId : undefined,
        },
      },
    });
  } catch (error) {
    console.error('auth/me failed', error);
    res.status(500).json({ error: { message: 'Unable to load your session' } });
  }
};

export const changePassword: RequestHandler = async (req, res) => {
  await authService.changeTemporaryPassword(
    req.auth!.userId,
    req.auth!.organizationId,
    req.body.currentPassword,
    req.body.newPassword,
  );
  res.json({ data: { message: 'Your password has been changed' } });
};
