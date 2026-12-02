import { Role } from '@prisma/client';
import type { Request, Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { logger } from '../../config/logger.js';

type ActivityActor = { userId: string; organizationId: string | null; role: Role };

function kolkataDate(value = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00.000Z`);
}

function dateKey(value: Date) {
  return value.toISOString().slice(0, 10);
}

export async function recordUserLogin(actor: ActivityActor) {
  const activityDate = kolkataDate();
  await prisma.userActivityDay.upsert({
    where: { userId_activityDate: { userId: actor.userId, activityDate } },
    create: {
      userId: actor.userId,
      role: actor.role,
      organizationId: actor.organizationId,
      activityDate,
      loginCount: 1,
    },
    update: { loginCount: { increment: 1 }, role: actor.role, organizationId: actor.organizationId },
  });
}

export async function recordUserActivity(actor: ActivityActor) {
  const activityDate = kolkataDate();
  await prisma.userActivityDay.upsert({
    where: { userId_activityDate: { userId: actor.userId, activityDate } },
    create: {
      userId: actor.userId,
      role: actor.role,
      organizationId: actor.organizationId,
      activityDate,
      activityCount: 1,
    },
    update: { activityCount: { increment: 1 }, role: actor.role, organizationId: actor.organizationId },
  });
}

function isActivityRequest(role: Role, method: string, pathname: string): boolean {
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  if (role === Role.STUDENT) {
    return (
      (pathname.startsWith('/api/learning/student/') && mutating) ||
      /^\/api\/portal\/student\/sessions\/[^/]+\/join$/.test(pathname) ||
      /^\/api\/portal\/student\/library\/[^/]+\/content$/.test(pathname) ||
      /^\/api\/portal\/student\/games\/[^/]+\/(open|complete)$/.test(pathname) ||
      /^\/api\/notes\/[^/]+\/view$/.test(pathname) ||
      (pathname.startsWith('/api/student/media/') && mutating)
    );
  }
  if (role === Role.TUTOR) {
    return (
      (mutating && ['/api/notes', '/api/media', '/api/learning/teacher/assessments', '/api/portal/manage/sessions'].some((prefix) => pathname.startsWith(prefix))) ||
      pathname.startsWith('/api/learning/reports') ||
      /^\/api\/tutors\/[^/]+\/review$/.test(pathname) ||
      /^\/api\/portal\/manage\/sessions\/[^/]+\/(start|host)$/.test(pathname)
    );
  }
  if (role === Role.ORG_ADMIN) {
    return (
      (mutating && ['/api/org-admin', '/api/tutor/registrations', '/api/tutors', '/api/notes', '/api/media', '/api/notifications/campaigns'].some((prefix) => pathname.startsWith(prefix))) ||
      pathname.startsWith('/api/learning/reports') ||
      pathname.startsWith('/api/portal/manage/reports')
    );
  }
  return (
    (mutating && pathname.startsWith('/api/super-admin/')) ||
    pathname.startsWith('/api/super-admin/organizations') ||
    pathname.startsWith('/api/super-admin/audit') ||
    pathname.startsWith('/api/notifications/campaigns')
  );
}

export function trackSuccessfulActivityRequest(req: Request, res: Response, actor: ActivityActor) {
  if (!isActivityRequest(actor.role, req.method, req.originalUrl.split('?')[0] ?? '')) return;
  res.once('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;
    void recordUserActivity(actor).catch((error: unknown) => {
      logger.error({ err: error, userId: actor.userId, organizationId: actor.organizationId }, 'Unable to record user activity');
    });
  });
}

export async function getCurrentStreak(actor: ActivityActor) {
  const rows = await prisma.userActivityDay.findMany({
    where: { userId: actor.userId, role: actor.role, organizationId: actor.organizationId },
    select: { activityDate: true, loginCount: true, activityCount: true },
    orderBy: { activityDate: 'desc' },
  });
  const completeDays = new Set(rows
    .filter((row) => row.loginCount > 0 && row.activityCount > 0)
    .map((row) => dateKey(row.activityDate)));
  const today = kolkataDate();
  const yesterday = new Date(today.getTime() - 86_400_000);
  let cursor = completeDays.has(dateKey(today)) ? today : completeDays.has(dateKey(yesterday)) ? yesterday : null;
  let current = 0;
  while (cursor && completeDays.has(dateKey(cursor))) {
    current += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }

  let longest = 0;
  let running = 0;
  let previous: Date | null = null;
  for (const key of [...completeDays].sort().reverse()) {
    const date = new Date(`${key}T00:00:00.000Z`);
    running = previous && previous.getTime() - date.getTime() === 86_400_000 ? running + 1 : 1;
    longest = Math.max(longest, running);
    previous = date;
  }

  const monday = new Date(today);
  const weekday = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - weekday);
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday.getTime() + index * 86_400_000);
    const key = dateKey(date);
    return { date: key, done: completeDays.has(key), today: key === dateKey(today), future: date.getTime() > today.getTime() };
  });
  return {
    current,
    longest,
    week,
    increasedToday: completeDays.has(dateKey(today)) && completeDays.has(dateKey(yesterday)),
  };
}
