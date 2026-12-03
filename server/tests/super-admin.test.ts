import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PrismaClient, Role } from '@prisma/client';
import { app } from '../src/app.js';

const prisma = new PrismaClient();
const password = 'TestPass!1234';
const prefix = `super-admin-${Date.now()}`;
let organizationId = '';
let superAdminId = '';
let organizationAdminId = '';

function cookieHeader(response: { headers: { 'set-cookie'?: string | string[] } }): string {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

beforeAll(async () => prisma.$connect());

afterAll(async () => {
  if (organizationId) {
    await prisma.course.deleteMany({ where: { organizationId } });
    await prisma.auditLog.deleteMany({ where: { organizationId } });
    await prisma.user.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
  }
  if (superAdminId || organizationAdminId) {
    await prisma.user.deleteMany({ where: { id: { in: [superAdminId, organizationAdminId].filter(Boolean) } } });
  }
  await prisma.$disconnect();
});

describe('Super Admin organization access and audit', () => {
  it('requires and audits a reason for tenant directories and restricts session audit to Super Admin', async () => {
    const organization = await prisma.organization.create({
      data: {
        name: `${prefix} Academy`,
        code: `${prefix}-academy`,
        headName: 'Test Head',
        contactNumber: '+15555550100',
        email: `${prefix}@example.test`,
        address: '1 Test Street',
        city: 'Test City',
        state: 'Test State',
        country: 'Test Country',
        status: OrganizationStatus.ACTIVE,
      },
    });
    organizationId = organization.id;

    const admin = await prisma.user.create({
      data: {
        organizationId,
        email: `${prefix}-admin@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Directory Admin',
        role: Role.ORG_ADMIN,
        status: AccountStatus.APPROVED,
      },
    });
    organizationAdminId = admin.id;
    const student = await prisma.user.create({
      data: {
        organizationId,
        email: `${prefix}-student@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Directory Student',
        role: Role.STUDENT,
        status: AccountStatus.APPROVED,
        studentProfile: { create: { organizationId, studentId: `${prefix}-student`, status: 'APPROVED' } },
      },
    });
    const tutor = await prisma.user.create({
      data: {
        organizationId,
        email: `${prefix}-tutor@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Directory Tutor',
        role: Role.TUTOR,
        status: AccountStatus.APPROVED,
        tutorProfile: { create: { organizationId, tutorId: `${prefix}-tutor`, joiningDate: new Date() } },
      },
    });
    const secondTutor = await prisma.user.create({
      data: {
        organizationId,
        email: `${prefix}-second-tutor@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Directory Second Tutor',
        role: Role.TUTOR,
        status: AccountStatus.APPROVED,
        tutorProfile: { create: { organizationId, tutorId: `${prefix}-second-tutor`, joiningDate: new Date() } },
      },
    });

    const superAdmin = await prisma.user.create({
      data: {
        email: `${prefix}-super@example.test`,
        passwordHash: await bcrypt.hash(password, 4),
        name: 'Directory Super Admin',
        role: Role.SUPER_ADMIN,
        status: AccountStatus.APPROVED,
      },
    });
    superAdminId = superAdmin.id;

    const superAdminLogin = await request(app).post('/api/auth/super-admin/login').send({
      email: superAdmin.email,
      password,
    });
    expect(superAdminLogin.status).toBe(200);
    const superAdminCookie = cookieHeader(superAdminLogin);
    const directoryBase = `/api/super-admin/organizations/${organizationId}/directories`;
    const queryOnlyReason = await request(app).get(`${directoryBase}/students?reason=Reviewing%20support%20request`)
      .set('Cookie', superAdminCookie);
    expect(queryOnlyReason.status).toBe(400);

    const reason = 'Reviewing a documented support request';
    const students = await request(app).get(`${directoryBase}/students?page=1&pageSize=100`)
      .set('Cookie', superAdminCookie)
      .set('X-Access-Reason', reason);
    expect(students.status).toBe(200);
    expect(students.body.data.students).toEqual(expect.arrayContaining([
      expect.objectContaining({ user: expect.objectContaining({ name: 'Directory Student' }) }),
    ]));
    expect(JSON.stringify(students.body)).not.toMatch(/aadhaar|apaar/i);

    const tutors = await request(app).get(`${directoryBase}/tutors?page=1&pageSize=100`)
      .set('Cookie', superAdminCookie)
      .set('X-Access-Reason', reason);
    expect(tutors.status).toBe(200);
    expect(tutors.body.data.tutors).toEqual(expect.arrayContaining([
      expect.objectContaining({ user: expect.objectContaining({ name: 'Directory Tutor' }) }),
    ]));
    expect(await prisma.auditLog.count({
      where: { organizationId, actorId: superAdminId, action: 'SUPER_ADMIN_DIRECTORY_ACCESSED' },
    })).toBe(2);
    const directoryAudit = await prisma.auditLog.findFirstOrThrow({
      where: { organizationId, actorId: superAdminId, action: 'SUPER_ADMIN_DIRECTORY_ACCESSED' },
    });
    expect(directoryAudit.metadata).toMatchObject({ reason });

    const sessions = await request(app).get('/api/super-admin/audit/sessions?role=SUPER_ADMIN')
      .set('Cookie', superAdminCookie);
    expect(sessions.status).toBe(200);
    expect(sessions.body.data.sessions).toEqual(expect.arrayContaining([
      expect.objectContaining({ user: expect.objectContaining({ id: superAdminId, role: Role.SUPER_ADMIN }), active: true }),
    ]));

    const scopedBase = `/api/super-admin/organizations/${organizationId}`;
    const courseInput = (code: string, instructorIds: string[]) => ({
      code,
      title: `Course ${code}`,
      description: 'Super Admin course management test.',
      category: 'Programming',
      learnerCategory: 'COLLEGE',
      eligibleLearnerCategories: ['COLLEGE', 'PROFESSIONAL'],
      plannedHours: 12,
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      minimumAttendancePercent: 75,
      requiresAssessmentPass: true,
      instructorIds,
    });
    const firstCourse = await request(app).post(`${scopedBase}/courses`).set('Cookie', superAdminCookie).send(
      {
        ...courseInput('SA-MULTI-TUTOR-1', [tutor.id, secondTutor.id]),
        registrationMonthlyFee: 125,
        registrationVisibilityEnabled: true,
      },
    );
    expect(firstCourse.status).toBe(201);
    const registrationVisibility = await request(app)
      .get(`/api/super-admin/customization/course-visibility?organizationId=${organizationId}`)
      .set('Cookie', superAdminCookie);
    expect(registrationVisibility.status).toBe(200);
    expect(registrationVisibility.body.data.courses).toEqual(expect.arrayContaining([
      expect.objectContaining({
        courseId: firstCourse.body.data.course.id,
        organizationId,
        learnerCategory: 'COLLEGE',
        enabled: true,
      }),
    ]));
    const registrationOptions = await request(app)
      .get(`/api/auth/registration-options?organizationCode=${organization.code}&category=COLLEGE`);
    expect(registrationOptions.body.data.courses.map((course: { id: string }) => course.id))
      .toContain(firstCourse.body.data.course.id);
    const hiddenFromOtherCategory = await request(app)
      .get(`/api/auth/registration-options?organizationCode=${organization.code}&category=PROFESSIONAL`);
    expect(hiddenFromOtherCategory.body.data.courses.map((course: { id: string }) => course.id))
      .not.toContain(firstCourse.body.data.course.id);
    const disableRegistrationCourse = await request(app)
      .post(`/api/super-admin/customization/course-visibility?organizationId=${organizationId}`)
      .set('Cookie', superAdminCookie)
      .send({
        courseId: firstCourse.body.data.course.id,
        learnerCategory: 'COLLEGE',
        enabled: false,
        displayOrder: 0,
      });
    expect(disableRegistrationCourse.status).toBe(200);
    const disabledRegistrationOptions = await request(app)
      .get(`/api/auth/registration-options?organizationCode=${organization.code}&category=COLLEGE`);
    expect(disabledRegistrationOptions.body.data.courses.map((course: { id: string }) => course.id))
      .not.toContain(firstCourse.body.data.course.id);
    const secondCourse = await request(app).post(`${scopedBase}/courses`).set('Cookie', superAdminCookie).send(
      courseInput('SA-MULTI-TUTOR-2', [tutor.id]),
    );
    expect(secondCourse.status).toBe(201);
    await prisma.tutorReview.create({
      data: {
        organizationId,
        studentId: student.id,
        tutorId: tutor.id,
        courseId: secondCourse.body.data.course.id,
        rating: 5,
        review: 'Clear explanations.',
      },
    });
    const reassigned = await request(app).patch(`${scopedBase}/courses/${firstCourse.body.data.course.id}`)
      .set('Cookie', superAdminCookie)
      .send({ instructorIds: [secondTutor.id] });
    expect(reassigned.status).toBe(200);
    const platformCourses = await request(app).get('/api/super-admin/courses').set('Cookie', superAdminCookie);
    expect(platformCourses.status).toBe(200);
    expect(platformCourses.body.data.courses).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: firstCourse.body.data.course.id,
        organization: expect.objectContaining({ id: organizationId }),
        instructors: [expect.objectContaining({ instructor: expect.objectContaining({ id: secondTutor.id }) })],
      }),
      expect.objectContaining({
        id: secondCourse.body.data.course.id,
        instructors: [expect.objectContaining({ instructor: expect.objectContaining({ id: tutor.id }) })],
      }),
    ]));
    const tutorDetails = await request(app).get(`${directoryBase}/tutors/${tutor.id}`)
      .set('Cookie', superAdminCookie)
      .set('X-Access-Reason', reason);
    expect(tutorDetails.status).toBe(200);
    expect(tutorDetails.body.data.tutor.assignedCourses.map((course: { id: string }) => course.id))
      .toEqual([secondCourse.body.data.course.id]);
    expect(tutorDetails.body.data.tutor.ratingBreakdown).toHaveLength(5);
    expect(tutorDetails.body.data.tutor.ratingBreakdown[4]).toEqual({ rating: 5, count: 1 });
    expect(tutorDetails.body.data.tutor.ratingSummary).toEqual({ averageRating: 5, reviewCount: 1 });
    expect(tutorDetails.body.data.tutor.reviews).toEqual([
      expect.objectContaining({ review: 'Clear explanations.', student: null }),
    ]);
    expect(await prisma.auditLog.count({
      where: { organizationId, actorId: superAdminId, action: 'SUPER_ADMIN_DIRECTORY_ACCESSED' },
    })).toBe(3);
    for (const path of [
      '/courses',
      '/notes',
      '/media',
      '/learning/teacher/questions',
      '/learning/teacher/practice-sets',
      '/learning/teacher/assessments',
      '/portal/manage/sessions',
      '/portal/manage/library',
    ]) {
      const response = await request(app).get(`${scopedBase}${path}`).set('Cookie', superAdminCookie);
      expect(response.status, path).toBe(200);
    }

    const adminLogin = await request(app).post('/api/auth/org-admin/login').send({
      organizationCode: organization.code,
      email: admin.email,
      password,
    });
    expect(adminLogin.status).toBe(200);
    const organizationTutorDetails = await request(app).get(`/api/tutors/${tutor.id}`)
      .set('Cookie', cookieHeader(adminLogin));
    expect(organizationTutorDetails.status).toBe(200);
    expect(organizationTutorDetails.body.data.tutor.assignedCourses.map((course: { id: string }) => course.id))
      .toEqual([secondCourse.body.data.course.id]);
    expect(organizationTutorDetails.body.data.tutor.ratingSummary).toEqual({ averageRating: 5, reviewCount: 1 });
    expect(organizationTutorDetails.body.data.tutor.reviews).toEqual([
      expect.objectContaining({
        review: 'Clear explanations.',
        student: expect.objectContaining({ name: student.name }),
      }),
    ]);
    const forbiddenPlatformCourses = await request(app).get('/api/super-admin/courses')
      .set('Cookie', cookieHeader(adminLogin));
    expect(forbiddenPlatformCourses.status).toBe(403);
    const forbiddenAudit = await request(app).get('/api/super-admin/audit/sessions')
      .set('Cookie', cookieHeader(adminLogin));
    expect(forbiddenAudit.status).toBe(403);
  });
});
