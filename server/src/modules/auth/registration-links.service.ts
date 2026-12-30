import { isPlatformRole } from '../../utils/roles.js';
import { createHash, randomBytes } from 'node:crypto';
import {
  AccountStatus,
  OrganizationStatus,
  Prisma,
  RegistrationLinkSource,
  Role,
  TutorLinkStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateReferralCode(prefix = 'REF'): string {
  return `${prefix}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function ensureTutorReferralCode(tutorProfileId: string): Promise<string> {
  const existing = await prisma.tutorProfile.findUnique({
    where: { id: tutorProfileId },
    select: { id: true, referralCode: true },
  });
  if (!existing) throw new HttpError(404, 'Tutor profile not found');
  if (existing.referralCode) return existing.referralCode;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateReferralCode('TUTREF');
    try {
      const updated = await prisma.tutorProfile.update({
        where: { id: tutorProfileId },
        data: { referralCode: code },
        select: { referralCode: true },
      });
      if (updated.referralCode) return updated.referralCode;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'P2002')) throw error;
    }
  }
  throw new HttpError(503, 'Unable to generate a referral code');
}

export async function getDefaultActiveOrganization() {
  const org = await prisma.organization.findFirst({
    where: {
      isSystem: false,
      status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      OR: [{ isDefault: true }, { isPlatformOwner: true }],
    },
    orderBy: [{ isDefault: 'desc' }, { isPlatformOwner: 'desc' }],
    select: { id: true, code: true, name: true, currency: true, isDefault: true },
  });
  return org;
}

export async function resolvePublicInvite(token: string) {
  const tokenHash = hashToken(token.trim());
  const invite = await prisma.registrationInvite.findUnique({
    where: { tokenHash },
    include: {
      organization: { select: { id: true, name: true, code: true, status: true, isSystem: true, currency: true } },
      tutorProfile: {
        select: {
          id: true,
          tutorId: true,
          referralCode: true,
          user: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!invite || invite.revokedAt) throw new HttpError(404, 'Invitation link is invalid or has been revoked');
  if (invite.expiresAt && invite.expiresAt <= new Date()) throw new HttpError(410, 'Invitation link has expired');
  if (invite.maxUses !== null && invite.usedCount >= invite.maxUses) {
    throw new HttpError(410, 'Invitation link has reached its maximum uses');
  }
  if (
    invite.organization.isSystem
    || (invite.organization.status !== OrganizationStatus.ACTIVE && invite.organization.status !== OrganizationStatus.APPROVED)
  ) {
    throw new HttpError(403, 'This organization is not currently accepting registrations');
  }
  return invite;
}

export async function createRegistrationInvite(input: {
  actorId: string;
  actorRole: Role;
  organizationId: string;
  targetRole: Role;
  maxUses?: number;
  expiresInDays?: number;
}) {
  if (input.actorRole === Role.TUTOR && input.targetRole !== Role.STUDENT) {
    throw new HttpError(403, 'Tutors can only create student invitation links');
  }
  if (input.actorRole !== Role.ORG_ADMIN && !isPlatformRole(input.actorRole) && input.actorRole !== Role.TUTOR) {
    throw new HttpError(403, 'You do not have permission to create invitation links');
  }
  let tutorProfileId: string | null = null;
  if (input.actorRole === Role.TUTOR) {
    const profile = await prisma.tutorProfile.findFirst({
      where: { userId: input.actorId, organizationId: input.organizationId },
      select: { id: true },
    });
    if (!profile) throw new HttpError(403, 'Tutor profile is not linked to this organization');
    tutorProfileId = profile.id;
    await ensureTutorReferralCode(profile.id);
  }
  const rawToken = randomBytes(24).toString('base64url');
  const expiresAt = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000) : null;
  const invite = await prisma.registrationInvite.create({
    data: {
      tokenHash: hashToken(rawToken),
      organizationId: input.organizationId,
      targetRole: input.targetRole,
      createdByUserId: input.actorId,
      tutorProfileId,
      maxUses: input.maxUses ?? null,
      expiresAt,
    },
    select: {
      id: true,
      targetRole: true,
      maxUses: true,
      usedCount: true,
      expiresAt: true,
      createdAt: true,
    },
  });
  await prisma.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: 'REGISTRATION_INVITE_CREATED',
      targetType: 'RegistrationInvite',
      targetId: invite.id,
      metadata: { targetRole: input.targetRole, maxUses: input.maxUses ?? null },
    },
  });
  const path = input.targetRole === Role.TUTOR ? '/tutor/register' : '/student/register';
  return { ...invite, token: rawToken, invitePath: `${path}?invite=${encodeURIComponent(rawToken)}` };
}

export async function listRegistrationInvites(input: {
  actorId: string;
  actorRole: Role;
  organizationId: string;
}) {
  const where: Prisma.RegistrationInviteWhereInput = {
    organizationId: input.organizationId,
    ...(input.actorRole === Role.TUTOR ? { createdByUserId: input.actorId } : {}),
  };
  const [invites, tutorProfile] = await Promise.all([
    prisma.registrationInvite.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        targetRole: true,
        maxUses: true,
        usedCount: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        createdByUser: { select: { id: true, name: true, role: true } },
      },
    }),
    input.actorRole === Role.TUTOR
      ? prisma.tutorProfile.findFirst({
        where: { userId: input.actorId, organizationId: input.organizationId },
        select: { id: true, referralCode: true },
      })
      : Promise.resolve(null),
  ]);
  const referralCode = tutorProfile
    ? tutorProfile.referralCode ?? await ensureTutorReferralCode(tutorProfile.id)
    : null;
  return { invites, referralCode };
}

export async function revokeRegistrationInvite(input: {
  inviteId: string;
  actorId: string;
  actorRole: Role;
  organizationId: string;
}) {
  const invite = await prisma.registrationInvite.findFirst({
    where: {
      id: input.inviteId,
      organizationId: input.organizationId,
      ...(input.actorRole === Role.TUTOR ? { createdByUserId: input.actorId } : {}),
    },
  });
  if (!invite) throw new HttpError(404, 'Invitation link not found');
  if (invite.revokedAt) return invite;
  return prisma.registrationInvite.update({
    where: { id: invite.id },
    data: { revokedAt: new Date() },
    select: { id: true, revokedAt: true },
  });
}

export async function listTutorOrganizationLinks(tutorUserId: string) {
  return prisma.tutorOrganizationLink.findMany({
    where: { tutorUserId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      tutorCode: true,
      status: true,
      linkSource: true,
      approvedAt: true,
      createdAt: true,
      organization: { select: { id: true, name: true, code: true, isDefault: true, status: true } },
    },
  });
}

export async function requestTutorOrganizationLink(input: {
  tutorUserId: string;
  organizationId?: string;
  organizationCode?: string;
  inviteToken?: string;
}) {
  const tutorUser = await prisma.user.findUnique({
    where: { id: input.tutorUserId },
    select: { id: true, role: true, organizationId: true, name: true, email: true },
  });
  if (!tutorUser || tutorUser.role !== Role.TUTOR) throw new HttpError(403, 'Tutor account required');

  let targetOrgId = input.organizationId;
  let linkSource: RegistrationLinkSource = RegistrationLinkSource.DROPDOWN;
  let autoApprove = false;
  let inviteId: string | null = null;

  if (input.inviteToken) {
    const invite = await resolvePublicInvite(input.inviteToken);
    if (invite.targetRole !== Role.TUTOR) throw new HttpError(400, 'This invitation link is not for tutor linking');
    targetOrgId = invite.organization.id;
    linkSource = RegistrationLinkSource.INVITE;
    autoApprove = true;
    inviteId = invite.id;
  } else if (input.organizationCode) {
    const org = await prisma.organization.findFirst({
      where: {
        code: { equals: input.organizationCode.trim(), mode: 'insensitive' },
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true },
    });
    if (!org) throw new HttpError(404, 'Active organization not found for this code');
    targetOrgId = org.id;
    linkSource = RegistrationLinkSource.REFERRAL_CODE;
  } else if (targetOrgId) {
    const org = await prisma.organization.findFirst({
      where: {
        id: targetOrgId,
        isSystem: false,
        status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] },
      },
      select: { id: true },
    });
    if (!org) throw new HttpError(404, 'Active organization not found');
  } else {
    throw new HttpError(400, 'Select an organization, enter an organization code, or provide an invitation link');
  }

  const existing = await prisma.tutorOrganizationLink.findUnique({
    where: { tutorUserId_organizationId: { tutorUserId: tutorUser.id, organizationId: targetOrgId } },
  });
  if (existing && existing.status === TutorLinkStatus.APPROVED) {
    throw new HttpError(409, 'You are already linked to this organization');
  }

  return prisma.$transaction(async (tx) => {
    const tutorCode = autoApprove ? (existing?.tutorCode ?? `TUT-${randomBytes(4).toString('hex').toUpperCase()}`) : existing?.tutorCode ?? null;
    const link = existing
      ? await tx.tutorOrganizationLink.update({
        where: { id: existing.id },
        data: {
          status: autoApprove ? TutorLinkStatus.APPROVED : TutorLinkStatus.PENDING,
          linkSource,
          tutorCode,
          approvedAt: autoApprove ? new Date() : null,
        },
        select: {
          id: true,
          tutorCode: true,
          status: true,
          linkSource: true,
          organization: { select: { id: true, name: true, code: true, isDefault: true } },
        },
      })
      : await tx.tutorOrganizationLink.create({
        data: {
          tutorUserId: tutorUser.id,
          organizationId: targetOrgId,
          tutorCode,
          status: autoApprove ? TutorLinkStatus.APPROVED : TutorLinkStatus.PENDING,
          linkSource,
          approvedAt: autoApprove ? new Date() : null,
        },
        select: {
          id: true,
          tutorCode: true,
          status: true,
          linkSource: true,
          organization: { select: { id: true, name: true, code: true, isDefault: true } },
        },
      });

    if (inviteId) {
      await tx.registrationInvite.update({
        where: { id: inviteId },
        data: { usedCount: { increment: 1 } },
      });
    }
    if (autoApprove && !tutorUser.organizationId) {
      await tx.user.update({
        where: { id: tutorUser.id },
        data: { organizationId: targetOrgId, status: AccountStatus.APPROVED },
      });
    }
    if (autoApprove) {
      await ensureTutorProfileForOrg(tx, tutorUser.id, targetOrgId, tutorCode ?? `TUT-${randomBytes(4).toString('hex').toUpperCase()}`);
    }
    await tx.auditLog.create({
      data: {
        organizationId: targetOrgId,
        actorId: tutorUser.id,
        action: autoApprove ? 'TUTOR_ORG_LINK_APPROVED' : 'TUTOR_ORG_LINK_REQUESTED',
        targetType: 'TutorOrganizationLink',
        targetId: link.id,
        metadata: { linkSource },
      },
    });
    return link;
  });
}

async function ensureTutorProfileForOrg(
  tx: Prisma.TransactionClient,
  tutorUserId: string,
  organizationId: string,
  tutorCode: string,
) {
  const existingProfile = await tx.tutorProfile.findUnique({
    where: { userId: tutorUserId },
    select: { id: true },
  });
  if (!existingProfile) {
    await tx.tutorProfile.create({
      data: {
        organizationId,
        userId: tutorUserId,
        tutorId: tutorCode,
        referralCode: generateReferralCode('TUTREF'),
      },
    });
  }
}

export async function activateTutorOrganizationLink(tutorUserId: string, linkId: string) {
  const link = await prisma.tutorOrganizationLink.findFirst({
    where: { id: linkId, tutorUserId, status: TutorLinkStatus.APPROVED },
    select: {
      id: true,
      organizationId: true,
      tutorCode: true,
      organization: { select: { id: true, name: true, code: true, status: true } },
    },
  });
  if (!link) throw new HttpError(404, 'Approved organization link not found');
  if (link.organization.status !== OrganizationStatus.ACTIVE && link.organization.status !== OrganizationStatus.APPROVED) {
    throw new HttpError(403, 'This organization is not active');
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: tutorUserId },
      data: { organizationId: link.organizationId },
    });
    await ensureTutorProfileForOrg(
      tx,
      tutorUserId,
      link.organizationId,
      link.tutorCode ?? `TUT-${randomBytes(4).toString('hex').toUpperCase()}`,
    );
  });
  return link;
}

export async function listOrgTutorLinks(organizationId: string) {
  return prisma.tutorOrganizationLink.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      tutorCode: true,
      status: true,
      linkSource: true,
      createdAt: true,
      approvedAt: true,
      tutorUser: { select: { id: true, name: true, email: true, phone: true, qualification: true } },
    },
  });
}

export async function decideOrgTutorLink(input: {
  organizationId: string;
  linkId: string;
  actorId: string;
  approve: boolean;
}) {
  const link = await prisma.tutorOrganizationLink.findFirst({
    where: { id: input.linkId, organizationId: input.organizationId },
    include: { tutorUser: { select: { id: true, organizationId: true } } },
  });
  if (!link) throw new HttpError(404, 'Tutor link request not found');

  return prisma.$transaction(async (tx) => {
    const tutorCode = input.approve ? (link.tutorCode ?? `TUT-${randomBytes(4).toString('hex').toUpperCase()}`) : link.tutorCode;
    const updated = await tx.tutorOrganizationLink.update({
      where: { id: link.id },
      data: {
        status: input.approve ? TutorLinkStatus.APPROVED : TutorLinkStatus.REJECTED,
        tutorCode,
        approvedById: input.actorId,
        approvedAt: new Date(),
      },
      select: { id: true, status: true, tutorCode: true },
    });
    if (input.approve) {
      if (!link.tutorUser.organizationId) {
        await tx.user.update({
          where: { id: link.tutorUser.id },
          data: { organizationId: input.organizationId, status: AccountStatus.APPROVED },
        });
      }
      await ensureTutorProfileForOrg(tx, link.tutorUser.id, input.organizationId, tutorCode!);
    }
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorId: input.actorId,
        action: input.approve ? 'TUTOR_ORG_LINK_APPROVED' : 'TUTOR_ORG_LINK_REJECTED',
        targetType: 'TutorOrganizationLink',
        targetId: link.id,
        metadata: { tutorUserId: link.tutorUser.id },
      },
    });
    return updated;
  });
}
