import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PrismaClient, Role } from '@prisma/client';
import { app } from '../src/app.js';

const prisma = new PrismaClient();
const password = 'TestPass!1234';
const prefix = `multiadmin-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrganizationIds: string[] = [];

describe('Company Super Admins, Company Admins & Multi Org Admins', () => {
  let superAdminEmail = '';
  let superAdminUsername = '';
  let orgAId = '';
  let orgACode = '';
  let orgBId = '';
  let orgBAdminId = '';
  let orgAAdminEmail = '';

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);
    superAdminEmail = `${prefix}-super@example.test`;
    superAdminUsername = `${prefix}_SA1`;

    const sa = await prisma.user.create({
      data: {
        organizationId: null,
        username: superAdminUsername,
        email: superAdminEmail,
        name: 'Primary Super Admin',
        passwordHash,
        role: Role.SUPER_ADMIN,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    createdUserIds.push(sa.id);

    orgACode = `${prefix}-orga`;
    const orgA = await prisma.organization.create({
      data: {
        name: 'Org A',
        code: orgACode,
        headName: 'Org A Head',
        contactNumber: '+15555550101',
        email: `${prefix}-orga@example.test`,
        address: '1 Main St',
        city: 'Chennai',
        state: 'TN',
        country: 'India',
        status: OrganizationStatus.ACTIVE,
      },
    });
    orgAId = orgA.id;
    createdOrganizationIds.push(orgA.id);

    orgAAdminEmail = `${prefix}-orgadmin-a@example.test`;
    const orgAAdmin = await prisma.user.create({
      data: {
        organizationId: orgA.id,
        email: orgAAdminEmail,
        name: 'Org A Admin 1',
        passwordHash,
        role: Role.ORG_ADMIN,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    createdUserIds.push(orgAAdmin.id);

    const orgB = await prisma.organization.create({
      data: {
        name: 'Org B',
        code: `${prefix}-orgb`,
        headName: 'Org B Head',
        contactNumber: '+15555550102',
        email: `${prefix}-orgb@example.test`,
        address: '2 Main St',
        city: 'Bengaluru',
        state: 'KA',
        country: 'India',
        status: OrganizationStatus.ACTIVE,
      },
    });
    orgBId = orgB.id;
    createdOrganizationIds.push(orgB.id);

    const orgBAdmin = await prisma.user.create({
      data: {
        organizationId: orgB.id,
        email: `${prefix}-orgadmin-b@example.test`,
        name: 'Org B Admin 1',
        passwordHash,
        role: Role.ORG_ADMIN,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    orgBAdminId = orgBAdmin.id;
    createdUserIds.push(orgBAdmin.id);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: { OR: [{ actorId: { in: createdUserIds } }, { organizationId: { in: createdOrganizationIds } }] },
    });
    await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.loginLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: createdUserIds } }, { organizationId: { in: createdOrganizationIds } }] } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
    await prisma.$disconnect();
  });

  it('allows Super Admin to create another Super Admin and a Company Admin, enforces Company Admin 403 on Super Admin routes, and supports suspend/reactivate', async () => {
    const saAgent = request.agent(app);
    const saLogin = await saAgent.post('/api/auth/super-admin/login').send({
      identifier: superAdminUsername,
      password,
    });
    expect(saLogin.status).toBe(200);
    expect(saLogin.body.data.user.role).toBe('SUPER_ADMIN');

    // Create second Super Admin
    const createSa2 = await saAgent.post('/api/super-admin/admins').send({
      role: 'SUPER_ADMIN',
      name: 'Second Super Admin',
      email: `${prefix}-sa2@example.test`,
      username: `${prefix}_SA2`,
    });
    expect(createSa2.status).toBe(201);
    expect(createSa2.body.admin.role).toBe('SUPER_ADMIN');
    expect(createSa2.body.temporaryPassword).toBeTruthy();
    createdUserIds.push(createSa2.body.admin.id);

    // Create Company Admin
    const createCa = await saAgent.post('/api/super-admin/admins').send({
      role: 'COMPANY_ADMIN',
      name: 'Company Ops Admin',
      email: `${prefix}-ca1@example.test`,
      username: `${prefix}_CA1`,
    });
    expect(createCa.status).toBe(201);
    expect(createCa.body.admin.role).toBe('COMPANY_ADMIN');
    expect(createCa.body.temporaryPassword).toBeTruthy();
    const companyAdminId = createCa.body.admin.id as string;
    createdUserIds.push(companyAdminId);

    // Second Super Admin can log in
    const sa2Login = await request(app).post('/api/auth/super-admin/login').send({
      identifier: `${prefix}_SA2`,
      password: createSa2.body.temporaryPassword,
    });
    expect(sa2Login.status).toBe(200);
    expect(sa2Login.body.data.user.role).toBe('SUPER_ADMIN');

    // Company Admin can log in and access operational endpoints, but gets 403 on Super Admin-only endpoints
    const caAgent = request.agent(app);
    const caLogin = await caAgent.post('/api/auth/super-admin/login').send({
      identifier: `${prefix}_CA1`,
      password: createCa.body.temporaryPassword,
    });
    expect(caLogin.status).toBe(200);
    expect(caLogin.body.data.user.role).toBe('COMPANY_ADMIN');
    expect(caLogin.body.data.user.mustChangePassword).toBe(true);

    const changePw = await caAgent.post('/api/auth/change-password').send({
      currentPassword: createCa.body.temporaryPassword,
      newPassword: password,
    });
    expect(changePw.status).toBe(200);

    const orgList = await caAgent.get('/api/super-admin/organizations');
    expect(orgList.status).toBe(200);

    const coursesList = await caAgent.get('/api/super-admin/courses');
    expect(coursesList.status).toBe(200);

    const forbiddenAdminsList = await caAgent.get('/api/super-admin/admins');
    expect(forbiddenAdminsList.status).toBe(403);

    const forbiddenCreateAdmin = await caAgent.post('/api/super-admin/admins').send({
      role: 'COMPANY_ADMIN',
      name: 'Unauthorized',
      email: `${prefix}-unauth@example.test`,
    });
    expect(forbiddenCreateAdmin.status).toBe(403);

    const forbiddenPlatformOwner = await caAgent
      .post(`/api/super-admin/organizations/${orgAId}/platform-owner`)
      .send({ reason: 'test' });
    expect(forbiddenPlatformOwner.status).toBe(403);

    // Super Admin suspends Company Admin -> Company Admin login blocked with 403
    const suspendRes = await saAgent.patch(`/api/super-admin/admins/${companyAdminId}/status`).send({ active: false });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.admin.isActive).toBe(false);

    const suspendedLogin = await request(app).post('/api/auth/super-admin/login').send({
      identifier: `${prefix}_CA1`,
      password,
    });
    expect(suspendedLogin.status).toBe(403);

    // Reactivate works
    const reactivateRes = await saAgent.patch(`/api/super-admin/admins/${companyAdminId}/status`).send({ active: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.admin.isActive).toBe(true);
  });

  it('allows Organization Admin to create and manage co-admins within their own organization only', async () => {
    const orgAgent = request.agent(app);
    const loginRes = await orgAgent.post('/api/auth/org-admin/login').send({
      organizationCode: orgACode,
      email: orgAAdminEmail,
      password,
    });
    expect(loginRes.status).toBe(200);

    const listBefore = await orgAgent.get('/api/org-admin/admins');
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.admins).toHaveLength(1);

    const createCoAdmin = await orgAgent.post('/api/org-admin/admins').send({
      name: 'Org A Co-Admin 2',
      email: `${prefix}-orgadmin-a2@example.test`,
    });
    expect(createCoAdmin.status).toBe(201);
    expect(createCoAdmin.body.temporaryPassword).toBeTruthy();
    createdUserIds.push(createCoAdmin.body.admin.id);

    // Co-admin can log in
    const coLogin = await request(app).post('/api/auth/org-admin/login').send({
      organizationCode: orgACode,
      email: `${prefix}-orgadmin-a2@example.test`,
      password: createCoAdmin.body.temporaryPassword,
    });
    expect(coLogin.status).toBe(200);
    expect(coLogin.body.data.user.role).toBe('ORG_ADMIN');

    // Cross-tenant admin status update is blocked with 404
    const crossTenantRes = await orgAgent.patch(`/api/org-admin/admins/${orgBAdminId}/status`).send({ active: false });
    expect(crossTenantRes.status).toBe(404);
    expect(orgBId).toBeTruthy();
  });
});
