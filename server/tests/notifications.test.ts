import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {
  AccountStatus,
  CourseStatus,
  EnrollmentStatus,
  NotificationAudience,
  NotificationCampaignStatus,
  NotificationType,
  OrganizationStatus,
  PrismaClient,
  Role,
  StudentStatus,
} from '@prisma/client';
import { app } from '../src/app.js';
import {
  getNotificationPreferences,
  notifyCourseStudents,
  notifyUsers,
  subscribeToNotifications,
  updateNotificationPreferences,
} from '../src/modules/notifications/notifications.service.js';
import {
  backfillPublishedCampaignDeliveries,
  publishScheduledCampaigns,
} from '../src/modules/notifications/campaigns.service.js';

const prisma = new PrismaClient();
const password = 'NotificationTest!123';
const prefix = `notifications-${Date.now()}`;
const organizationIds: string[] = [];
const userIds: string[] = [];

async function makeOrganization(suffix: string) {
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} ${suffix}`,
      code: `${prefix}-${suffix}`,
      headName: 'Notification Test Head',
      contactNumber: '+15555550100',
      email: `${prefix}-${suffix}@example.test`,
      address: '10 Test Street',
      city: 'Test City',
      state: 'Test State',
      country: 'Test Country',
      status: OrganizationStatus.ACTIVE,
    },
  });
  organizationIds.push(organization.id);
  return organization;
}

async function makeUser(organizationId: string | null, role: Role, suffix: string) {
  const user = await prisma.user.create({
    data: {
      organizationId,
      email: `${prefix}-${suffix}@example.test`,
      passwordHash: await bcrypt.hash(password, 4),
      name: `${suffix} Test`,
      role,
      status: AccountStatus.APPROVED,
      ...(organizationId && role === Role.STUDENT ? {
        studentProfile: {
          create: {
            organizationId,
            studentId: `${prefix}-${suffix}`,
            learnerCategory: 'PROFESSIONAL',
            status: StudentStatus.APPROVED,
          },
        },
      } : {}),
    },
  });
  userIds.push(user.id);
  return user;
}

async function login(organizationCode: string, email: string) {
  const response = await request(app).post('/api/auth/tutors/login').send({
    organizationCode,
    identifier: email,
    password,
  });
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function loginSuperAdmin(email: string) {
  const response = await request(app).post('/api/auth/super-admin/login').send({ email, password });
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function loginOrgAdmin(organizationCode: string, email: string) {
  const response = await request(app).post('/api/auth/org-admin/login').send({
    organizationCode,
    email,
    password,
  });
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function loginStudent(organizationCode: string, studentId: string) {
  const response = await request(app).post('/api/auth/students/login').send({
    organizationCode,
    studentId,
    password,
  });
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

beforeAll(async () => prisma.$connect());

afterAll(async () => {
  const ids = [...new Set(organizationIds)];
  if (userIds.length) {
    await prisma.notificationCampaign.deleteMany({ where: { createdById: { in: userIds } } });
  }
  if (ids.length) {
    await prisma.notification.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.notificationPreference.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.enrollment.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.course.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.user.deleteMany({ where: { id: { in: userIds }, organizationId: null } });
  await prisma.$disconnect();
});

describe('in-app notifications', () => {
  it('limits fan-out and notification access to the recipient organization and user', async () => {
    const first = await makeOrganization('first');
    const second = await makeOrganization('second');
    const recipient = await makeUser(first.id, Role.TUTOR, 'recipient');
    const otherRecipient = await makeUser(first.id, Role.TUTOR, 'other-recipient');
    const otherTenantUser = await makeUser(second.id, Role.TUTOR, 'other-tenant');

    const delivered = await notifyUsers(first.id, [recipient.id, recipient.id, otherRecipient.id, otherTenantUser.id], {
      type: NotificationType.SYSTEM,
      title: 'System update',
      body: 'A new update is available.',
      dedupeKey: `${prefix}:tenant-isolation`,
    });
    expect(delivered).toBe(2);
    await notifyUsers(first.id, [recipient.id], {
      type: NotificationType.ACCOUNT_STATUS,
      title: 'Account status update',
      body: 'Your account status changed.',
      dedupeKey: `${prefix}:account-status`,
    });

    const recipientCookie = await login(first.code!, recipient.email);
    const otherTenantCookie = await login(second.code!, otherTenantUser.email);
    const recipientNotifications = await request(app).get('/api/notifications').set('Cookie', recipientCookie);
    expect(recipientNotifications.status).toBe(200);
    expect(recipientNotifications.body.data.notifications).toHaveLength(2);
    expect(recipientNotifications.body.data.unreadCount).toBe(2);
    const systemNotifications = await request(app).get('/api/notifications?type=SYSTEM').set('Cookie', recipientCookie);
    expect(systemNotifications.body.data.notifications).toHaveLength(1);
    expect(systemNotifications.body.data.notifications[0].type).toBe('SYSTEM');
    expect((await request(app).get('/api/notifications?type=INVALID').set('Cookie', recipientCookie)).status).toBe(400);

    const foreignNotificationId = systemNotifications.body.data.notifications[0].id as string;
    expect((await request(app).get('/api/notifications').set('Cookie', otherTenantCookie)).body.data.notifications).toHaveLength(0);
    expect((await request(app).post(`/api/notifications/${foreignNotificationId}/read`).set('Cookie', otherTenantCookie)).status).toBe(404);
    expect((await request(app).delete(`/api/notifications/${foreignNotificationId}`).set('Cookie', otherTenantCookie)).status).toBe(404);

    const marked = await request(app).post('/api/notifications/read-all').set('Cookie', recipientCookie);
    expect(marked.body.data.updated).toBe(2);
    expect((await request(app).get('/api/notifications?unreadOnly=true').set('Cookie', recipientCookie)).body.data.unreadCount).toBe(0);
  });

  it('respects disabled category preferences and publishes new items to SSE subscribers', async () => {
    const organization = await makeOrganization('preferences');
    const recipient = await makeUser(organization.id, Role.TUTOR, 'preferences-recipient');
    let received: unknown;
    const unsubscribe = subscribeToNotifications(organization.id, recipient.id, (item) => { received = item; });

    await updateNotificationPreferences(organization.id, recipient.id, Role.TUTOR, {
      preferences: [{ category: 'SYSTEM', enabled: false }],
    });
    expect((await notifyUsers(organization.id, [recipient.id], {
      type: NotificationType.SYSTEM,
      title: 'Disabled update',
      body: 'This update is disabled.',
      dedupeKey: `${prefix}:disabled`,
    }))).toBe(0);
    expect((await getNotificationPreferences(organization.id, recipient.id, Role.TUTOR))
      .find(({ category }) => category === 'SYSTEM')?.enabled).toBe(false);

    await updateNotificationPreferences(organization.id, recipient.id, Role.TUTOR, {
      preferences: [{ category: 'SYSTEM', enabled: true }],
    });
    expect((await notifyUsers(organization.id, [recipient.id], {
      type: NotificationType.SYSTEM,
      title: 'Enabled update',
      body: 'This update is enabled.',
      dedupeKey: `${prefix}:enabled`,
    }))).toBe(1);
    expect(received).toMatchObject({ title: 'Enabled update', userId: recipient.id });
    unsubscribe();
  });

  it('notifies only approved active students enrolled in the published course', async () => {
    const organization = await makeOrganization('course-audience');
    const otherOrganization = await makeOrganization('other-audience');
    const tutor = await makeUser(organization.id, Role.TUTOR, 'course-tutor');
    const enrolled = await makeUser(organization.id, Role.STUDENT, 'enrolled-student');
    const notEnrolled = await makeUser(organization.id, Role.STUDENT, 'not-enrolled-student');
    const otherTenantStudent = await makeUser(otherOrganization.id, Role.STUDENT, 'other-tenant-student');
    const course = await prisma.course.create({
      data: {
        organizationId: organization.id,
        code: `${prefix}-COURSE`,
        title: 'Notification course',
        category: 'Testing',
        plannedHours: 1,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        status: CourseStatus.PUBLISHED,
        createdById: tutor.id,
      },
    });
    await prisma.enrollment.create({
      data: { organizationId: organization.id, courseId: course.id, studentId: enrolled.id, status: EnrollmentStatus.ACTIVE },
    });

    expect(await notifyCourseStudents(organization.id, course.id, {
      type: NotificationType.CONTENT_PUBLISHED,
      title: 'New learning content',
      body: 'A new note is available.',
      groupKey: `course:${course.id}:content`,
      dedupeKey: `${prefix}:course-content`,
    })).toBe(1);
    expect(await prisma.notification.count({ where: { organizationId: organization.id, userId: enrolled.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { organizationId: organization.id, userId: notEnrolled.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { organizationId: otherOrganization.id, userId: otherTenantStudent.id } })).toBe(0);
  });

  it('groups content published within the same course window', async () => {
    const organization = await makeOrganization('grouping');
    const recipient = await makeUser(organization.id, Role.STUDENT, 'grouping-recipient');
    const tutor = await makeUser(organization.id, Role.TUTOR, 'grouping-tutor');
    const course = await prisma.course.create({
      data: {
        organizationId: organization.id,
        code: `${prefix}-GROUPED`,
        title: 'Python',
        category: 'Testing',
        plannedHours: 1,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        createdById: tutor.id,
      },
    });
    const groupKey = `${prefix}:course-content`;

    for (let index = 1; index <= 5; index += 1) {
      await notifyUsers(organization.id, [recipient.id], {
        type: NotificationType.CONTENT_PUBLISHED,
        title: `Learning item ${index}`,
        body: `Item ${index} is available.`,
        courseId: course.id,
        groupKey,
        dedupeKey: `${prefix}:grouped-item-${index}`,
      });
    }

    const grouped = await prisma.notification.findMany({ where: { organizationId: organization.id, userId: recipient.id } });
    expect(grouped).toHaveLength(1);
    expect(grouped[0].groupCount).toBe(5);
    expect(grouped[0].title).toBe('5 new items in Python');
  });

  it('allows global Super Admin notifications and publishes targeted or scheduled campaigns', async () => {
    const first = await makeOrganization('global-campaign-first');
    const second = await makeOrganization('global-campaign-second');
    const firstStudent = await makeUser(first.id, Role.STUDENT, 'global-student-first');
    const secondTutor = await makeUser(second.id, Role.TUTOR, 'global-tutor-second');
    const firstAdmin = await makeUser(first.id, Role.ORG_ADMIN, 'global-org-admin');
    const superAdmin = await makeUser(null, Role.SUPER_ADMIN, 'global-super-admin');
    const cookie = await loginSuperAdmin(superAdmin.email);

    expect((await request(app).get('/api/notifications').set('Cookie', cookie)).status).toBe(200);
    expect((await request(app).get('/api/notifications/preferences').set('Cookie', cookie)).status).toBe(200);

    const published = await request(app).post('/api/notifications/campaigns').set('Cookie', cookie).send({
      title: 'Global learning update',
      body: 'A new platform update is available.',
      type: NotificationType.SYSTEM,
      audience: NotificationAudience.ALL,
      organizationId: null,
      status: NotificationCampaignStatus.PUBLISHED,
    });
    expect(published.status).toBe(201);
    expect(published.body.data.campaign.status).toBe(NotificationCampaignStatus.PUBLISHED);
    expect(await prisma.notification.count({ where: { organizationId: first.id, userId: firstStudent.id, title: 'Global learning update' } })).toBe(1);
    expect(await prisma.notification.count({ where: { organizationId: second.id, userId: secondTutor.id, title: 'Global learning update' } })).toBe(1);
    expect(await prisma.notification.count({ where: { organizationId: first.id, userId: firstAdmin.id, title: 'Global learning update' } })).toBe(1);
    const orgAdminCookie = await loginOrgAdmin(first.code!, firstAdmin.email);
    const orgAdminInbox = await request(app).get('/api/notifications').set('Cookie', orgAdminCookie);
    expect(orgAdminInbox.body.data.notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Global learning update', readAt: null }),
    ]));
    expect(orgAdminInbox.body.data.unreadCount).toBe(1);
    const studentCookie = await loginStudent(first.code!, `${prefix}-global-student-first`);
    const studentInbox = await request(app).get('/api/notifications').set('Cookie', studentCookie);
    expect(studentInbox.body.data.notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Global learning update', readAt: null }),
    ]));
    expect(studentInbox.body.data.unreadCount).toBe(1);
    expect((await request(app).get('/api/notifications?type=CONTENT_PUBLISHED').set('Cookie', studentCookie))
      .body.data.unreadCount).toBe(0);
    expect((await request(app).post('/api/notifications/read-all').set('Cookie', studentCookie)).body.data.updated).toBe(1);
    expect((await request(app).get('/api/notifications?unreadOnly=true').set('Cookie', studentCookie))
      .body.data.unreadCount).toBe(0);
    const superAdminInbox = await request(app).get('/api/notifications').set('Cookie', cookie);
    expect(superAdminInbox.body.data.notifications).toHaveLength(0);

    const legacyCampaign = await prisma.notificationCampaign.create({
      data: {
        organizationId: first.id,
        createdById: superAdmin.id,
        title: 'Backfill legacy campaign',
        body: 'A previously published campaign.',
        type: NotificationType.SYSTEM,
        audience: NotificationAudience.ALL,
        status: NotificationCampaignStatus.PUBLISHED,
        publishedAt: new Date(),
      },
    });
    expect(await backfillPublishedCampaignDeliveries()).toBeGreaterThanOrEqual(1);
    expect(await prisma.notification.count({
      where: { organizationId: first.id, userId: firstStudent.id, dedupeKey: `campaign:${legacyCampaign.id}` },
    })).toBe(1);

    const scheduledAt = new Date(Date.now() + 60_000).toISOString();
    const scheduled = await request(app).post('/api/notifications/campaigns').set('Cookie', cookie).send({
      title: 'Scheduled class reminder',
      body: 'Please check your upcoming class schedule.',
      type: NotificationType.SYSTEM,
      audience: NotificationAudience.STUDENTS,
      organizationId: first.id,
      status: NotificationCampaignStatus.SCHEDULED,
      scheduledAt,
    });
    expect(scheduled.status).toBe(201);
    await publishScheduledCampaigns(new Date(new Date(scheduledAt).getTime() + 1));
    const scheduledCampaign = await prisma.notificationCampaign.findUniqueOrThrow({
      where: { id: scheduled.body.data.campaign.id },
    });
    expect(scheduledCampaign.status).toBe(NotificationCampaignStatus.PUBLISHED);
    expect(await prisma.notification.count({ where: { organizationId: first.id, userId: firstStudent.id, title: 'Scheduled class reminder' } })).toBe(1);

    const orgAdminCampaign = await request(app).post('/api/notifications/campaigns').set('Cookie', orgAdminCookie).send({
      title: 'Tenant scoped notice',
      body: 'This campaign must remain in the current tenant.',
      type: NotificationType.SYSTEM,
      audience: NotificationAudience.ALL,
      organizationId: null,
      status: NotificationCampaignStatus.DRAFT,
    });
    expect(orgAdminCampaign.status).toBe(201);
    expect(orgAdminCampaign.body.data.campaign.organizationId).toBe(first.id);
  });
});
