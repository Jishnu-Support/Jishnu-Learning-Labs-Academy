import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {
  AccountStatus, AssessmentAttemptStatus, CourseStatus, EnrollmentStatus, NotificationType, OrganizationStatus,
  PrismaClient, Role, StudentStatus,
} from '@prisma/client';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { questionSchema } from '../src/modules/learning/learning.schemas.js';
import { localMediaStorage } from '../src/modules/media/media.storage.js';
import { createCanvas } from '@napi-rs/canvas';
import { Readable } from 'node:stream';
import { runNotificationScheduler } from '../src/modules/notifications/notifications.scheduler.js';

const prisma = new PrismaClient();
const password = 'LearningTest!1234';
const prefix = `l-${Date.now()}`;
const organizationIds: string[] = [];
const questionDocumentStorageKeys: string[] = [];

async function makeOrganization(suffix: string) {
  const organization = await prisma.organization.create({
    data: {
      name: `${prefix} ${suffix}`, code: `${prefix}-${suffix}`, headName: 'Learning Test',
      contactNumber: '+15555550101', email: `${prefix}-${suffix}@example.test`,
      address: 'Learning Street', city: 'Test City', state: 'Test State', country: 'Test',
      status: OrganizationStatus.ACTIVE,
    },
  });
  organizationIds.push(organization.id);
  return organization;
}

async function makeUser(organizationId: string, role: Role, name: string) {
  return prisma.user.create({
    data: {
      organizationId, email: `${prefix}-${name}@example.test`, passwordHash: await bcrypt.hash(password, 4),
      name, role, status: AccountStatus.APPROVED, isActive: true,
      ...(role === Role.STUDENT ? { studentProfile: { create: { organizationId, studentId: `${prefix}-${name}`, status: StudentStatus.APPROVED } } } : {}),
      ...(role === Role.TUTOR ? { tutorProfile: { create: { organizationId, tutorId: `${prefix}-${name}` } } } : {}),
    },
  });
}

function cookie(response: { headers: { 'set-cookie'?: string | string[] } }) {
  const values = response.headers['set-cookie'];
  return (Array.isArray(values) ? values : values ? [values] : []).map((value) => value.split(';')[0]).join('; ');
}

async function login(role: 'org-admin' | 'tutors' | 'students' | 'tutor', code: string, user: Awaited<ReturnType<typeof makeUser>>) {
  const isTutor = role === 'tutors' || role === 'tutor';
  const path = role === 'org-admin'
    ? '/api/auth/org-admin/login'
    : isTutor
      ? '/api/auth/tutors/login'
      : `/api/auth/${role}/login`;
  const identifier = role === 'tutor'
    ? (await prisma.tutorProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { tutorId: true } })).tutorId
    : user.email;
  const payload = role === 'students'
    ? { organizationCode: code, studentId: `${prefix}-${user.name}`, password }
    : isTutor
      ? { organizationCode: code, identifier, password }
      : { organizationCode: code, email: user.email, password };
  const response = await request(app).post(path).send(payload);
  if (response.status !== 200) throw new Error(`Test login failed for ${user.name}`);
  return cookie(response);
}

let organization: Awaited<ReturnType<typeof makeOrganization>>;
let otherOrganization: Awaited<ReturnType<typeof makeOrganization>>;
let admin: Awaited<ReturnType<typeof makeUser>>;
let instructor: Awaited<ReturnType<typeof makeUser>>;
let unassignedInstructor: Awaited<ReturnType<typeof makeUser>>;
let student: Awaited<ReturnType<typeof makeUser>>;
let otherStudent: Awaited<ReturnType<typeof makeUser>>;
let secondTutorStudent: Awaited<ReturnType<typeof makeUser>>;
let tutor: Awaited<ReturnType<typeof makeUser>>;
let secondInstructor: Awaited<ReturnType<typeof makeUser>>;
let courseId: string;
let otherCourseId: string;
let adminCookie = '';
let instructorCookie = '';
let studentCookie = '';
let otherStudentCookie = '';
let secondStudentCookie = '';
let tutorCookie = '';
let secondInstructorCookie = '';

beforeAll(async () => {
  await prisma.$connect();
  organization = await makeOrganization('primary');
  otherOrganization = await makeOrganization('other');
  admin = await makeUser(organization.id, Role.ORG_ADMIN, 'admin');
  instructor = await makeUser(organization.id, Role.TUTOR, 'assigned-tutor');
  secondInstructor = await makeUser(organization.id, Role.TUTOR, 'second-assigned-tutor');
  unassignedInstructor = await makeUser(organization.id, Role.TUTOR, 'unassigned-tutor');
  student = await makeUser(organization.id, Role.STUDENT, 'student');
  secondTutorStudent = await makeUser(organization.id, Role.STUDENT, 'second-tutor-student');
  otherStudent = await makeUser(otherOrganization.id, Role.STUDENT, 'other-student');
  tutor = await makeUser(organization.id, Role.TUTOR, 'practice-tutor');
  const course = await prisma.course.create({
    data: {
      organizationId: organization.id, code: `${prefix}-COURSE`, title: 'Learning test course',
      category: 'Test', plannedHours: 4, startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'), status: CourseStatus.PUBLISHED,
      createdById: admin.id,
    },
  });
  courseId = course.id;
  const otherCourse = await prisma.course.create({
    data: {
      organizationId: otherOrganization.id, code: `${prefix}-OTHER-COURSE`, title: 'Other student course',
      category: 'Test', plannedHours: 4, startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'), status: CourseStatus.PUBLISHED,
      createdById: otherStudent.id,
    },
  });
  otherCourseId = otherCourse.id;
  await prisma.courseInstructor.createMany({ data: [
    { organizationId: organization.id, courseId, instructorId: instructor.id },
    { organizationId: organization.id, courseId, instructorId: secondInstructor.id },
  ] });
  await prisma.enrollment.create({ data: { organizationId: organization.id, courseId, studentId: student.id, selectedTutorId: instructor.id, status: EnrollmentStatus.ACTIVE } });
  await prisma.enrollment.create({ data: { organizationId: organization.id, courseId, studentId: secondTutorStudent.id, selectedTutorId: secondInstructor.id, status: EnrollmentStatus.ACTIVE } });
  await prisma.enrollment.create({ data: { organizationId: otherOrganization.id, courseId: otherCourseId, studentId: otherStudent.id, status: EnrollmentStatus.ACTIVE } });
  adminCookie = await login('org-admin', organization.code!, admin);
  instructorCookie = await login('tutors', organization.code!, instructor);
  secondInstructorCookie = await login('tutors', organization.code!, secondInstructor);
  studentCookie = await login('students', organization.code!, student);
  otherStudentCookie = await login('students', otherOrganization.code!, otherStudent);
  secondStudentCookie = await login('students', organization.code!, secondTutorStudent);
  tutorCookie = await login('tutor', organization.code!, tutor);
});

afterAll(async () => {
  for (const storageKey of questionDocumentStorageKeys) await localMediaStorage.removeKey(storageKey);
  if (organizationIds.length) {
    await prisma.expertSession.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.course.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.auditLog.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
  }
  await prisma.$disconnect();
});

const question = (overrides: Record<string, unknown> = {}) => ({
  courseId, type: 'MCQ_SINGLE', prompt: 'Which option is correct?', options: ['A', 'B'],
  correctAnswer: 'A', topic: 'Fundamentals', difficulty: 'BEGINNER', marks: 1,
  explanation: 'A is correct.', ...overrides,
});

async function createAssessment(cookieValue: string, options: {
  mode?: 'IMMEDIATE' | 'MANUAL'; maxAttempts?: number; questionSet?: unknown[]; opensAt?: Date; closesAt?: Date;
} = {}) {
  const questions = options.questionSet ?? [question({ marks: 2 })];
  const response = await request(app).post('/api/learning/teacher/assessments').set('Cookie', cookieValue).send({
    courseId, title: `${prefix} assessment`, instructions: 'Answer the questions.',
    totalMarks: questions.reduce((sum: number, item) => sum + Number((item as { marks: number }).marks), 0),
    passMark: 1, durationMinutes: 20, maxAttempts: options.maxAttempts ?? 1,
    shuffleQuestions: false, shuffleOptions: false, resultReleaseMode: options.mode ?? 'IMMEDIATE',
    opensAt: options.opensAt?.toISOString() ?? null,
    closesAt: options.closesAt?.toISOString() ?? null,
    answerReviewAllowed: true, questions,
  });
  expect(response.status).toBe(201);
  return response.body.data.assessment as { id: string };
}

describe('SP1 practice and assessment workflows', () => {
  it('accepts scenario and practical application questions with answer keys', () => {
    for (const type of ['SCENARIO', 'PRACTICAL_APPLICATION'] as const) {
      const parsed = questionSchema.safeParse(question({
        type,
        prompt: type === 'SCENARIO' ? 'Given this situation, what should the program do?' : 'Write a function that returns the larger value.',
        options: null,
        correctAnswer: type === 'SCENARIO' ? 'Use the conditional branch.' : 'return Math.max(a, b)',
      }));
      expect(parsed.success).toBe(true);
    }
  });

  it('limits Tutor visibility to accepted students and the Tutor’s own profile', async () => {
    const listedStudents = await request(app).get('/api/students').set('Cookie', instructorCookie);
    expect(listedStudents.status).toBe(200);
    expect(listedStudents.body.data.students.map((item: { studentId: string }) => item.studentId)).toEqual([`${prefix}-student`]);
    expect((await request(app).get(`/api/students/${prefix}-second-tutor-student`).set('Cookie', instructorCookie)).status).toBe(404);
    expect((await request(app).get(`/api/students/${prefix}-second-tutor-student`).set('Cookie', secondInstructorCookie)).status).toBe(200);

    const enrollments = await request(app).get(`/api/courses/${courseId}/enrollments`).set('Cookie', instructorCookie);
    expect(enrollments.status).toBe(200);
    expect(enrollments.body.data.enrollments.map((item: { student: { name: string } }) => item.student.name)).toEqual([student.name]);
    const course = await request(app).get(`/api/courses/${courseId}`).set('Cookie', instructorCookie);
    expect(course.body.data.course.instructors).toEqual([{ instructor: { id: instructor.id, name: instructor.name } }]);

    const tutorDirectory = await request(app).get('/api/tutors?page=1&pageSize=100').set('Cookie', instructorCookie);
    expect(tutorDirectory.status).toBe(403);
    expect((await request(app).get(`/api/tutors/${instructor.id}`).set('Cookie', instructorCookie)).status).toBe(403);
    expect((await request(app).get(`/api/tutors/${secondInstructor.id}`).set('Cookie', instructorCookie)).status).toBe(403);
    expect((await request(app).get(`/api/tutors/${secondInstructor.id}/photo`).set('Cookie', instructorCookie)).status).toBe(403);

    const assessment = await createAssessment(instructorCookie);
    await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie).expect(200);
    const submittedAt = new Date();
    await prisma.assessmentAttempt.createMany({
      data: [student, secondTutorStudent].map((candidate) => ({
        organizationId: organization.id,
        assessmentId: assessment.id,
        studentId: candidate.id,
        status: AssessmentAttemptStatus.SUBMITTED,
        snapshot: [],
        expiresAt: new Date(submittedAt.getTime() + 30 * 60_000),
        submittedAt,
        score: 1,
        percentage: 50,
      })),
    });
    const results = await request(app).get(`/api/learning/teacher/assessments/${assessment.id}/results`).set('Cookie', instructorCookie);
    expect(results.status).toBe(200);
    expect(results.body.data.attempts.map((item: { studentId: string }) => item.studentId)).toEqual([student.id]);
    const reports = await request(app).get(`/api/learning/reports?courseId=${courseId}&pageSize=100`).set('Cookie', instructorCookie);
    expect(reports.status).toBe(200);
    expect(reports.body.data.rows.map((item: { studentId: string }) => item.studentId)).toEqual([`${prefix}-student`]);
  });

  it('limits Tutor session attendance to students who selected that Tutor', async () => {
    const scheduled = await request(app).post('/api/portal/manage/sessions').set('Cookie', instructorCookie).send({
      courseId,
      title: 'Tutor scope test session',
      description: '',
      startsAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      durationMinutes: 45,
      freePreview: false,
    });
    expect(scheduled.status).toBe(201);
    const sessionId = scheduled.body.data.session.id as string;
    const attendees = await request(app).get(`/api/portal/manage/sessions/${sessionId}/attendees`).set('Cookie', instructorCookie);
    expect(attendees.status).toBe(200);
    expect(attendees.body.data.attendees.map((item: { student: { id: string } }) => item.student.id)).toEqual([student.id]);
    expect((await request(app).put(`/api/portal/manage/sessions/${sessionId}/attendance/${secondTutorStudent.id}`)
      .set('Cookie', instructorCookie).send({ status: 'PRESENT' })).status).toBe(404);
  });

  it('uses the configured Azure OpenAI endpoint and validates generated questions before returning them', async () => {
    const prior = {
      endpoint: env.AZURE_OPENAI_ENDPOINT,
      key: env.AZURE_OPENAI_API_KEY,
      deployment: env.AZURE_OPENAI_DEPLOYMENT,
    };
    const generated = {
      questions: [{
        prompt: 'What is one half of 8?',
        options: ['2', '4', '6', '8'],
        correctAnswer: '4',
        explanation: '8 divided by 2 is 4.',
        topic: 'Fractions',
        difficulty: 'INTERMEDIATE',
        marks: 2,
      }],
    };
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain('/openai/deployments/test-deployment/chat/completions');
      expect(new Headers(init?.headers).get('api-key')).toBe('test-only-key');
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(generated) } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    try {
      env.AZURE_OPENAI_ENDPOINT = 'https://azure-openai.example.test';
      env.AZURE_OPENAI_API_KEY = 'test-only-key';
      env.AZURE_OPENAI_DEPLOYMENT = 'test-deployment';
      vi.stubGlobal('fetch', mockFetch);
      const response = await request(app).post('/api/learning/teacher/assessments/generate-questions')
        .set('Cookie', instructorCookie)
        .send({ courseId, topic: 'Fractions', count: 1, difficulty: 'INTERMEDIATE', marksPerQuestion: 2 });
      expect(response.status).toBe(200);
      expect(response.body.data.questions).toEqual(generated.questions);
      expect(mockFetch).toHaveBeenCalledOnce();
      expect(String(mockFetch.mock.calls[0]?.[0])).toContain('/openai/deployments/test-deployment/chat/completions');
      expect((mockFetch.mock.calls[0]?.[1]?.headers as Record<string, string>)['api-key']).toBe('test-only-key');
      expect(await prisma.auditLog.count({ where: { organizationId: organization.id, action: 'ASSESSMENT_QUESTIONS_AI_GENERATED' } })).toBe(1);
    } finally {
      env.AZURE_OPENAI_ENDPOINT = prior.endpoint;
      env.AZURE_OPENAI_API_KEY = prior.key;
      env.AZURE_OPENAI_DEPLOYMENT = prior.deployment;
      vi.unstubAllGlobals();
    }
  });

  it('limits teacher question management by role and assigned course', async () => {
    const created = await request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question());
    expect(created.status).toBe(201);
    expect((await request(app).get('/api/learning/teacher/questions').set('Cookie', studentCookie)).status).toBe(403);
    const unassignedQuestions = await request(app).get('/api/learning/teacher/questions').set('Cookie', tutorCookie);
    expect(unassignedQuestions.status).toBe(200);
    expect(unassignedQuestions.body.data.questions).toHaveLength(0);

    const otherCourse = await prisma.course.create({
      data: {
        organizationId: organization.id, code: `${prefix}-UNASSIGNED`, title: 'Unassigned course',
        category: 'Test', plannedHours: 1, startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'), status: CourseStatus.PUBLISHED, createdById: admin.id,
      },
    });
    const forbidden = await request(app).post('/api/learning/teacher/questions').set('Cookie', await login('tutors', organization.code!, unassignedInstructor)).send(question({ courseId: otherCourse.id }));
    expect(forbidden.status).toBe(404);
  });

  it('keeps practice answers private until submission and scopes practice history to the student', async () => {
    const saved = await request(app).post('/api/learning/teacher/questions').set('Cookie', adminCookie).send(question());
    const started = await request(app).post('/api/learning/student/practice/start').set('Cookie', studentCookie).send({ courseId, count: 1 });
    expect(started.status).toBe(201);
    const currentQuestion = started.body.data.question as Record<string, unknown>;
    expect(currentQuestion).not.toHaveProperty('correctAnswer');
    expect(currentQuestion).not.toHaveProperty('explanation');
    const sessionId = (started.body.data.session as { id: string }).id;
    expect((await request(app).get(`/api/learning/student/practice-sessions/${sessionId}`).set('Cookie', otherStudentCookie)).status).toBe(404);
    const answered = await request(app).post(`/api/learning/student/practice-sessions/${sessionId}/answers`).set('Cookie', studentCookie).send({
      questionId: currentQuestion.id, answer: 'A',
    });
    expect(answered.status).toBe(200);
    expect(answered.body.data.isCorrect).toBe(true);
    expect(answered.body.data.correctAnswer).toBe('A');
    expect(answered.body.data.explanation).toBe('A is correct.');
    expect(saved.status).toBe(201);
  });

  it('snapshots shuffled practice questions, resumes them unchanged, and returns a private review result', async () => {
    const first = await request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie)
      .send(question({ prompt: `${prefix} snapshot one`, options: ['A', 'B', 'C'] }));
    const second = await request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie)
      .send(question({ prompt: `${prefix} snapshot two`, options: ['A', 'B'], correctAnswer: 'B' }));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const started = await (async () => {
      const random = vi.spyOn(Math, 'random').mockReturnValue(0.1);
      try {
        return await request(app).post('/api/learning/student/practice/start').set('Cookie', studentCookie)
          .send({ courseId, count: 2 });
      } finally {
        random.mockRestore();
      }
    })();
    expect(started.status).toBe(201);
    const initial = started.body.data as {
      session: { id: string };
      question: { id: string; prompt: string; options: string[] };
    };
    expect(initial.question.options).not.toEqual(['A', 'B', 'C']);
    expect(initial.question).not.toHaveProperty('correctAnswer');
    const initialQuestion = initial.question;
    const stored = await prisma.practiceSession.findUniqueOrThrow({ where: { id: initial.session.id } });
    const snapshot = stored.questionIds as Array<{ id: string }>;
    expect(new Set(snapshot.map(({ id }) => id)).size).toBe(2);

    await prisma.practiceQuestion.update({
      where: { id: first.body.data.question.id },
      data: { prompt: 'Question bank prompt changed', options: ['X', 'Y'], correctAnswer: 'X' },
    });
    const resumed = await request(app).get(`/api/learning/student/practice-sessions/${initial.session.id}`).set('Cookie', studentCookie);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.question).toEqual(initialQuestion);
    expect(resumed.body.data.session).not.toHaveProperty('questionIds');

    const firstAnswer = await request(app).post(`/api/learning/student/practice-sessions/${initial.session.id}/answers`)
      .set('Cookie', studentCookie).send({ questionId: initialQuestion.id, answer: initialQuestion.id === first.body.data.question.id ? 'A' : 'B' });
    expect(firstAnswer.status).toBe(200);
    expect(firstAnswer.body.data.next.summary).not.toHaveProperty('review');
    const nextQuestion = firstAnswer.body.data.next.question as { id: string };
    const duplicate = await request(app).post(`/api/learning/student/practice-sessions/${initial.session.id}/answers`)
      .set('Cookie', studentCookie).send({ questionId: initialQuestion.id, answer: initialQuestion.id === first.body.data.question.id ? 'A' : 'B' });
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.next.question.id).toBe(nextQuestion.id);
    const changedDuplicate = await request(app).post(`/api/learning/student/practice-sessions/${initial.session.id}/answers`)
      .set('Cookie', studentCookie).send({ questionId: initialQuestion.id, answer: 'different answer' });
    expect(changedDuplicate.status).toBe(409);

    const lastAnswer = await request(app).post(`/api/learning/student/practice-sessions/${initial.session.id}/answers`)
      .set('Cookie', studentCookie).send({ questionId: nextQuestion.id, answer: nextQuestion.id === second.body.data.question.id ? 'B' : 'A' });
    expect(lastAnswer.status).toBe(200);
    expect(lastAnswer.body.data.next.summary).toMatchObject({
      totalQuestions: 2, correctCount: 2, incorrectCount: 0, unansweredCount: 0, percentage: 100,
    });
    expect(lastAnswer.body.data.next.summary.review).toHaveLength(2);
    expect(lastAnswer.body.data.next.summary.review[0]).toHaveProperty('correctAnswer');
    const history = await request(app).get('/api/learning/student/practice/history').set('Cookie', studentCookie);
    expect(history.body.data.sessions[0]).toMatchObject({ status: 'COMPLETED', percentage: 100, maxScore: 2 });
    expect(history.body.data.sessions[0]).not.toHaveProperty('questionIds');
    expect((await request(app).get(`/api/learning/student/practice-sessions/${initial.session.id}`).set('Cookie', otherStudentCookie)).status).toBe(404);
  });

  it('avoids the same recent bank questions in a new practice attempt when alternatives exist', async () => {
    const saved = await Promise.all([
      request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question({ prompt: `${prefix} repeat one` })),
      request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question({ prompt: `${prefix} repeat two` })),
      request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question({ prompt: `${prefix} repeat three` })),
    ]);
    expect(saved.every((response) => response.status === 201)).toBe(true);
    const first = await request(app).post('/api/learning/student/practice/start').set('Cookie', studentCookie).send({ courseId, count: 1 });
    const second = await request(app).post('/api/learning/student/practice/start').set('Cookie', studentCookie).send({ courseId, count: 1 });
    const anotherStudent = await request(app).post('/api/learning/student/practice/start').set('Cookie', secondStudentCookie).send({ courseId, count: 1 });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(anotherStudent.status).toBe(201);
    expect(second.body.data.question.id).not.toBe(first.body.data.question.id);
    expect(anotherStudent.body.data.question.id).not.toBe(first.body.data.question.id);
    expect(anotherStudent.body.data.question.id).not.toBe(second.body.data.question.id);
  });

  it('creates tenant-scoped Practice Sets and serves published sets through student practice sessions', async () => {
    const savedQuestion = await request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question());
    expect(savedQuestion.status).toBe(201);
    const questionId = savedQuestion.body.data.question.id as string;
    const draftQuestion = await request(app).post('/api/learning/teacher/questions').set('Cookie', instructorCookie).send(question({
      prompt: `${prefix} draft question`, published: false,
    }));
    expect(draftQuestion.status).toBe(201);
    await request(app).post('/api/learning/teacher/practice-sets').set('Cookie', instructorCookie).send({
      courseId, title: `${prefix} invalid draft set`, topic: 'Fundamentals', difficulty: 'BEGINNER',
      questionIds: [draftQuestion.body.data.question.id], published: true,
    }).expect(400);
    const created = await request(app).post('/api/learning/teacher/practice-sets').set('Cookie', instructorCookie).send({
      courseId, title: `${prefix} fundamentals`, topic: 'Fundamentals', difficulty: 'BEGINNER', questionIds: [questionId],
      timeLimitMinutes: 5,
    });
    expect(created.status).toBe(201);
    const setId = created.body.data.practiceSet.id as string;
    expect((await request(app).get('/api/learning/teacher/practice-sets').set('Cookie', tutorCookie)).body.data.practiceSets).toHaveLength(0);
    expect((await request(app).get(`/api/learning/teacher/practice-sets/${setId}`).set('Cookie', instructorCookie)).body.data.practiceSet.questions[0].correctAnswer).toBe('A');
    expect((await request(app).get('/api/learning/student/practice-sets').set('Cookie', studentCookie)).body.data.practiceSets).toHaveLength(0);

    await request(app).patch(`/api/learning/teacher/practice-sets/${setId}`).set('Cookie', instructorCookie).send({ published: true }).expect(200);
    const studentSets = await request(app).get('/api/learning/student/practice-sets').set('Cookie', studentCookie);
    expect(studentSets.status).toBe(200);
    expect(studentSets.body.data.practiceSets).toEqual([
      expect.objectContaining({ id: setId, title: `${prefix} fundamentals`, questionCount: 1, timeLimitMinutes: 5 }),
    ]);
    expect(studentSets.body.data.practiceSets[0]).not.toHaveProperty('questionIds');
    expect((await request(app).get(`/api/learning/student/practice-sets?courseId=${otherCourseId}`).set('Cookie', studentCookie)).status).toBe(404);
    expect((await request(app).get(`/api/learning/student/practice/history?courseId=${otherCourseId}`).set('Cookie', studentCookie)).status).toBe(404);

    const started = await request(app).post(`/api/learning/student/practice-sets/${setId}/start`).set('Cookie', studentCookie);
    expect(started.status).toBe(201);
    expect(started.body.data.session.timeLimitSeconds).toBe(300);
    expect(started.body.data.session.expiresAt).toBeTruthy();
    expect(started.body.data.question).not.toHaveProperty('correctAnswer');
    const sessionId = started.body.data.session.id as string;
    await request(app).post(`/api/learning/student/practice-sessions/${sessionId}/answers`).set('Cookie', studentCookie).send({
      questionId, answer: 'A',
    }).expect(200);
    const history = await request(app).get('/api/learning/student/practice/history').set('Cookie', studentCookie);
    expect(history.body.data.sessions[0].practiceSet.title).toBe(`${prefix} fundamentals`);
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, targetId: setId, action: 'PRACTICE_SET_CREATED' } })).toBe(1);
  });

  it('rejects unsupported question document uploads with a clear error', async () => {
    const response = await request(app)
      .post('/api/learning/teacher/questions/imports')
      .set('Cookie', instructorCookie)
      .field('courseId', courseId)
      .attach('file', Buffer.from('not an accepted document'), 'questions.txt');

    expect(response.status).toBe(415);
    expect(response.body.error.message).toMatch(/PDF|JPEG|DOC/i);
  });

  it('attaches only confirmed course documents and exposes no storage paths to students', async () => {
    const documentId = `${prefix}-question-doc`;
    const image = createCanvas(240, 320).toBuffer('image/jpeg');
    const incoming = await localMediaStorage.createIncomingFile();
    await localMediaStorage.writeIncoming(Readable.from([image]), incoming.path, image.length);
    const storageKey = await localMediaStorage.adoptIncoming(incoming.path, organization.id, documentId, '.jpg');
    questionDocumentStorageKeys.push(storageKey);
    await prisma.practiceQuestionImport.create({
      data: {
        id: documentId,
        organizationId: organization.id,
        courseId,
        createdById: instructor.id,
        originalName: 'questions-only.jpg',
        mimeType: 'image/jpeg',
        storageKey,
        questions: [],
        questionOnlyConfirmed: true,
      },
    });
    const rejectedDocumentId = `${prefix}-unconfirmed-question-doc`;
    await prisma.practiceQuestionImport.create({
      data: {
        id: rejectedDocumentId,
        organizationId: organization.id,
        courseId,
        createdById: instructor.id,
        originalName: 'unconfirmed.pdf',
        mimeType: 'application/pdf',
        storageKey: `originals/${organization.id}/${rejectedDocumentId}/source.pdf`,
        questions: [],
      },
    });
    const requestBody = {
      courseId,
      title: `${prefix} document assessment`,
      instructions: '',
      totalMarks: 1,
      passMark: 1,
      durationMinutes: 90,
      questions: [question()],
    };
    const unconfirmed = await request(app)
      .post('/api/learning/teacher/assessments')
      .set('Cookie', instructorCookie)
      .send({ ...requestBody, questionImportId: rejectedDocumentId });
    expect(unconfirmed.status).toBe(404);

    const created = await request(app)
      .post('/api/learning/teacher/assessments')
      .set('Cookie', instructorCookie)
      .send({ ...requestBody, questionImportId: documentId });
    expect(created.status).toBe(201);
    expect(created.body.data.assessment.questionDocument).toMatchObject({
      id: documentId,
      originalName: 'questions-only.jpg',
      questionOnlyConfirmed: true,
    });
    expect(created.body.data.assessment.questionDocument).not.toHaveProperty('storageKey');
    expect(created.body.data.assessment.questionDocument).not.toHaveProperty('renderedStorageKey');
    const tutorViewer = await request(app)
      .get(`/api/learning/teacher/questions/imports/${documentId}/viewer`)
      .set('Cookie', instructorCookie);
    expect(tutorViewer.status).toBe(200);
    expect(tutorViewer.body.data.viewer.pageCount).toBe(1);
    const tutorPage = await request(app)
      .get(`/api/learning/teacher/questions/imports/${documentId}/pages/1`)
      .set('Cookie', instructorCookie);
    expect(tutorPage.status).toBe(200);
    expect(tutorPage.type).toBe('image/png');

    const assessmentId = created.body.data.assessment.id as string;
    await request(app).post(`/api/learning/teacher/assessments/${assessmentId}/publish`).set('Cookie', instructorCookie).expect(200);
    const started = await request(app).post(`/api/learning/student/assessments/${assessmentId}/attempts`).set('Cookie', studentCookie);
    expect(started.status).toBe(201);
    const attemptId = started.body.data.attempt.id as string;
    expect(started.body.data.attempt.assessment.questionDocument).toEqual({
      id: documentId,
      originalName: 'questions-only.jpg',
    });
    expect(started.body.data.attempt.assessment.questionDocument).not.toHaveProperty('storageKey');
    expect(started.body.data.attempt.assessment.questionDocument).not.toHaveProperty('questions');
    expect((await request(app).get(`/api/learning/student/attempts/${attemptId}/question-document/viewer`).set('Cookie', secondStudentCookie)).status).toBe(404);
    const studentViewer = await request(app)
      .get(`/api/learning/student/attempts/${attemptId}/question-document/viewer`)
      .set('Cookie', studentCookie);
    expect(studentViewer.status).toBe(200);
    expect(studentViewer.body.data.viewer.pageCount).toBe(1);
    const studentPage = await request(app)
      .get(`/api/learning/student/attempts/${attemptId}/question-document/pages/1`)
      .set('Cookie', studentCookie);
    expect(studentPage.status).toBe(200);
    expect(studentPage.type).toBe('image/png');
    expect(studentPage.headers['cache-control']).toContain('no-store');
    await request(app).post(`/api/learning/student/attempts/${attemptId}/submit`).set('Cookie', studentCookie).expect(200);
    expect((await request(app).get(`/api/learning/student/attempts/${attemptId}/question-document/viewer`).set('Cookie', studentCookie)).status).toBe(409);
  });

  it('creates course- and type-scoped drafts from question imports and appends imports only to owned drafts', async () => {
    const separateCourse = await prisma.course.create({
      data: {
        organizationId: organization.id,
        code: `${prefix}-IMPORT-COURSE`,
        title: 'Imported assessment isolation course',
        category: 'Test',
        plannedHours: 4,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        status: CourseStatus.PUBLISHED,
        createdById: admin.id,
      },
    });
    await prisma.courseInstructor.create({
      data: { organizationId: organization.id, courseId: separateCourse.id, instructorId: instructor.id },
    });
    const makeImport = async (course: string, suffix: string, answer: unknown, authorId = instructor.id) => {
      const id = `${prefix}-import-${suffix}`;
      return prisma.practiceQuestionImport.create({
        data: {
          id,
          organizationId: organization.id,
          courseId: course,
          createdById: authorId,
          originalName: `${suffix}.pdf`,
          mimeType: 'application/pdf',
          storageKey: `tests/${id}/source.pdf`,
          questionOnlyConfirmed: true,
          questions: [{
            type: 'MCQ_SINGLE',
            prompt: `Choose the correct option ${suffix}?`,
            options: ['A', 'B'],
            correctAnswer: answer,
            topic: 'Uploaded Questions',
            difficulty: 'BEGINNER',
            marks: 1,
            explanation: null,
          }],
        },
      });
    };
    const currentCourseImport = await makeImport(courseId, 'current-course', '');
    const created = await request(app)
      .post('/api/learning/teacher/assessments/from-import')
      .set('Cookie', instructorCookie)
      .send({
        courseId,
        title: `${prefix} imported mock`,
        kind: 'MOCK_TEST',
        questionImportId: currentCourseImport.id,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.assessment).toMatchObject({
      title: `${prefix} imported mock`,
      kind: 'MOCK_TEST',
      status: 'DRAFT',
      _count: { questions: 1 },
      questionDocument: { id: currentCourseImport.id },
    });
    expect((await request(app)
      .get(`/api/learning/teacher/assessments?courseId=${courseId}&kind=MOCK_TEST&status=DRAFT`)
      .set('Cookie', instructorCookie)).body.data.assessments.map((item: { id: string }) => item.id))
      .toContain(created.body.data.assessment.id);
    const studentDraftList = await request(app)
      .get(`/api/student/courses/${courseId}/assessments?type=mock&state=upcoming`)
      .set('Cookie', studentCookie);
    expect(studentDraftList.body.data.assessments.map((item: { id: string }) => item.id))
      .not.toContain(created.body.data.assessment.id);
    const invalidPublish = await request(app)
      .post(`/api/learning/teacher/assessments/${created.body.data.assessment.id}/publish`)
      .set('Cookie', instructorCookie)
      .send({
        opensAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        closesAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        durationMinutes: 30,
      });
    expect(invalidPublish.status).toBe(400);
    expect(invalidPublish.body.error.message).toContain('Question 1 is incomplete');
    const importedQuestionId = created.body.data.assessment.questions[0].id as string;
    await request(app)
      .patch(`/api/learning/teacher/assessments/${created.body.data.assessment.id}/questions/${importedQuestionId}`)
      .set('Cookie', instructorCookie)
      .send({ correctAnswer: 'A' })
      .expect(200);
    const opensAt = new Date(Date.now() + 5 * 60 * 1000);
    const closesAt = new Date(opensAt.getTime() + 45 * 60 * 1000);
    await request(app)
      .post(`/api/tutor/assessments/${created.body.data.assessment.id}/publish`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), durationMinutes: 30 })
      .expect(200);
    const studentUpcoming = await request(app)
      .get(`/api/student/courses/${courseId}/assessments?type=mock&state=upcoming`)
      .set('Cookie', studentCookie);
    expect(studentUpcoming.body.data.assessments.map((item: { id: string }) => item.id))
      .toContain(created.body.data.assessment.id);

    const otherCourseImport = await makeImport(separateCourse.id, 'other-course', 'B');
    const otherCourseDraft = await request(app)
      .post('/api/learning/teacher/assessments/from-import')
      .set('Cookie', instructorCookie)
      .send({
        courseId: separateCourse.id,
        title: `${prefix} other-course mock`,
        kind: 'MOCK_TEST',
        questionImportId: otherCourseImport.id,
      });
    expect(otherCourseDraft.status).toBe(201);
    const filtered = await request(app)
      .get(`/api/learning/teacher/assessments?courseId=${courseId}&kind=MOCK_TEST&status=DRAFT`)
      .set('Cookie', instructorCookie);
    expect(filtered.body.data.assessments.map((item: { id: string }) => item.id))
      .not.toContain(otherCourseDraft.body.data.assessment.id);
    const otherTypeImport = await makeImport(courseId, 'other-type-final', 'B');
    const otherTypeDraft = await request(app)
      .post('/api/learning/teacher/assessments/from-import')
      .set('Cookie', instructorCookie)
      .send({
        courseId,
        title: `${prefix} imported final`,
        kind: 'FINAL_REVIEW',
        questionImportId: otherTypeImport.id,
      });
    expect(otherTypeDraft.status).toBe(201);
      const filteredByType = await request(app)
        .get(`/api/learning/teacher/assessments?courseId=${courseId}&kind=MOCK_TEST&status=DRAFT`)
        .set('Cookie', instructorCookie);
      expect(filteredByType.body.data.assessments.map((item: { id: string }) => item.id))
      .not.toContain(otherTypeDraft.body.data.assessment.id);
    const otherTutorImport = await makeImport(courseId, 'other-tutor', 'A', secondInstructor.id);
    expect((await request(app)
      .post('/api/learning/teacher/assessments/from-import')
      .set('Cookie', instructorCookie)
      .send({
        courseId,
        title: `${prefix} unauthorized import`,
        kind: 'MOCK_TEST',
        questionImportId: otherTutorImport.id,
      })).status).toBe(404);

    const existingDraft = await createAssessment(instructorCookie);
    const appendImport = await makeImport(courseId, 'append-existing', 'B');
    const appended = await request(app)
      .post(`/api/learning/teacher/assessments/${existingDraft.id}/questions/import`)
      .set('Cookie', instructorCookie)
      .send({ questionImportId: appendImport.id });
    expect(appended.status).toBe(200);
    expect(appended.body.data.assessment).toMatchObject({
      id: existingDraft.id,
      totalMarks: 3,
      _count: { questions: 2 },
      questionDocument: { id: appendImport.id },
    });
    expect((await request(app)
      .post(`/api/learning/teacher/assessments/${existingDraft.id}/questions/import`)
      .set('Cookie', secondInstructorCookie)
      .send({ questionImportId: `${prefix}-missing-import` })).status).toBe(404);
    const afterPublish = await request(app)
      .get(`/api/learning/teacher/assessments?courseId=${courseId}&kind=MOCK_TEST&status=DRAFT`)
      .set('Cookie', instructorCookie);
    expect(afterPublish.body.data.assessments.map((item: { id: string }) => item.id))
      .not.toContain(created.body.data.assessment.id);
  });

  it('publishes immutable snapshots, grades on the server, and enforces attempt limits', async () => {
    const assessment = await createAssessment(instructorCookie);
    expect((await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie)).status).toBe(200);
    const courseAssessments = await request(app).get(`/api/learning/student/assessments?courseId=${courseId}`).set('Cookie', studentCookie);
    expect(courseAssessments.body.data.assessments.map((item: { id: string }) => item.id)).toContain(assessment.id);
    expect((await request(app).get(`/api/learning/student/assessments?courseId=${otherCourseId}`).set('Cookie', studentCookie)).status).toBe(404);
    expect((await request(app).patch(`/api/learning/teacher/assessments/${assessment.id}`).set('Cookie', instructorCookie).send({ title: 'Changed' })).status).toBe(409);
    const attemptResponse = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(attemptResponse.status).toBe(201);
    const attempt = attemptResponse.body.data.attempt as { id: string; questions: Array<Record<string, unknown>> };
    expect(attempt.questions[0]).not.toHaveProperty('correctAnswer');
    expect(attempt.questions[0]).not.toHaveProperty('explanation');
    const resumed = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(resumed.body.data.attempt.id).toBe(attempt.id);
    expect((await request(app).post(`/api/learning/student/attempts/${attempt.id}/events`).set('Cookie', studentCookie).send({ eventType: 'TAB_SWITCH' })).status).toBe(204);
    expect((await request(app).put(`/api/learning/student/attempts/${attempt.id}/answers`).set('Cookie', studentCookie).send({ questionId: attempt.questions[0]!.id, answer: 'A' })).status).toBe(200);
    const submitted = await request(app).post(`/api/learning/student/attempts/${attempt.id}/submit`).set('Cookie', studentCookie);
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.attempt.score).toBe(2);
    expect(submitted.body.data.attempt.questions[0]).toHaveProperty('correctAnswer', 'A');
    expect((await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie)).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, action: 'ASSESSMENT_PUBLISHED', targetId: assessment.id } })).toBe(1);
    const results = await request(app).get(`/api/learning/teacher/assessments/${assessment.id}/results`).set('Cookie', instructorCookie);
    expect(results.body.data.attempts[0].flagged).toBe(true);
    expect(results.body.data.attempts[0].flaggedEvents).toHaveLength(1);
    const regraded = await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/results/regrade`).set('Cookie', instructorCookie).send({
      questionId: attempt.questions[0]!.id, correctAnswer: 'B',
    });
    expect(regraded.status).toBe(200);
    expect((await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).score).toBe(0);
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, action: 'ASSESSMENT_QUESTION_REGRADED', targetId: assessment.id } })).toBe(1);
  });

  it('schedules tests, restricts edits by server time, and blocks question access outside the window', async () => {
      const opensAt = new Date(Date.now() + 60 * 60_000);
      const closesAt = new Date(Date.now() + 2 * 60 * 60_000);
      const assessment = await createAssessment(instructorCookie, { opensAt, closesAt });
      await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie).expect(200);
      expect(await prisma.notification.findFirst({
        where: {
          organizationId: organization.id,
          userId: student.id,
          type: NotificationType.ASSESSMENT_PUBLISHED,
          title: `${prefix} assessment scheduled on ${new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
          }).format(opensAt)}`,
        },
      })).not.toBeNull();

      const earlyStart = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
      expect(earlyStart.status).toBe(403);
      expect(await prisma.assessmentAttempt.count({ where: { assessmentId: assessment.id, studentId: student.id } })).toBe(0);

      const nextOpensAt = new Date(Date.now() + 3 * 60 * 60_000);
      const nextClosesAt = new Date(Date.now() + 4 * 60 * 60_000);
      const rescheduled = await request(app).patch(`/api/learning/teacher/assessments/${assessment.id}`)
        .set('Cookie', instructorCookie).send({ opensAt: nextOpensAt.toISOString(), closesAt: nextClosesAt.toISOString() });
      expect(rescheduled.status).toBe(200);
      expect(rescheduled.body.data.assessment.opensAt).toBe(nextOpensAt.toISOString());
      await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/unpublish`).set('Cookie', instructorCookie).expect(200);
      expect((await request(app).get('/api/learning/student/assessments').set('Cookie', studentCookie)).body.data.assessments)
        .not.toEqual(expect.arrayContaining([expect.objectContaining({ id: assessment.id })]));
      await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie).expect(200);

      const openedAt = new Date(Date.now() - 60_000);
      const extendedClose = new Date(Date.now() + 2 * 60 * 60_000);
      await prisma.assessment.update({ where: { id: assessment.id }, data: { opensAt: openedAt, closesAt: new Date(Date.now() + 60 * 60_000) } });
      const changedOpeningTime = await request(app).patch(`/api/learning/teacher/assessments/${assessment.id}`)
        .set('Cookie', instructorCookie).send({ opensAt: new Date(Date.now() + 3 * 60 * 60_000).toISOString() });
      expect(changedOpeningTime.status).toBe(409);
      const extended = await request(app).patch(`/api/learning/teacher/assessments/${assessment.id}`)
        .set('Cookie', instructorCookie).send({ closesAt: extendedClose.toISOString() });
      expect(extended.status).toBe(200);

      await runNotificationScheduler(new Date());
      expect(await prisma.notification.findFirst({
        where: {
          organizationId: organization.id,
          userId: student.id,
          type: NotificationType.ASSESSMENT_OPENED,
          dedupeKey: { startsWith: `assessment:${assessment.id}:opened:` },
        },
      })).not.toBeNull();

      const started = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
      expect(started.status).toBe(201);
      const attemptId = started.body.data.attempt.id as string;
      const questionId = started.body.data.attempt.questions[0].id as string;
      await prisma.assessment.update({ where: { id: assessment.id }, data: { closesAt: new Date(Date.now() - 1) } });
      expect((await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie)).status).toBe(403);
      expect((await request(app).get(`/api/learning/student/attempts/${attemptId}`).set('Cookie', studentCookie)).status).toBe(403);
      expect((await request(app).get(`/api/learning/student/attempts/${attemptId}/question-document/viewer`).set('Cookie', studentCookie)).status).toBe(403);
      expect((await request(app).put(`/api/learning/student/attempts/${attemptId}/answers`).set('Cookie', studentCookie)
        .send({ questionId, answer: 'A' })).status).toBe(403);
      await request(app).post(`/api/learning/student/attempts/${attemptId}/submit`).set('Cookie', studentCookie).expect(200);
      expect((await request(app).get(`/api/learning/student/attempts/${attemptId}/result`).set('Cookie', studentCookie)).status).toBe(200);
  });

  it('publishes scheduled tests through the tutor API and releases answer reviews only after submission or close', async () => {
    const opensAt = new Date(Date.now() + 60 * 60_000);
    const closesAt = new Date(opensAt.getTime() + 2 * 60 * 60_000);
    const assessment = await createAssessment(instructorCookie);
    const finalReview = await createAssessment(instructorCookie);
    await prisma.assessment.update({ where: { id: finalReview.id }, data: { kind: 'FINAL_REVIEW' } });
    const beforePublish = await request(app).get(`/api/student/courses/${courseId}/assessments?type=mock&state=upcoming`).set('Cookie', studentCookie);
    expect(beforePublish.body.data.assessments).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: assessment.id })]));
    const invalidSchedule = await request(app).post(`/api/tutor/assessments/${assessment.id}/publish`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), durationMinutes: 180 });
    expect(invalidSchedule.status).toBe(400);

    await request(app).post(`/api/tutor/assessments/${assessment.id}/publish`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), durationMinutes: 20 })
      .expect(200);
    await request(app).post(`/api/tutor/assessments/${finalReview.id}/publish`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), durationMinutes: 20 })
      .expect(200);
    const revisedOpen = new Date(Date.now() + 75 * 60_000);
    const revisedClose = new Date(revisedOpen.getTime() + 3 * 60 * 60_000);
    const revisedSchedule = await request(app).put(`/api/tutor/assessments/${assessment.id}/schedule`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: revisedOpen.toISOString(), closesAt: revisedClose.toISOString(), durationMinutes: 25 });
    expect(revisedSchedule.status).toBe(200);
    expect(revisedSchedule.body.data.assessment.opensAt).toBe(revisedOpen.toISOString());

    const upcoming = await request(app).get(`/api/student/courses/${courseId}/assessments?type=mock&state=upcoming`).set('Cookie', studentCookie);
    expect(upcoming.status).toBe(200);
    expect(upcoming.body.data.serverNow).toBeTruthy();
    expect(upcoming.body.data.assessments).toEqual(expect.arrayContaining([expect.objectContaining({ id: assessment.id })]));
    expect(upcoming.body.data.assessments.every((item: Record<string, unknown>) => !('questions' in item))).toBe(true);
    const finalUpcoming = await request(app).get(`/api/student/courses/${courseId}/assessments?type=final&state=upcoming`).set('Cookie', studentCookie);
    expect(finalUpcoming.body.data.assessments).toEqual(expect.arrayContaining([expect.objectContaining({ id: finalReview.id })]));
    expect(upcoming.body.data.assessments).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: finalReview.id })]));
    expect((await request(app).get(`/api/student/assessments/${assessment.id}/review`).set('Cookie', studentCookie)).status).toBe(403);
    expect((await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie)).status).toBe(403);

    const notEnrolled = await makeUser(organization.id, Role.STUDENT, 'assessment-unenrolled');
    const notEnrolledCookie = await login('students', organization.code!, notEnrolled);
    expect((await request(app).get(`/api/student/courses/${courseId}/assessments?type=mock`).set('Cookie', notEnrolledCookie)).status).toBe(403);
    expect((await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', notEnrolledCookie)).status).toBe(403);

    await prisma.assessment.update({
      where: { id: assessment.id },
      data: { opensAt: new Date(Date.now() - 1_000), closesAt: new Date(Date.now() + 30 * 60_000) },
    });
    const rejectRescheduleAfterOpen = await request(app).put(`/api/tutor/assessments/${assessment.id}/schedule`)
      .set('Cookie', instructorCookie)
      .send({ opensAt: new Date(Date.now() + 60 * 60_000).toISOString(), closesAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(), durationMinutes: 20 });
    expect(rejectRescheduleAfterOpen.status).toBe(409);
    const extendedClose = new Date(Date.now() + 60 * 60_000);
    const extendSchedule = await request(app).put(`/api/tutor/assessments/${assessment.id}/schedule`)
      .set('Cookie', instructorCookie)
      .send({ closesAt: extendedClose.toISOString() });
    expect(extendSchedule.status).toBe(200);
    expect((await request(app).get(`/api/student/courses/${courseId}/assessments?type=mock&state=open`).set('Cookie', studentCookie)).body.data.assessments)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: assessment.id })]));
    const started = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(started.status).toBe(201);
    const attemptId = started.body.data.attempt.id as string;
    const questionId = started.body.data.attempt.questions[0].id as string;
    await request(app).put(`/api/learning/student/attempts/${attemptId}/answers`).set('Cookie', studentCookie).send({ questionId, answer: 'A' }).expect(200);
    await request(app).post(`/api/learning/student/attempts/${attemptId}/submit`).set('Cookie', studentCookie).expect(200);
    const review = await request(app).get(`/api/student/assessments/${assessment.id}/review`).set('Cookie', studentCookie);
    expect(review.status).toBe(200);
    expect(review.body.data.questions[0]).toMatchObject({
      studentAnswer: 'A',
      correctAnswer: 'A',
      isCorrect: true,
      explanation: 'A is correct.',
    });
    expect((await request(app).get(`/api/student/courses/${courseId}/assessments?type=mock&state=completed`).set('Cookie', studentCookie)).body.data.assessments)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: assessment.id })]));
  });

  it('locks sequential mock tests, unlocks after pass or submission, and rejects direct locked starts', async () => {
    const first = await createAssessment(instructorCookie, {
      maxAttempts: 3,
      questionSet: [question({ prompt: `${prefix} mock 1`, marks: 2 })],
    });
    await prisma.assessment.update({
      where: { id: first.id },
      data: {
        kind: 'MOCK_TEST',
        sequenceOrder: 0,
        sequentialUnlock: true,
        unlockMode: 'PASS',
        passingPercentage: 60,
      },
    });

    const second = await createAssessment(instructorCookie, {
      maxAttempts: 3,
      questionSet: [question({ prompt: `${prefix} mock 2`, marks: 2 })],
    });
    await prisma.assessment.update({
      where: { id: second.id },
      data: {
        kind: 'MOCK_TEST',
        sequenceOrder: 1,
        sequentialUnlock: true,
        unlockMode: 'SUBMIT',
        passingPercentage: 60,
      },
    });

    await request(app).post(`/api/learning/teacher/assessments/${first.id}/publish`).set('Cookie', instructorCookie).expect(200);
    await request(app).post(`/api/learning/teacher/assessments/${second.id}/publish`).set('Cookie', instructorCookie).expect(200);

    const locked = await request(app).post(`/api/learning/student/assessments/${second.id}/attempts`).set('Cookie', studentCookie);
    expect(locked.status).toBe(423);

    const firstAttempt = await request(app).post(`/api/learning/student/assessments/${first.id}/attempts`).set('Cookie', studentCookie);
    expect(firstAttempt.status).toBe(201);
    const firstAttemptId = firstAttempt.body.data.attempt.id as string;
    const firstQuestionId = firstAttempt.body.data.attempt.questions[0].id as string;
    await request(app).put(`/api/learning/student/attempts/${firstAttemptId}/answers`).set('Cookie', studentCookie).send({ questionId: firstQuestionId, answer: 'A' }).expect(200);
    await request(app).post(`/api/learning/student/attempts/${firstAttemptId}/submit`).set('Cookie', studentCookie).expect(200);

    const unlocked = await request(app).post(`/api/learning/student/assessments/${second.id}/attempts`).set('Cookie', studentCookie);
    expect(unlocked.status).toBe(201);
    await request(app).post(`/api/learning/student/attempts/${unlocked.body.data.attempt.id}/submit`).set('Cookie', studentCookie).expect(200);

    const progress = await prisma.assessmentProgress.findMany({
      where: { organizationId: organization.id, studentId: student.id, assessmentId: { in: [first.id, second.id] } },
    });
    expect(progress.find((row) => row.assessmentId === first.id)?.completed).toBe(true);
    expect(progress.find((row) => row.assessmentId === second.id)?.unlocked).toBe(true);

    const manualOverride = await request(app)
      .post(`/api/learning/teacher/assessments/${first.id}/progress/override`)
      .set('Cookie', instructorCookie)
      .send({ studentId: student.id, unlocked: false, reason: 'Verification phase requires temporary lock' });
    expect(manualOverride.status).toBe(200);
    expect((await prisma.assessmentProgress.findUnique({
      where: { organizationId_studentId_assessmentId: { organizationId: organization.id, studentId: student.id, assessmentId: first.id } },
    }))?.overrideLocked).toBe(true);
  });

  it('closes and reopens assessments, lets running attempts finish, previews without attempts, and duplicates all questions', async () => {
    const assessment = await createAssessment(instructorCookie, {
      maxAttempts: 3,
      questionSet: [
        question({ prompt: 'First preview question', marks: 1 }),
        question({ prompt: 'Second preview question', type: 'TRUE_FALSE', options: ['True', 'False'], correctAnswer: 'True', marks: 1 }),
      ],
    });
    const adminAssessment = await createAssessment(adminCookie);
    const tutorAssessments = await request(app).get('/api/learning/teacher/assessments').set('Cookie', instructorCookie);
    expect(tutorAssessments.body.data.assessments.map((item: { id: string }) => item.id)).toContain(assessment.id);
    expect(tutorAssessments.body.data.assessments.map((item: { id: string }) => item.id)).not.toContain(adminAssessment.id);
    expect((await request(app).get(`/api/learning/teacher/assessments/${adminAssessment.id}`).set('Cookie', instructorCookie)).status).toBe(404);

    await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie).expect(200);
    const attemptsBeforePreview = await prisma.assessmentAttempt.count({ where: { assessmentId: assessment.id } });
    const preview = await request(app).get(`/api/learning/teacher/assessments/${assessment.id}`).set('Cookie', instructorCookie);
    expect(preview.status).toBe(200);
    expect(preview.body.data.assessment.questions).toHaveLength(2);
    expect(await prisma.assessmentAttempt.count({ where: { assessmentId: assessment.id } })).toBe(attemptsBeforePreview);

    const running = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(running.status).toBe(201);
    const attemptId = running.body.data.attempt.id as string;
    const questionId = running.body.data.attempt.questions[0].id as string;
    const closed = await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/close`).set('Cookie', instructorCookie);
    expect(closed.status).toBe(200);
    expect(closed.body.data.assessment.status).toBe('CLOSED');
    const closedStudentList = await request(app).get('/api/learning/student/assessments').set('Cookie', studentCookie);
    expect(closedStudentList.body.data.assessments.map((item: { id: string }) => item.id)).not.toContain(assessment.id);
    expect((await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie)).status).toBe(404);
    expect((await request(app).put(`/api/learning/student/attempts/${attemptId}/answers`).set('Cookie', studentCookie).send({ questionId, answer: 'A' })).status).toBe(200);
    expect((await request(app).post(`/api/learning/student/attempts/${attemptId}/submit`).set('Cookie', studentCookie)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, targetId: assessment.id, action: 'ASSESSMENT_CLOSED' } })).toBe(1);

    const reopened = await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/reopen`).set('Cookie', instructorCookie);
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.assessment.status).toBe('PUBLISHED');
    const reopenedStudentList = await request(app).get('/api/learning/student/assessments').set('Cookie', studentCookie);
    expect(reopenedStudentList.body.data.assessments.map((item: { id: string }) => item.id)).toContain(assessment.id);
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, targetId: assessment.id, action: 'ASSESSMENT_REOPENED' } })).toBe(1);
    const reopenedAttempt = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(reopenedAttempt.status).toBe(201);
    const reopenedAttemptId = reopenedAttempt.body.data.attempt.id as string;
    await request(app).post(`/api/learning/student/attempts/${reopenedAttemptId}/submit`).set('Cookie', studentCookie).expect(200);

    const duplicate = await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/duplicate`).set('Cookie', instructorCookie);
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.data.assessment).toMatchObject({ status: 'DRAFT', title: expect.stringMatching(/\(Copy\)$/) });
    expect(duplicate.body.data.assessment.questions.map((item: { prompt: string }) => item.prompt)).toEqual([
      'First preview question',
      'Second preview question',
    ]);
  });

  it('scopes assessment reports, filters outcomes, exposes attempt history, and exports CSV', async () => {
    const assessment = await createAssessment(instructorCookie);
    await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', instructorCookie).expect(200);
    const started = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    expect(started.status).toBe(201);
    const attempt = started.body.data.attempt as { id: string; questions: Array<{ id: string }> };
    await request(app).put(`/api/learning/student/attempts/${attempt.id}/answers`).set('Cookie', studentCookie).send({
      questionId: attempt.questions[0]!.id, answer: 'A',
    }).expect(200);
    await request(app).post(`/api/learning/student/attempts/${attempt.id}/submit`).set('Cookie', studentCookie).expect(200);

    const reports = await request(app).get(`/api/learning/reports?status=COMPLETED&level=BEGINNER&assessmentId=${assessment.id}`).set('Cookie', instructorCookie);
    expect(reports.status).toBe(200);
    expect(reports.body.data.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        studentName: student.name, studentId: `${prefix}-student`, assessmentId: assessment.id,
        status: 'COMPLETED', attempts: 1, bestScore: 2, totalMarks: 2, grade: 'A', passed: true,
      }),
    ]));
    expect(reports.body.data.summary).toMatchObject({ enrolled: 1, completed: 1, passed: 1, failed: 0 });

    const studentHistory = await request(app).get(`/api/learning/reports/students/${prefix}-student?assessmentId=${assessment.id}`).set('Cookie', instructorCookie);
    expect(studentHistory.status).toBe(200);
    expect(studentHistory.body.data.attempts).toHaveLength(1);
    expect(studentHistory.body.data.attempts[0]).not.toHaveProperty('answers');
    expect((await request(app).get('/api/learning/reports').set('Cookie', studentCookie)).status).toBe(403);

    const csv = await request(app).get('/api/learning/reports/export.csv?status=COMPLETED').set('Cookie', instructorCookie);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"Student name","Student ID"');
    expect(csv.text).toContain(`${prefix}-student`);
    expect((await request(app).get('/api/learning/reports?dateFrom=invalid').set('Cookie', instructorCookie)).status).toBe(400);
  });

  it('withholds manually released scores and grades match/fill blanks with partial credit', async () => {
    const assessment = await createAssessment(adminCookie, {
      mode: 'MANUAL',
      questionSet: [
        question({ type: 'MATCH', prompt: 'Match terms.', options: [{ left: 'A', right: 'Apple' }, { left: 'B', right: 'Ball' }], correctAnswer: { A: 'Apple', B: 'Ball' }, marks: 2 }),
        question({ type: 'FILL_BLANK', prompt: 'Fill two blanks.', options: null, correctAnswer: ['red', 'blue'], marks: 2 }),
      ],
    });
    expect((await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', adminCookie)).status).toBe(200);
    const started = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    const attempt = started.body.data.attempt as { id: string; questions: Array<Record<string, unknown>> };
    await request(app).put(`/api/learning/student/attempts/${attempt.id}/answers`).set('Cookie', studentCookie).send({ questionId: attempt.questions[0]!.id, answer: { A: 'Apple', B: 'Wrong' } });
    await request(app).put(`/api/learning/student/attempts/${attempt.id}/answers`).set('Cookie', studentCookie).send({ questionId: attempt.questions[1]!.id, answer: ['red', 'wrong'] });
    const submitted = await request(app).post(`/api/learning/student/attempts/${attempt.id}/submit`).set('Cookie', studentCookie);
    expect(submitted.body.data.attempt.score).toBeNull();
    expect((await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).score).toBe(2);
    const studentList = await request(app).get('/api/learning/student/assessments').set('Cookie', studentCookie);
    expect(studentList.body.data.assessments.find((item: { id: string }) => item.id === assessment.id).attempts[0].score).toBeNull();
    const hiddenResult = await request(app).get(`/api/learning/student/attempts/${attempt.id}`).set('Cookie', studentCookie);
    expect(hiddenResult.body.data.attempt.history[0].score).toBeNull();
    expect((await request(app).get(`/api/learning/student/attempts/${attempt.id}/result`).set('Cookie', studentCookie)).status).toBe(403);
    expect((await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/results/release`).set('Cookie', adminCookie)).status).toBe(200);
    const result = await request(app).get(`/api/learning/student/attempts/${attempt.id}/result`).set('Cookie', studentCookie);
    expect(result.status).toBe(200);
    expect(result.body.data.result.questions[0]).toHaveProperty('correctAnswer');
    expect(await prisma.auditLog.count({ where: { organizationId: organization.id, action: 'ASSESSMENT_RESULTS_RELEASED', targetId: assessment.id } })).toBe(1);
  });

  it('grades multiple choice, true/false, and trimmed case-insensitive short answers server-side', async () => {
    const assessment = await createAssessment(adminCookie, {
      questionSet: [
        question({ type: 'MCQ_MULTIPLE', options: ['A', 'B', 'C'], correctAnswer: ['B', 'C'], marks: 2 }),
        question({ type: 'TRUE_FALSE', options: ['True', 'False'], correctAnswer: 'True', marks: 1 }),
        question({ type: 'SHORT_ANSWER', options: null, correctAnswer: ['Jishnu', 'JLL'], marks: 1 }),
      ],
    });
    await request(app).post(`/api/learning/teacher/assessments/${assessment.id}/publish`).set('Cookie', adminCookie);
    const started = await request(app).post(`/api/learning/student/assessments/${assessment.id}/attempts`).set('Cookie', studentCookie);
    const attempt = started.body.data.attempt as { id: string; questions: Array<Record<string, unknown>> };
    const answers = [['B', 'C'], 'true', '  jIsHnU  '];
    for (const [index, answer] of answers.entries()) {
      await request(app).put(`/api/learning/student/attempts/${attempt.id}/answers`).set('Cookie', studentCookie).send({
        questionId: attempt.questions[index]!.id, answer,
      });
    }
    const submitted = await request(app).post(`/api/learning/student/attempts/${attempt.id}/submit`).set('Cookie', studentCookie);
    expect(submitted.body.data.attempt.score).toBe(4);
  });
});
