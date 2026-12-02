import type { Request, RequestHandler } from 'express';
import { notificationCampaignParamSchema } from './notifications.schemas.js';
import { notificationListSchema } from './notifications.schemas.js';
import * as campaigns from './campaigns.service.js';
import * as service from './notifications.service.js';

function authenticatedUserId(req: Request) {
  return req.auth!.userId;
}

function campaignActor(req: Request): campaigns.Actor {
  return {
    userId: req.auth!.userId,
    role: req.auth!.role,
    organizationId: req.auth!.organizationId,
  };
}

export const list: RequestHandler = async (req, res) => {
  res.json({ data: await service.listNotifications(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role, notificationListSchema.parse(req.query)) });
};

export const markRead: RequestHandler = async (req, res) => {
  res.json({ data: { notification: await service.markNotificationRead(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role, req.params.notificationId as string) } });
};

export const markAllRead: RequestHandler = async (req, res) => {
  res.json({ data: await service.markAllNotificationsRead(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role) });
};

export const remove: RequestHandler = async (req, res) => {
  await service.deleteNotification(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role, req.params.notificationId as string);
  res.status(204).end();
};

export const preferences: RequestHandler = async (req, res) => {
  res.json({ data: { preferences: await service.getNotificationPreferences(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role) } });
};

export const updatePreferences: RequestHandler = async (req, res) => {
  const result = await service.updateNotificationPreferences(req.auth!.organizationId, authenticatedUserId(req), req.auth!.role, req.body);
  res.json({ data: { preferences: result } });
};

export const stream: RequestHandler = (req, res) => {
  const userId = authenticatedUserId(req);
  const organizationId = req.auth!.organizationId;
  if (!organizationId && req.auth!.role !== 'SUPER_ADMIN') {
    res.status(403).end();
    return;
  }
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 25000);
  const unsubscribe = service.subscribeToNotifications(organizationId, userId, (notification) => {
    res.write(`event: notification\ndata: ${JSON.stringify(notification)}\n\n`);
  });
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
};

export const listCampaigns: RequestHandler = async (req, res) => {
  res.json({ data: { campaigns: await campaigns.listCampaigns(campaignActor(req)) } });
};

export const listCampaignOrganizations: RequestHandler = async (req, res) => {
  res.json({ data: { organizations: await campaigns.listOrganizations(campaignActor(req)) } });
};

export const createCampaign: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { campaign: await campaigns.createCampaign(campaignActor(req), req.body) } });
};

export const updateCampaign: RequestHandler = async (req, res) => {
  const { campaignId } = notificationCampaignParamSchema.parse(req.params);
  res.json({ data: { campaign: await campaigns.updateCampaign(campaignActor(req), campaignId, req.body) } });
};

export const deleteCampaign: RequestHandler = async (req, res) => {
  const { campaignId } = notificationCampaignParamSchema.parse(req.params);
  await campaigns.deleteCampaign(campaignActor(req), campaignId);
  res.status(204).end();
};
