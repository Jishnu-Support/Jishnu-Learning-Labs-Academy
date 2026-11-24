import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';
import { HttpError } from '../src/utils/http-error.js';
import { createLearningGameSchema, normalizeLearningGameUrl } from '../src/modules/student-portal/learning-games.schemas.js';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    learningGame: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    enrollment: { findMany: vi.fn() },
    learningGameProgress: { findMany: vi.fn(), upsert: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('../src/config/prisma.js', () => ({ prisma: prismaMock }));

import {
  gameMatchesCourse,
  createGlobalLearningGame,
  listOrganizationLearningGames,
  listStudentLearningGames,
  recordStudentGameOpened,
  updateOrganizationLearningGame,
} from '../src/modules/student-portal/learning-games.service.js';

describe('Learning Game URL validation', () => {
  const game = {
    title: 'Flexbox Froggy',
    description: 'Learn flexbox.',
    url: 'https://flexboxfroggy.com/?utm_source=demo&level=1&fbclid=tracking',
    skillTags: ['CSS', 'flexbox'],
    courseCodes: ['CSS101'],
    icon: 'Gamepad2',
  };

  it('requires HTTPS', () => {
    expect(createLearningGameSchema.safeParse({ ...game, url: 'http://flexboxfroggy.com/' }).success).toBe(false);
  });

  it('strips tracking parameters while preserving useful query parameters', () => {
    expect(createLearningGameSchema.parse(game).url).toBe('https://flexboxfroggy.com/?level=1');
    expect(normalizeLearningGameUrl('https://codepip.com/?utm_campaign=x')).toBe('https://codepip.com/');
  });
});

describe('Learning Game recommendations and access scope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation((queries: Promise<unknown>[]) => Promise.all(queries));
  });

  it('matches course codes and skill tags, including JavaScript course codes', () => {
    expect(gameMatchesCourse({ code: 'CSS101', title: 'CSS Foundations' }, { skillTags: ['CSS'], courseCodes: [] })).toBe(true);
    expect(gameMatchesCourse({ code: 'JS101', title: 'Web Programming' }, { skillTags: ['JavaScript'], courseCodes: [] })).toBe(true);
    expect(gameMatchesCourse({ code: 'UX101', title: 'Design' }, { skillTags: ['UI', 'UX'], courseCodes: [] })).toBe(true);
    expect(gameMatchesCourse({ code: 'MATH101', title: 'Mathematics' }, { skillTags: ['CSS'], courseCodes: [] })).toBe(false);
  });

  it('only lists global and same-organization games and scopes enrolled-course recommendations', async () => {
    const listed = [
      { id: 'global-css', organizationId: null, title: 'Froggy', description: '', url: 'https://flexboxfroggy.com/', skillTags: ['CSS'], courseCodes: [], icon: 'Gamepad2', embeddable: true, sortOrder: 1 },
      { id: 'tenant-game', organizationId: 'org-a', title: 'Local', description: '', url: 'https://example.test/', skillTags: ['Math'], courseCodes: [], icon: 'Gamepad2', embeddable: false, sortOrder: 2 },
    ];
    prismaMock.learningGame.findMany.mockResolvedValue(listed);
    prismaMock.enrollment.findMany.mockResolvedValue([{ course: { code: 'CSS101', title: 'CSS Basics', category: 'COLLEGE' } }]);
    prismaMock.learningGameProgress.findMany.mockResolvedValue([]);

    const result = await listStudentLearningGames({ organizationId: 'org-a', userId: 'student-a', role: Role.STUDENT });

    expect(prismaMock.learningGame.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isActive: true, OR: [{ organizationId: null }, { organizationId: 'org-a' }] },
    }));
    expect(prismaMock.enrollment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org-a', studentId: 'student-a', status: 'ACTIVE' },
    }));
    expect(result.games.map(({ recommended }) => recommended)).toEqual([true, false]);
    expect(result.frameSrc).toEqual(['https://flexboxfroggy.com']);
  });

  it('rejects unauthorized managers before querying tenant games', async () => {
    await expect(listOrganizationLearningGames({ organizationId: 'org-a', userId: 'student-a', role: Role.STUDENT }))
      .rejects.toMatchObject<HttpError>({ status: 403 });
    expect(prismaMock.learningGame.findMany).not.toHaveBeenCalled();
  });

  it('prevents an organization manager from updating another organization game', async () => {
    prismaMock.learningGame.findFirst.mockResolvedValue(null);
    await expect(updateOrganizationLearningGame(
      { organizationId: 'org-a', userId: 'tutor-a', role: Role.TUTOR },
      'org-b-game',
      { isActive: false },
    )).rejects.toMatchObject<HttpError>({ status: 404 });
    expect(prismaMock.learningGame.findFirst).toHaveBeenCalledWith({
      where: { id: 'org-b-game', organizationId: 'org-a' },
      select: { id: true, isActive: true },
    });
    expect(prismaMock.learningGame.update).not.toHaveBeenCalled();
  });

  it('restricts global game management to Super Admin', async () => {
    await expect(createGlobalLearningGame(
      { organizationId: 'org-a', userId: 'org-admin', role: Role.ORG_ADMIN },
      { title: 'Game', description: '', url: 'https://example.test/', skillTags: ['CSS'], courseCodes: [], icon: 'Gamepad2', embeddable: false },
    )).rejects.toMatchObject<HttpError>({ status: 403 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('does not open a game outside the student organization or global scope', async () => {
    prismaMock.learningGame.findFirst.mockResolvedValue(null);
    await expect(recordStudentGameOpened({ organizationId: 'org-b', userId: 'student-b', role: Role.STUDENT }, 'org-a-game'))
      .rejects.toMatchObject<HttpError>({ status: 404 });
    expect(prismaMock.learningGame.findFirst).toHaveBeenCalledWith({
      where: { id: 'org-a-game', isActive: true, OR: [{ organizationId: null }, { organizationId: 'org-b' }] },
      select: { id: true },
    });
    expect(prismaMock.learningGameProgress.upsert).not.toHaveBeenCalled();
  });
});
