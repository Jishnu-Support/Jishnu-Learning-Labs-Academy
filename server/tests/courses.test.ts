import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {
  AccountStatus,
  CourseStatus,
  EnrollmentStatus,
  LearnerCategory,
  OrganizationStatus,
  PrismaClient,
  Role,
  StudentStatus,
  type User,
} from '@prisma/client';
import { app } from '../src/app.js';
import { seedCourses } from '../prisma/seed.js';

const prisma = new PrismaClient();
const password = 'CourseTest!1234';
const prefix = `courses-${Date.now()}`;
const organizationIds: string[] = [];
let sharedCatalogSourceId: string | null = null;

async function makeOrganization(suffix: string) {
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} ${suffix}`,
      code: `${prefix}-${suffix.toLowerCase()}`,
      headName: 'Course Test Head',
      contactNumber: '+15555550100',
      email: `${prefix}-${suffix.toLowerCase()}@example.test`,
      address: '10 Course Street',
      city: 'Course City',
      state: 'Test State',
      country: 'United States',
      status: OrganizationStatus.ACTIVE,
    },
  });
  organizationIds.push(organization.id);
  return organization;
}

async function makeUser(
  organizationId: string,
  role: Role,
  suffix: string,
  status: AccountStatus = AccountStatus.APPROVED,
): Promise<User> {
  return prisma.user.create({
    data: {
      organizationId,
      email: `${prefix}-${suffix}@example.test`,
      passwordHash: await bcrypt.hash(password, 4),
      name: `${suffix} User`,
      role,
      status,
      isActive: true,
      ...(role === Role.STUDENT ? {
        studentProfile: {
          create: {
            organizationId,
            studentId: `${prefix}-${suffix}`,
            learnerCategory: LearnerCategory.PROFESSIONAL,
            status: status === AccountStatus.APPROVED ? StudentStatus.APPROVED : StudentStatus.PENDING,
          },
        },
      } : {}),
      ...(role === Role.TUTOR ? {
        tutorProfile: {
          create: {
            organizationId,
            tutorId: `${prefix}-${suffix}`,
          },
        },
      } : {}),
    },
  });
}

function cookieHeader(response: { headers: { 'set-cookie'?: string | string[] } }): string {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function login(role: 'org-admin' | 'tutors' | 'students', organizationCode: string, user: User) {
  const endpoint = role === 'org-admin' ? '/api/auth/org-admin/login' : `/api/auth/${role}/login`;
  const body = role === 'students'
    ? {
      organizationCode,
      studentId: (await prisma.studentProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { studentId: true } })).studentId,
      password,
    }
    : role === 'tutors'
      ? { organizationCode, identifier: user.email, password }
      : { organizationCode, email: user.email, password };
  const response = await request(app).post(endpoint).send(body);
  if (response.status !== 200) throw new Error(`Test login failed for ${user.email}: ${response.status}`);
  return cookieHeader(response);
}

function courseInput(code: string, instructorIds: string[]) {
  return {
    code,
    title: `Course ${code}`,
    description: 'A course description.',
    category: 'Test',
    plannedHours: 6,
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    minimumAttendancePercent: 75,
    requiresAssessmentPass: true,
    instructorIds,
  };
}

let organization: Awaited<ReturnType<typeof makeOrganization>>;
let otherOrganization: Awaited<ReturnType<typeof makeOrganization>>;
let admin: User;
let instructor: User;
let secondInstructor: User;
let otherInstructor: User;
let student: User;
let secondStudent: User;
let northstarStudent: User;
let northstarPendingStudent: User;
let otherAdmin: User;
let otherAdminCookie: string;
let adminCookie: string;
let instructorCookie: string;
let studentCookie: string;

beforeAll(async () => {
  await prisma.$connect();
  organization = await makeOrganization('primary');
  otherOrganization = await makeOrganization('other');
  admin = await makeUser(organization.id, Role.ORG_ADMIN, 'admin');
  instructor = await makeUser(organization.id, Role.TUTOR, 'tutor');
  secondInstructor = await makeUser(organization.id, Role.TUTOR, 'second-tutor');
  otherInstructor = await makeUser(otherOrganization.id, Role.TUTOR, 'other-tutor');
  student = await makeUser(organization.id, Role.STUDENT, 'student');
  secondStudent = await makeUser(organization.id, Role.STUDENT, 'second-student');
  northstarStudent = await makeUser(otherOrganization.id, Role.STUDENT, 'northstar-student');
  northstarPendingStudent = await makeUser(otherOrganization.id, Role.STUDENT, 'northstar-pending', AccountStatus.PENDING);
  otherAdmin = await makeUser(otherOrganization.id, Role.ORG_ADMIN, 'other-admin');
  adminCookie = await login('org-admin', organization.code!, admin);
  instructorCookie = await login('tutors', organization.code!, instructor);
  studentCookie = await login('students', organization.code!, student);
  otherAdminCookie = await login('org-admin', otherOrganization.code!, otherAdmin);
});

afterAll(async () => {
  if (organizationIds.length) {
    await prisma.certificate.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.course.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.note.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.auditLog.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
  }
  if (sharedCatalogSourceId) await prisma.course.deleteMany({ where: { id: sharedCatalogSourceId } });
  await prisma.$disconnect();
});

describe('course management and student enrollment', () => {
  it('lets assigned Tutors open a course and rejects unassigned Tutors', async () => {
    const created = await request(app).post('/api/courses').set('Cookie', adminCookie)
      .send(courseInput(`TA-${Date.now()}`, [instructor.id]));
    expect(created.status).toBe(201);
    const courseId = created.body.data.course.id as string;
    const otherTutorCookie = await login('tutors', organization.code!, secondInstructor);

    const assigned = await request(app).get(`/api/courses/${courseId}`).set('Cookie', instructorCookie);
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.course.id).toBe(courseId);
    const unassigned = await request(app).get(`/api/courses/${courseId}`).set('Cookie', otherTutorCookie);
    expect(unassigned.status).toBe(403);

    await prisma.enrollment.createMany({
      data: [
        { organizationId: organization.id, courseId, studentId: student.id, selectedTutorId: instructor.id, status: EnrollmentStatus.COMPLETED },
        { organizationId: organization.id, courseId, studentId: secondStudent.id, selectedTutorId: secondInstructor.id, status: EnrollmentStatus.COMPLETED },
      ],
    });
    await prisma.certificate.createMany({
      data: [
        {
          organizationId: organization.id, courseId, studentId: student.id,
          certificateNo: `${prefix}-assigned`, verificationCode: `${prefix}-assigned-verification`,
        },
        {
          organizationId: organization.id, courseId, studentId: secondStudent.id,
          certificateNo: `${prefix}-other`, verificationCode: `${prefix}-other-verification`,
        },
      ],
    });
    const certificates = await request(app).get(`/api/courses/${courseId}/certificates`).set('Cookie', instructorCookie);
    expect(certificates.status).toBe(200);
    expect(certificates.body.data.certificates.map((certificate: { certificateNo: string }) => certificate.certificateNo))
      .toEqual([`${prefix}-assigned`]);
  });

  it('adds organization courses from custom details or the shared catalog and protects active enrollments', async () => {
    const selfOrganization = await prisma.organization.findFirstOrThrow({
      where: { code: 'SELF', isSystem: true, isPlatformOwner: false },
      select: { id: true },
    });
    const catalogSource = await prisma.course.create({
      data: {
        organizationId: selfOrganization.id,
        code: `${prefix}-shared`.slice(0, 24),
        title: `Shared ${prefix}`,
        category: 'Programming',
        learnerCategory: LearnerCategory.PROFESSIONAL,
        eligibleLearnerCategories: [LearnerCategory.PROFESSIONAL],
        plannedHours: 16,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        status: CourseStatus.PUBLISHED,
      },
    });
    sharedCatalogSourceId = catalogSource.id;

    const created = await request(app).post('/api/courses/mine').set('Cookie', adminCookie).send({
      title: `Admin Course ${prefix}`,
      category: 'PROFESSIONAL',
      description: 'Created from My Courses.',
      durationHours: 18,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.course).toMatchObject({
      organizationId: organization.id,
      title: `Admin Course ${prefix}`,
      status: CourseStatus.PUBLISHED,
      createdById: admin.id,
    });
    const courseId = created.body.data.course.id as string;
    const duplicate = await request(app).post('/api/courses/mine').set('Cookie', adminCookie).send({
      title: `admin course ${prefix}`,
      category: 'PROFESSIONAL',
    });
    expect(duplicate.status).toBe(409);

    const catalog = await request(app).get('/api/courses/catalog').set('Cookie', adminCookie);
    expect(catalog.status).toBe(200);
    expect(catalog.body.data.courses).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: catalogSource.id, title: catalogSource.title }),
    ]));
    const copied = await request(app).post('/api/courses/catalog').set('Cookie', adminCookie)
      .send({ catalogCourseId: catalogSource.id });
    expect(copied.status).toBe(201);
    expect(copied.body.data.course).toMatchObject({
      organizationId: organization.id,
      catalogSourceId: catalogSource.id,
      title: catalogSource.title,
      createdById: admin.id,
    });
    const copiedCourseId = copied.body.data.course.id as string;

    const visibleToOtherTenant = await request(app).get('/api/courses').set('Cookie', otherAdminCookie);
    expect(visibleToOtherTenant.body.data.courses.map((course: { id: string }) => course.id))
      .not.toContain(courseId);
    const foreignEdit = await request(app).patch(`/api/courses/${courseId}`).set('Cookie', otherAdminCookie)
      .send({ title: 'Unauthorized edit' });
    expect(foreignEdit.status).toBe(403);
    const foreignArchive = await request(app).post(`/api/courses/${courseId}/archive`).set('Cookie', otherAdminCookie);
    expect(foreignArchive.status).toBe(403);

    await prisma.enrollment.create({
      data: { organizationId: organization.id, courseId, studentId: secondStudent.id, status: EnrollmentStatus.ACTIVE },
    });
    const blockedCategoryChange = await request(app).patch(`/api/courses/${courseId}`).set('Cookie', adminCookie)
      .send({ learnerCategory: 'COLLEGE', eligibleLearnerCategories: ['COLLEGE'] });
    expect(blockedCategoryChange.status).toBe(409);
    expect(blockedCategoryChange.body.error.message).toMatch(/category cannot be changed/i);
    const blockedArchive = await request(app).post(`/api/courses/${courseId}/archive`).set('Cookie', adminCookie);
    expect(blockedArchive.status).toBe(409);
    expect(blockedArchive.body.error.message).toMatch(/active student enrollments/i);

    const archivedWithoutEnrollment = await request(app).post(`/api/courses/${copiedCourseId}/archive`).set('Cookie', adminCookie);
    expect(archivedWithoutEnrollment.status).toBe(200);
    expect(archivedWithoutEnrollment.body.data.course.status).toBe(CourseStatus.ARCHIVED);

    await prisma.enrollment.deleteMany({ where: { courseId } });
    await prisma.course.deleteMany({ where: { id: { in: [courseId, copiedCourseId] } } });
  });

  it('filters by registration category and rejects incompatible enrollment while allowing shared courses', async () => {
    const schoolCourse = await prisma.course.create({
      data: {
        organizationId: organization.id, code: 'CATEGORY-SCHOOL-1', title: 'School Mathematics', category: 'Mathematics',
        learnerCategory: 'SCHOOL', eligibleLearnerCategories: ['SCHOOL'], plannedHours: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date('2027-01-01T00:00:00.000Z'), status: 'PUBLISHED',
      },
    });
    const collegeCourse = await prisma.course.create({
      data: {
        organizationId: organization.id, code: 'CATEGORY-COLLEGE-1', title: 'College Java', category: 'Programming',
        learnerCategory: 'COLLEGE', eligibleLearnerCategories: ['COLLEGE'], plannedHours: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date('2027-01-01T00:00:00.000Z'), status: 'PUBLISHED',
      },
    });
    const professionalCourse = await prisma.course.create({
      data: {
        organizationId: organization.id, code: 'CATEGORY-PRO-1', title: 'Professional DevOps', category: 'Cloud',
        learnerCategory: 'PROFESSIONAL', eligibleLearnerCategories: ['PROFESSIONAL'], plannedHours: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date('2027-01-01T00:00:00.000Z'), status: 'PUBLISHED',
      },
    });
    const sharedCreated = await request(app).post('/api/courses').set('Cookie', adminCookie).send({
      ...courseInput('CATEGORY-SHARED-1', [instructor.id]),
      title: 'Full Stack Development',
      category: 'Web Development',
      learnerCategory: 'COLLEGE',
      eligibleLearnerCategories: ['COLLEGE', 'PROFESSIONAL'],
    });
    expect(sharedCreated.status).toBe(201);
    expect(sharedCreated.body.data.course.eligibleLearnerCategories).toEqual(['COLLEGE', 'PROFESSIONAL']);
    const sharedCourse = sharedCreated.body.data.course;
    const sharedTopic = await request(app).post(`/api/courses/${sharedCourse.id}/topics`)
      .set('Cookie', instructorCookie)
      .send({ title: 'Shared course topic', plannedHours: 1 });
    expect(sharedTopic.status).toBe(201);
    expect((await request(app).post(`/api/courses/${sharedCourse.id}/publish`).set('Cookie', instructorCookie)).status).toBe(200);
    const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: student.id } });
    await prisma.studentProfile.update({ where: { id: profile.id }, data: { learnerCategory: LearnerCategory.SCHOOL } });

    const schoolBrowse = await request(app).get('/api/student/courses/browse').set('Cookie', studentCookie);
    expect(schoolBrowse.body.data.courses.map((course: { id: string }) => course.id)).toEqual([schoolCourse.id]);
    expect((await request(app).post(`/api/student/courses/${collegeCourse.id}/enroll`).set('Cookie', studentCookie)).status).toBe(403);

    await prisma.studentProfile.update({ where: { id: profile.id }, data: { learnerCategory: LearnerCategory.COLLEGE } });
    const collegeBrowse = await request(app).get('/api/student/courses/browse').set('Cookie', studentCookie);
    expect(new Set(collegeBrowse.body.data.courses.map((course: { id: string }) => course.id))).toEqual(new Set([collegeCourse.id, sharedCourse.id]));
    expect((await request(app).get('/api/student/courses/browse?category=PROFESSIONAL').set('Cookie', studentCookie)).status).toBe(403);
    expect((await request(app).post(`/api/student/courses/${professionalCourse.id}/enroll`).set('Cookie', studentCookie)).status).toBe(403);

    await prisma.studentProfile.update({ where: { id: profile.id }, data: { learnerCategory: LearnerCategory.PROFESSIONAL } });
    const professionalBrowse = await request(app).get('/api/student/courses/browse').set('Cookie', studentCookie);
    expect(new Set(professionalBrowse.body.data.courses.map((course: { id: string }) => course.id))).toEqual(new Set([professionalCourse.id, sharedCourse.id]));
    expect((await request(app).get(`/api/student/courses/${schoolCourse.id}`).set('Cookie', studentCookie)).status).toBe(404);
    const enrollment = await request(app).post(`/api/student/courses/${sharedCourse.id}/enroll`).set('Cookie', studentCookie);
    expect(enrollment.status).toBe(201);
    expect((await request(app).get('/api/student/courses/enrolled').set('Cookie', studentCookie)).body.data.enrollments
      .map((item: { course: { id: string } }) => item.course.id)).toContain(sharedCourse.id);
  });

  it('creates tenant-scoped courses, enforces organization-unique codes, and protects instructor ownership', async () => {
    const created = await request(app).post('/api/courses').set('Cookie', adminCookie).send(courseInput('FOUNDATION-1', [instructor.id]));
    expect(created.status).toBe(201);
    const duplicate = await request(app).post('/api/courses').set('Cookie', adminCookie).send(courseInput('FOUNDATION-1', [instructor.id]));
    expect(duplicate.status).toBe(409);
    const otherTenantSameCode = await request(app).post('/api/courses').set('Cookie', otherAdminCookie).send(courseInput('FOUNDATION-1', [otherInstructor.id]));
    expect(otherTenantSameCode.status).toBe(201);

    const draft = await request(app).post('/api/courses').set('Cookie', adminCookie).send(courseInput('DRAFT-1', [instructor.id]));
    const visibleToAssignedInstructor = await request(app).get('/api/courses').set('Cookie', instructorCookie);
    expect(visibleToAssignedInstructor.body.data.courses.map((course: { id: string }) => course.id)).toContain(created.body.data.course.id);
    expect(visibleToAssignedInstructor.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(otherTenantSameCode.body.data.course.id);

    const secondInstructor = await makeUser(organization.id, Role.TUTOR, 'unassigned-tutor');
    const secondInstructorCookie = await login('tutors', organization.code!, secondInstructor);
    expect((await request(app).get(`/api/courses/${draft.body.data.course.id}`).set('Cookie', secondInstructorCookie)).status).toBe(403);
    expect((await request(app).patch(`/api/courses/${draft.body.data.course.id}`).set('Cookie', secondInstructorCookie).send({ title: 'Forbidden update' })).status).toBe(403);
    expect((await request(app).get(`/api/courses/${created.body.data.course.id}`).set('Cookie', studentCookie)).status).toBe(403);
  });

  it('keeps registration courses category-scoped, supports explicit draft visibility, and archives without deleting', async () => {
    const registrationCourse = await request(app).post('/api/courses').set('Cookie', adminCookie).send({
      ...courseInput('REG-SCHOOL-1', [instructor.id]),
      title: 'School Algebra',
      learnerCategory: LearnerCategory.SCHOOL,
      eligibleLearnerCategories: [LearnerCategory.SCHOOL],
      registrationMonthlyFee: 125,
      registrationVisibilityEnabled: true,
    });
    expect(registrationCourse.status).toBe(201);
    const courseId = registrationCourse.body.data.course.id as string;
    const duplicateTitle = await request(app).post('/api/courses').set('Cookie', adminCookie).send({
      ...courseInput('REG-SCHOOL-2', [instructor.id]),
      title: 'school algebra',
      learnerCategory: LearnerCategory.SCHOOL,
      eligibleLearnerCategories: [LearnerCategory.SCHOOL],
      registrationMonthlyFee: 125,
      registrationVisibilityEnabled: true,
    });
    expect(duplicateTitle.status).toBe(409);

    const schoolOptions = await request(app).get(`/api/auth/registration-options?organizationCode=${organization.code}&category=SCHOOL`);
    const collegeOptions = await request(app).get(`/api/auth/registration-options?organizationCode=${organization.code}&category=COLLEGE`);
    expect(schoolOptions.body.data.courses.map((course: { id: string }) => course.id)).toContain(courseId);
    expect(collegeOptions.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(courseId);

    const visibilityResponse = await request(app).get('/api/org-admin/customization/course-visibility').set('Cookie', adminCookie);
    const visibility = visibilityResponse.body.data.courses.find((item: { courseId: string }) => item.courseId === courseId);
    expect(visibility).toMatchObject({ learnerCategory: LearnerCategory.SCHOOL, enabled: true });
    const wrongCategory = await request(app).post('/api/org-admin/customization/course-visibility').set('Cookie', adminCookie).send({
      courseId,
      learnerCategory: LearnerCategory.COLLEGE,
      enabled: true,
      displayOrder: 0,
    });
    expect(wrongCategory.status).toBe(400);
    const disabled = await request(app).post('/api/org-admin/customization/course-visibility').set('Cookie', adminCookie).send({
      courseId,
      learnerCategory: LearnerCategory.SCHOOL,
      enabled: false,
      displayOrder: 0,
    });
    expect(disabled.status).toBe(200);
    const disabledOptions = await request(app).get(`/api/auth/registration-options?organizationCode=${organization.code}&category=SCHOOL`);
    expect(disabledOptions.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(courseId);

    const archived = await request(app).post(`/api/courses/${courseId}/archive`).set('Cookie', adminCookie);
    expect(archived.status).toBe(200);
    expect(await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } })).toEqual({ status: 'ARCHIVED' });
    expect(await prisma.registrationCourseVisibility.findUnique({
      where: {
        organizationId_courseId_learnerCategory: {
          organizationId: organization.id,
          courseId,
          learnerCategory: LearnerCategory.SCHOOL,
        },
      },
      select: { enabled: true },
    })).toEqual({ enabled: false });
  });

  it('keeps drafts hidden, calculates topic progress, searches enrollment by student ID, and blocks duplicate enrollment', async () => {
    const draft = await request(app).post('/api/courses').set('Cookie', adminCookie).send(courseInput('PROGRESS-1', [instructor.id]));
    const courseId = draft.body.data.course.id as string;
    await request(app).post(`/api/courses/${courseId}/topics`).set('Cookie', instructorCookie).send({ title: 'Topic one', plannedHours: 3 });
    const secondTopic = await request(app).post(`/api/courses/${courseId}/topics`).set('Cookie', instructorCookie).send({ title: 'Topic two', plannedHours: 3 });
    const draftBrowse = await request(app).get('/api/student/courses/browse').set('Cookie', studentCookie);
    expect(draftBrowse.body.data.courses.map((course: { id: string }) => course.id)).not.toContain(courseId);

    expect((await request(app).post(`/api/courses/${courseId}/publish`).set('Cookie', instructorCookie)).status).toBe(200);
    const enrolled = await request(app).post(`/api/student/courses/${courseId}/enroll`).set('Cookie', studentCookie);
    expect(enrolled.status).toBe(201);
    expect(enrolled.body.data.enrollment.status).toBe('ACTIVE');
    expect((await request(app).put('/api/tutors/preferred').set('Cookie', studentCookie).send({
      courseId,
      tutorId: instructor.id,
    })).status).toBe(200);
    expect((await request(app).post(`/api/student/courses/${courseId}/enroll`).set('Cookie', studentCookie)).status).toBe(409);
    const initialDetail = await request(app).get(`/api/student/courses/${courseId}`).set('Cookie', studentCookie);
    expect(initialDetail.body.data.course.progressPercent).toBe(0);

    await request(app).patch(`/api/courses/${courseId}/topics/${secondTopic.body.data.topic.id}`).set('Cookie', instructorCookie).send({ covered: true });
    const updatedDetail = await request(app).get(`/api/student/courses/${courseId}`).set('Cookie', studentCookie);
    expect(updatedDetail.body.data.course.progressPercent).toBe(50);
    expect(updatedDetail.body.data.course.topics[1].covered).toBe(true);

    const studentId = student.email.includes('student') ? `${prefix}-student` : '';
    const enrollmentSearch = await request(app).get(`/api/courses/${courseId}/enrollments?search=${encodeURIComponent(studentId)}`).set('Cookie', instructorCookie);
    expect(enrollmentSearch.body.data.enrollments).toHaveLength(1);
    expect(enrollmentSearch.body.data.enrollments[0].student.studentProfile.studentId).toBe(studentId);

    const crossTenant = await request(app).get(`/api/student/courses/${courseId}`).set('Cookie', await login('students', otherOrganization.code!, await makeUser(otherOrganization.id, Role.STUDENT, 'other-student')));
    expect(crossTenant.status).toBe(404);
  });

  it('publishes course syllabi only to enrolled students and notifies them', async () => {
    const course = await prisma.course.create({
      data: {
        organizationId: organization.id,
        code: 'SYLLABUS-1',
        title: 'Syllabus visibility course',
        category: 'Testing',
        plannedHours: 8,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        status: 'PUBLISHED',
        createdById: admin.id,
      },
    });
    await prisma.courseInstructor.create({
      data: { organizationId: organization.id, courseId: course.id, instructorId: instructor.id },
    });
    await prisma.enrollment.create({
      data: { organizationId: organization.id, courseId: course.id, studentId: student.id },
    });
    const unassignedTutor = await makeUser(organization.id, Role.TUTOR, 'unassigned-syllabus-tutor');
    const unassignedTutorCookie = await login('tutors', organization.code!, unassignedTutor);

    const savedDraft = await request(app)
      .put(`/api/courses/${course.id}/syllabus`)
      .set('Cookie', instructorCookie)
      .send({ content: 'Draft syllabus content.', status: 'DRAFT' });
    expect(savedDraft.status).toBe(200);
    expect(savedDraft.body.data.syllabus.status).toBe('DRAFT');
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus`).set('Cookie', studentCookie))
      .body.data.syllabus).toBeNull();
    const pdf = Buffer.from('%PDF-1.4\nSyllabus PDF bytes\n%%EOF');
    expect((await request(app)
      .post(`/api/courses/${course.id}/syllabus/document`)
      .set('Cookie', unassignedTutorCookie)
      .attach('file', pdf, { filename: 'course-syllabus.pdf', contentType: 'application/pdf' })).status).toBe(403);
    const uploaded = await request(app)
      .post(`/api/courses/${course.id}/syllabus/document`)
      .set('Cookie', instructorCookie)
      .attach('file', pdf, { filename: 'course-syllabus.pdf', contentType: 'application/pdf' });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.data.syllabus).toMatchObject({
      status: 'DRAFT',
      documentOriginalName: 'course-syllabus.pdf',
    });
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus/document`).set('Cookie', studentCookie)).status)
      .toBe(404);
    expect((await request(app)
      .post(`/api/courses/${course.id}/syllabus/document`)
      .set('Cookie', instructorCookie)
      .attach('file', Buffer.from('not a PDF'), { filename: 'invalid.pdf', contentType: 'application/pdf' })).status).toBe(400);
    expect((await request(app).get(`/api/courses/${course.id}/syllabus/document`).set('Cookie', instructorCookie)).status)
      .toBe(200);
    expect((await request(app).put(`/api/courses/${course.id}/syllabus`).set('Cookie', unassignedTutorCookie)
      .send({ content: 'Unauthorized edit.', status: 'PUBLISHED' })).status).toBe(403);

    const published = await request(app)
      .put(`/api/courses/${course.id}/syllabus`)
      .set('Cookie', instructorCookie)
      .send({ content: '', status: 'PUBLISHED' });
    expect(published.status).toBe(200);
    expect(published.body.data.syllabus.status).toBe('PUBLISHED');
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus`).set('Cookie', studentCookie))
      .body.data.syllabus).toMatchObject({
        content: '',
        documentOriginalName: 'course-syllabus.pdf',
        status: 'PUBLISHED',
      });
    const studentDocument = await request(app).get(`/api/student/courses/${course.id}/syllabus/document`).set('Cookie', studentCookie);
    expect(studentDocument.status).toBe(200);
    expect(studentDocument.headers['content-type']).toContain('application/pdf');
    expect(studentDocument.body).toEqual(pdf);

    const nonEnrolledStudent = await makeUser(organization.id, Role.STUDENT, 'nonenroll');
    const nonEnrolledStudentCookie = await login('students', organization.code!, nonEnrolledStudent);
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus`)
      .set('Cookie', nonEnrolledStudentCookie)).status).toBe(404);
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus/document`)
      .set('Cookie', nonEnrolledStudentCookie)).status).toBe(404);
    expect(await prisma.notification.count({
      where: { organizationId: organization.id, userId: student.id, courseId: course.id, type: 'CONTENT_PUBLISHED' },
    })).toBe(1);

    const unpublished = await request(app).put(`/api/courses/${course.id}/syllabus`)
      .set('Cookie', adminCookie).send({ content: 'Published syllabus content.', status: 'DRAFT' });
    expect(unpublished.status).toBe(200);
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus`).set('Cookie', studentCookie))
      .body.data.syllabus).toBeNull();
    expect((await request(app).get(`/api/student/courses/${course.id}/syllabus/document`).set('Cookie', studentCookie)).status)
      .toBe(404);
    const removed = await request(app).delete(`/api/courses/${course.id}/syllabus/document`).set('Cookie', adminCookie);
    expect(removed.status).toBe(200);
    expect(removed.body.data.syllabus.documentOriginalName).toBeNull();
    expect((await request(app).get(`/api/courses/${course.id}/syllabus/document`).set('Cookie', adminCookie)).status).toBe(404);
  });

  it('lists active and completed courses belonging to the authenticated student', async () => {
    const activeCourse = await prisma.course.create({
      data: {
        organizationId: organization.id,
        createdById: admin.id,
        code: 'ACTIVE-ONLY-1',
        title: 'Active-only course',
        category: 'Test',
        plannedHours: 2,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        status: 'PUBLISHED',
      },
    });
    const otherStudentCourse = await prisma.course.create({
      data: {
        organizationId: organization.id,
        createdById: admin.id,
        code: 'ACTIVE-ONLY-2',
        title: 'Another student course',
        category: 'Test',
        plannedHours: 2,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        status: 'PUBLISHED',
      },
    });
    const activeEnrollment = await prisma.enrollment.create({
      data: { organizationId: organization.id, courseId: activeCourse.id, studentId: student.id, status: 'ACTIVE' },
    });
    await prisma.enrollment.create({
      data: { organizationId: organization.id, courseId: otherStudentCourse.id, studentId: secondStudent.id, status: 'ACTIVE' },
    });

    const activeCourses = await request(app).get('/api/student/courses/enrolled').set('Cookie', studentCookie);
    expect(activeCourses.body.data.enrollments.map((item: { course: { id: string } }) => item.course.id)).toContain(activeCourse.id);
    expect(activeCourses.body.data.enrollments.map((item: { course: { id: string } }) => item.course.id)).not.toContain(otherStudentCourse.id);

    await prisma.enrollment.update({ where: { id: activeEnrollment.id }, data: { status: 'PENDING' } });
    const pendingCourses = await request(app).get('/api/student/courses/enrolled').set('Cookie', studentCookie);
    expect(pendingCourses.body.data.enrollments.map((item: { course: { id: string } }) => item.course.id)).not.toContain(activeCourse.id);

    const completedAt = new Date();
    await prisma.enrollment.update({
      where: { id: activeEnrollment.id },
      data: { status: 'COMPLETED', completedAt },
    });
    const completedCourses = await request(app).get('/api/student/courses/enrolled').set('Cookie', studentCookie);
    expect(completedCourses.body.data.enrollments).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 'COMPLETED', completedAt: completedAt.toISOString(), course: expect.objectContaining({ id: activeCourse.id }) }),
    ]));
    const completedDetail = await request(app).get(`/api/student/courses/${activeCourse.id}`).set('Cookie', studentCookie);
    expect(completedDetail.body.data.course.enrollments[0].status).toBe('COMPLETED');
  });

  it('seeds all twelve course fixtures idempotently without deleting or overwriting seeded data', async () => {
    const untouchedNote = await prisma.note.create({
      data: {
        organizationId: organization.id,
        authorId: admin.id,
        title: `${prefix} unlinked note`,
        subject: 'Test',
        description: 'Must remain after seeding.',
      },
    });
    await seedCourses(prisma, { ...organization, code: 'jll-demo' }, admin, [instructor, secondInstructor], [student, secondStudent]);
    const seededCourseIds = await prisma.course.findMany({
      where: { organizationId: organization.id, code: { in: ['SAP101', 'ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'] } },
      select: { id: true },
    });
    const seededAssessmentIds = (await prisma.assessment.findMany({
      where: { organizationId: organization.id, courseId: { in: seededCourseIds.map(({ id }) => id) } },
      select: { id: true },
    })).map(({ id }) => id);
    const firstCounts = {
      courses: seededCourseIds.length,
      topics: await prisma.courseTopic.count({ where: { organizationId: organization.id, courseId: { in: seededCourseIds.map(({ id }) => id) } } }),
      assessments: seededAssessmentIds.length,
      assessmentQuestions: await prisma.assessmentQuestion.count({ where: { organizationId: organization.id, assessmentId: { in: seededAssessmentIds } } }),
      practiceQuestions: await prisma.practiceQuestion.count({ where: { organizationId: organization.id, courseId: { in: seededCourseIds.map(({ id }) => id) } } }),
      notes: await prisma.note.count({ where: { organizationId: organization.id, OR: [{ courseId: { in: seededCourseIds.map(({ id }) => id) } }, { id: untouchedNote.id }] } }),
    };
    const editedCourse = await prisma.course.findUniqueOrThrow({
      where: { organizationId_code: { organizationId: organization.id, code: 'SAP101' } },
    });
    const editedTopic = await prisma.courseTopic.findUniqueOrThrow({
      where: { organizationId_courseId_order: { organizationId: organization.id, courseId: editedCourse.id, order: 1 } },
    });
    const editedNote = await prisma.note.findFirstOrThrow({
      where: { organizationId: organization.id, courseId: editedCourse.id, title: `${organization.name} SAP course notes` },
    });
    const editedEnrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { organizationId_courseId_studentId: { organizationId: organization.id, courseId: editedCourse.id, studentId: student.id } },
    });
    await prisma.course.update({
      where: { id: editedCourse.id },
      data: { title: 'User-edited SAP course', description: 'Preserve this description.', status: 'ARCHIVED' },
    });
    await prisma.courseTopic.update({ where: { id: editedTopic.id }, data: { title: 'User-edited topic', covered: true } });
    await prisma.note.update({ where: { id: editedNote.id }, data: { description: 'Preserve this note edit.' } });
    await prisma.enrollment.update({ where: { id: editedEnrollment.id }, data: { status: 'DROPPED' } });

    await seedCourses(prisma, { ...organization, code: 'jll-demo' }, admin, [instructor, secondInstructor], [student, secondStudent]);
    await seedCourses(prisma, { ...otherOrganization, code: 'northstar-academy' }, otherAdmin, [otherInstructor], [northstarStudent, northstarPendingStudent]);
    const northstarCoursesAfterFirstSeed = await prisma.course.findMany({
      where: { organizationId: otherOrganization.id, code: { in: ['SAP101', 'ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'] } },
      select: { id: true },
    });
    const northstarAssessmentIds = (await prisma.assessment.findMany({
      where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterFirstSeed.map(({ id }) => id) } },
      select: { id: true },
    })).map(({ id }) => id);
    const firstNorthstarCounts = {
      courses: northstarCoursesAfterFirstSeed.length,
      assessments: northstarAssessmentIds.length,
      assessmentQuestions: await prisma.assessmentQuestion.count({ where: { organizationId: otherOrganization.id, assessmentId: { in: northstarAssessmentIds } } }),
      practiceQuestions: await prisma.practiceQuestion.count({ where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterFirstSeed.map(({ id }) => id) } } }),
      notes: await prisma.note.count({ where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterFirstSeed.map(({ id }) => id) } } }),
    };
    await seedCourses(prisma, { ...otherOrganization, code: 'northstar-academy' }, otherAdmin, [otherInstructor], [northstarStudent, northstarPendingStudent]);
    const northstarCoursesAfterSecondSeed = await prisma.course.findMany({
      where: { organizationId: otherOrganization.id, code: { in: ['SAP101', 'ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'] } },
      select: { id: true },
    });
    const secondNorthstarAssessmentIds = (await prisma.assessment.findMany({
      where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterSecondSeed.map(({ id }) => id) } },
      select: { id: true },
    })).map(({ id }) => id);
    expect({
      courses: northstarCoursesAfterSecondSeed.length,
      assessments: secondNorthstarAssessmentIds.length,
      assessmentQuestions: await prisma.assessmentQuestion.count({ where: { organizationId: otherOrganization.id, assessmentId: { in: secondNorthstarAssessmentIds } } }),
      practiceQuestions: await prisma.practiceQuestion.count({ where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterSecondSeed.map(({ id }) => id) } } }),
      notes: await prisma.note.count({ where: { organizationId: otherOrganization.id, courseId: { in: northstarCoursesAfterSecondSeed.map(({ id }) => id) } } }),
    }).toEqual(firstNorthstarCounts);
    const secondCounts = {
      courses: await prisma.course.count({ where: { organizationId: organization.id, id: { in: seededCourseIds.map(({ id }) => id) } } }),
      topics: await prisma.courseTopic.count({ where: { organizationId: organization.id, courseId: { in: seededCourseIds.map(({ id }) => id) } } }),
      assessments: await prisma.assessment.count({ where: { organizationId: organization.id, id: { in: seededAssessmentIds } } }),
      assessmentQuestions: await prisma.assessmentQuestion.count({ where: { organizationId: organization.id, assessmentId: { in: seededAssessmentIds } } }),
      practiceQuestions: await prisma.practiceQuestion.count({ where: { organizationId: organization.id, courseId: { in: seededCourseIds.map(({ id }) => id) } } }),
      notes: await prisma.note.count({ where: { organizationId: organization.id, OR: [{ courseId: { in: seededCourseIds.map(({ id }) => id) } }, { id: untouchedNote.id }] } }),
    };
    expect(firstCounts).toEqual({ courses: 12, topics: 64, assessments: 15, assessmentQuestions: 75, practiceQuestions: 60, notes: 13 });
    expect(secondCounts).toEqual(firstCounts);
    expect(await prisma.course.findUniqueOrThrow({ where: { id: editedCourse.id } })).toMatchObject({
      title: 'User-edited SAP course',
      description: 'Preserve this description.',
      status: 'PUBLISHED',
    });
    expect((await prisma.courseTopic.findUniqueOrThrow({ where: { id: editedTopic.id } })).title).toBe('User-edited topic');
    expect((await prisma.note.findUniqueOrThrow({ where: { id: editedNote.id } })).description).toBe('Preserve this note edit.');
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: editedEnrollment.id } })).status).toBe('DROPPED');
    expect(await prisma.note.findUnique({ where: { id: untouchedNote.id } })).not.toBeNull();
    expect(await prisma.enrollment.count({
      where: { organizationId: organization.id, studentId: student.id, courseId: { in: seededCourseIds.map(({ id }) => id) } },
    })).toBe(7);
    const programmingCourses = await prisma.course.findMany({
      where: { organizationId: organization.id, code: { in: ['PY101', 'JAV101'] } },
      select: { id: true },
    });
    expect(await prisma.enrollment.count({
      where: { organizationId: organization.id, studentId: secondStudent.id, courseId: { in: programmingCourses.map(({ id }) => id) } },
    })).toBe(2);

    for (const seedOrganization of [organization, otherOrganization]) {
      const seededCourses = await prisma.course.findMany({
        where: { organizationId: seedOrganization.id, code: { in: ['SAP101', 'ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'] } },
        select: { id: true, code: true, plannedHours: true, category: true },
      });
      expect(seededCourses).toHaveLength(12);
      for (const course of seededCourses) {
        const newCourseDetails: Record<string, { plannedHours: number; category: string }> = {
          PY101: { plannedHours: 40, category: 'Programming' },
          CPP101: { plannedHours: 45, category: 'Programming' },
          JAV101: { plannedHours: 45, category: 'Programming' },
          JS101: { plannedHours: 40, category: 'Web Development' },
          HTML101: { plannedHours: 20, category: 'Web Development' },
          CSS101: { plannedHours: 25, category: 'Web Development' },
        };
        if (newCourseDetails[course.code]) {
          expect(course).toMatchObject(newCourseDetails[course.code]);
          const topics = await prisma.courseTopic.findMany({
            where: { organizationId: seedOrganization.id, courseId: course.id },
            orderBy: { order: 'asc' },
          });
          expect(topics.reduce((total, topic) => total + topic.plannedHours, 0)).toBe(course.plannedHours);
        }
        const practiceTypes = await prisma.practiceQuestion.findMany({
          where: { organizationId: seedOrganization.id, courseId: course.id },
          select: { type: true },
        });
        expect(new Set(practiceTypes.map(({ type }) => type))).toEqual(new Set(['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE', 'MATCH', 'FILL_IN_BLANK']));
        const assessment = await prisma.assessment.findFirstOrThrow({
          where: { organizationId: seedOrganization.id, courseId: course.id, status: 'PUBLISHED' },
        });
        const assessmentTypes = await prisma.assessmentQuestion.findMany({
          where: { organizationId: seedOrganization.id, assessmentId: assessment.id },
          select: { type: true },
        });
        expect(new Set(assessmentTypes.map(({ type }) => type))).toEqual(new Set(['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE', 'MATCH', 'FILL_IN_BLANK']));
        if (['PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'].includes(course.code)) {
          expect(await prisma.note.count({ where: { organizationId: seedOrganization.id, courseId: course.id } })).toBeGreaterThan(0);
        }
      }
    }

    const northstarCpp = await prisma.course.findUniqueOrThrow({
      where: { organizationId_code: { organizationId: otherOrganization.id, code: 'CPP101' } },
    });
    const northstarSeedCourses = await prisma.course.findMany({
      where: { organizationId: otherOrganization.id, code: { in: ['SAP101', 'ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101'] } },
      select: { id: true },
    });
    const northstarSeedCourseIds = northstarSeedCourses.map(({ id }) => id);
    const northstarAssessments = await prisma.assessment.findMany({
      where: { organizationId: otherOrganization.id, courseId: { in: northstarSeedCourseIds } },
      select: { id: true },
    });
    expect(northstarSeedCourses).toHaveLength(12);
    expect(northstarAssessments).toHaveLength(15);
    expect(await prisma.assessmentQuestion.count({
      where: { organizationId: otherOrganization.id, assessmentId: { in: northstarAssessments.map(({ id }) => id) } },
    })).toBe(75);
    expect(await prisma.practiceQuestion.count({
      where: { organizationId: otherOrganization.id, courseId: { in: northstarSeedCourseIds } },
    })).toBe(60);
    expect(await prisma.note.count({
      where: { organizationId: otherOrganization.id, courseId: { in: northstarSeedCourseIds } },
    })).toBe(12);
    expect(await prisma.enrollment.count({
      where: { organizationId: otherOrganization.id, courseId: northstarCpp.id, studentId: northstarStudent.id },
    })).toBe(1);
    expect(await prisma.enrollment.count({
      where: { organizationId: otherOrganization.id, studentId: northstarPendingStudent.id },
    })).toBe(0);
  });
});
