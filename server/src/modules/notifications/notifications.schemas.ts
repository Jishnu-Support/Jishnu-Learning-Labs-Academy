import { NotificationAudience, NotificationCampaignStatus, NotificationType } from '@prisma/client';
import { z } from 'zod';

export const notificationListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  unreadOnly: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  type: z.nativeEnum(NotificationType).optional(),
});

export const notificationParamSchema = z.object({ notificationId: z.string().cuid() });

export const notificationPreferenceSchema = z.object({
  preferences: z.array(z.object({
    category: z.enum(['CONTENT', 'SESSIONS', 'ASSESSMENTS', 'ACCOUNT', 'REQUESTS', 'PAYMENTS', 'SUBSCRIPTIONS', 'CERTIFICATES', 'ATTENDANCE', 'CLASSES', 'PAYOUTS', 'SYSTEM']),
    enabled: z.boolean(),
  })).max(12),
});

const campaignFields = {
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(3).max(4000),
  type: z.nativeEnum(NotificationType),
  audience: z.nativeEnum(NotificationAudience),
  organizationId: z.string().cuid().nullable().optional(),
  status: z.nativeEnum(NotificationCampaignStatus),
  scheduledAt: z.iso.datetime().nullable().optional(),
};

function validateSchedule(value: { status?: NotificationCampaignStatus; scheduledAt?: string | null }, context: z.RefinementCtx) {
  if (value.status === NotificationCampaignStatus.SCHEDULED && !value.scheduledAt) {
    context.addIssue({ code: 'custom', path: ['scheduledAt'], message: 'Choose a date and time to schedule this notification' });
  }
  if (value.status === NotificationCampaignStatus.SCHEDULED && value.scheduledAt && new Date(value.scheduledAt) <= new Date()) {
    context.addIssue({ code: 'custom', path: ['scheduledAt'], message: 'Scheduled time must be in the future' });
  }
}

export const notificationCampaignSchema = z.object(campaignFields).superRefine(validateSchedule);
export const notificationCampaignUpdateSchema = z.object(campaignFields).partial()
  .superRefine(validateSchedule)
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update');
export const notificationCampaignParamSchema = z.object({ campaignId: z.string().cuid() });
