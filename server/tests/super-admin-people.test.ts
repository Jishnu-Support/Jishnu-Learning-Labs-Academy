import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {
  AccountStatus,
  CourseStatus,
  LearnerCategory,
  OrganizationStatus,
  PrismaClient,
  Role,
} from '@prisma/client';
import { app } from '../src/app.js';
import { tutorProofStorage } from '../src/modules/super-admin/tutor-proof.storage.js';

const prisma = new PrismaClient();
const password = 'SuperAdminPeople!123';
const prefix = `people-${Date.now()}`;
let organizationId: string | null = null;
let selfOrganizationId: string | null = null;
let superAdminId: string | null = null;
let superAdminCookie = '';
const selfUserIds: string[] = [];
const selfCourseIds: string[] = [];
const selfAuditTargetIds: string[] = [];
let foreignOrganizationId: string | null = null;

function cookieHeader(response: { headers: { 'set-cookie'?: string | string[] } }): string {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function createCourse(
  code: string,
  title: string,
  tenantId = organizationId!,
  status: CourseStatus = CourseStatus.PUBLISHED,
) {
  return prisma.course.create({
    data: {
      organizationId: tenantId,
      code,
      title,
      description: 'Super Admin people API test course.',
      category: 'Languages',
      learnerCategory: LearnerCategory.SCHOOL,
      eligibleLearnerCategories: [LearnerCategory.SCHOOL],
      plannedHours: 20,
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'),
      status,
    },
  });
}

beforeAll(async () => {
  await prisma.$connect();
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} Academy`,
      code: `${prefix}-academy`,
      headName: 'Test Head',
      contactNumber: '+15555550199',
      email: `${prefix}@example.test`,
      address: '1 Test Street',
      city: 'Test City',
      state: 'Test State',
      country: 'Test Country',
      status: OrganizationStatus.ACTIVE,
    },
  });
  organizationId = organization.id;

  const superAdmin = await prisma.user.create({
    data: {
      email: `${prefix}-admin@example.test`,
      passwordHash: await bcrypt.hash(password, 4),
      name: 'People API Super Admin',
      role: Role.SUPER_ADMIN,
      status: AccountStatus.APPROVED,
    },
  });
  superAdminId = superAdmin.id;
  const login = await request(app).post('/api/auth/super-admin/login')
    .send({ email: superAdmin.email, password });
  expect(login.status).toBe(200);
  superAdminCookie = cookieHeader(login);
});

afterAll(async () => {
  if (organizationId) {
    await prisma.enrollment.deleteMany({ where: { organizationId } });
    await prisma.studentProfile.deleteMany({ where: { organizationId } });
    await prisma.auditLog.deleteMany({ where: { organizationId } });
    await prisma.user.deleteMany({ where: { organizationId } });
    await prisma.course.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
  }
  if (foreignOrganizationId) {
    await prisma.course.deleteMany({ where: { organizationId: foreignOrganizationId } });
    await prisma.organization.deleteMany({ where: { id: foreignOrganizationId } });
  }
  if (selfOrganizationId) {
    const selfProofs = await prisma.tutorProofDocument.findMany({
      where: { tutorId: { in: selfUserIds } },
      select: { storageKey: true },
    });
    await Promise.all(selfProofs.map(({ storageKey }) => tutorProofStorage.remove(storageKey)));
    await prisma.enrollment.deleteMany({ where: { organizationId: selfOrganizationId, studentId: { in: selfUserIds } } });
    await prisma.studentProfile.deleteMany({ where: { organizationId: selfOrganizationId, userId: { in: selfUserIds } } });
    await prisma.auditLog.deleteMany({ where: { organizationId: selfOrganizationId, targetId: { in: selfAuditTargetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: selfUserIds } } });
    await prisma.course.deleteMany({ where: { organizationId: selfOrganizationId, id: { in: selfCourseIds } } });
  }
  if (superAdminId) await prisma.user.deleteMany({ where: { id: superAdminId } });
  await prisma.$disconnect();
});

describe('Super Admin people management', () => {
  it('creates Tutors and Students with scoped courses, validates school courses, and enforces Super Admin access', async () => {
    const unauthenticated = await request(app).get('/api/super-admin/people/options');
    expect(unauthenticated.status).toBe(401);

    const tamil = await createCourse(`${prefix}-tamil`, 'Tamil');
    const unsupported = await createCourse(`${prefix}-unsupported`, 'Advanced Language Lab');
    const draftCourse = await createCourse(`${prefix}-draft`, 'Tamil', organizationId!, CourseStatus.DRAFT);
    const foreignOrganization = await prisma.organization.create({
      data: {
        name: `${prefix} Foreign Academy`,
        code: `${prefix}-foreign`,
        headName: 'Foreign Head',
        contactNumber: '+15555550199',
        email: `${prefix}-foreign@example.test`,
        address: '1 Foreign Street',
        city: 'Foreign City',
        state: 'Test State',
        country: 'United States',
        status: OrganizationStatus.ACTIVE,
      },
    });
    foreignOrganizationId = foreignOrganization.id;
    const foreignTamil = await createCourse(`${prefix}-foreign-tamil`, 'Tamil', foreignOrganization.id);
    const tutorInput = {
      name: 'Tamil Tutor',
      type: 'ORGANIZATION',
      organizationId,
      educationQualification: 'Bachelor of Education',
      subjectsHandled: JSON.stringify(['Tamil']),
      email: `${prefix}-tutor@example.test`,
      password: 'TutorPassword!123',
    };
    const createdTutor = await request(app).post('/api/super-admin/tutors')
      .set('Cookie', superAdminCookie)
      .field(tutorInput);
    expect(createdTutor.status).toBe(201);
    expect(createdTutor.body.data.tutor).toMatchObject({
      name: tutorInput.name,
      status: AccountStatus.APPROVED,
      organization: { id: organizationId },
    });
    expect(JSON.stringify(createdTutor.body)).not.toMatch(/TutorPassword!123|passwordHash/i);
    const tutorId = createdTutor.body.data.tutor.id as string;
    expect(await prisma.courseInstructor.count({ where: { organizationId: organizationId!, courseId: tamil.id, instructorId: tutorId } })).toBe(1);

    const duplicateTutor = await request(app).post('/api/super-admin/tutors')
      .set('Cookie', superAdminCookie)
      .field({ ...tutorInput, name: 'Duplicate Tutor' });
    expect(duplicateTutor.status).toBe(409);

    const missingSelfProof = await request(app).post('/api/super-admin/tutors')
      .set('Cookie', superAdminCookie)
      .field({
        name: 'Self Tutor',
        type: 'SELF',
        educationQualification: tutorInput.educationQualification,
        subjectsHandled: tutorInput.subjectsHandled,
        email: `${prefix}-self-tutor@example.test`,
        password: tutorInput.password,
      });
    expect(missingSelfProof.status).toBe(400);
    expect(missingSelfProof.body.error.message).toMatch(/both a Degree Certificate and Aadhaar Card/i);

    const selfOrganization = await prisma.organization.findFirstOrThrow({
      where: { code: 'SELF', isSystem: true, isPlatformOwner: false },
      select: { id: true },
    });
    selfOrganizationId = selfOrganization.id;
    const selfCourse = await createCourse(`${prefix}-self-tamil`, 'Tamil', selfOrganization.id);
    selfCourseIds.push(selfCourse.id);
    const baseOptions = await request(app).get('/api/super-admin/people/options').set('Cookie', superAdminCookie);
    expect(baseOptions.status).toBe(200);
    expect(baseOptions.body.data.courses).toEqual([]);
    expect(baseOptions.body.data.tutors).toEqual([]);
    expect(baseOptions.body.data.organizations.map((item: { id: string }) => item.id)).not.toContain(selfOrganization.id);
    const selfTutor = await request(app).post('/api/super-admin/tutors')
      .set('Cookie', superAdminCookie)
      .field({
        name: 'Independent Tamil Tutor',
        type: 'SELF',
        educationQualification: 'Bachelor of Education',
        subjectsHandled: JSON.stringify(['Tamil']),
        email: `${prefix}-self-tutor@example.test`,
        password: 'TutorPassword!123',
      })
      .attach('degreeCertificate', Buffer.from('%PDF-1.4\n%degree-proof\n'), {
        filename: 'degree.pdf',
        contentType: 'application/pdf',
      })
      .attach('aadhaarCard', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/j6sAAAAASUVORK5CYII=', 'base64'), {
        filename: 'identity.png',
        contentType: 'image/png',
      });
    expect(selfTutor.status).toBe(201);
    const selfTutorId = selfTutor.body.data.tutor.id as string;
    const selfTutorProfileId = selfTutor.body.data.tutor.tutorProfile.id as string;
    selfUserIds.push(selfTutorId);
    selfAuditTargetIds.push(selfTutorProfileId);
    expect(selfTutor.body.data.tutor.organization.name).toBe('Independent');
    expect(selfTutor.body.data.tutor.proofDocuments).toHaveLength(2);
    const proofView = await request(app)
      .get(`/api/super-admin/tutors/${selfTutorId}/proofs/DEGREE_CERTIFICATE`)
      .set('Cookie', superAdminCookie);
    expect(proofView.status).toBe(200);
    expect(proofView.headers['content-type']).toMatch(/application\/pdf/);

    const selfOptionsPath = `/api/super-admin/people/options?type=SELF&category=SCHOOL`;
    const selfOptions = await request(app).get(selfOptionsPath).set('Cookie', superAdminCookie);
    expect(selfOptions.status).toBe(200);
    expect(selfOptions.body.data.courses).toEqual([
      expect.objectContaining({ id: selfCourse.id, title: 'Tamil' }),
    ]);
    const selfTutorOptions = await request(app)
      .get(`${selfOptionsPath}&courseId=${selfCourse.id}`)
      .set('Cookie', superAdminCookie);
    expect(selfTutorOptions.body.data.tutors).toEqual([
      expect.objectContaining({ id: selfTutorId, name: 'Independent Tamil Tutor' }),
    ]);

    const selfStudent = await request(app).post('/api/super-admin/students')
      .set('Cookie', superAdminCookie)
      .send({
        name: 'Independent Tamil Student',
        type: 'SELF',
        learnerCategory: 'SCHOOL',
        schoolName: 'Independent School',
        classGrade: 'Grade 7',
        fatherName: 'Student Father',
        motherName: 'Student Mother',
        currentEducation: 'Grade 7',
        courseId: selfCourse.id,
        tutorId: selfTutorId,
        phone: '+15555550177',
        email: `${prefix}-self-student@example.test`,
        password: 'StudentPassword!123',
      });
    expect(selfStudent.status).toBe(201);
    selfUserIds.push(selfStudent.body.data.student.id as string);
    selfAuditTargetIds.push(selfStudent.body.data.student.studentProfile.id as string);
    expect(selfStudent.body.data.student.organization.name).toBe('Independent');
    const selfStudentLogin = await request(app).post('/api/auth/students/login').send({
      organizationCode: 'SELF',
      studentId: `${prefix}-self-student@example.test`,
      password: 'StudentPassword!123',
    });
    expect(selfStudentLogin.status).toBe(200);

    const optionsPath = `/api/super-admin/people/options?type=ORGANIZATION&organizationId=${organizationId}&category=SCHOOL`;
    const options = await request(app).get(optionsPath).set('Cookie', superAdminCookie);
    expect(options.status).toBe(200);
    expect(options.body.data.courses.map((course: { title: string }) => course.title)).toContain('Tamil');
    expect(options.body.data.courses.map((course: { title: string }) => course.title)).not.toContain('Advanced Language Lab');
    expect(options.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(draftCourse.id);
    expect(options.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(foreignTamil.id);

    const tutorOptions = await request(app)
      .get(`${optionsPath}&courseId=${tamil.id}`)
      .set('Cookie', superAdminCookie);
    expect(tutorOptions.status).toBe(200);
    expect(tutorOptions.body.data.tutors).toEqual([
      expect.objectContaining({ id: tutorId, name: tutorInput.name }),
    ]);

    const studentInput = {
      name: 'Tamil Student',
      type: 'ORGANIZATION',
      organizationId,
      learnerCategory: 'SCHOOL',
      schoolName: 'Test School',
      classGrade: 'Grade 8',
      fatherName: 'Test Father',
      motherName: 'Test Mother',
      currentEducation: 'Grade 8',
      courseId: tamil.id,
      tutorId,
      phone: '+15555550188',
      email: `${prefix}-student@example.test`,
      password: 'StudentPassword!123',
    };
    const invalidCourse = await request(app).post('/api/super-admin/students')
      .set('Cookie', superAdminCookie)
      .send({ ...studentInput, courseId: unsupported.id });
    expect(invalidCourse.status).toBe(400);

    const createdStudent = await request(app).post('/api/super-admin/students')
      .set('Cookie', superAdminCookie)
      .send(studentInput);
    expect(createdStudent.status).toBe(201);
    expect(createdStudent.body.data.student).toMatchObject({
      name: studentInput.name,
      status: AccountStatus.APPROVED,
      studentProfile: { learnerCategory: LearnerCategory.SCHOOL },
      course: { id: tamil.id, title: 'Tamil' },
      tutor: { id: tutorId, name: tutorInput.name },
    });
    expect(createdStudent.body.data.student.studentProfile.studentId).toMatch(/^STU-/);
    expect(JSON.stringify(createdStudent.body)).not.toMatch(/StudentPassword!123|passwordHash|aadhaarEncrypted/i);

    const duplicateStudent = await request(app).post('/api/super-admin/students')
      .set('Cookie', superAdminCookie)
      .send(studentInput);
    expect(duplicateStudent.status).toBe(409);

    const listedStudents = await request(app).get('/api/super-admin/students')
      .set('Cookie', superAdminCookie)
      .query({ organizationId, category: 'SCHOOL', courseId: tamil.id });
    expect(listedStudents.status).toBe(200);
    expect(listedStudents.body.data.students).toEqual([
      expect.objectContaining({
        studentId: createdStudent.body.data.student.studentProfile.studentId,
        name: studentInput.name,
        organizationName: `${prefix} Academy`,
        course: { id: tamil.id, title: 'Tamil', code: `${prefix}-tamil` },
        tutor: { name: tutorInput.name },
      }),
    ]);
  });
});
