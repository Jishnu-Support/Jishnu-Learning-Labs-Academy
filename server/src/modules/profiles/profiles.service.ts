import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

type ProfileInput = {
  name: string;
  phone: string;
  email: string;
  address: string;
  organizationName?: string;
};

export async function getProfile(userId: string, role: Role) {
  const user = await prisma.user.findFirst({
    where: { id: userId, role },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      organization: role === Role.ORG_ADMIN ? {
        select: { id: true, name: true, headName: true, contactNumber: true, email: true, address: true },
      } : false,
    },
  });
  if (!user) throw new HttpError(404, 'Profile not found');
  return user;
}

export async function updateProfile(userId: string, role: Role, organizationId: string | null, input: ProfileInput) {
  if (role === Role.ORG_ADMIN && (!organizationId || !input.organizationName)) {
    throw new HttpError(400, 'Organization details are required for this profile');
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { name: input.name, email: input.email, phone: input.phone, address: input.address },
        select: { id: true, name: true, email: true, phone: true, address: true },
      });
      let organization = null;
      if (role === Role.ORG_ADMIN && organizationId) {
        organization = await tx.organization.update({
          where: { id: organizationId },
          data: {
            name: input.organizationName!,
            headName: input.name,
            contactNumber: input.phone,
            email: input.email,
            address: input.address,
          },
          select: { id: true, name: true, headName: true, contactNumber: true, email: true, address: true },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: 'PROFILE_UPDATED',
          targetType: role === Role.ORG_ADMIN ? 'OrganizationProfile' : 'SuperAdminProfile',
          targetId: role === Role.ORG_ADMIN ? organizationId! : userId,
          metadata: { changedFields: ['name', 'email', 'phone', 'address', ...(organization ? ['organizationName'] : [])] },
        },
      });
      return { ...user, organization };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'That email address is already in use');
    }
    throw error;
  }
}
