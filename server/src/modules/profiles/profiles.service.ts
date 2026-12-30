import { isPlatformRole } from '../../utils/roles.js';
import bcrypt from 'bcrypt';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { decryptIdentifier, encryptIdentifier } from '../students/student-identifiers.crypto.js';
import { HttpError } from '../../utils/http-error.js';
import type { profilePasswordChangeSchema, profileUpdateSchema } from './profiles.schemas.js';
import type { z } from 'zod';

type ProfileInput = z.infer<typeof profileUpdateSchema>;
type PasswordChangeInput = z.infer<typeof profilePasswordChangeSchema>;

function maskAadhaar(encrypted: string | null) {
  if (!encrypted) return null;
  const lastFour = decryptIdentifier(encrypted).slice(-4);
  return `XXXX-XXXX-${lastFour}`;
}

function safeProfile<T extends { aadhaarEncrypted: string | null }>(user: T) {
  const { aadhaarEncrypted, ...profile } = user;
  return { ...profile, maskedAadhaar: maskAadhaar(aadhaarEncrypted) };
}

export async function getProfile(userId: string, role: Role, organizationId: string | null) {
  const user = await prisma.user.findFirst({
    where: { id: userId, role, organizationId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      aadhaarEncrypted: true,
      qualification: true,
      qualificationOther: true,
      organization: role === Role.ORG_ADMIN ? {
        select: { id: true, name: true, headName: true, contactNumber: true, email: true, address: true, profileCompleted: true },
      } : false,
    },
  });
  if (!user) throw new HttpError(404, 'Profile not found');
  return { ...safeProfile(user), organization: role === Role.ORG_ADMIN ? user.organization : null };
}

export async function updateProfile(
  userId: string,
  role: Role,
  organizationId: string | null,
  input: ProfileInput,
) {
  if (role === Role.ORG_ADMIN && (!organizationId || !input.organizationName)) {
    throw new HttpError(400, 'Organization details are required for this profile');
  }
  if (!isPlatformRole(role) && (input.aadhaarNumber || input.clearAadhaar || input.qualification !== undefined)) {
    throw new HttpError(403, 'Only Super Admin can update these profile fields');
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const currentUser = await tx.user.findFirst({
        where: { id: userId, role, organizationId },
        select: { id: true, email: true, passwordHash: true },
      });
      if (!currentUser) throw new HttpError(404, 'Profile not found');

      if (input.email !== currentUser.email) {
        if (!input.currentPassword || !(await bcrypt.compare(input.currentPassword, currentUser.passwordHash))) {
          throw new HttpError(400, 'Enter your current password to change your email');
        }
        const duplicate = await tx.user.findFirst({
          where: { id: { not: userId }, organizationId, email: input.email },
          select: { id: true },
        });
        if (duplicate) throw new HttpError(409, 'That email address is already in use');
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          name: input.name,
          email: input.email,
          phone: input.phone ?? null,
          address: input.address ?? null,
          ...(input.qualification !== undefined ? {
            qualification: input.qualification,
            qualificationOther: input.qualification === 'Other' ? input.qualificationOther ?? null : null,
          } : {}),
          ...(input.aadhaarNumber ? { aadhaarEncrypted: encryptIdentifier(input.aadhaarNumber) } : {}),
          ...(input.clearAadhaar ? { aadhaarEncrypted: null } : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          address: true,
          aadhaarEncrypted: true,
          qualification: true,
          qualificationOther: true,
        },
      });

      let organization = null;
      if (role === Role.ORG_ADMIN && organizationId) {
        organization = await tx.organization.update({
          where: { id: organizationId },
          data: {
            name: input.organizationName!,
            headName: input.name,
            contactNumber: input.phone ?? '',
            email: input.email,
            address: input.address ?? '',
            profileCompleted: true,
          },
          select: { id: true, name: true, headName: true, contactNumber: true, email: true, address: true, profileCompleted: true },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: 'PROFILE_UPDATED',
          targetType: role === Role.ORG_ADMIN ? 'OrganizationProfile' : 'SuperAdminProfile',
          targetId: role === Role.ORG_ADMIN ? organizationId! : userId,
          metadata: {
            changedFields: [
              'name', 'email', 'phone', 'address',
              ...(input.aadhaarNumber || input.clearAadhaar ? ['aadhaarNumber'] : []),
              ...(input.qualification !== undefined ? ['qualification'] : []),
              ...(organization ? ['organizationName'] : []),
            ],
          },
        },
      });
      return { ...safeProfile(user), organization };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'That email address is already in use');
    }
    throw error;
  }
}

export async function changeProfilePassword(
  userId: string,
  role: Role,
  organizationId: string | null,
  sessionId: string,
  input: PasswordChangeInput,
) {
  const user = await prisma.user.findFirst({
    where: { id: userId, role, organizationId },
    select: { id: true, passwordHash: true },
  });
  if (!user) throw new HttpError(404, 'Profile not found');
  if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    throw new HttpError(400, 'Current password is incorrect');
  }
  if (await bcrypt.compare(input.newPassword, user.passwordHash)) {
    throw new HttpError(400, 'Choose a password different from your current password');
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: userId, role, organizationId, passwordHash: user.passwordHash },
      data: { passwordHash, mustChangePassword: false },
    });
    if (updated.count !== 1) throw new HttpError(409, 'Your password changed in another session. Sign in again.');
    await tx.session.updateMany({
      where: { userId, organizationId, id: { not: sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: userId,
        action: 'PROFILE_PASSWORD_CHANGED',
        targetType: 'User',
        targetId: userId,
        metadata: { revokedOtherSessions: true },
      },
    });
  });
}
