import { isPlatformRole } from '../../utils/roles.js';
import {
  CourseAdvertisementStatus,
  CustomizationStatus,
  LearnerCategory,
  Prisma,
  Role,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { localMediaStorage } from '../media/media.storage.js';

type Actor = { organizationId: string | null; userId: string; role: Role };
type FieldInput = {
  key: string;
  label: string;
  description: string;
  placeholder: string;
  type: 'SHORT_TEXT' | 'LONG_TEXT' | 'EMAIL' | 'PHONE' | 'NUMBER' | 'DROPDOWN' | 'RADIO' | 'CHECKBOX' | 'DATE' | 'FILE_UPLOAD';
  options: string[];
  required: boolean;
  enabled: boolean;
  displayOrder: number;
  learnerCategory?: LearnerCategory | null;
};
type VisibilityInput = {
  courseId: string;
  learnerCategory: LearnerCategory;
  enabled: boolean;
  displayOrder: number;
};
type AdvertisementInput = {
  courseId: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  offerType: 'SPECIAL_COURSE_OFFER' | 'LIMITED_TIME_DISCOUNT' | 'NEW_COURSE_LAUNCH' | 'EARLY_BIRD_OFFER' | 'PROMOTIONAL_ANNOUNCEMENT';
  originalPrice?: number | null;
  offerPrice?: number | null;
  discountPercent?: number | null;
  startAt: string;
  expiresAt: string;
  audience: 'ALL' | 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL';
  ctaText: string;
  status: CourseAdvertisementStatus;
};

function organizationScope(actor: Actor, requestedOrganizationId?: string): string | null {
  if (actor.role === Role.ORG_ADMIN) {
    if (!actor.organizationId) throw new HttpError(403, 'Organization-scoped account required');
    return actor.organizationId;
  }
  if (!isPlatformRole(actor.role)) throw new HttpError(403, 'Administrator access required');
  return requestedOrganizationId ?? null;
}

async function assertOrganizationActorCourse(actor: Actor, organizationId: string | null, courseId: string) {
  if (!organizationId) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) throw new HttpError(404, 'Course not found');
    return;
  }
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId },
    select: { id: true },
  });
  if (!course) throw new HttpError(404, 'Course not found');
}

export async function listFields(actor: Actor, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  return prisma.registrationFieldDefinition.findMany({
    where: {
      OR: [
        { organizationId: scope },
        ...(scope ? [{ organizationId: null }] : []),
      ],
    },
    orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }],
  });
}

export async function upsertField(actor: Actor, input: FieldInput, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  const existing = await prisma.registrationFieldDefinition.findFirst({
    where: {
      organizationId: scope,
      key: input.key,
    },
  });
  const field = existing
    ? await prisma.registrationFieldDefinition.update({
      where: { id: existing.id },
      data: {
        label: input.label,
        description: input.description,
        placeholder: input.placeholder,
        type: input.type,
        options: input.options,
        required: input.required,
        enabled: input.enabled,
        displayOrder: input.displayOrder,
        learnerCategory: input.learnerCategory ?? null,
      },
    })
    : await prisma.registrationFieldDefinition.create({
      data: {
      organizationId: scope,
      createdById: actor.userId,
      key: input.key,
      label: input.label,
      description: input.description,
      placeholder: input.placeholder,
      type: input.type,
      options: input.options,
      required: input.required,
      enabled: input.enabled,
      displayOrder: input.displayOrder,
      learnerCategory: input.learnerCategory ?? null,
      status: CustomizationStatus.DRAFT,
      },
    });
  await prisma.auditLog.create({
    data: {
      organizationId: scope,
      actorId: actor.userId,
      action: 'REGISTRATION_FIELD_SAVED',
      targetType: 'RegistrationFieldDefinition',
      targetId: field.id,
      metadata: { key: field.key, status: field.status },
    },
  });
  return field;
}

export async function setFieldPublished(actor: Actor, fieldId: string, published: boolean, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  const field = await prisma.registrationFieldDefinition.findFirst({
    where: { id: fieldId, organizationId: scope, isSystem: false },
  });
  if (!field) throw new HttpError(404, 'Custom registration field not found');
  const updated = await prisma.registrationFieldDefinition.update({
    where: { id: field.id },
    data: {
      status: published ? CustomizationStatus.PUBLISHED : CustomizationStatus.DRAFT,
      publishedAt: published ? new Date() : null,
    },
  });
  await prisma.auditLog.create({
    data: {
      organizationId: scope,
      actorId: actor.userId,
      action: published ? 'REGISTRATION_FIELD_PUBLISHED' : 'REGISTRATION_FIELD_UNPUBLISHED',
      targetType: 'RegistrationFieldDefinition',
      targetId: updated.id,
      metadata: { key: updated.key },
    },
  });
  return updated;
}

export async function deleteField(actor: Actor, fieldId: string, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  const field = await prisma.registrationFieldDefinition.findFirst({
    where: { id: fieldId, organizationId: scope, isSystem: false },
  });
  if (!field) throw new HttpError(404, 'Custom registration field not found');
  if (await prisma.studentRegistrationFieldValue.count({ where: { fieldDefinitionId: field.id } })) {
    throw new HttpError(409, 'This field has submitted values and cannot be deleted; unpublish it instead');
  }
  await prisma.registrationFieldDefinition.delete({ where: { id: field.id } });
  await prisma.auditLog.create({
    data: {
      organizationId: scope,
      actorId: actor.userId,
      action: 'REGISTRATION_FIELD_DELETED',
      targetType: 'RegistrationFieldDefinition',
      targetId: field.id,
      metadata: { key: field.key },
    },
  });
}

export async function listCourseVisibility(actor: Actor, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  if (!scope) throw new HttpError(400, 'Select an organization');
  return prisma.registrationCourseVisibility.findMany({
    where: { organizationId: scope },
    include: { course: { select: { id: true, code: true, title: true, category: true, status: true } } },
    orderBy: [{ learnerCategory: 'asc' }, { displayOrder: 'asc' }, { course: { title: 'asc' } }],
  });
}

export async function upsertCourseVisibility(actor: Actor, input: VisibilityInput, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  if (!scope) throw new HttpError(400, 'Select an organization');
  await assertOrganizationActorCourse(actor, scope, input.courseId);
  const course = await prisma.course.findFirst({
    where: { id: input.courseId, organizationId: scope },
    select: { eligibleLearnerCategories: true },
  });
  if (!course) throw new HttpError(404, 'Course not found');
  if (!course.eligibleLearnerCategories.includes(input.learnerCategory)) {
    throw new HttpError(400, 'Course is not available for this learner category');
  }
  return prisma.registrationCourseVisibility.upsert({
    where: {
      organizationId_courseId_learnerCategory: {
        organizationId: scope,
        courseId: input.courseId,
        learnerCategory: input.learnerCategory,
      },
    },
    create: { organizationId: scope, ...input },
    update: { enabled: input.enabled, displayOrder: input.displayOrder },
  });
}

export async function deleteCourseVisibility(actor: Actor, visibilityId: string, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  if (!scope) throw new HttpError(400, 'Select an organization');
  const visibility = await prisma.registrationCourseVisibility.findFirst({
    where: { id: visibilityId, organizationId: scope },
  });
  if (!visibility) throw new HttpError(404, 'Registration course visibility not found');
  await prisma.registrationCourseVisibility.delete({ where: { id: visibility.id } });
}

export async function listAdvertisements(actor: Actor, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  return prisma.courseAdvertisement.findMany({
    where: scope ? { organizationId: scope } : { organizationId: null },
    include: {
      course: { select: { id: true, code: true, title: true, organizationId: true } },
    },
    orderBy: [{ startAt: 'desc' }, { title: 'asc' }],
  });
}

export async function upsertAdvertisement(
  actor: Actor,
  input: AdvertisementInput,
  organizationId?: string,
  advertisementId?: string,
  banner?: Express.Multer.File,
) {
  const scope = organizationScope(actor, organizationId);
  await assertOrganizationActorCourse(actor, scope, input.courseId);
  if (isPlatformRole(actor.role) && !scope) {
    const course = await prisma.course.findUnique({
      where: { id: input.courseId },
      select: { organizationId: true },
    });
    if (!course) throw new HttpError(404, 'Course not found');
  }
  let bannerStorageKey: string | null | undefined;
  let bannerOriginalName: string | null | undefined;
  if (banner) {
    const extension = extname(banner.originalname).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(extension) ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(banner.mimetype)) {
      throw new HttpError(415, 'Banner must be a JPG, PNG, or WEBP image');
    }
    if (banner.size > 5 * 1024 * 1024) throw new HttpError(413, 'Banner must be 5 MB or smaller');
    const incoming = await localMediaStorage.createIncomingFile();
    await localMediaStorage.writeIncoming(Readable.from([banner.buffer]), incoming.path, banner.size);
    bannerStorageKey = await localMediaStorage.adoptIncoming(
      incoming.path,
      scope ?? 'platform',
      randomUUID(),
      extension,
    );
    bannerOriginalName = banner.originalname.slice(0, 255);
  }
  const data = {
    organizationId: scope,
    courseId: input.courseId,
    createdById: actor.userId,
    title: input.title,
    shortDescription: input.shortDescription,
    fullDescription: input.fullDescription,
    offerType: input.offerType,
    originalPrice: input.originalPrice == null ? null : new Prisma.Decimal(input.originalPrice),
    offerPrice: input.offerPrice == null ? null : new Prisma.Decimal(input.offerPrice),
    discountPercent: input.discountPercent ?? null,
    startAt: new Date(input.startAt),
    expiresAt: new Date(input.expiresAt),
    audience: input.audience,
    ctaText: input.ctaText,
    status: input.status,
    ...(bannerStorageKey ? { bannerStorageKey, bannerOriginalName } : {}),
  };
  let advertisement;
  if (advertisementId) {
    const existing = await prisma.courseAdvertisement.findFirst({
      where: scope ? { id: advertisementId, organizationId: scope } : { id: advertisementId, organizationId: null },
      select: { id: true },
    });
    if (!existing) throw new HttpError(404, 'Course advertisement not found');
    advertisement = await prisma.courseAdvertisement.update({ where: { id: existing.id }, data });
  } else {
    advertisement = await prisma.courseAdvertisement.create({ data });
  }
  await prisma.auditLog.create({
    data: {
      organizationId: scope,
      actorId: actor.userId,
      action: advertisementId ? 'COURSE_ADVERTISEMENT_UPDATED' : 'COURSE_ADVERTISEMENT_CREATED',
      targetType: 'CourseAdvertisement',
      targetId: advertisement.id,
      metadata: { courseId: input.courseId, status: advertisement.status },
    },
  });
  return advertisement;
}

export async function setAdvertisementStatus(actor: Actor, advertisementId: string, status: CourseAdvertisementStatus, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  const ad = await prisma.courseAdvertisement.findFirst({
    where: scope ? { id: advertisementId, organizationId: scope } : { id: advertisementId, organizationId: null },
  });
  if (!ad) throw new HttpError(404, 'Course advertisement not found');
  return prisma.courseAdvertisement.update({ where: { id: ad.id }, data: { status } });
}

export async function deleteAdvertisement(actor: Actor, advertisementId: string, organizationId?: string) {
  const scope = organizationScope(actor, organizationId);
  const ad = await prisma.courseAdvertisement.findFirst({
    where: scope ? { id: advertisementId, organizationId: scope } : { id: advertisementId, organizationId: null },
  });
  if (!ad) throw new HttpError(404, 'Course advertisement not found');
  await prisma.courseAdvertisement.delete({ where: { id: ad.id } });
}

export async function getPublishedRegistrationFields(organizationId: string, learnerCategory?: LearnerCategory) {
  return prisma.registrationFieldDefinition.findMany({
    where: {
      status: CustomizationStatus.PUBLISHED,
      enabled: true,
      OR: [
        { organizationId },
        { organizationId: null },
      ],
      ...(learnerCategory ? { AND: [{ OR: [{ learnerCategory: null }, { learnerCategory }] }] } : {}),
    },
    orderBy: [{ displayOrder: 'asc' }, { key: 'asc' }],
  });
}

export async function getRegistrationVisibleCourses(organizationId: string, learnerCategory: LearnerCategory) {
  const visibility = await prisma.registrationCourseVisibility.findMany({
    where: { organizationId, learnerCategory, enabled: true },
    include: {
      course: {
        select: {
          id: true,
          code: true,
          title: true,
          category: true,
          status: true,
          learnerCategory: true,
          eligibleLearnerCategories: true,
          registrationMonthlyFee: true,
        },
      },
    },
    orderBy: [{ displayOrder: 'asc' }, { course: { title: 'asc' } }],
  });
  return visibility
    .filter(({ course }) => course.status === 'PUBLISHED')
    .map(({ course }) => course);
}

export async function listActiveStudentAdvertisements(organizationId: string, learnerCategory: LearnerCategory) {
  const now = new Date();
  const advertisements = await prisma.courseAdvertisement.findMany({
    where: {
      status: CourseAdvertisementStatus.PUBLISHED,
      startAt: { lte: now },
      expiresAt: { gt: now },
      OR: [{ organizationId }, { organizationId: null }],
      AND: [{ OR: [{ audience: 'ALL' }, { audience: learnerCategory }] }],
    },
    include: {
      course: {
        select: {
          id: true,
          code: true,
          title: true,
          category: true,
          thumbnailUrl: true,
        },
      },
    },
    orderBy: [{ startAt: 'desc' }, { title: 'asc' }],
  });
  return advertisements.map(({ bannerStorageKey, ...advertisement }) => ({
    ...advertisement,
    bannerUrl: bannerStorageKey ? `/api/student/customization/advertisements/${advertisement.id}/banner` : null,
  }));
}

export async function getStudentAdvertisementBanner(
  organizationId: string,
  learnerCategory: LearnerCategory,
  advertisementId: string,
) {
  const now = new Date();
  const advertisement = await prisma.courseAdvertisement.findFirst({
    where: {
      id: advertisementId,
      status: CourseAdvertisementStatus.PUBLISHED,
      startAt: { lte: now },
      expiresAt: { gt: now },
      OR: [{ organizationId }, { organizationId: null }],
      AND: [{ OR: [{ audience: 'ALL' }, { audience: learnerCategory }] }],
    },
    select: { bannerStorageKey: true, bannerOriginalName: true },
  });
  if (!advertisement?.bannerStorageKey) throw new HttpError(404, 'Advertisement banner not found');
  const file = await localMediaStorage.open(advertisement.bannerStorageKey);
  return { ...file, filename: advertisement.bannerOriginalName ?? 'course-advertisement.jpg' };
}

export async function saveCustomRegistrationFiles(
  organizationId: string,
  studentProfileId: string,
  customFieldValues: Record<string, unknown>,
  files: Record<string, Express.Multer.File>,
) {
  const entries = Object.entries(files);
  if (!entries.length) return;
  const keys = entries.map(([key]) => key);
  const definitions = await prisma.registrationFieldDefinition.findMany({
    where: {
      organizationId,
      key: { in: keys },
      type: 'FILE_UPLOAD',
      status: CustomizationStatus.PUBLISHED,
      enabled: true,
    },
    select: { id: true, key: true },
  });
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  for (const [key, file] of entries) {
    const definition = byKey.get(key);
    if (!definition) throw new HttpError(400, `Unknown or unpublished file field: ${key}`);
    if (file.size > 5 * 1024 * 1024) throw new HttpError(413, `${key} file must be 5 MB or smaller`);
    const incoming = await localMediaStorage.createIncomingFile();
    await localMediaStorage.writeIncoming(Readable.from([file.buffer]), incoming.path, file.size);
    const extension = extname(file.originalname).toLowerCase();
    if (!['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'].includes(extension)) {
      await localMediaStorage.removeIncoming(incoming.path);
      throw new HttpError(415, `${key} must be PDF, JPG, PNG, DOC, or DOCX`);
    }
    const storageKey = await localMediaStorage.adoptIncoming(incoming.path, organizationId, studentProfileId, extension);
    await prisma.studentRegistrationFieldValue.upsert({
      where: {
        organizationId_studentProfileId_fieldDefinitionId: {
          organizationId,
          studentProfileId,
          fieldDefinitionId: definition.id,
        },
      },
      create: {
        organizationId,
        studentProfileId,
        fieldDefinitionId: definition.id,
        value: { storageKey, originalName: file.originalname.slice(0, 255), mimeType: file.mimetype, fileSize: file.size },
      },
      update: {
        value: { storageKey, originalName: file.originalname.slice(0, 255), mimeType: file.mimetype, fileSize: file.size },
      },
    });
  }
  void customFieldValues;
}

