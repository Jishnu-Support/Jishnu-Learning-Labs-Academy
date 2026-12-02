import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PrismaClient, Role, StudentStatus } from '@prisma/client';
import { app } from '../src/app.js';
import { removeResume } from '../src/modules/opportunities/resume.storage.js';

const prisma = new PrismaClient();
const password = 'OpportunityTest!123';
const prefix = `opportunities-${Date.now()}`;
const organizationIds: string[] = [];

async function makeOrganization(suffix: string) {
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} ${suffix}`,
      code: `${prefix}-${suffix}`,
      headName: 'Opportunity Test Head',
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

async function makeUser(organizationId: string, role: Role, suffix: string) {
  return prisma.user.create({
    data: {
      organizationId,
      email: `${prefix}-${suffix}@example.test`,
      passwordHash: await bcrypt.hash(password, 4),
      name: `${suffix} Applicant`,
      phone: '+15555550101',
      role,
      status: AccountStatus.APPROVED,
      ...(role === Role.STUDENT ? {
        studentProfile: {
          create: {
            organizationId,
            studentId: `${prefix}-${suffix}`,
            status: StudentStatus.APPROVED,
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

function cookieHeader(response: request.Response) {
  const cookies = response.headers['set-cookie'];
  return (Array.isArray(cookies) ? cookies : cookies ? [cookies] : []).map((cookie) => cookie.split(';')[0]).join('; ');
}

async function studentCookie(organizationCode: string, studentId: string) {
  const response = await request(app).post('/api/auth/students/login').send({
    organizationCode,
    studentId,
    password,
  });
  if (response.status !== 200) throw new Error(`Student login failed: ${response.status} ${JSON.stringify(response.body)}`);
  return cookieHeader(response);
}

async function adminCookie(organizationCode: string, email: string) {
  const response = await request(app).post('/api/auth/org-admin/login').send({
    organizationCode,
    email,
    password,
  });
  expect(response.status).toBe(200);
  return cookieHeader(response);
}

async function tutorCookie(organizationCode: string, tutorId: string) {
  const response = await request(app).post('/api/auth/tutors/login').send({
    organizationCode,
    identifier: tutorId,
    password,
  });
  expect(response.status).toBe(200);
  return cookieHeader(response);
}

beforeAll(async () => prisma.$connect());

afterAll(async () => {
  const ids = [...new Set(organizationIds)];
  if (ids.length) {
    const resumes = await prisma.jobApplication.findMany({
      where: { organizationId: { in: ids } },
      select: { resumeStorageKey: true },
    });
    await Promise.all(resumes.map(({ resumeStorageKey }) => removeResume(resumeStorageKey)));
    await prisma.jobOpening.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: ids } } });
    await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
});

describe('job applications', () => {
  it('saves student details, cover note and resume, exposes status, and enforces tenant scope', async () => {
    const organization = await makeOrganization('applications');
    const otherOrganization = await makeOrganization('other-applications');
    await makeUser(organization.id, Role.STUDENT, 'student');
    const admin = await makeUser(organization.id, Role.ORG_ADMIN, 'admin');
    const otherAdmin = await makeUser(otherOrganization.id, Role.ORG_ADMIN, 'other-admin');
    const studentSession = await studentCookie(organization.code!, `${prefix}-student`);
    const adminSession = await adminCookie(organization.code!, admin.email);
    const otherAdminSession = await adminCookie(otherOrganization.code!, otherAdmin.email);
    const createdJob = await request(app).post('/api/org-admin/opportunities').set('Cookie', adminSession).send({
      title: 'Frontend Developer',
      company: 'Sample Studio',
      description: 'Build accessible learning experiences.',
      externalUrl: 'https://example.test/jobs/frontend',
    });
    expect(createdJob.status).toBe(201);
    const jobId = createdJob.body.data.opening.id as string;

    const listing = await request(app).get('/api/opportunities').set('Cookie', studentSession);
    expect(listing.status).toBe(200);
    expect(listing.body.data.openings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: jobId, title: 'Frontend Developer', hasApplied: false }),
    ]));

    const resume = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
    const submitted = await request(app).post(`/api/opportunities/${jobId}/applications`)
      .set('Cookie', studentSession)
      .field('applicantName', 'Sample Applicant')
      .field('applicantEmail', 'applicant@example.test')
      .field('contactNumber', '+1 555 555 0101')
      .field('coverNote', 'I am excited to apply.')
      .attach('resume', resume, { filename: 'resume.pdf', contentType: 'application/pdf' });
    expect(submitted.status).toBe(201);
    expect(submitted.body.data.application).toMatchObject({ jobOpeningId: jobId });
    const duplicate = await request(app).post(`/api/opportunities/${jobId}/applications`)
      .set('Cookie', studentSession)
      .field('applicantName', 'Sample Applicant')
      .field('applicantEmail', 'applicant@example.test')
      .field('contactNumber', '+1 555 555 0101')
      .attach('resume', resume, { filename: 'resume.pdf', contentType: 'application/pdf' });
    expect(duplicate.status).toBe(409);

    const myApplications = await request(app).get('/api/opportunities/applications').set('Cookie', studentSession);
    expect(myApplications.body.data.applications[0]).toMatchObject({
      status: 'NEW',
      jobOpening: { title: 'Frontend Developer' },
    });
    const managedApplications = await request(app).get('/api/org-admin/opportunities/applications').set('Cookie', adminSession);
    expect(managedApplications.body.data.applications[0]).toMatchObject({
      applicantName: 'Sample Applicant',
      applicantEmail: 'applicant@example.test',
      contactNumber: '+1 555 555 0101',
      coverNote: 'I am excited to apply.',
      status: 'NEW',
    });

    const statusUpdate = await request(app).patch(`/api/org-admin/opportunities/applications/${submitted.body.data.application.id}/status`)
      .set('Cookie', adminSession)
      .send({ status: 'SHORTLISTED' });
    expect(statusUpdate.status).toBe(200);
    expect((await request(app).get('/api/opportunities/applications').set('Cookie', studentSession)).body.data.applications[0].status).toBe('SHORTLISTED');
    expect((await request(app).get('/api/opportunities').set('Cookie', studentSession)).body.data.openings.find((opening: { id: string }) => opening.id === jobId).applicationStatus).toBe('SHORTLISTED');
    expect((await request(app).patch(`/api/org-admin/opportunities/applications/${submitted.body.data.application.id}/status`)
      .set('Cookie', otherAdminSession).send({ status: 'REJECTED' })).status).toBe(404);

    const filtered = await request(app).get('/api/opportunities?search=Frontend&jobType=Full-time&workMode=On-site&sort=latest&page=1&pageSize=12')
      .set('Cookie', studentSession);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.openings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: jobId, title: 'Frontend Developer', hasApplied: true, applicationStatus: 'SHORTLISTED' }),
    ]));
    expect(filtered.body.data.pagination).toEqual(expect.objectContaining({ page: 1, pageSize: 12 }));
    expect(filtered.body.data.summary).toEqual(expect.objectContaining({
      available: expect.any(Number),
      newOpportunities: expect.any(Number),
      myApplications: 1,
      shortlisted: 1,
    }));

    const ownDetail = await request(app).get(`/api/opportunities/applications/${submitted.body.data.application.id}`)
      .set('Cookie', studentSession);
    expect(ownDetail.status).toBe(200);
    expect(ownDetail.body.data.application).toMatchObject({
      id: submitted.body.data.application.id,
      status: 'SHORTLISTED',
      resumeOriginalName: 'resume.pdf',
      jobOpening: { id: jobId, title: 'Frontend Developer' },
    });

    const ownResume = await request(app).get(`/api/opportunities/applications/${submitted.body.data.application.id}/resume`)
      .set('Cookie', studentSession);
    expect(ownResume.status).toBe(200);
    expect(ownResume.headers['content-disposition']).toContain('resume.pdf');

    const crossStudent = await makeUser(otherOrganization.id, Role.STUDENT, 'cross-student');
    await prisma.studentProfile.update({
      where: { userId: crossStudent.id },
      data: { studentId: 'cross-student-1' },
    });
    const crossStudentSession = await studentCookie(otherOrganization.code!, 'cross-student-1');
    expect((await request(app).get(`/api/opportunities/applications/${submitted.body.data.application.id}`)
      .set('Cookie', crossStudentSession)).status).toBe(404);
    expect((await request(app).get(`/api/opportunities/applications/${submitted.body.data.application.id}/resume`)
      .set('Cookie', crossStudentSession)).status).toBe(404);
  });

  it('supports draft, publish, close, and Tutor applications without exposing admin actions', async () => {
    const organization = await makeOrganization('tutor-recruitment');
    const admin = await makeUser(organization.id, Role.ORG_ADMIN, 'recruitment-admin');
    await makeUser(organization.id, Role.TUTOR, 'recruitment-tutor');
    const adminSession = await adminCookie(organization.code!, admin.email);
    const tutorSession = await tutorCookie(organization.code!, `${prefix}-recruitment-tutor`);

    const draft = await request(app).post('/api/org-admin/opportunities').set('Cookie', adminSession).send({
      title: 'Enterprise Recruiter',
      company: 'Learning Talent Co',
      description: 'Manage the recruiting pipeline for a growing education platform.',
      externalUrl: 'https://example.test/careers/recruiter',
      status: 'DRAFT',
      jobType: 'Full-time',
      workMode: 'Hybrid',
      location: 'Chennai',
      skills: ['Recruiting', 'ATS'],
      vacancies: 2,
    });
    expect(draft.status).toBe(201);
    expect(draft.body.data.opening.status).toBe('DRAFT');
    const jobId = draft.body.data.opening.id as string;

    expect((await request(app).get('/api/tutor/opportunities').set('Cookie', tutorSession)).body.data.openings).toHaveLength(0);
    await request(app).post(`/api/org-admin/opportunities/${jobId}/publish`).set('Cookie', adminSession).expect(200);
    const tutorListing = await request(app).get('/api/tutor/opportunities').set('Cookie', tutorSession);
    expect(tutorListing.status).toBe(200);
    expect(tutorListing.body.data.openings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: jobId, title: 'Enterprise Recruiter', location: 'Chennai' }),
    ]));

    const resume = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
    const applied = await request(app).post(`/api/tutor/opportunities/${jobId}/applications`)
      .set('Cookie', tutorSession)
      .field('applicantName', 'Recruitment Tutor')
      .field('applicantEmail', 'tutor@example.test')
      .field('contactNumber', '+91 98765 43210')
      .field('coverNote', 'Interested in the role.')
      .attach('resume', resume, { filename: 'tutor-resume.pdf', contentType: 'application/pdf' });
    expect(applied.status).toBe(201);

    const applications = await request(app).get('/api/org-admin/opportunities/applications').set('Cookie', adminSession);
    expect(applications.status).toBe(200);
    const application = applications.body.data.applications.find((item: { jobOpening: { id: string } }) => item.jobOpening.id === jobId);
    expect(application).toBeDefined();
    await request(app).patch(`/api/org-admin/opportunities/applications/${application.id}/status`)
      .set('Cookie', adminSession).send({ status: 'SELECTED' }).expect(200);

    await request(app).post(`/api/org-admin/opportunities/${jobId}/close`).set('Cookie', adminSession).expect(200);
    expect((await request(app).get('/api/tutor/opportunities').set('Cookie', tutorSession)).body.data.openings).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: jobId })]),
    );
    expect((await request(app).get('/api/org-admin/opportunities/applications').set('Cookie', adminSession)).body.data.applications
      .find((item: { id: string }) => item.id === application.id).status).toBe('SELECTED');

    expect((await request(app).patch(`/api/org-admin/opportunities/${jobId}`).set('Cookie', tutorSession).send({ title: 'Unauthorized' })).status).toBe(403);
  });

  it('lets Tutors manage only their own openings and publishes them to Student and Tutor listings', async () => {
    const organization = await makeOrganization('tutor-owned-openings');
    await makeUser(organization.id, Role.STUDENT, 'own-student');
    await makeUser(organization.id, Role.TUTOR, 'tutor-opening-owner');
    await makeUser(organization.id, Role.TUTOR, 'tutor-opening-other');
    const studentSession = await studentCookie(organization.code!, `${prefix}-own-student`);
    const ownerSession = await tutorCookie(organization.code!, `${prefix}-tutor-opening-owner`);
    const otherTutorSession = await tutorCookie(organization.code!, `${prefix}-tutor-opening-other`);

    const created = await request(app).post('/api/tutor/opportunities/managed/openings').set('Cookie', ownerSession).send({
      title: 'Junior Web Developer',
      company: 'Tutor Studio',
      description: 'Build accessible web pages and maintain a small component library.',
      externalUrl: 'https://example.test/jobs/junior-web',
      location: 'Chennai',
      jobType: 'Internship',
      workMode: 'Hybrid',
      qualifications: 'Basic HTML and CSS knowledge.',
      experienceLevel: 'Entry level',
      skills: ['HTML', 'CSS'],
      status: 'DRAFT',
    });
    expect(created.status).toBe(201);
    const jobId = created.body.data.opening.id as string;
    expect((await request(app).get('/api/tutor/opportunities/managed/openings').set('Cookie', ownerSession))
      .body.data.openings).toEqual(expect.arrayContaining([expect.objectContaining({ id: jobId, status: 'DRAFT' })]));
    expect((await request(app).get('/api/tutor/opportunities/managed/openings').set('Cookie', otherTutorSession))
      .body.data.openings).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: jobId })]));
    expect((await request(app).patch(`/api/tutor/opportunities/managed/openings/${jobId}`)
      .set('Cookie', otherTutorSession).send({ title: 'Not yours' })).status).toBe(404);
    expect((await request(app).delete(`/api/tutor/opportunities/managed/openings/${jobId}`)
      .set('Cookie', otherTutorSession)).status).toBe(404);

    await request(app).post(`/api/tutor/opportunities/managed/openings/${jobId}/publish`).set('Cookie', ownerSession).expect(200);
    expect((await request(app).get('/api/opportunities').set('Cookie', studentSession)).body.data.openings)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: jobId, title: 'Junior Web Developer' })]));
    expect((await request(app).get('/api/tutor/opportunities').set('Cookie', otherTutorSession)).body.data.openings)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: jobId })]));

    await request(app).patch(`/api/tutor/opportunities/managed/openings/${jobId}`)
      .set('Cookie', ownerSession).send({ location: 'Remote' }).expect(200);
    expect((await request(app).get(`/api/tutor/opportunities/managed/openings/${jobId}`).set('Cookie', ownerSession))
      .body.data.opening.location).toBe('Remote');
    await request(app).delete(`/api/tutor/opportunities/managed/openings/${jobId}`).set('Cookie', ownerSession).expect(204);
  });
});
