import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

function generateTemporaryPassword(): string {
  const bytes = crypto.randomBytes(9).toString('base64url');
  return `Jll!${bytes}9a`;
}

const adminSelect = {
  id: true,
  name: true,
  username: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  isActive: true,
  mustChangePassword: true,
  organizationId: true,
  createdAt: true,
  organization: {
    select: { id: true, name: true, code: true, status: true },
  },
} as const;

export async function listPlatformAndOrgAdmins(organizationIdFilter?: string) {
  const [companyUsers, orgAdmins, organizations] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: [Role.SUPER_ADMIN, Role.COMPANY_ADMIN] }, organizationId: null },
      select: adminSelect,
      orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.user.findMany({
      where: {
        role: Role.ORG_ADMIN,
        ...(organizationIdFilter ? { organizationId: organizationIdFilter } : {}),
      },
      select: adminSelect,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.organization.findMany({
      where: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  return {
    superAdmins: companyUsers.filter((u) => u.role === Role.SUPER_ADMIN),
    companyAdmins: companyUsers.filter((u) => u.role === Role.COMPANY_ADMIN),
    orgAdmins,
    organizations,
  };
}

export async function createPlatformOrOrgAdmin(
  actorId: string,
  input: {
    role: 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'ORG_ADMIN';
    name: string;
    email: string;
    username?: string;
    phone?: string;
    organizationId?: string;
  },
) {
  const email = input.email.toLowerCase();
  const username = input.username?.trim() || null;

  if (input.role === 'ORG_ADMIN') {
    if (!input.organizationId) throw new HttpError(400, 'Organization is required when creating an Organization Admin');
    const org = await prisma.organization.findFirst({
      where: {
        id: input.organizationId,
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true, name: true, code: true },
    });
    if (!org) throw new HttpError(404, 'Active organization not found');

    const existing = await prisma.user.findFirst({
      where: { organizationId: org.id, email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) throw new HttpError(409, 'An account with this email already exists in that organization');
  } else {
    const existingPlatform = await prisma.user.findFirst({
      where: {
        organizationId: null,
        OR: [
          { email: { equals: email, mode: 'insensitive' } },
          ...(username ? [{ username: { equals: username, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: { id: true },
    });
    if (existingPlatform) throw new HttpError(409, 'A Company Admin or Super Admin with this email or username already exists');
  }

  if (username) {
    const existingUsername = await prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existingUsername) throw new HttpError(409, 'Username is already taken');
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId: input.role === 'ORG_ADMIN' ? input.organizationId! : null,
        role: input.role,
        name: input.name,
        email,
        username: input.role === 'ORG_ADMIN' ? null : username,
        phone: input.phone ?? null,
        passwordHash,
        status: AccountStatus.APPROVED,
        isActive: true,
        mustChangePassword: true,
        approvedById: actorId,
        approvedAt: new Date(),
      },
      select: adminSelect,
    });

    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId,
        action: 'SUPER_ADMIN_CREATED_ADMIN',
        targetType: 'USER',
        targetId: user.id,
        metadata: { role: user.role, email: user.email, username: user.username },
      },
    });

    return user;
  });

  return { admin: created, temporaryPassword };
}

export async function updatePlatformOrOrgAdminStatus(actorId: string, adminId: string, active: boolean) {
  if (actorId === adminId) {
    throw new HttpError(400, 'You cannot suspend or deactivate your own account');
  }

  const target = await prisma.user.findUnique({
    where: { id: adminId },
    select: { id: true, role: true, organizationId: true, email: true },
  });
  if (!target || (target.role !== Role.SUPER_ADMIN && target.role !== Role.COMPANY_ADMIN && target.role !== Role.ORG_ADMIN)) {
    throw new HttpError(404, 'Admin account not found');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: adminId },
      data: {
        isActive: active,
        status: active ? AccountStatus.APPROVED : AccountStatus.SUSPENDED,
      },
      select: adminSelect,
    });

    if (!active) {
      await tx.session.deleteMany({ where: { userId: adminId } });
    }

    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId,
        action: active ? 'SUPER_ADMIN_REACTIVATED_ADMIN' : 'SUPER_ADMIN_SUSPENDED_ADMIN',
        targetType: 'USER',
        targetId: user.id,
        metadata: { role: user.role, email: user.email, active },
      },
    });

    return user;
  });

  return updated;
}

export async function listOrgCoAdmins(organizationId: string) {
  return prisma.user.findMany({
    where: { organizationId, role: Role.ORG_ADMIN },
    select: adminSelect,
    orderBy: { createdAt: 'asc' },
  });
}

export async function createOrgCoAdmin(
  actorId: string,
  organizationId: string,
  input: { name: string; email: string; phone?: string },
) {
  const email = input.email.toLowerCase();
  const existing = await prisma.user.findFirst({
    where: { organizationId, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (existing) throw new HttpError(409, 'An account with this email already exists in your organization');

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId,
        role: Role.ORG_ADMIN,
        name: input.name,
        email,
        phone: input.phone ?? null,
        passwordHash,
        status: AccountStatus.APPROVED,
        isActive: true,
        mustChangePassword: true,
        approvedById: actorId,
        approvedAt: new Date(),
      },
      select: adminSelect,
    });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'ORG_ADMIN_CREATED_CO_ADMIN',
        targetType: 'USER',
        targetId: user.id,
        metadata: { email: user.email },
      },
    });

    return user;
  });

  return { admin: created, temporaryPassword };
}

export async function updateOrgCoAdminStatus(
  actorId: string,
  organizationId: string,
  adminId: string,
  active: boolean,
) {
  if (actorId === adminId) {
    throw new HttpError(400, 'You cannot suspend your own account');
  }

  const target = await prisma.user.findFirst({
    where: { id: adminId, organizationId, role: Role.ORG_ADMIN },
    select: { id: true, email: true },
  });
  if (!target) throw new HttpError(404, 'Organization Admin account not found');

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: adminId },
      data: {
        isActive: active,
        status: active ? AccountStatus.APPROVED : AccountStatus.SUSPENDED,
      },
      select: adminSelect,
    });

    if (!active) {
      await tx.session.deleteMany({ where: { userId: adminId } });
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: active ? 'ORG_ADMIN_REACTIVATED_CO_ADMIN' : 'ORG_ADMIN_SUSPENDED_CO_ADMIN',
        targetType: 'USER',
        targetId: user.id,
        metadata: { email: user.email, active },
      },
    });

    return user;
  });
}

export async function resetOrgUserPassword(actorId: string, organizationId: string, targetUserId: string) {
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, organizationId },
    select: { id: true, email: true, role: true },
  });
  if (!target) throw new HttpError(404, 'User not found in your organization');

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: targetUserId },
      data: { passwordHash, mustChangePassword: true },
    });
    await tx.session.deleteMany({ where: { userId: targetUserId } });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'ORG_ADMIN_RESET_USER_PASSWORD',
        targetType: 'USER',
        targetId: targetUserId,
        metadata: { email: target.email, role: target.role },
      },
    });
  });

  return { userId: target.id, email: target.email, temporaryPassword };
}
