import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import {
  AccountStatus, CourseStatus, LearnerCategory, NotificationType, OrganizationStatus, Prisma, RegistrationLinkSource, RegistrationPaymentMethod,
  RegistrationPaymentStatus, Role, StudentGender, StudentProfessionalRole, StudentStatus, TutorLinkStatus, type User,
} from '@prisma/client';
import type { Express } from 'express';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { hashToken, makeAccessToken, makeRefreshToken, verifyRefreshToken } from '../../utils/tokens.js';
import { encryptIdentifier } from '../students/student-identifiers.crypto.js';
import {
  registrationDocumentCreateInput,
  removeStudentRegistrationDocuments,
  saveStudentRegistrationDocuments,
  type RegistrationDocumentField,
} from '../students/registration-documents.service.js';
import { notifyAfterCommit, notifyUsers } from '../notifications/notifications.service.js';
import { removeRegistrationReceipt, saveRegistrationReceipt } from '../payments/registration-receipt.service.js';
import { removeResume, saveResume } from '../opportunities/resume.storage.js';
import { recordUserLogin } from '../activity/activity-days.service.js';
import { saveCustomRegistrationFiles } from '../customization/customization.service.js';
import { getDefaultActiveOrganization, requestTutorOrganizationLink, resolvePublicInvite } from './registration-links.service.js';

type RequestMeta = { ip: string | undefined; userAgent: string | undefined };
type Credentials = { user: User; accessToken: string; refreshToken: string };
type TenantLogin = { organizationCode: string; password: string; identifier: string };

async function recordLogin(
  userId: string | null,
  organizationId: string | null,
  meta: RequestMeta,
  success: boolean,
): Promise<void> {
  await prisma.loginLog.create({ data: { userId, organizationId, ip: meta.ip, userAgent: meta.userAgent, success } });
}

async function withRetryableTransaction<T>(operation: () => Promise<T>): Promise<T> {
  let attempts = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
      if (!retryable || attempts >= 3) throw error;
      attempts += 1;
    }
  }
}

async function issueCredentials(user: User, meta: RequestMeta): Promise<Credentials> {
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * env.REFRESH_TOKEN_TTL_DAYS);
  const refreshToken = makeRefreshToken(user.id, user.role, sessionId, user.organizationId);
  await withRetryableTransaction(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.session.create({
        data: {
          id: sessionId,
          userId: user.id,
          organizationId: user.organizationId,
          refreshTokenHash: hashToken(refreshToken),
          ip: meta.ip,
          userAgent: meta.userAgent,
          expiresAt,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });
  await recordUserLogin({ userId: user.id, organizationId: user.organizationId, role: user.role }).catch((error: unknown) => {
    logger.error({ err: error, userId: user.id, organizationId: user.organizationId }, 'Unable to record user login activity');
  });
  return {
    user,
    accessToken: makeAccessToken(user.id, user.role, sessionId, user.organizationId),
    refreshToken,
  };
}

function statusMessage(user: User): string {
  if (user.status === AccountStatus.PENDING_PAYMENT) {
    return 'Your registration is awaiting payment verification. Use the registration status page or contact your organization.';
  }
  if (user.status === AccountStatus.PENDING) {
    const roleLabel = user.role === Role.TUTOR ? 'Tutor' : user.role.toLowerCase().replace('_', ' ');
    const approver = user.role === Role.STUDENT ? 'Tutor' : 'organization admin';
    return `Your ${roleLabel} registration is pending ${approver} approval`;
  }
  if (user.status === AccountStatus.REJECTED) {
    return user.rejectionReason ? `Your registration was rejected: ${user.rejectionReason}` : 'Your registration was rejected';
  }
  return `Your ${user.role.toLowerCase().replace('_', ' ')} account is suspended`;
}

async function findTenantAccount(
  role: Role,
  organizationId: string,
  identifier: string,
  allowStudentEmail = false,
): Promise<User | null> {
  if (role === Role.STUDENT) {
    return prisma.user.findFirst({
      where: {
        organizationId,
        role,
        ...(allowStudentEmail
          ? {
            OR: [
              { email: { equals: identifier, mode: 'insensitive' } },
              { studentProfile: { is: { organizationId, studentId: identifier } } },
            ],
          }
          : { studentProfile: { is: { organizationId, studentId: identifier } } }),
      },
    });
  }
  if (role === Role.TUTOR && !identifier.includes('@')) {
    return prisma.user.findFirst({
      where: { organizationId, role, tutorProfile: { is: { organizationId, tutorId: identifier } } },
    });
  }
  return prisma.user.findFirst({
    where: { organizationId, role, email: identifier.toLowerCase() },
  });
}

async function loginTenant(role: Role, input: TenantLogin, meta: RequestMeta): Promise<Credentials> {
  const organization = await prisma.organization.findFirst({
    where: { code: { equals: input.organizationCode, mode: 'insensitive' } },
    select: { id: true, status: true, isSystem: true },
  });
  if (!organization) {
    await recordLogin(null, null, meta, false);
    throw new HttpError(401, 'Organization code or credentials are incorrect');
  }
  if (organization.status !== OrganizationStatus.ACTIVE && organization.status !== OrganizationStatus.APPROVED) {
    await recordLogin(null, organization.id, meta, false);
    if (organization.status === OrganizationStatus.SUSPENDED) {
      throw new HttpError(403, 'This organization is suspended. Contact the platform administrator.');
    }
    if (organization.status === OrganizationStatus.PENDING) {
      throw new HttpError(403, 'This organization is pending Super Admin approval.');
    }
    throw new HttpError(403, 'This organization registration was rejected.');
  }

  const user = await findTenantAccount(role, organization.id, input.identifier, role === Role.STUDENT && organization.isSystem);
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    await recordLogin(user?.id ?? null, organization.id, meta, false);
    throw new HttpError(401, 'ID/email or password is incorrect');
  }
  if (!user.isActive || user.status !== AccountStatus.APPROVED) {
    await recordLogin(user.id, organization.id, meta, false);
    throw new HttpError(403, statusMessage(user));
  }

  await recordLogin(user.id, organization.id, meta, true);
  return issueCredentials(user, meta);
}

export async function getRegistrationOptions(organizationCode: string, category?: LearnerCategory) {
  const organization = await prisma.organization.findFirst({
    where: {
      code: { equals: organizationCode, mode: 'insensitive' },
      isSystem: false,
      status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
    },
    select: { id: true, currency: true },
  });
  if (!organization) throw new HttpError(404, 'Active organization not found');
  const courses = await prisma.course.findMany({
    where: {
      organizationId: organization.id,
      ...(category
        ? registrationCourseWhere(category, organization.id)
        : { status: CourseStatus.PUBLISHED }),
    },
    orderBy: { title: 'asc' },
    select: {
      id: true, code: true, title: true, category: true, learnerCategory: true,
      eligibleLearnerCategories: true, registrationMonthlyFee: true,
    },
  });
  const fieldDefinitions = await prisma.registrationFieldDefinition.findMany({
    where: {
      status: 'PUBLISHED',
      enabled: true,
      OR: [{ organizationId: organization.id }, { organizationId: null }],
      ...(category ? { AND: [{ OR: [{ learnerCategory: null }, { learnerCategory: category }] }] } : {}),
    },
    orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }],
  });
  let visibleCourses = courses;
  if (category) {
    const visibility = await prisma.registrationCourseVisibility.findMany({
      where: { organizationId: organization.id, learnerCategory: category, enabled: true },
      orderBy: [{ displayOrder: 'asc' }],
      select: { courseId: true, displayOrder: true },
    });
    if (visibility.length) {
      const byId = new Map(courses.map((course) => [course.id, course]));
      visibleCourses = visibility
        .map(({ courseId }) => byId.get(courseId))
        .filter((course): course is typeof courses[number] => Boolean(course));
    }
  }
  return {
    courses: visibleCourses.map((course) => ({
      ...course,
      registrationMonthlyFee: course.registrationMonthlyFee?.toNumber() ?? null,
    })),
    customFields: fieldDefinitions.map((field) => ({
      id: field.id,
      key: field.key,
      label: field.label,
      description: field.description,
      placeholder: field.placeholder,
      type: field.type,
      options: field.options,
      required: field.required,
      enabled: field.enabled,
      displayOrder: field.displayOrder,
      learnerCategory: field.learnerCategory,
    })),
    currency: organization.currency,
    identityCollectionEnabled: Boolean(env.PII_ENCRYPTION_KEY),
    aadhaarEnabled: env.ENABLE_AADHAAR_FIELD && Boolean(env.PII_ENCRYPTION_KEY),
  };
}

export async function getPublicRegistrationCourses(category?: LearnerCategory) {
  const courses = await prisma.course.findMany({
    where: {
      ...(category
        ? registrationCourseWhere(category)
        : { status: CourseStatus.PUBLISHED }),
      organization: {
        is: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
      },
    },
    orderBy: [{ title: 'asc' }, { code: 'asc' }],
    select: {
      id: true,
      code: true,
      title: true,
      category: true,
      learnerCategory: true,
      eligibleLearnerCategories: true,
      registrationMonthlyFee: true,
      organization: { select: { name: true, currency: true } },
    },
  });
  return {
    courses: courses.map((course) => ({
      id: course.id,
      code: course.code,
      title: course.title,
      category: course.category,
      learnerCategory: course.learnerCategory,
      eligibleLearnerCategories: course.eligibleLearnerCategories,
      registrationMonthlyFee: course.registrationMonthlyFee?.toNumber() ?? null,
      organizationName: course.organization.name,
      currency: course.organization.currency,
    })),
    identityCollectionEnabled: Boolean(env.PII_ENCRYPTION_KEY),
    aadhaarEnabled: env.ENABLE_AADHAAR_FIELD && Boolean(env.PII_ENCRYPTION_KEY),
  };
}

function registrationCourseWhere(category: LearnerCategory, organizationId?: string): Prisma.CourseWhereInput {
  const visibilityScope = {
    learnerCategory: category,
    ...(organizationId ? { organizationId } : {}),
  };
  return {
    status: { not: CourseStatus.ARCHIVED },
    eligibleLearnerCategories: { has: category },
    OR: [
      {
        status: CourseStatus.PUBLISHED,
        NOT: { registrationCourseVisibility: { some: visibilityScope } },
      },
      {
        registrationCourseVisibility: {
          some: { ...visibilityScope, enabled: true },
        },
      },
    ],
  };
}

type RegistrationDetails = {
  organizationCode: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  fatherName?: string;
  motherName?: string;
  aadhaarNumber?: string;
  apaarId?: string;
  learnerCategory: LearnerCategory;
  interestedCourseId: string;
  piiConsent: boolean;
  termsAccepted: boolean;
  paymentMethod: RegistrationPaymentMethod;
  transactionReference: string;
  reportedPaid: boolean;
};

type StudentRegistrationDetails = Omit<RegistrationDetails, 'organizationCode'> & {
  organizationId?: string;
  organizationCode?: string;
  referralCode?: string;
  inviteToken?: string;
  studentId?: string;
  gender: StudentGender;
  registerNumber?: string;
  collegeName?: string;
  pursuingYear?: string;
  passedOutYear?: number;
  professionalRole?: StudentProfessionalRole;
  organizationName?: string;
  registrationDocuments: Partial<Record<RegistrationDocumentField, Express.Multer.File>>;
  receipt?: Express.Multer.File;
  customFieldValues?: Record<string, unknown>;
  customFieldFiles?: Record<string, Express.Multer.File>;
};

type AdminStudentRegistrationDetails = Omit<StudentRegistrationDetails, 'organizationCode' | 'password' | 'studentId'>;

function registrationProfileFields(
  input: Pick<RegistrationDetails,
    'fatherName' | 'motherName' | 'aadhaarNumber' | 'apaarId' | 'learnerCategory' | 'piiConsent' | 'termsAccepted'
  > & Partial<Pick<StudentRegistrationDetails,
    'gender' | 'registerNumber' | 'collegeName' | 'pursuingYear' | 'passedOutYear' | 'professionalRole' | 'organizationName'
  >>,
  courseTitle: string,
) {
  return {
    fatherName: input.fatherName ?? '',
    motherName: input.motherName ?? '',
    learnerCategory: input.learnerCategory,
    ...(input.gender !== undefined ? {
      gender: input.gender,
      registerNumber: input.registerNumber,
      collegeName: input.collegeName,
      pursuingYear: input.pursuingYear,
      passedOutYear: input.passedOutYear,
      professionalRole: input.professionalRole,
      organizationName: input.professionalRole === StudentProfessionalRole.EMPLOYEE ? input.organizationName : null,
    } : {}),
    interestedCourse: courseTitle,
    aadhaarEncrypted: input.aadhaarNumber ? encryptIdentifier(input.aadhaarNumber) : null,
    aadhaarLast4: input.aadhaarNumber?.slice(-4) ?? null,
    apaarIdEncrypted: input.apaarId ? encryptIdentifier(input.apaarId) : null,
    apaarIdLast4: input.apaarId?.slice(-4) ?? null,
    piiConsentAt: input.piiConsent ? new Date() : null,
    termsAcceptedAt: new Date(),
  };
}

async function createStudentRegistration(
  input: StudentRegistrationDetails,
  context: { organizationId?: string; actorId?: string; referredByTutorId?: string; linkSource?: RegistrationLinkSource } = {},
) {
  if (!env.ENABLE_AADHAAR_FIELD || !env.PII_ENCRYPTION_KEY) {
    throw new HttpError(503, 'Student registration requires enabled private Aadhaar document storage');
  }
  let resolvedOrganization: { id: string; code: string | null; name: string; currency: string } | null = null;
  let referredByTutorId: string | null = context.referredByTutorId ?? null;
  let linkSource: RegistrationLinkSource = context.linkSource ?? (context.actorId ? RegistrationLinkSource.DIRECT : RegistrationLinkSource.DEFAULT_ORG);
  let consumedInviteId: string | null = null;

  if (context.organizationId) {
    resolvedOrganization = await prisma.organization.findFirst({
      where: {
        id: context.organizationId,
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true, code: true, name: true, currency: true },
    });
    if (!resolvedOrganization) throw new HttpError(404, 'Active organization not found');
  } else if (input.inviteToken) {
    const invite = await resolvePublicInvite(input.inviteToken);
    if (invite.targetRole !== Role.STUDENT) throw new HttpError(400, 'This invitation link is not for student registration');
    resolvedOrganization = {
      id: invite.organization.id,
      code: invite.organization.code,
      name: invite.organization.name,
      currency: invite.organization.currency,
    };
    referredByTutorId = invite.tutorProfile?.id ?? null;
    linkSource = RegistrationLinkSource.INVITE;
    consumedInviteId = invite.id;
  } else if (input.referralCode) {
    const trimmedReferral = input.referralCode.trim();
    const tutorByReferral = await prisma.tutorProfile.findFirst({
      where: {
        referralCode: { equals: trimmedReferral, mode: 'insensitive' },
        organization: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
      },
      select: {
        id: true,
        organization: { select: { id: true, code: true, name: true, currency: true } },
      },
    });
    if (tutorByReferral) {
      resolvedOrganization = tutorByReferral.organization;
      referredByTutorId = tutorByReferral.id;
      linkSource = RegistrationLinkSource.REFERRAL_CODE;
    } else {
      const orgByReferral = await prisma.organization.findFirst({
        where: {
          code: { equals: trimmedReferral, mode: 'insensitive' },
          isSystem: false,
          status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
        },
        select: { id: true, code: true, name: true, currency: true },
      });
      if (!orgByReferral) throw new HttpError(404, 'Invalid referral or organization code');
      resolvedOrganization = orgByReferral;
      linkSource = RegistrationLinkSource.REFERRAL_CODE;
    }
  } else if (input.organizationId) {
    resolvedOrganization = await prisma.organization.findFirst({
      where: {
        id: input.organizationId,
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true, code: true, name: true, currency: true },
    });
    if (!resolvedOrganization) throw new HttpError(404, 'Active organization not found');
    linkSource = RegistrationLinkSource.DROPDOWN;
  } else if (input.organizationCode) {
    resolvedOrganization = await prisma.organization.findFirst({
      where: {
        code: { equals: input.organizationCode, mode: 'insensitive' },
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true, code: true, name: true, currency: true },
    });
    if (!resolvedOrganization) throw new HttpError(404, 'Active organization not found');
    linkSource = RegistrationLinkSource.DROPDOWN;
  } else {
    resolvedOrganization = await getDefaultActiveOrganization();
    if (resolvedOrganization) linkSource = RegistrationLinkSource.DEFAULT_ORG;
  }

  let organization = resolvedOrganization;
  const strictOrgScope = organization && linkSource !== RegistrationLinkSource.DEFAULT_ORG;
  const course = await prisma.course.findFirst({
    where: {
      id: input.interestedCourseId,
      ...registrationCourseWhere(input.learnerCategory, strictOrgScope ? organization?.id : undefined),
      ...(strictOrgScope
        ? { organizationId: organization!.id }
        : {
          organization: {
            is: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
          },
        }),
    },
    select: {
      id: true,
      code: true,
      title: true,
      category: true,
      learnerCategory: true,
      eligibleLearnerCategories: true,
      organizationId: true,
      registrationMonthlyFee: true,
      organization: { select: { id: true, code: true, name: true, currency: true } },
    },
  });
  if (!course) throw new HttpError(400, 'Choose a course available for registration');
  if (!organization || linkSource === RegistrationLinkSource.DEFAULT_ORG) {
    organization = course.organization;
  }
  if (!course.eligibleLearnerCategories.includes(input.learnerCategory)) {
    throw new HttpError(400, 'Choose a course that matches your learner category');
  }
  const selectedOrganization = organization ?? course.organization;
  if (!course.registrationMonthlyFee && (organization || env.NODE_ENV === 'production')) {
    throw new HttpError(409, 'This course does not have a registration fee configured');
  }
  const registrationFee = course.registrationMonthlyFee ?? new Prisma.Decimal(0);
  const courseLabel = `${course.category} — ${course.title}`;
  const registrationAccessToken = randomBytes(32).toString('hex');
  const statusTokenHash = createHash('sha256').update(registrationAccessToken).digest('hex');
  const studentId = input.studentId?.trim() || `STU-${randomBytes(8).toString('hex').toUpperCase()}`;
  const passwordHash = await bcrypt.hash(input.password, 12);
  let receipt: Awaited<ReturnType<typeof saveRegistrationReceipt>> = null;
  let registrationDocuments: Awaited<ReturnType<typeof saveStudentRegistrationDocuments>> = [];
  try {
    registrationDocuments = await saveStudentRegistrationDocuments(input.registrationDocuments, input.learnerCategory);
    receipt = await saveRegistrationReceipt(input.receipt);
    const registration = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId: selectedOrganization.id,
          email: input.email,
          name: input.name,
          phone: `+91${input.phone}`,
          passwordHash,
          role: Role.STUDENT,
          status: AccountStatus.PENDING,
          mustChangePassword: Boolean(context.actorId),
          studentProfile: {
            create: {
              organizationId: selectedOrganization.id,
              studentId,
              referredByTutorId,
              registeredByUserId: context.actorId ?? null,
              linkSource,
              status: StudentStatus.PENDING,
              ...registrationProfileFields(input, courseLabel),
            },
          },
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          studentProfile: { select: { id: true, studentId: true } },
        },
      });
      const customEntries = Object.entries(input.customFieldValues ?? {});
      if (customEntries.length) {
        const definitions = await tx.registrationFieldDefinition.findMany({
          where: {
            organizationId: selectedOrganization.id,
            key: { in: customEntries.map(([key]) => key) },
            status: 'PUBLISHED',
            enabled: true,
          },
          select: { id: true, key: true, required: true },
        });
        const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
        for (const [key, value] of customEntries) {
          const definition = byKey.get(key);
          if (!definition) throw new HttpError(400, `Unknown or unpublished registration field: ${key}`);
          if (definition.required && (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0))) {
            throw new HttpError(400, `${key} is required`);
          }
        }
        await tx.studentRegistrationFieldValue.createMany({
          data: definitions
            .filter((definition) => Object.prototype.hasOwnProperty.call(input.customFieldValues ?? {}, definition.key))
            .map((definition) => ({
              organizationId: selectedOrganization.id,
              studentProfileId: user.studentProfile!.id,
              fieldDefinitionId: definition.id,
              value: input.customFieldValues![definition.key] as Prisma.InputJsonValue,
            })),
        });
      }
      if (consumedInviteId) {
        await tx.registrationInvite.update({
          where: { id: consumedInviteId },
          data: { usedCount: { increment: 1 } },
        });
      }
      await tx.studentRegistrationDocument.createMany({
        data: registrationDocumentCreateInput(
          selectedOrganization.id,
          user.studentProfile!.id,
          registrationDocuments,
        ),
      });
      const registrationPayment = await tx.registrationPayment.create({
        data: {
          organizationId: selectedOrganization.id,
          applicantId: user.id,
          applicantRole: Role.STUDENT,
          courseId: course.id,
          amount: registrationFee,
          currency: selectedOrganization.currency,
          paymentMethod: input.paymentMethod,
          transactionReference: input.transactionReference,
          receiptStorageKey: receipt?.storageKey,
          receiptOriginalName: receipt?.originalName,
          reportedPaid: input.reportedPaid,
          status: RegistrationPaymentStatus.PENDING,
          statusTokenHash,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: selectedOrganization.id,
          actorId: context.actorId,
          action: 'STUDENT_REGISTRATION_PAYMENT_CREATED',
          targetType: 'RegistrationPayment',
          targetId: registrationPayment.id,
          metadata: { courseId: course.id, amount: registrationFee.toNumber(), currency: selectedOrganization.currency },
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: selectedOrganization.id,
          actorId: context.actorId,
          action: 'ACCOUNT_CREATED',
          targetType: 'User',
          targetId: user.id,
          metadata: {
            role: Role.STUDENT,
            courseId: course.id,
            registrationPaymentRequired: true,
            registrationSource: context.actorId ? 'ORG_ADMIN' : 'SELF',
          },
        },
      });
      return {
        user: {
          ...user,
          studentProfile: user.studentProfile
            ? { studentId: user.studentProfile.studentId }
            : null,
        },
        registrationPayment,
      };
    });
    if (input.customFieldFiles && Object.keys(input.customFieldFiles).length) {
      const profile = await prisma.studentProfile.findFirst({
        where: {
          organizationId: selectedOrganization.id,
          studentId: registration.user.studentProfile?.studentId,
        },
        select: { id: true },
      });
      if (profile) {
        await saveCustomRegistrationFiles(
          selectedOrganization.id,
          profile.id,
          input.customFieldValues ?? {},
          input.customFieldFiles,
        );
      }
    }
    await notifyAfterCommit(async () => {
      const admins = await prisma.user.findMany({
        where: { organizationId: selectedOrganization.id, role: Role.ORG_ADMIN, status: AccountStatus.APPROVED, isActive: true },
        select: { id: true },
      });
      await notifyUsers(selectedOrganization.id, admins.map(({ id }) => id), {
        type: NotificationType.ACCOUNT_PENDING,
        title: 'Student registration awaiting approval',
        body: `A Student submitted a registration for ${course.title}. Review the pending student registration.`,
        link: '/org-admin/approvals',
        dedupeKey: `student-registration:${registration.user.id}`,
      });
    }, 'student registration');
    return {
      ...registration,
      registrationAccessToken,
      course: { id: course.id, code: course.code, title: course.title },
      organization: { name: selectedOrganization.name, code: selectedOrganization.code },
    };
  } catch (error) {
    await removeStudentRegistrationDocuments(registrationDocuments);
    await removeRegistrationReceipt(receipt?.storageKey);
    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      throw new HttpError(409, 'Email, Student ID, or college register number is already registered in this organization');
    }
    throw error;
  }
}

export async function registerStudent(input: StudentRegistrationDetails) {
  return createStudentRegistration(input);
}

export async function registerStudentByOrgAdmin(
  organizationId: string,
  actorId: string,
  input: AdminStudentRegistrationDetails,
) {
  const temporaryPassword = randomBytes(24).toString('base64url');
  const registration = await createStudentRegistration(
    { ...input, password: temporaryPassword },
    { organizationId, actorId, linkSource: RegistrationLinkSource.DIRECT },
  );
  return { ...registration, temporaryPassword };
}

export async function registerStudentByTutor(
  organizationId: string,
  actorId: string,
  input: AdminStudentRegistrationDetails,
) {
  const tutorProfile = await prisma.tutorProfile.findFirst({
    where: { userId: actorId, organizationId },
    select: { id: true },
  });
  const temporaryPassword = randomBytes(24).toString('base64url');
  const registration = await createStudentRegistration(
    { ...input, password: temporaryPassword },
    {
      organizationId,
      actorId,
      referredByTutorId: tutorProfile?.id,
      linkSource: RegistrationLinkSource.DIRECT,
    },
  );
  return { ...registration, temporaryPassword };
}

export async function registerIndividualTutor(input: {
  name: string;
  phone: string;
  email: string;
  password: string;
  qualification?: string;
  organizationId?: string;
  organizationCode?: string;
  inviteToken?: string;
}) {
  const passwordHash = await bcrypt.hash(input.password, 12);
  let user: { id: string; email: string; name: string; role: Role; status: AccountStatus; organizationId: string | null };
  try {
    user = await prisma.user.create({
      data: {
        organizationId: null,
        email: input.email,
        name: input.name,
        phone: `+91${input.phone}`,
        qualification: input.qualification || null,
        passwordHash,
        role: Role.TUTOR,
        status: AccountStatus.APPROVED,
      },
      select: { id: true, email: true, name: true, role: true, status: true, organizationId: true },
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      throw new HttpError(409, 'An independent tutor account with this email already exists');
    }
    throw error;
  }

  let link: Awaited<ReturnType<typeof requestTutorOrganizationLink>> | null = null;
  if (input.inviteToken || input.organizationId || input.organizationCode) {
    link = await requestTutorOrganizationLink({
      tutorUserId: user.id,
      organizationId: input.organizationId,
      organizationCode: input.organizationCode,
      inviteToken: input.inviteToken,
    });
  }
  return { user, link };
}

export async function registerTutor(input: {
  organizationCode?: string;
  tutorId?: string;
} & RegistrationDetails & { receipt?: Express.Multer.File; resume?: Express.Multer.File }) {
  return registerPendingAccount(input);
}

async function registerPendingAccount(
  input: RegistrationDetails & { organizationCode?: string; tutorId?: string; receipt?: Express.Multer.File; resume?: Express.Multer.File },
) {
  const organizationByCode = input.organizationCode
    ? await prisma.organization.findFirst({
      where: {
        code: { equals: input.organizationCode, mode: 'insensitive' },
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
    })
    : null;
  if (input.organizationCode && !organizationByCode) throw new HttpError(404, 'Active organization not found');
  const selectedCourse = await prisma.course.findFirst({
    where: {
      id: input.interestedCourseId,
      ...registrationCourseWhere(input.learnerCategory, organizationByCode?.id),
      ...(organizationByCode
        ? { organizationId: organizationByCode.id }
        : { organization: { is: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } } } }),
    },
    select: {
      id: true,
      title: true,
      category: true,
      learnerCategory: true,
      eligibleLearnerCategories: true,
      registrationMonthlyFee: true,
      organizationId: true,
      organization: { select: { id: true, name: true, code: true, currency: true } },
    },
  });
  if (!selectedCourse) throw new HttpError(400, 'Choose a course available for tutor registration');
  if (!selectedCourse.eligibleLearnerCategories.includes(input.learnerCategory)) {
    throw new HttpError(400, 'Choose a course that matches your learner category');
  }
  const organization = organizationByCode ?? selectedCourse.organization;
  const registrationFee = selectedCourse.registrationMonthlyFee ?? new Prisma.Decimal(0);
  if (!selectedCourse.registrationMonthlyFee && env.NODE_ENV === 'production') {
    throw new HttpError(409, 'This course does not have a registration fee configured');
  }
  const courseLabel = `${selectedCourse.category} — ${selectedCourse.title}`;
  const tutorId = input.tutorId?.trim() || `TUT-${randomBytes(8).toString('hex').toUpperCase()}`;
  const passwordHash = await bcrypt.hash(input.password, 12);
  const receipt = await saveRegistrationReceipt(input.receipt);
  let resume: Awaited<ReturnType<typeof saveResume>> = null;
  try {
    resume = await saveResume(input.resume);
    const user = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email: input.email,
          name: input.name,
          phone: `+91${input.phone}`,
          passwordHash,
          role: Role.TUTOR,
          status: AccountStatus.PENDING,
          tutorProfile: {
            create: {
              organizationId: organization.id,
              tutorId,
              resumeStorageKey: resume?.storageKey,
              resumeOriginalName: resume?.originalName,
              ...registrationProfileFields(input, courseLabel),
            },
          },
          accountRegistration: {
            create: { organizationId: organization.id, status: StudentStatus.PENDING },
          },
        },
        select: { id: true, email: true, name: true, role: true, status: true, tutorProfile: { select: { tutorId: true } } },
      });
      await tx.registrationPayment.create({
        data: {
          organizationId: organization.id,
          applicantId: user.id,
          applicantRole: Role.TUTOR,
          courseId: selectedCourse.id,
          statusTokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
          amount: registrationFee,
          currency: organization.currency,
          paymentMethod: input.paymentMethod,
          transactionReference: input.transactionReference,
          receiptStorageKey: receipt?.storageKey,
          receiptOriginalName: receipt?.originalName,
          reportedPaid: input.reportedPaid,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          action: 'ACCOUNT_CREATED',
          targetType: 'User',
          targetId: user.id,
          metadata: { role: Role.TUTOR },
        },
      });
      return user;
    });
    await notifyAfterCommit(async () => {
      const approvers = await prisma.user.findMany({
        where: { organizationId: organization.id, role: Role.ORG_ADMIN, status: AccountStatus.APPROVED, isActive: true },
        select: { id: true },
      });
      await notifyUsers(organization.id, approvers.map(({ id }) => id), {
        type: NotificationType.ACCOUNT_PENDING,
        title: 'Tutor registration awaiting approval',
        body: `${user.name} submitted a registration for ${selectedCourse.title}. Review the pending Tutor registration.`,
        link: '/org-admin/approvals',
        dedupeKey: `tutor-registration:${user.id}`,
      });
    }, 'Tutor registration');
    return user;
  } catch (error) {
    await removeRegistrationReceipt(receipt?.storageKey);
    await removeResume(resume?.storageKey);
    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      throw new HttpError(409, 'Email or Tutor ID is already registered in this organization');
    }

    throw error;
  }
}

export async function getStudentRegistrationStatus(token: string) {
  const statusTokenHash = createHash('sha256').update(token).digest('hex');
  const payment = await prisma.registrationPayment.findUnique({
    where: { statusTokenHash, applicantRole: Role.STUDENT },
    select: {
      id: true,
      amount: true,
      currency: true,
      status: true,
      paymentMethod: true,
      transactionReference: true,
      createdAt: true,
      paidAt: true,
      refundedAt: true,
      course: { select: { title: true, code: true } },
      applicant: {
        select: {
          status: true,
          rejectionReason: true,
          organization: { select: { name: true, contactNumber: true } },
        },
      },
    },
  });
  if (!payment || !payment.applicant.organization) throw new HttpError(404, 'Registration status not found');
  return {
    registrationReference: payment.id,
    course: payment.course,
    amount: payment.amount.toNumber(),
    currency: payment.currency,
    paymentStatus: payment.status,
    paymentMethod: payment.paymentMethod,
    transactionReference: payment.transactionReference,
    accountStatus: payment.applicant.status,
    rejectionReason: payment.applicant.status === AccountStatus.REJECTED ? payment.applicant.rejectionReason : null,
    organization: payment.applicant.organization,
    createdAt: payment.createdAt,
    paidAt: payment.paidAt,
    refundedAt: payment.refundedAt,
  };
}

export function loginStudent(input: { organizationCode: string; studentId: string; password: string }, meta: RequestMeta) {
  return loginTenant(Role.STUDENT, { ...input, identifier: input.studentId }, meta);
}

export function loginOrgAdmin(input: { organizationCode: string; email: string; password: string }, meta: RequestMeta) {
  return loginTenant(Role.ORG_ADMIN, { ...input, identifier: input.email }, meta);
}

export function loginCompanyPartner(input: { organizationCode: string; email: string; password: string }, meta: RequestMeta) {
  return loginTenant(Role.COMPANY_PARTNER, { ...input, identifier: input.email }, meta);
}

export async function loginTutor(input: { organizationCode?: string; identifier: string; password: string }, meta: RequestMeta): Promise<Credentials> {
  if (!input.organizationCode) {
    const user = await prisma.user.findFirst({
      where: {
        role: Role.TUTOR,
        organizationId: null,
        email: { equals: input.identifier.trim(), mode: 'insensitive' },
      },
    });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      await recordLogin(user?.id ?? null, null, meta, false);
      throw new HttpError(401, 'Tutor email or password is incorrect');
    }
    if (!user.isActive || user.status !== AccountStatus.APPROVED) {
      await recordLogin(user.id, null, meta, false);
      throw new HttpError(403, statusMessage(user));
    }
    await recordLogin(user.id, null, meta, true);
    return issueCredentials(user, meta);
  }
  const organization = await prisma.organization.findFirst({
    where: { code: { equals: input.organizationCode, mode: 'insensitive' } },
    select: { id: true, status: true },
  });
  if (!organization) {
    await recordLogin(null, null, meta, false);
    throw new HttpError(401, 'Organization code or credentials are incorrect');
  }
  if (organization.status !== OrganizationStatus.ACTIVE && organization.status !== OrganizationStatus.APPROVED) {
    await recordLogin(null, organization.id, meta, false);
    if (organization.status === OrganizationStatus.SUSPENDED) throw new HttpError(403, 'This organization is suspended. Contact the platform administrator.');
    if (organization.status === OrganizationStatus.PENDING) throw new HttpError(403, 'This organization is pending Super Admin approval.');
    throw new HttpError(403, 'This organization registration was rejected.');
  }
  let user = await findTenantAccount(Role.TUTOR, organization.id, input.identifier);
  if (!user) {
    const linked = await prisma.tutorOrganizationLink.findFirst({
      where: {
        organizationId: organization.id,
        status: TutorLinkStatus.APPROVED,
        OR: [
          { tutorCode: { equals: input.identifier.trim(), mode: 'insensitive' } },
          { tutorUser: { email: { equals: input.identifier.trim(), mode: 'insensitive' } } },
        ],
      },
      include: { tutorUser: true },
    });
    if (linked) {
      user = linked.tutorUser.organizationId === organization.id
        ? linked.tutorUser
        : await prisma.user.update({ where: { id: linked.tutorUser.id }, data: { organizationId: organization.id } });
    }
  }
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    await recordLogin(user?.id ?? null, organization.id, meta, false);
    throw new HttpError(401, 'Tutor ID/email or password is incorrect');
  }
  if (!user.isActive || user.status !== AccountStatus.APPROVED) {
    await recordLogin(user.id, organization.id, meta, false);
    throw new HttpError(403, statusMessage(user));
  }
  await recordLogin(user.id, organization.id, meta, true);
  return issueCredentials(user, meta);
}

export async function loginSuperAdmin(input: { identifier: string; password: string }, meta: RequestMeta): Promise<Credentials> {
  const user = await prisma.user.findFirst({
    where: {
      role: { in: [Role.SUPER_ADMIN, Role.COMPANY_ADMIN] },
      organizationId: null,
      OR: [
        { username: { equals: input.identifier, mode: 'insensitive' } },
        { email: { equals: input.identifier, mode: 'insensitive' } },
      ],
    },
  });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    await recordLogin(user?.id ?? null, null, meta, false);
    throw new HttpError(401, 'Email or password is incorrect');
  }
  if (!user.isActive || user.status !== AccountStatus.APPROVED) {
    await recordLogin(user.id, null, meta, false);
    throw new HttpError(403, statusMessage(user));
  }
  await recordLogin(user.id, null, meta, true);
  return issueCredentials(user, meta);
}

export async function issueCredentialsForUser(userId: string, meta: RequestMeta): Promise<Credentials> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive || user.status !== AccountStatus.APPROVED) {
    throw new HttpError(403, 'Account is not active');
  }
  return issueCredentials(user, meta);
}

export async function refreshSession(refreshToken: string | undefined): Promise<Credentials> {
  if (!refreshToken) throw new HttpError(401, 'Refresh token required');
  let claims;
  try {
    claims = verifyRefreshToken(refreshToken);
  } catch {
    throw new HttpError(401, 'Invalid or expired refresh token');
  }
  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    include: { user: { include: { organization: true } } },
  });
  if (
    !session ||
    session.userId !== claims.sub ||
    session.revokedAt ||
    session.expiresAt <= new Date() ||
    session.refreshTokenHash !== hashToken(refreshToken) ||
    !session.user.isActive ||
    session.user.status !== AccountStatus.APPROVED ||
    (session.user.organization && session.user.organization.status !== OrganizationStatus.ACTIVE &&
      session.user.organization.status !== OrganizationStatus.APPROVED) ||
    session.organizationId !== session.user.organizationId ||
    claims.organizationId !== session.user.organizationId ||
    claims.role !== session.user.role
  ) {
    if (session?.user.organization?.status === OrganizationStatus.SUSPENDED) {
      throw new HttpError(403, 'This organization is suspended. Contact the platform administrator.');
    }
    throw new HttpError(401, 'Invalid or expired refresh token');
  }
  const nextRefresh = makeRefreshToken(session.user.id, session.user.role, session.id, session.user.organizationId);
  await prisma.session.update({
    where: { id: session.id },
    data: { refreshTokenHash: hashToken(nextRefresh) },
  });
  return {
    user: session.user,
    accessToken: makeAccessToken(session.user.id, session.user.role, session.id, session.user.organizationId),
    refreshToken: nextRefresh,
  };
}

export async function logoutSession(sessionId: string, organizationId: string | null): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function changeTemporaryPassword(
  userId: string,
  organizationId: string | null,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId },
    select: { id: true, passwordHash: true, mustChangePassword: true },
  });
  if (!user || !user.mustChangePassword) throw new HttpError(409, 'This account does not require a temporary password change');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect');
  if (await bcrypt.compare(newPassword, user.passwordHash)) throw new HttpError(400, 'Choose a password different from the temporary password');

  await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: user.id, organizationId, mustChangePassword: true },
      data: { passwordHash: await bcrypt.hash(newPassword, 12), mustChangePassword: false },
    });
    if (updated.count !== 1) throw new HttpError(409, 'This account no longer requires a temporary password change');
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: user.id,
        action: 'TEMPORARY_PASSWORD_CHANGED',
        targetType: 'User',
        targetId: user.id,
        metadata: {},
      },
    });
  });
}
