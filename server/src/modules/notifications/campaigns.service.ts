import { isPlatformRole } from '../../utils/roles.js';
import {
  NotificationAudience, NotificationCampaignStatus, NotificationType, OrganizationStatus, Role,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { createNotificationRows, emitNotificationEvent } from './notifications.service.js';

export type Actor = { userId: string; role: Role; organizationId: string | null };
type CampaignInput = {
  title: string;
  body: string;
  type: NotificationType;
  audience: NotificationAudience;
  organizationId?: string | null;
  status: NotificationCampaignStatus;
  scheduledAt?: string | null;
};

function scope(actor: Actor) {
  if (actor.role === Role.ORG_ADMIN) {
    if (!actor.organizationId) throw new HttpError(403, 'An organization-scoped account is required');
    return actor.organizationId;
  }
  if (!isPlatformRole(actor.role)) throw new HttpError(403, 'Administrator access is required');
  return undefined;
}

function campaignWhere(actor: Actor): Prisma.NotificationCampaignWhereInput {
  const organizationId = scope(actor);
  return organizationId === undefined ? {} : { organizationId };
}

function audienceRoles(audience: NotificationAudience) {
  return audience === NotificationAudience.STUDENTS
    ? [Role.STUDENT]
    : audience === NotificationAudience.TUTORS
      ? [Role.TUTOR]
      : [Role.ORG_ADMIN, Role.STUDENT, Role.TUTOR];
}

async function campaignById(actor: Actor, id: string) {
  const campaign = await prisma.notificationCampaign.findFirst({
    where: { id, ...campaignWhere(actor) },
  });
  if (!campaign) throw new HttpError(404, 'Notification campaign not found');
  return campaign;
}

async function validateTarget(actor: Actor, organizationId: string | null) {
  if (actor.role === Role.ORG_ADMIN && organizationId !== actor.organizationId) {
    throw new HttpError(403, 'You can only publish notifications to your organization');
  }
  if (organizationId) {
    const organization = await prisma.organization.findFirst({
      where: { id: organizationId, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
      select: { id: true },
    });
    if (!organization) throw new HttpError(404, 'Active organization not found');
  }
}

async function deliverCampaign(campaignId: string) {
  const result = await prisma.$transaction(async (tx) => {
    const campaign = await tx.notificationCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new HttpError(404, 'Notification campaign not found');
    const users = await tx.user.findMany({
      where: {
        role: { in: audienceRoles(campaign.audience) },
        status: 'APPROVED',
        isActive: true,
        ...(campaign.organizationId ? { organizationId: campaign.organizationId } : { organizationId: { not: null } }),
        organization: { is: { status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } } },
      },
      select: { id: true, organizationId: true },
    });
    const recipients = new Map<string, string[]>();
    for (const user of users) {
      if (!user.organizationId) continue;
      recipients.set(user.organizationId, [...(recipients.get(user.organizationId) ?? []), user.id]);
    }

    const delivered: Array<{ organizationId: string; userIds: string[] }> = [];
    for (const [organizationId, userIds] of recipients) {
      const rows = await createNotificationRows(tx, organizationId, userIds, {
        type: campaign.type,
        title: campaign.title,
        body: campaign.body,
        dedupeKey: `campaign:${campaign.id}`,
      });
      if (rows.userIds.length) delivered.push({ organizationId, userIds: rows.userIds });
    }
    const published = await tx.notificationCampaign.update({
      where: { id: campaign.id },
      data: {
        status: NotificationCampaignStatus.PUBLISHED,
        publishedAt: campaign.publishedAt ?? new Date(),
        scheduledAt: null,
      },
    });
    return { campaign: published, delivered };
  });
  for (const group of result.delivered) {
    for (const userId of group.userIds) {
      emitNotificationEvent(group.organizationId, userId, {
        campaignId: result.campaign.id,
        type: result.campaign.type,
      });
    }
  }
  return result.campaign;
}

export async function listCampaigns(actor: Actor) {
  scope(actor);
  return prisma.notificationCampaign.findMany({
    where: campaignWhere(actor),
    include: { organization: { select: { id: true, name: true } } },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  });
}

export async function listOrganizations(actor: Actor) {
  if (!isPlatformRole(actor.role)) throw new HttpError(403, 'Only Super Admin can target an organization');
  return prisma.organization.findMany({
    where: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}

export async function createCampaign(actor: Actor, input: CampaignInput) {
  scope(actor);
  const organizationId = actor.role === Role.ORG_ADMIN
    ? actor.organizationId
    : input.organizationId ?? null;
  await validateTarget(actor, organizationId);
  const campaign = await prisma.$transaction(async (tx) => {
    const created = await tx.notificationCampaign.create({
      data: {
        organizationId,
        createdById: actor.userId,
        title: input.title,
        body: input.body,
        type: input.type,
        audience: input.audience,
        status: input.status === NotificationCampaignStatus.PUBLISHED ? NotificationCampaignStatus.DRAFT : input.status,
        scheduledAt: input.status === NotificationCampaignStatus.SCHEDULED && input.scheduledAt
          ? new Date(input.scheduledAt)
          : null,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: actor.userId,
        action: 'NOTIFICATION_CAMPAIGN_CREATED',
        targetType: 'NotificationCampaign',
        targetId: created.id,
        metadata: { audience: created.audience, status: input.status },
      },
    });
    return created;
  });
  if (input.status === NotificationCampaignStatus.PUBLISHED) return deliverCampaign(campaign.id);
  return campaign;
}

export async function updateCampaign(actor: Actor, id: string, input: Partial<CampaignInput>) {
  const current = await campaignById(actor, id);
  const targetOrganizationId = actor.role === Role.ORG_ADMIN
    ? actor.organizationId
    : input.organizationId === undefined ? current.organizationId : input.organizationId;
  await validateTarget(actor, targetOrganizationId ?? null);
  if (current.status === NotificationCampaignStatus.PUBLISHED &&
      ((input.audience && input.audience !== current.audience) ||
       (input.organizationId !== undefined && input.organizationId !== current.organizationId))) {
    throw new HttpError(409, 'Published campaign audience and organization cannot be changed');
  }
  const nextStatus = input.status ?? current.status;
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.notificationCampaign.update({
      where: { id: current.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.audience !== undefined ? { audience: input.audience } : {}),
        organizationId: targetOrganizationId ?? null,
        status: current.status === NotificationCampaignStatus.PUBLISHED
          ? NotificationCampaignStatus.PUBLISHED
          : nextStatus === NotificationCampaignStatus.PUBLISHED
            ? NotificationCampaignStatus.DRAFT
            : nextStatus,
        scheduledAt: nextStatus === NotificationCampaignStatus.SCHEDULED && input.scheduledAt
          ? new Date(input.scheduledAt)
          : nextStatus === NotificationCampaignStatus.SCHEDULED
            ? current.scheduledAt
            : null,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: targetOrganizationId ?? null,
        actorId: actor.userId,
        action: 'NOTIFICATION_CAMPAIGN_UPDATED',
        targetType: 'NotificationCampaign',
        targetId: result.id,
        metadata: { status: result.status },
      },
    });
    return result;
  });
  if (current.status === NotificationCampaignStatus.PUBLISHED) {
    await prisma.notification.updateMany({
      where: { dedupeKey: `campaign:${current.id}` },
      data: { title: updated.title, body: updated.body, type: updated.type },
    });
  } else if (nextStatus === NotificationCampaignStatus.PUBLISHED) {
    return deliverCampaign(updated.id);
  }
  return updated;
}

export async function deleteCampaign(actor: Actor, id: string) {
  const campaign = await campaignById(actor, id);
  await prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany({ where: { dedupeKey: `campaign:${campaign.id}` } });
    await tx.notificationCampaign.delete({ where: { id: campaign.id } });
    await tx.auditLog.create({
      data: {
        organizationId: campaign.organizationId,
        actorId: actor.userId,
        action: 'NOTIFICATION_CAMPAIGN_DELETED',
        targetType: 'NotificationCampaign',
        targetId: campaign.id,
        metadata: { status: campaign.status },
      },
    });
  });
}

export async function publishScheduledCampaigns(now = new Date()) {
  const campaigns = await prisma.notificationCampaign.findMany({
    where: {
      status: NotificationCampaignStatus.SCHEDULED,
      scheduledAt: { lte: now },
    },
    select: { id: true },
    take: 100,
    orderBy: { scheduledAt: 'asc' },
  });
  for (const campaign of campaigns) await deliverCampaign(campaign.id);
}

export async function backfillPublishedCampaignDeliveries() {
  const campaigns = await prisma.notificationCampaign.findMany({
    where: { status: NotificationCampaignStatus.PUBLISHED },
    select: { id: true },
    orderBy: { publishedAt: 'asc' },
  });
  for (const campaign of campaigns) await deliverCampaign(campaign.id);
  return campaigns.length;
}
