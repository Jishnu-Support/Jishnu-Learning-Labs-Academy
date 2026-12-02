import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PrismaClient, Role } from '@prisma/client';
import { app } from '../src/app.js';

const prisma = new PrismaClient();
const password = 'ProfileTest!123';
const prefix = `profiles-${Date.now()}`;
const organizationIds: string[] = [];

async function makeOrganization() {
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} Academy`,
      code: `${prefix}-org`,
      headName: 'Original Contact',
      contactNumber: '+15555550100',
      email: `${prefix}-org@example.test`,
      address: '10 Original Street',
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
  return prisma.user.create({
    data: {
      organizationId,
      email: `${prefix}-${suffix}@example.test`,
      passwordHash: await bcrypt.hash(password, 4),
      name: `${suffix} Profile`,
      phone: '+15555550101',
      role,
      status: AccountStatus.APPROVED,
    },
  });
}

function cookieHeader(response: request.Response) {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

beforeAll(async () => prisma.$connect());

afterAll(async () => {
  const ids = [...new Set(organizationIds)];
  if (ids.length) {
    await prisma.user.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.user.deleteMany({ where: { email: { startsWith: prefix }, organizationId: null } });
  await prisma.$disconnect();
});

describe('administrator profiles', () => {
  it('updates tenant organization contact details and Super Admin profile details', async () => {
    const organization = await makeOrganization();
    const orgAdmin = await makeUser(organization.id, Role.ORG_ADMIN, 'admin');
    const superAdmin = await makeUser(null, Role.SUPER_ADMIN, 'superadmin');
    const orgLogin = await request(app).post('/api/auth/org-admin/login').send({
      organizationCode: organization.code,
      email: orgAdmin.email,
      password,
    });
    const superLogin = await request(app).post('/api/auth/super-admin/login').send({ email: superAdmin.email, password });
    expect(orgLogin.status).toBe(200);
    expect(superLogin.status).toBe(200);
    const orgCookie = cookieHeader(orgLogin);
    const superCookie = cookieHeader(superLogin);

    expect((await request(app).get('/api/profiles/me').set('Cookie', orgCookie)).body.data.profile.organization.name).toBe(organization.name);
    const orgUpdate = await request(app).put('/api/profiles/me').set('Cookie', orgCookie).send({
      name: 'Updated Contact',
      organizationName: 'Updated Academy',
      phone: '+15555550222',
      email: `${prefix}-updated-org@example.test`,
      address: '20 Updated Street',
    });
    expect(orgUpdate.status).toBe(200);
    expect(orgUpdate.body.data.profile.organization).toMatchObject({
      name: 'Updated Academy',
      headName: 'Updated Contact',
      contactNumber: '+15555550222',
      email: `${prefix}-updated-org@example.test`,
      address: '20 Updated Street',
    });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: orgAdmin.id } })).toMatchObject({
      name: 'Updated Contact',
      email: `${prefix}-updated-org@example.test`,
      address: '20 Updated Street',
    });

    const superUpdate = await request(app).put('/api/profiles/me').set('Cookie', superCookie).send({
      name: 'Updated Platform Admin',
      phone: '+15555550333',
      email: `${prefix}-updated-super@example.test`,
      address: '30 Platform Street',
    });
    expect(superUpdate.status).toBe(200);
    expect(superUpdate.body.data.profile).toMatchObject({
      name: 'Updated Platform Admin',
      phone: '+15555550333',
      email: `${prefix}-updated-super@example.test`,
      address: '30 Platform Street',
      organization: null,
    });
  });
});
