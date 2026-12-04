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
      currentPassword: password,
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
      phone: '',
      email: `${prefix}-updated-super@example.test`,
      address: '',
      currentPassword: password,
      aadhaarNumber: '123456789012',
      qualification: 'Other',
      qualificationOther: 'M.Sc. Data Science',
    });
    expect(superUpdate.status).toBe(200);
    expect(superUpdate.body.data.profile).toMatchObject({
      name: 'Updated Platform Admin',
      phone: null,
      email: `${prefix}-updated-super@example.test`,
      address: null,
      maskedAadhaar: 'XXXX-XXXX-9012',
      qualification: 'Other',
      qualificationOther: 'M.Sc. Data Science',
      organization: null,
    });
    expect(superUpdate.body.data.profile).not.toHaveProperty('aadhaarEncrypted');
    const storedProfile = await prisma.user.findUniqueOrThrow({ where: { id: superAdmin.id } });
    expect(storedProfile.aadhaarEncrypted).toBeTruthy();
    expect(storedProfile.aadhaarEncrypted).not.toContain('123456789012');
    expect((await request(app).get('/api/profiles/me').set('Cookie', superCookie)).body.data.profile)
      .toMatchObject({ maskedAadhaar: 'XXXX-XXXX-9012', qualification: 'Other' });
    const invalidAadhaar = await request(app).put('/api/profiles/me').set('Cookie', superCookie).send({
      name: 'Updated Platform Admin',
      email: `${prefix}-updated-super@example.test`,
      aadhaarNumber: '1234',
      qualification: 'Other',
      qualificationOther: 'M.Sc. Data Science',
    });
    expect(invalidAadhaar.status).toBe(400);
    expect(invalidAadhaar.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ['aadhaarNumber'] }),
    ]));
  });

  it('changes the Super Admin password only after verifying the current password and revokes other sessions', async () => {
    const superAdmin = await makeUser(null, Role.SUPER_ADMIN, 'password-change');
    const firstLogin = await request(app).post('/api/auth/super-admin/login').send({ email: superAdmin.email, password });
    const secondLogin = await request(app).post('/api/auth/super-admin/login').send({ email: superAdmin.email, password });
    expect(firstLogin.status).toBe(200);
    expect(secondLogin.status).toBe(200);
    const currentCookie = cookieHeader(firstLogin);
    const otherCookie = cookieHeader(secondLogin);

    const wrongPassword = await request(app).post('/api/profiles/me/password').set('Cookie', currentCookie).send({
      currentPassword: 'wrong-password',
      newPassword: 'UpdatedPassword!123',
      confirmPassword: 'UpdatedPassword!123',
    });
    expect(wrongPassword.status).toBe(400);
    expect(wrongPassword.body.error.message).toBe('Current password is incorrect');

    const weakPassword = await request(app).post('/api/profiles/me/password').set('Cookie', currentCookie).send({
      currentPassword: password,
      newPassword: 'short',
      confirmPassword: 'short',
    });
    expect(weakPassword.status).toBe(400);
    expect(weakPassword.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ['newPassword'] }),
    ]));

    const changedPassword = await request(app).post('/api/profiles/me/password').set('Cookie', currentCookie).send({
      currentPassword: password,
      newPassword: 'UpdatedPassword!123',
      confirmPassword: 'UpdatedPassword!123',
    });
    expect(changedPassword.status).toBe(200);
    expect((await request(app).get('/api/profiles/me').set('Cookie', currentCookie)).status).toBe(200);
    expect((await request(app).get('/api/profiles/me').set('Cookie', otherCookie)).status).toBe(401);
    const newLogin = await request(app).post('/api/auth/super-admin/login').send({
      email: superAdmin.email,
      password: 'UpdatedPassword!123',
    });
    expect(newLogin.status).toBe(200);
  });
});
