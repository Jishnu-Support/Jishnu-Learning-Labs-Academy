import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PrismaClient, Role } from '@prisma/client';
import { app } from '../src/app.js';

const prisma = new PrismaClient();
const password = 'CreateOrganization!123';
const prefix = `create-org-${Date.now()}`;
const userIds: string[] = [];
let organizationId: string | null = null;
let catalogOrganizationId: string | null = null;
let catalogCourseId: string | null = null;

function cookieHeader(response: { headers: { 'set-cookie'?: string | string[] } }): string {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

beforeAll(async () => prisma.$connect());

afterAll(async () => {
  if (organizationId) await prisma.course.deleteMany({ where: { organizationId } });
  if (catalogCourseId) await prisma.course.deleteMany({ where: { id: catalogCourseId } });
  if (catalogOrganizationId) await prisma.organization.deleteMany({ where: { id: catalogOrganizationId } });
  if (organizationId) {
    await prisma.auditLog.deleteMany({ where: { organizationId } });
    await prisma.user.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

describe('Super Admin organization creation', () => {
  it('creates an active organization and approved admin, enforces access, and prompts profile completion', async () => {
    const superAdmin = await prisma.user.create({
      data: {
        email: `${prefix}-super@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Organization Creator',
        role: Role.SUPER_ADMIN,
        status: AccountStatus.APPROVED,
      },
    });
    userIds.push(superAdmin.id);
    const superAdminLogin = await request(app).post('/api/auth/super-admin/login')
      .send({ email: superAdmin.email, password });
    expect(superAdminLogin.status).toBe(200);
    const superAdminCookie = cookieHeader(superAdminLogin);
    const catalogOrganization = await prisma.organization.create({
      data: {
        name: `${prefix} Catalog`,
        code: `${prefix}-catalog`,
        headName: 'Catalog Head',
        contactNumber: '+15555550199',
        email: `${prefix}-catalog@example.test`,
        address: '1 Catalog Road',
        city: 'Catalog City',
        state: 'Test State',
        country: 'United States',
        status: OrganizationStatus.ACTIVE,
      },
    });
    catalogOrganizationId = catalogOrganization.id;
    const catalogCourse = await prisma.course.create({
      data: {
        organizationId: catalogOrganization.id,
        code: `${prefix}-course`,
        title: 'Catalog Mathematics',
        description: 'Shared course description.',
        category: 'Mathematics',
        learnerCategory: 'SCHOOL',
        eligibleLearnerCategories: ['SCHOOL'],
        plannedHours: 20,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        status: 'PUBLISHED',
      },
    });
    catalogCourseId = catalogCourse.id;
    const input = {
      organizationName: 'Created Academy',
      organizationId: `${prefix}-academy`.toUpperCase(),
      password: 'OrgAdminPass!123',
      email: `${prefix}-admin@example.test`,
      description: 'Created by the platform administrator.',
      offeredCourses: {
        catalogCourseIds: [catalogCourse.id],
        customCourses: [{ name: 'Custom Science', category: 'COLLEGE', durationHours: 24 }],
      },
    };

    const noSession = await request(app).post('/api/super-admin/organizations').send(input);
    expect(noSession.status).toBe(401);
    const created = await request(app).post('/api/super-admin/organizations').set('Cookie', superAdminCookie).send(input);
    expect(created.status).toBe(201);
    expect(created.body.data.message).toBe('Organization created successfully');
    expect(created.body.data.organization).toMatchObject({
      name: input.organizationName,
      code: input.organizationId,
      description: input.description,
      status: OrganizationStatus.ACTIVE,
      profileCompleted: false,
    });
    expect(JSON.stringify(created.body)).not.toMatch(/OrgAdminPass!123|passwordHash/i);
    organizationId = created.body.data.organization.id as string;
    const offeredCourses = await prisma.course.findMany({ where: { organizationId } });
    expect(offeredCourses).toHaveLength(2);
    expect(offeredCourses).toEqual(expect.arrayContaining([
      expect.objectContaining({
        title: catalogCourse.title,
        catalogSourceId: catalogCourse.id,
        learnerCategory: 'SCHOOL',
        status: 'PUBLISHED',
      }),
      expect.objectContaining({
        title: 'Custom Science',
        catalogSourceId: null,
        learnerCategory: 'COLLEGE',
        status: 'PUBLISHED',
      }),
    ]));
    const organizations = await request(app).get('/api/super-admin/organizations').set('Cookie', superAdminCookie);
    const createdOrganization = organizations.body.data.organizations.find((item: { id: string }) => item.id === organizationId);
    expect(createdOrganization.counts.courses).toBe(2);

    const orgAdmin = await prisma.user.findFirstOrThrow({ where: { organizationId, role: Role.ORG_ADMIN } });
    expect(orgAdmin.status).toBe(AccountStatus.APPROVED);
    expect(await bcrypt.compare(input.password, orgAdmin.passwordHash)).toBe(true);

    const duplicateCode = await request(app).post('/api/super-admin/organizations')
      .set('Cookie', superAdminCookie)
      .send({ ...input, email: `${prefix}-other@example.test` });
    expect(duplicateCode.status).toBe(409);
    expect(duplicateCode.body.error.message).toMatch(/organization id/i);
    const duplicateEmail = await request(app).post('/api/super-admin/organizations')
      .set('Cookie', superAdminCookie)
      .send({ ...input, organizationId: `${prefix}-second`.toUpperCase() });
    expect(duplicateEmail.status).toBe(409);
    expect(duplicateEmail.body.error.message).toMatch(/email/i);
    const duplicateOfferedCourses = await request(app).post('/api/super-admin/organizations')
      .set('Cookie', superAdminCookie)
      .send({
        ...input,
        organizationId: `${prefix}-duplicate-courses`.toUpperCase(),
        email: `${prefix}-duplicate-courses@example.test`,
        offeredCourses: {
          catalogCourseIds: [],
          customCourses: [
            { name: 'Repeated Course', category: 'COLLEGE' },
            { name: ' repeated course ', category: 'COLLEGE' },
          ],
        },
      });
    expect(duplicateOfferedCourses.status).toBe(400);

    const orgAdminLogin = await request(app).post('/api/auth/org-admin/login').send({
      organizationCode: input.organizationId.toLowerCase(),
      email: input.email,
      password: input.password,
    });
    expect(orgAdminLogin.status).toBe(200);
    const orgAdminCookie = cookieHeader(orgAdminLogin);
    const me = await request(app).get('/api/auth/me').set('Cookie', orgAdminCookie);
    expect(me.body.data.user.organization.profileCompleted).toBe(false);

    const forbiddenCreate = await request(app).post('/api/super-admin/organizations').set('Cookie', orgAdminCookie).send(input);
    expect(forbiddenCreate.status).toBe(403);
    const profileUpdate = await request(app).put('/api/profiles/me').set('Cookie', orgAdminCookie).send({
      name: 'Created Academy Admin',
      organizationName: 'Created Academy',
      phone: '+15555550199',
      email: input.email,
      address: '1 Academy Road',
    });
    expect(profileUpdate.status).toBe(200);
    expect(profileUpdate.body.data.profile.organization.profileCompleted).toBe(true);
    expect(await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } })).toMatchObject({ profileCompleted: true });
  });
});
