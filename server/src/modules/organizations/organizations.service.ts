import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { AccountStatus, CourseStatus, OrganizationStatus, Prisma, Role, type Prisma as PrismaTypes } from '@prisma/client';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { organizationRegistrationSchema, superAdminCreateOrganizationSchema } from './organizations.schemas.js';

type RegistrationInput = z.infer<typeof organizationRegistrationSchema>;
type SuperAdminCreateOrganizationInput = z.infer<typeof superAdminCreateOrganizationSchema>;

const organizationFields = {
  id: true,
  name: true,
  description: true,
  profileCompleted: true,
  headName: true,
  contactNumber: true,
  email: true,
  address: true,
  city: true,
  state: true,
  country: true,
  registrationNumber: true,
  website: true,
  status: true,
  isDefault: true,
  rejectionReason: true,
  code: true,
  createdAt: true,
} as const;

function makeBaseSlug(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'organization';
}

async function uniqueCode(tx: PrismaTypes.TransactionClient, name: string): Promise<string> {
  const base = makeBaseSlug(name);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const code = attempt === 0 ? base : `${base}-${attempt + 1}`;
    if (!(await tx.organization.findFirst({ where: { code: { equals: code, mode: 'insensitive' } }, select: { id: true } }))) {
      return code;
    }
  }
  return `${base}-${randomBytes(2).toString('hex')}`;
}

async function createOrganizationCourses(
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
  actorId: string,
  input: SuperAdminCreateOrganizationInput['offeredCourses'],
) {
  const sourceIds = input.catalogCourseIds;
  if (new Set(sourceIds).size !== sourceIds.length) throw new HttpError(400, 'Selected catalog courses must be unique');
  const sources = sourceIds.length
    ? await tx.course.findMany({
      where: { id: { in: sourceIds }, status: CourseStatus.PUBLISHED },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        category: true,
        learnerCategory: true,
        eligibleLearnerCategories: true,
        plannedHours: true,
      },
    })
    : [];
  if (sources.length !== sourceIds.length) throw new HttpError(400, 'One or more selected catalog courses are unavailable');

  const names = new Set<string>();
  const assertUniqueName = (title: string, category: string) => {
    const key = `${category}:${title.trim().toLocaleLowerCase()}`;
    if (names.has(key)) throw new HttpError(400, 'Offered courses must not contain duplicate names in the same category');
    names.add(key);
  };
  for (const source of sources) {
    for (const category of source.eligibleLearnerCategories) assertUniqueName(source.title, category);
  }
  for (const course of input.customCourses) assertUniqueName(course.name, course.category);

  const startDate = new Date();
  startDate.setUTCHours(0, 0, 0, 0);
  const endDate = new Date(startDate);
  endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
  const makeCode = async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = `ORG-${randomBytes(8).toString('hex').toUpperCase()}`;
      if (!(await tx.course.findUnique({ where: { organizationId_code: { organizationId, code } }, select: { id: true } }))) {
        return code;
      }
    }
    throw new HttpError(503, 'Unable to generate a course code. Please try again.');
  };
  const courseData = [
    ...sources.map((source) => ({
      sourceId: source.id,
      title: source.title,
      description: source.description,
      category: source.category,
      learnerCategory: source.learnerCategory,
      eligibleLearnerCategories: source.eligibleLearnerCategories,
      plannedHours: source.plannedHours,
    })),
    ...input.customCourses.map((course) => ({
      sourceId: null,
      title: course.name,
      description: course.description || null,
      category: course.category,
      learnerCategory: course.category,
      eligibleLearnerCategories: [course.category],
      plannedHours: course.durationHours ?? 30,
    })),
  ];
  for (const course of courseData) {
    await tx.course.create({
      data: {
        organizationId,
        createdBySuperAdminId: actorId,
        catalogSourceId: course.sourceId,
        code: await makeCode(),
        title: course.title,
        description: course.description,
        category: course.category,
        learnerCategory: course.learnerCategory,
        eligibleLearnerCategories: course.eligibleLearnerCategories,
        plannedHours: course.plannedHours,
        startDate,
        endDate,
        status: CourseStatus.PUBLISHED,
      },
    });
  }
  return courseData.length;
}

export async function createOrganizationBySuperAdmin(input: SuperAdminCreateOrganizationInput, actorId: string) {
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    return await prisma.$transaction(async (tx) => {
      const duplicateCode = await tx.organization.findFirst({
        where: { code: { equals: input.organizationId, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicateCode) throw new HttpError(409, 'Organization ID is already in use');
      const organization = await tx.organization.create({
        data: {
          name: input.organizationName,
          code: input.organizationId,
          description: input.description,
          profileCompleted: false,
          headName: input.organizationName,
          contactNumber: 'Not provided',
          email: input.email,
          address: 'Not provided',
          city: 'Not provided',
          state: 'Not provided',
          country: 'Not provided',
          status: OrganizationStatus.ACTIVE,
        },
        select: organizationFields,
      });
      const admin = await tx.user.create({
        data: {
          organizationId: organization.id,
          email: input.email,
          passwordHash,
          name: input.organizationName,
          role: Role.ORG_ADMIN,
          status: AccountStatus.APPROVED,
        },
        select: { id: true, email: true, name: true, status: true },
      });
      const courseCount = await createOrganizationCourses(tx, organization.id, actorId, input.offeredCourses);
      await tx.auditLog.createMany({
        data: [
          {
            organizationId: organization.id,
            actorId,
            action: 'ORGANIZATION_CREATED_BY_SUPER_ADMIN',
            targetType: 'Organization',
            targetId: organization.id,
            metadata: { code: organization.code, adminUserId: admin.id, courseCount },
          },
          {
            organizationId: organization.id,
            actorId,
            action: 'ORG_ADMIN_ACCOUNT_CREATED',
            targetType: 'User',
            targetId: admin.id,
            metadata: { role: Role.ORG_ADMIN, source: 'SUPER_ADMIN_ORGANIZATION_CREATE' },
          },
        ],
      });
      return { organization, admin, courseCount };
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : String(error.meta?.target ?? '');
      if (target.toLowerCase().includes('code')) throw new HttpError(409, 'Organization ID is already in use');
      if (target.toLowerCase().includes('email')) throw new HttpError(409, 'Email is already in use');
      throw new HttpError(409, 'Organization ID or email is already in use');
    }
    throw error;
  }
}

export async function register(input: RegistrationInput, requireApproval = env.REQUIRE_ORG_APPROVAL) {
  if (input.makeDefault && requireApproval) {
    throw new HttpError(400, 'Pending organizations cannot be set as default before approval');
  }
  const adminPasswordHash = await bcrypt.hash(input.password, 12);
  try {
    return await prisma.$transaction(async (tx) => {
      if (input.makeDefault) {
        const existingDefault = await tx.organization.findFirst({
          where: { isDefault: true },
          select: { id: true },
        });
        if (existingDefault) {
          throw new HttpError(409, 'A default organization already exists. Ask a Super Admin to change it.');
        }
      }
      let code: string | null = null;
      if (!requireApproval) {
        if (input.organizationCode) {
          const existingCode = await tx.organization.findFirst({
            where: { code: { equals: input.organizationCode, mode: 'insensitive' } },
            select: { id: true },
          });
          if (existingCode) throw new HttpError(409, 'This organization code is already in use. Choose another code.');
          code = input.organizationCode.toLowerCase();
        } else {
          code = await uniqueCode(tx, input.organizationName);
        }
      }
      const organization = await tx.organization.create({
        data: {
          name: input.organizationName,
          code,
          headName: input.organizationHeadName,
          contactNumber: input.contactNumber,
          email: input.email,
          address: input.address,
          city: input.city,
          state: input.state,
          country: input.country,
          registrationNumber: input.registrationNumber || null,
          website: input.website || null,
          status: requireApproval ? OrganizationStatus.PENDING : OrganizationStatus.ACTIVE,
          isDefault: Boolean(input.makeDefault && !requireApproval),
          pendingAdminPasswordHash: requireApproval ? adminPasswordHash : null,
        },
        select: organizationFields,
      });
      let adminUserId: string | null = null;
      if (!requireApproval) {
        const admin = await tx.user.create({
          data: {
            organizationId: organization.id,
            email: input.email,
            name: input.organizationHeadName,
            phone: input.contactNumber,
            passwordHash: adminPasswordHash,
            role: Role.ORG_ADMIN,
            status: AccountStatus.APPROVED,
          },
          select: { id: true },
        });
        adminUserId = admin.id;
        await tx.auditLog.create({
          data: {
            organizationId: organization.id,
            action: 'ORG_ADMIN_ACCOUNT_CREATED',
            targetType: 'User',
            targetId: admin.id,
            metadata: { role: Role.ORG_ADMIN },
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          action: 'ORGANIZATION_REGISTERED',
          targetType: 'Organization',
          targetId: organization.id,
          metadata: { status: organization.status, code },
        },
      });
      return { ...organization, adminUserId };
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      throw new HttpError(409, 'An organization with this email is already registered');
    }
    throw error;
  }
}

export async function listOrganizations(search?: string) {
  const term = search?.trim();
  const organizations = await prisma.organization.findMany({
    where: {
      isSystem: false,
      ...(term ? {
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { headName: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } },
          { city: { contains: term, mode: 'insensitive' } },
          { country: { contains: term, mode: 'insensitive' } },
        ],
      } : {}),
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      headName: true,
      email: true,
      description: true,
      contactNumber: true,
      city: true,
      country: true,
      status: true,
      code: true,
      isDefault: true,
      isPlatformOwner: true,
      createdAt: true,
      _count: { select: { courses: true } },
      users: { select: { role: true } },
    },
  });
  const ratings = organizations.length
    ? await prisma.tutorReview.groupBy({
      by: ['organizationId'],
      where: { organizationId: { in: organizations.map(({ id }) => id) } },
      _avg: { rating: true },
      _count: { _all: true },
    })
    : [];
  const ratingByOrganization = new Map(ratings.map((rating) => [rating.organizationId, {
    averageRating: rating._avg.rating === null ? null : Math.round(rating._avg.rating * 10) / 10,
    reviewCount: rating._count._all,
  }]));
  return organizations.map(({ users, _count, ...organization }) => ({
    ...organization,
    counts: {
      students: users.filter(({ role }) => role === Role.STUDENT).length,
      tutors: users.filter(({ role }) => role === Role.TUTOR).length,
      courses: _count.courses,
    },
    tutorRating: ratingByOrganization.get(organization.id) ?? { averageRating: null, reviewCount: 0 },
  }));
}

export async function listPublicOrganizations() {
  const organizations = await prisma.organization.findMany({
    where: {
      status: OrganizationStatus.ACTIVE,
      isSystem: false,
      code: { not: null },
    },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      code: true,
      isDefault: true,
    },
  });
  const defaultOrganization = organizations.find((organization) => organization.isDefault) ?? null;
  return { organizations, defaultOrganization };
}

export async function setDefaultOrganization(organizationId: string, actorId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, code: true, status: true, isDefault: true, isSystem: true },
      });
      if (!organization) throw new HttpError(404, 'Organization not found');
      if (organization.isSystem) throw new HttpError(403, 'System organizations cannot be set as default');
      if (organization.status !== OrganizationStatus.ACTIVE) {
        throw new HttpError(400, 'Only active organizations can be set as the default organization');
      }
      if (organization.isDefault) return organization;

      const previousDefault = await tx.organization.findFirst({
        where: { isDefault: true },
        select: { id: true, name: true },
      });
      if (previousDefault) {
        await tx.organization.update({
          where: { id: previousDefault.id },
          data: { isDefault: false },
        });
        await tx.auditLog.create({
          data: {
            organizationId: previousDefault.id,
            actorId,
            action: 'DEFAULT_ORGANIZATION_UNSET',
            targetType: 'Organization',
            targetId: previousDefault.id,
            metadata: { newDefaultOrganizationId: organization.id },
          },
        });
      }

      const updated = await tx.organization.update({
        where: { id: organizationId },
        data: { isDefault: true },
        select: { id: true, name: true, code: true, isDefault: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: 'DEFAULT_ORGANIZATION_SET',
          targetType: 'Organization',
          targetId: organizationId,
          metadata: { previousDefaultOrganizationId: previousDefault?.id ?? null },
        },
      });
      return updated;
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'P2002' || error.code === 'P2034')) {
      throw new HttpError(409, 'Another default organization was set at the same time. Refresh and try again.');
    }
    throw error;
  }
}

export async function getPublicBrand(orgCode?: string) {
  const organization = orgCode
    ? await prisma.organization.findFirst({
      where: { code: { equals: orgCode, mode: 'insensitive' } },
      select: { name: true, isPlatformOwner: true, isSystem: true },
    })
    : null;
  const isPartner = organization !== null && (organization.isSystem || !organization.isPlatformOwner);
  const variant = isPartner ? 'PARTNER' : 'OWNER';
  if (!env.SHOW_PARTNER_ORG_NAME || organization?.isSystem) return { variant };
  return {
    variant,
    organizationName: isPartner ? organization.name : null,
  };
}

export async function setPlatformOwner(organizationId: string, actorId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, isPlatformOwner: true, isSystem: true },
      });
      if (!organization) throw new HttpError(404, 'Organization not found');
      if (organization.isSystem) throw new HttpError(403, 'System organizations cannot be made platform owners');
      if (organization.isPlatformOwner) return organization;

      const previousOwner = await tx.organization.findFirst({
        where: { isPlatformOwner: true },
        select: { id: true, name: true },
      });
      if (previousOwner) {
        await tx.organization.update({
          where: { id: previousOwner.id },
          data: { isPlatformOwner: false },
        });
        await tx.auditLog.create({
          data: {
            organizationId: previousOwner.id,
            actorId,
            action: 'PLATFORM_OWNER_UNSET',
            targetType: 'Organization',
            targetId: previousOwner.id,
            metadata: { newOwnerId: organization.id },
          },
        });
      }

      const updated = await tx.organization.update({
        where: { id: organizationId },
        data: { isPlatformOwner: true },
        select: { id: true, name: true, isPlatformOwner: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: 'PLATFORM_OWNER_SET',
          targetType: 'Organization',
          targetId: organizationId,
          metadata: { previousOwnerId: previousOwner?.id ?? null },
        },
      });
      return updated;
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'P2002' || error.code === 'P2034')) {
      throw new HttpError(409, 'Another platform owner was set at the same time. Refresh and try again.');
    }
    throw error;
  }
}

export async function getRatingSettings(organizationId: string) {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { ratingRequiresActivity: true, isSystem: true },
  });
  if (!organization) throw new HttpError(404, 'Organization not found');
  if (organization.isSystem) throw new HttpError(404, 'Organization not found');
  return organization;
}

export async function updateRatingSettings(organizationId: string, actorId: string, ratingRequiresActivity: boolean) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { isSystem: true },
    });
    if (!existing || existing.isSystem) throw new HttpError(404, 'Organization not found');
    const organization = await tx.organization.update({
      where: { id: organizationId },
      data: { ratingRequiresActivity },
      select: { ratingRequiresActivity: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'TUTOR_RATING_SETTINGS_UPDATED',
        targetType: 'Organization',
        targetId: organizationId,
        metadata: { ratingRequiresActivity },
      },
    });
    return organization;
  });
}

export async function approve(organizationId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.findUnique({ where: { id: organizationId } });
    if (!organization) throw new HttpError(404, 'Organization registration not found');
    if (organization.isSystem) throw new HttpError(404, 'Organization registration not found');
    if (organization.status !== OrganizationStatus.PENDING) throw new HttpError(409, 'This organization is no longer pending');
    if (!organization.pendingAdminPasswordHash) throw new HttpError(409, 'Organization registration is missing its administrator credentials');

    const code = await uniqueCode(tx, organization.name);
    const admin = await tx.user.create({
      data: {
        organizationId: organization.id,
        email: organization.email,
        name: organization.headName,
        phone: organization.contactNumber,
        passwordHash: organization.pendingAdminPasswordHash,
        role: Role.ORG_ADMIN,
        status: AccountStatus.APPROVED,
        approvedById: actorId,
        approvedAt: new Date(),
      },
      select: { id: true },
    });
    const updated = await tx.organization.updateMany({
      where: { id: organizationId, status: OrganizationStatus.PENDING },
      data: {
        code,
        status: OrganizationStatus.ACTIVE,
        pendingAdminPasswordHash: null,
        approvedById: actorId,
        approvedAt: new Date(),
        rejectionReason: null,
      },
    });
    if (updated.count !== 1) throw new HttpError(409, 'This organization is no longer pending');
    await tx.auditLog.createMany({
      data: [
        {
          organizationId,
          actorId,
          action: 'ORGANIZATION_APPROVED',
          targetType: 'Organization',
          targetId: organizationId,
          metadata: { code },
        },
        {
          organizationId,
          actorId,
          action: 'ORG_ADMIN_ACCOUNT_CREATED',
          targetType: 'User',
          targetId: admin.id,
          metadata: { role: Role.ORG_ADMIN },
        },
      ],
    });
    return {
      id: organization.id,
      name: organization.name,
      code,
      status: OrganizationStatus.ACTIVE,
      adminUserId: admin.id,
    };
  });
}

export async function reject(organizationId: string, actorId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true, isSystem: true },
    });
    if (!organization) throw new HttpError(404, 'Organization registration not found');
    if (organization.isSystem) throw new HttpError(404, 'Organization registration not found');
    if (organization.status !== OrganizationStatus.PENDING) throw new HttpError(409, 'This organization is no longer pending');
    const updated = await tx.organization.updateMany({
      where: { id: organizationId, status: OrganizationStatus.PENDING },
      data: {
        status: OrganizationStatus.REJECTED,
        rejectionReason: reason,
        pendingAdminPasswordHash: null,
      },
    });
    if (updated.count !== 1) throw new HttpError(409, 'This organization is no longer pending');
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'ORGANIZATION_REJECTED',
        targetType: 'Organization',
        targetId: organizationId,
        metadata: { reason },
      },
    });
    return { id: organizationId, status: OrganizationStatus.REJECTED, rejectionReason: reason };
  });
}

export async function suspend(organizationId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true, isSystem: true },
    });
    if (!organization) throw new HttpError(404, 'Organization not found');
    if (organization.isSystem) throw new HttpError(404, 'Organization not found');
    if (organization.status !== OrganizationStatus.ACTIVE && organization.status !== OrganizationStatus.APPROVED) {
      throw new HttpError(409, 'Only an active organization can be suspended');
    }
    await tx.organization.update({
      where: { id: organizationId },
      data: { status: OrganizationStatus.SUSPENDED },
    });
    await tx.session.updateMany({
      where: { organizationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'ORGANIZATION_SUSPENDED',
        targetType: 'Organization',
        targetId: organizationId,
        metadata: {},
      },
    });
    return { id: organizationId, status: OrganizationStatus.SUSPENDED };
  });
}

export async function reactivate(organizationId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true, isSystem: true },
    });
    if (!organization) throw new HttpError(404, 'Organization not found');
    if (organization.isSystem) throw new HttpError(404, 'Organization not found');
    if (organization.status !== OrganizationStatus.SUSPENDED) {
      throw new HttpError(409, 'Only a suspended organization can be reactivated');
    }
    await tx.organization.update({
      where: { id: organizationId },
      data: { status: OrganizationStatus.ACTIVE },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'ORGANIZATION_REACTIVATED',
        targetType: 'Organization',
        targetId: organizationId,
        metadata: {},
      },
    });
    return { id: organizationId, status: OrganizationStatus.ACTIVE };
  });
}
