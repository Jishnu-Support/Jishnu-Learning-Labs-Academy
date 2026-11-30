import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountStatus, EnrollmentStatus, Role, TutorGameStatus } from '@prisma/client';
import { HttpError } from '../src/utils/http-error.js';
import { createTutorGameSchema } from '../src/modules/tutors/tutor.schemas.js';

const { prismaMock, transactionMock, notificationsMock } = vi.hoisted(() => {
  const transactionMock = {
    courseInstructor: { findFirst: vi.fn() },
    tutorGame: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  return {
    transactionMock,
    prismaMock: {
      course: { findMany: vi.fn() },
      courseInstructor: { findFirst: vi.fn() },
      enrollment: { findMany: vi.fn(), findFirst: vi.fn() },
      tutorGame: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
      $transaction: vi.fn(),
    },
    notificationsMock: { notifyAfterCommit: vi.fn(), notifyCourseStudents: vi.fn(), notifyUsers: vi.fn() },
  };
});

vi.mock('../src/config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../src/modules/notifications/notifications.service.js', () => notificationsMock);

import {
  createTutorGame,
  getStudentTutorGame,
  listStudentTutorGames,
  updateTutorGame,
} from '../src/modules/tutors/tutor.service.js';

const tutorGame = {
  id: 'game-1',
  title: 'Flexbox practice',
  url: 'https://example.test/game',
  description: 'Practice flexbox.',
  status: TutorGameStatus.PUBLISHED,
  createdAt: new Date(),
  updatedAt: new Date(),
  course: { id: 'course-1', title: 'CSS Foundations', code: 'CSS101' },
  tutor: { id: 'tutor-1', name: 'Tutor One' },
};

describe('Tutor game URL validation', () => {
  const validGame = { courseId: 'c123456789012345678901234', title: 'Flexbox practice', url: 'https://example.test/game', status: TutorGameStatus.DRAFT };
  it.each(['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.test/game'])('rejects unsafe URL %s', (url) => {
    expect(createTutorGameSchema.safeParse({ ...validGame, url }).success).toBe(false);
  });
  it.each(['http://example.test/game', 'https://example.test/game'])('accepts URL %s', (url) => {
    expect(createTutorGameSchema.safeParse({ ...validGame, url }).success).toBe(true);
  });
});

describe('Tutor game access and ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof transactionMock) => Promise<unknown>) => callback(transactionMock));
    notificationsMock.notifyAfterCommit.mockImplementation(async (delivery: () => Promise<unknown>) => delivery());
    notificationsMock.notifyCourseStudents.mockResolvedValue(1);
  });

  it('only lets a Tutor publish a game for an assigned course and notifies enrolled students', async () => {
    transactionMock.courseInstructor.findFirst.mockResolvedValue({ courseId: 'course-1' });
    transactionMock.tutorGame.create.mockResolvedValue(tutorGame);
    const result = await createTutorGame('org-a', 'tutor-1', Role.TUTOR, {
      courseId: 'course-1',
      title: 'Flexbox practice',
      url: 'https://example.test/game',
      status: TutorGameStatus.PUBLISHED,
    });
    expect(result.id).toBe(tutorGame.id);
    expect(transactionMock.courseInstructor.findFirst).toHaveBeenCalledWith({
      where: { organizationId: 'org-a', courseId: 'course-1', instructorId: 'tutor-1' },
      select: { courseId: true },
    });
    expect(notificationsMock.notifyCourseStudents).toHaveBeenCalledWith('org-a', 'course-1', expect.objectContaining({
      type: 'SYSTEM',
      link: '/student/knowledge',
    }));
  });

  it('denies a game assignment to a course the Tutor does not teach', async () => {
    transactionMock.courseInstructor.findFirst.mockResolvedValue(null);
    await expect(createTutorGame('org-a', 'tutor-1', Role.TUTOR, {
      courseId: 'course-2',
      title: 'Game',
      url: 'https://example.test/',
      status: TutorGameStatus.DRAFT,
    })).rejects.toMatchObject<HttpError>({ status: 403 });
    expect(transactionMock.tutorGame.create).not.toHaveBeenCalled();
  });

  it('restricts student listings to active enrollments and published games in their organization', async () => {
    prismaMock.enrollment.findMany.mockResolvedValue([{ courseId: 'course-1' }]);
    prismaMock.tutorGame.findMany.mockResolvedValue([tutorGame]);
    await listStudentTutorGames('org-a', 'student-1', Role.STUDENT);
    expect(prismaMock.enrollment.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-a', studentId: 'student-1', status: EnrollmentStatus.ACTIVE },
      select: { courseId: true },
    });
    expect(prismaMock.tutorGame.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: 'org-a',
        courseId: { in: ['course-1'] },
        status: TutorGameStatus.PUBLISHED,
        tutor: { is: { organizationId: 'org-a', role: Role.TUTOR, status: AccountStatus.APPROVED, isActive: true } },
      }),
    }));
  });

  it('does not expose a game when the student is not enrolled in its course', async () => {
    prismaMock.enrollment.findFirst.mockResolvedValue(null);
    await expect(getStudentTutorGame('org-a', 'student-1', Role.STUDENT, 'game-1'))
      .rejects.toMatchObject<HttpError>({ status: 404 });
    expect(prismaMock.tutorGame.findFirst).not.toHaveBeenCalled();
  });

  it('prevents a Tutor from updating another Tutor’s game', async () => {
    prismaMock.tutorGame.findFirst.mockResolvedValue(null);
    await expect(updateTutorGame('org-a', 'tutor-1', Role.TUTOR, 'game-1', { title: 'Changed' }))
      .rejects.toMatchObject<HttpError>({ status: 404 });
    expect(prismaMock.tutorGame.update).not.toHaveBeenCalled();
  });
});
