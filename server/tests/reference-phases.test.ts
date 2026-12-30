import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AccountStatus, CourseStatus, LearnerCategory, OrganizationStatus, PrismaClient, Role, StudentStatus } from '@prisma/client';
import { app } from '../src/app.js';
import { evaluateDescriptiveAnswer, evaluateDescriptiveAnswerWithAI } from '../src/modules/learning/ai-evaluator.service.js';
import { getLocalStorageStats } from '../src/utils/storage.js';

const prisma = new PrismaClient();
const password = 'TestPass!1234';
const prefix = `refphases-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

describe('Reference Notes Phases A-D', () => {
  let orgId = '';
  let orgCode = '';
  let adminEmail = '';
  let tutorId = '';
  let studentId = '';
  let studentLoginId = '';
  let courseId = '';

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);
    orgCode = `${prefix}-org`;
    const org = await prisma.organization.create({
      data: {
        name: 'Ref Phases Org',
        code: orgCode,
        headName: 'Head',
        contactNumber: '+15555550199',
        email: `${prefix}-org@example.test`,
        address: '100 Ref St',
        city: 'Chennai',
        state: 'TN',
        country: 'India',
        status: OrganizationStatus.ACTIVE,
      },
    });
    orgId = org.id;
    createdOrgIds.push(orgId);

    adminEmail = `${prefix}-admin@example.test`;
    const admin = await prisma.user.create({
      data: {
        organizationId: orgId,
        email: adminEmail,
        name: 'Org Admin',
        passwordHash,
        role: Role.ORG_ADMIN,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    createdUserIds.push(admin.id);

    const tutor = await prisma.user.create({
      data: {
        organizationId: orgId,
        email: `${prefix}-tutor@example.test`,
        name: 'Assigned Tutor',
        passwordHash,
        role: Role.TUTOR,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    tutorId = tutor.id;
    createdUserIds.push(tutor.id);

    studentLoginId = `STU-${Date.now().toString().slice(-6)}`;
    const student = await prisma.user.create({
      data: {
        organizationId: orgId,
        email: `${prefix}-student@example.test`,
        name: 'Test Student',
        passwordHash,
        role: Role.STUDENT,
        status: AccountStatus.APPROVED,
        isActive: true,
      },
    });
    studentId = student.id;
    createdUserIds.push(student.id);

    await prisma.studentProfile.create({
      data: {
        organizationId: orgId,
        userId: studentId,
        studentId: studentLoginId,
        learnerCategory: LearnerCategory.COLLEGE,
        collegeName: 'Test Engineering College',
        registerNumber: `${prefix}-REG01`,
        pursuingYear: '3rd Year',
        status: StudentStatus.APPROVED,
      },
    });

    const course = await prisma.course.create({
      data: {
        organizationId: orgId,
        createdById: admin.id,
        code: 'REFP-101',
        title: 'Reference Phases Course',
        category: 'Engineering',
        learnerCategory: LearnerCategory.COLLEGE,
        eligibleLearnerCategories: [LearnerCategory.COLLEGE],
        plannedHours: 20,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        minimumAttendancePercent: 75,
        requiresAssessmentPass: true,
        requirePaymentBeforeAccess: true,
        status: CourseStatus.PUBLISHED,
      },
    });
    courseId = course.id;

    await prisma.courseInstructor.create({
      data: { organizationId: orgId, courseId, instructorId: tutorId },
    });

    await prisma.courseTopic.create({
      data: {
        organizationId: orgId,
        courseId,
        title: 'Topic 1: Payment-Gated Content',
        plannedHours: 2,
        order: 1,
      },
    });
  });

  afterAll(async () => {
    await prisma.companyPlacementSelection.deleteMany({ where: { organizationId: orgId } });
    await prisma.companyPartner.deleteMany({ where: { organizationId: orgId } });
    await prisma.payment.deleteMany({ where: { organizationId: orgId } });
    await prisma.tutorCoursePlan.deleteMany({ where: { organizationId: orgId } });
    await prisma.expertSession.deleteMany({ where: { organizationId: orgId } });
    await prisma.practiceQuestion.deleteMany({ where: { organizationId: orgId } });
    await prisma.enrollment.deleteMany({ where: { organizationId: orgId } });
    await prisma.courseTopic.deleteMany({ where: { organizationId: orgId } });
    await prisma.courseInstructor.deleteMany({ where: { organizationId: orgId } });
    await prisma.course.deleteMany({ where: { organizationId: orgId } });
    await prisma.studentProfile.deleteMany({ where: { organizationId: orgId } });
    await prisma.auditLog.deleteMany({ where: { organizationId: orgId } });
    await prisma.session.deleteMany({ where: { OR: [{ userId: { in: createdUserIds } }, { user: { organizationId: { in: createdOrgIds } } }] } });
    await prisma.loginLog.deleteMany({ where: { OR: [{ userId: { in: createdUserIds } }, { organizationId: { in: createdOrgIds } }] } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: createdUserIds } }, { organizationId: { in: createdOrgIds } }] } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.$disconnect();
  });

  it('Phase A: supports student-selected tutor on enrollment and payment-gated course content', async () => {
    const studentAgent = request.agent(app);
    const login = await studentAgent.post('/api/auth/students/login').send({
      organizationCode: orgCode,
      studentId: studentLoginId,
      password,
    });
    expect(login.status).toBe(200);

    const enroll = await studentAgent.post(`/api/student/courses/${courseId}/enroll`).send({
      selectedTutorId: tutorId,
    });
    expect(enroll.status).toBe(201);
    expect(enroll.body.data.enrollment.selectedTutorId).toBe(tutorId);

    // Unpaid: topics should be locked/hidden
    const lockedCourse = await studentAgent.get(`/api/student/courses/${courseId}`);
    expect(lockedCourse.status).toBe(200);
    expect(lockedCourse.body.data.course.paymentLocked).toBe(true);
    expect(lockedCourse.body.data.course.topics).toHaveLength(0);

    // Create a PAID payment record -> topics unlock
    const plan = await prisma.tutorCoursePlan.create({
      data: {
        organizationId: orgId,
        tutorId,
        courseId,
        period: 'MONTHLY',
        price: 500,
      },
    });
    await prisma.payment.create({
      data: {
        organizationId: orgId,
        studentId,
        tutorId,
        courseId,
        planId: plan.id,
        amount: 500,
        currency: 'INR',
        provider: 'MOCK',
        status: 'PAID',
        periodStart: new Date('2026-01-01'),
        periodEnd: new Date('2026-02-01'),
      },
    });

    const unlockedCourse = await studentAgent.get(`/api/student/courses/${courseId}`);
    expect(unlockedCourse.status).toBe(200);
    expect(unlockedCourse.body.data.course.paymentLocked).toBe(false);
    expect(unlockedCourse.body.data.course.topics).toHaveLength(1);
  });

  it('Phase B: evaluates descriptive answers with rubric & returns personalized practice recommendations', async () => {
    const evalResult = evaluateDescriptiveAnswer({
      prompt: 'Explain HTTP statelessness and cookies.',
      rubric: 'stateless protocol cookies session token authentication',
      expectedAnswer: 'HTTP is a stateless protocol that uses cookies or session tokens for authentication.',
      studentAnswer: 'HTTP is a stateless protocol and uses cookies with a session token for authentication.',
      maxMarks: 10,
      maxWords: 100,
    });
    expect(evalResult.aiScore).toBeGreaterThanOrEqual(8);
    expect(evalResult.aiFeedback).toContain('AI Rubric Evaluation');

    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/org-admin/login').send({
      organizationCode: orgCode,
      email: adminEmail,
      password,
    });

    const createQ = await adminAgent.post('/api/learning/teacher/questions').send({
      courseId,
      type: 'ONE_WORD',
      prompt: 'What protocol secures HTTP?',
      correctAnswer: 'HTTPS',
      topic: 'Networking',
      difficulty: 'BEGINNER',
      marks: 2,
    });
    expect(createQ.status).toBe(201);

    const studentAgent = request.agent(app);
    await studentAgent.post('/api/auth/students/login').send({
      organizationCode: orgCode,
      studentId: studentLoginId,
      password,
    });

    const rec = await studentAgent.get('/api/learning/student/practice/recommended');
    expect(rec.status).toBe(200);
    expect(rec.body.data.questions.length).toBeGreaterThanOrEqual(1);
  });

  it('Phase C & D: supports hybrid sessions, company registration, and placement selection', async () => {
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/org-admin/login').send({
      organizationCode: orgCode,
      email: adminEmail,
      password,
    });

    const hybridSession = await adminAgent.post('/api/portal/manage/sessions').send({
      courseId,
      title: 'Hybrid Architecture Workshop',
      description: 'In-person + online session',
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      durationMinutes: 60,
      deliveryMode: 'HYBRID',
      venue: 'Room 101, Main Campus',
      meetingPlatform: 'PLATFORM_ROOM',
      status: 'SCHEDULED',
      audienceType: 'ALL',
    });
    expect(hybridSession.status).toBe(201);
    const createdSession = hybridSession.body.data?.session ?? hybridSession.body.session ?? hybridSession.body;
    expect(createdSession.deliveryMode).toBe('HYBRID');
    expect(createdSession.venue).toBe('Room 101, Main Campus');

    // Public Company Registration
    const companyReg = await request(app).post('/api/company-placement/public/register').send({
      organizationCode: orgCode,
      name: 'TechCorp Hiring',
      industry: 'Software',
      contactName: 'HR Lead',
      contactEmail: `${prefix}-hr@techcorp.test`,
      experienceRequired: 'Fresher Certified',
      certificateRequired: true,
    });
    expect(companyReg.status).toBe(201);
    const companyId = companyReg.body.data.company.id as string;

    // Org Admin selects student for placement
    const selectRes = await adminAgent.post('/api/company-placement/selections').send({
      companyId,
      studentId,
      roleTitle: 'Associate Engineer',
      status: 'SELECTED',
      notes: 'Cleared technical round',
    });
    expect(selectRes.status).toBe(201);
    expect(selectRes.body.data.selection.status).toBe('SELECTED');

    const studentAgent = request.agent(app);
    await studentAgent.post('/api/auth/students/login').send({
      organizationCode: orgCode,
      studentId: studentLoginId,
      password,
    });
    const studentSelections = await studentAgent.get('/api/company-placement/student/selections');
    expect(studentSelections.status).toBe(200);
    expect(studentSelections.body.data.selections).toHaveLength(1);
    expect(studentSelections.body.data.selections[0].status).toBe('SELECTED');

    // Bulk attendance marking & .ics calendar export
    const sessionId = createdSession.id as string;
    const bulkAtt = await adminAgent.post(`/api/portal/manage/sessions/${sessionId}/attendance/bulk`).send({
      studentIds: [studentId],
      status: 'PRESENT',
    });
    expect(bulkAtt.status).toBe(200);
    expect(bulkAtt.body.data.count).toBe(1);

    const icsRes = await adminAgent.get('/api/calendar/export.ics');
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers['content-type']).toContain('text/calendar');
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
    expect(icsRes.text).toContain('Hybrid Architecture Workshop');

    // Company Partner login provisioning & scoped access
    const partnerLoginCreds = await adminAgent.post(`/api/company-placement/companies/${companyId}/create-login`).send({});
    expect(partnerLoginCreds.status).toBe(201);
    const partnerEmail = partnerLoginCreds.body.data.user.email as string;
    const partnerTempPass = partnerLoginCreds.body.data.temporaryPassword as string;

    const partnerAgent = request.agent(app);
    const partnerLogin = await partnerAgent.post('/api/auth/company/login').send({
      organizationCode: orgCode,
      email: partnerEmail,
      password: partnerTempPass,
    });
    expect(partnerLogin.status).toBe(200);
    expect(partnerLogin.body.data.user.role).toBe('COMPANY_PARTNER');

    const changePwdRes = await partnerAgent.post('/api/auth/change-password').send({
      currentPassword: partnerTempPass,
      newPassword: 'PartnerNewPassword1!',
    });
    expect(changePwdRes.status).toBe(200);

    const partnerCompanies = await partnerAgent.get('/api/company-placement/companies');
    expect(partnerCompanies.status).toBe(200);
    expect(partnerCompanies.body.data.companies).toHaveLength(1);
    expect(partnerCompanies.body.data.companies[0].id).toBe(companyId);

    const partnerCandidates = await partnerAgent.get('/api/company-placement/candidates');
    expect(partnerCandidates.status).toBe(200);

    // Org Admin password reset for another org user
    const resetRes = await adminAgent.post(`/api/org-admin/admins/users/${studentId}/reset-password`).send({});
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.temporaryPassword).toBeTruthy();

    // Tutor descriptive answer score override
    const tutorUser = await prisma.user.findFirst({ where: { organizationId: orgId, role: 'TUTOR' } });
    if (tutorUser) {
      const assessment = await prisma.assessment.create({
        data: {
          organizationId: orgId,
          courseId,
          createdById: tutorUser.id,
          title: 'Descriptive Override Quiz',
          instructions: 'Answer clearly.',
          totalMarks: 10,
          passMark: 5,
          durationMinutes: 30,
          questions: {
            create: [{
              type: 'DESCRIPTIVE',
              prompt: 'Explain multi-tenancy.',
              correctAnswer: { expected: 'Tenant isolation' },
              marks: 10,
              order: 0,
            }],
          },
        },
        include: { questions: true },
      });
      const attempt = await prisma.assessmentAttempt.create({
        data: {
          organizationId: orgId,
          assessmentId: assessment.id,
          studentId,
          status: 'SUBMITTED',
          snapshot: { questions: [{ id: assessment.questions[0]!.id, marks: 10 }] },
          expiresAt: new Date(Date.now() + 1_800_000),
          score: 2,
          percentage: 20,
          passed: false,
          submittedAt: new Date(),
          answers: {
            create: [{
              questionId: assessment.questions[0]!.id,
              answer: { text: 'Tenant isolation by organizationId.' },
              score: 2,
            }],
          },
        },
        include: { answers: true },
      });
      const overrideRes = await adminAgent
        .patch(`/api/tutor/attempts/${attempt.id}/answers/${attempt.answers[0]!.id}/score`)
        .send({ score: 9 });
      expect(overrideRes.status).toBe(200);
      expect(overrideRes.body.data.score).toBe(9);
      expect(overrideRes.body.data.passed).toBe(true);
    }

    // Local Python & Java Coding Sandbox execution + AI async evaluator + Storage stats
    const codingProblemRes = await adminAgent.post('/api/interactive/coding-problems').send({
      courseId,
      title: 'Sum Two Numbers',
      prompt: 'Print sum of two space-separated integers.',
      language: 'PYTHON',
      starterCode: 'def solve(s): return 0',
      testCases: [{ input: '3 4', expectedOutput: '7' }],
    });
    expect(codingProblemRes.status).toBe(201);
    const problemId = codingProblemRes.body.data.problem.id as string;

    const pySubmit = await adminAgent.post(`/api/interactive/coding-problems/${problemId}/submit`).send({
      language: 'PYTHON',
      code: 'def solve(s):\n    a, b = map(int, s.split())\n    return a + b\n',
    });
    expect(pySubmit.status).toBe(201);
    expect(pySubmit.body.data.submission.passed).toBe(true);
    expect(pySubmit.body.data.submission.passedCount).toBe(1);

    const javaSubmit = await adminAgent.post(`/api/interactive/coding-problems/${problemId}/submit`).send({
      language: 'JAVA',
      code: 'import java.util.*; public class Main { public static void main(String[] args) { Scanner sc = new Scanner(System.in); System.out.println(sc.nextInt() + sc.nextInt()); } }',
    });
    expect(javaSubmit.status).toBe(201);
    expect(javaSubmit.body.data.submission.passed).toBe(true);
    expect(javaSubmit.body.data.submission.passedCount).toBe(1);

    const aiEval = await evaluateDescriptiveAnswerWithAI({
      prompt: 'Explain tenant isolation.',
      rubric: 'organizationId isolation',
      expectedAnswer: { expected: 'organizationId tenant isolation' },
      studentAnswer: 'Each record is scoped by organizationId for tenant isolation.',
      maxMarks: 10,
    });
    expect(aiEval.provider).toBe('LOCAL_RUBRIC');
    expect(aiEval.aiScore).toBeGreaterThan(5);

    const storageStats = await getLocalStorageStats();
    expect(storageStats.map((s) => s.kind)).toEqual(['notes', 'tutors', 'students', 'media']);
  });
});
