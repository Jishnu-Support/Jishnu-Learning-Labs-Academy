import { isPlatformRole } from '../../utils/roles.js';
import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

type Actor = { organizationId: string | null; userId: string; role: Role };
type GameInput = {
  title: string;
  description: string;
  url: string;
  skillTags: string[];
  courseCodes: string[];
  icon: string;
  embeddable: boolean;
  isActive?: boolean;
  sortOrder?: number;
};
function requireOrganization(actor: Actor): string {
  if (!actor.organizationId) throw new HttpError(403, 'An organization-scoped account is required');
  return actor.organizationId;
}

function requireStudent(actor: Actor) {
  if (actor.role !== Role.STUDENT) throw new HttpError(403, 'Only students can access Learning Games');
}

function requireOrganizationManager(actor: Actor) {
  if (actor.role !== Role.ORG_ADMIN && actor.role !== Role.TUTOR) {
    throw new HttpError(403, 'Only Tutors and Org Admins can manage organization Learning Games');
  }
}

function requireSuperAdmin(actor: Actor) {
  if (!isPlatformRole(actor.role)) throw new HttpError(403, 'Super Admin access is required');
}

export function gameMatchesCourse(course: { code: string; title: string; category?: string | null }, game: { skillTags: string[]; courseCodes: string[] }): boolean {
  const code = course.code.toLowerCase();
  if (game.courseCodes.some((candidate) => candidate.toLowerCase() === code)) return true;
  const courseText = `${course.code} ${course.title} ${course.category ?? ''}`.toLowerCase();
  const codePrefix = code.match(/^[a-z]+/)?.[0] ?? '';
  const aliases: Record<string, string[]> = {
    js: ['javascript'],
    javascript: ['js'],
    ux: ['design'],
    ui: ['design'],
  };
  return game.skillTags.some((tag) => {
    const skill = tag.trim().toLowerCase();
    if (courseText.includes(skill)) return true;
    if (aliases[skill]?.some((alias) => courseText.includes(alias))) return true;
    return aliases[codePrefix]?.includes(skill) ?? false;
  });
}

export async function listStudentLearningGames(actor: Actor) {
  requireStudent(actor);
  const organizationId = requireOrganization(actor);
  const [games, enrollments, progress] = await prisma.$transaction([
    prisma.learningGame.findMany({
      where: { isActive: true, OR: [{ organizationId: null }, { organizationId }] },
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      select: { id: true, organizationId: true, title: true, description: true, url: true, skillTags: true, courseCodes: true, icon: true, embeddable: true, sortOrder: true },
    }),
    prisma.enrollment.findMany({
      where: { organizationId, studentId: actor.userId, status: 'ACTIVE' },
      select: { course: { select: { code: true, title: true, category: true } } },
    }),
    prisma.learningGameProgress.findMany({
      where: { organizationId, studentId: actor.userId },
      select: { gameId: true, openedAt: true, completedAt: true },
    }),
  ]);
  const courses = enrollments.map(({ course }) => course);
  const progressByGame = new Map(progress.map((item) => [item.gameId, item]));
  return {
    courses,
    frameSrc: [...new Set(games.filter((game) => game.embeddable).map((game) => new URL(game.url).origin))],
    games: games.map((game) => ({
      ...game,
      recommended: courses.some((course) => gameMatchesCourse(course, game)),
      openedAt: progressByGame.get(game.id)?.openedAt ?? null,
      completedAt: progressByGame.get(game.id)?.completedAt ?? null,
    })),
  };
}

async function updateStudentProgress(actor: Actor, gameId: string, completed: boolean) {
  requireStudent(actor);
  const organizationId = requireOrganization(actor);
  const game = await prisma.learningGame.findFirst({
    where: { id: gameId, isActive: true, OR: [{ organizationId: null }, { organizationId }] },
    select: { id: true },
  });
  if (!game) throw new HttpError(404, 'Learning Game not found');
  const now = new Date();
  const result = await prisma.learningGameProgress.upsert({
    where: { organizationId_studentId_gameId: { organizationId, studentId: actor.userId, gameId } },
    create: { organizationId, studentId: actor.userId, gameId, openedAt: now, ...(completed ? { completedAt: now } : {}) },
    update: completed ? { completedAt: now } : { openedAt: now },
    select: { openedAt: true, completedAt: true },
  });
  return result;
}

export function recordStudentGameOpened(actor: Actor, gameId: string) {
  return updateStudentProgress(actor, gameId, false);
}

export function recordStudentGameCompleted(actor: Actor, gameId: string) {
  return updateStudentProgress(actor, gameId, true);
}

async function listGames(where: { organizationId: string | null }) {
  return prisma.learningGame.findMany({
    where,
    orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
    select: { id: true, title: true, description: true, url: true, skillTags: true, courseCodes: true, icon: true, embeddable: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true },
  });
}

export async function listOrganizationLearningGames(actor: Actor) {
  requireOrganizationManager(actor);
  return listGames({ organizationId: requireOrganization(actor) });
}

export async function listGlobalLearningGames(actor: Actor) {
  requireSuperAdmin(actor);
  return listGames({ organizationId: null });
}

async function createGame(actor: Actor, organizationId: string | null, input: GameInput) {
  return prisma.$transaction(async (tx) => {
    const game = await tx.learningGame.create({
      data: { ...input, organizationId, createdById: actor.userId },
      select: { id: true, title: true, description: true, url: true, skillTags: true, courseCodes: true, icon: true, embeddable: true, isActive: true, sortOrder: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: actor.userId,
        action: 'LEARNING_GAME_CREATED',
        targetType: 'LearningGame',
        targetId: game.id,
        metadata: { title: game.title, host: new URL(game.url).host },
      },
    });
    return game;
  });
}

export async function createOrganizationLearningGame(actor: Actor, input: GameInput) {
  requireOrganizationManager(actor);
  return createGame(actor, requireOrganization(actor), input);
}

export async function createGlobalLearningGame(actor: Actor, input: GameInput) {
  requireSuperAdmin(actor);
  return createGame(actor, null, input);
}

async function updateGame(actor: Actor, gameId: string, organizationId: string | null, input: Partial<GameInput>) {
  const existing = await prisma.learningGame.findFirst({ where: { id: gameId, organizationId }, select: { id: true, isActive: true } });
  if (!existing) throw new HttpError(404, 'Learning Game not found');
  return prisma.$transaction(async (tx) => {
    const game = await tx.learningGame.update({
      where: { id: gameId },
      data: input,
      select: { id: true, title: true, description: true, url: true, skillTags: true, courseCodes: true, icon: true, embeddable: true, isActive: true, sortOrder: true },
    });
    const action = input.isActive === false ? 'LEARNING_GAME_DISABLED'
      : input.isActive === true ? 'LEARNING_GAME_ENABLED'
        : 'LEARNING_GAME_UPDATED';
    await tx.auditLog.create({
      data: { organizationId, actorId: actor.userId, action, targetType: 'LearningGame', targetId: game.id, metadata: input },
    });
    return game;
  });
}

export async function updateOrganizationLearningGame(actor: Actor, gameId: string, input: Partial<GameInput>) {
  requireOrganizationManager(actor);
  return updateGame(actor, gameId, requireOrganization(actor), input);
}

export async function updateGlobalLearningGame(actor: Actor, gameId: string, input: Partial<GameInput>) {
  requireSuperAdmin(actor);
  return updateGame(actor, gameId, null, input);
}

async function reorderGames(actor: Actor, organizationId: string | null, gameIds: string[]) {
  const existing = await prisma.learningGame.findMany({
    where: { organizationId },
    select: { id: true },
  });
  const existingIds = existing.map(({ id }) => id);
  if (new Set(gameIds).size !== gameIds.length ||
    gameIds.length !== existingIds.length ||
    gameIds.some((id) => !existingIds.includes(id))) {
    throw new HttpError(400, 'Reorder list must contain every game in this scope exactly once');
  }
  await prisma.$transaction(async (tx) => {
    await Promise.all(gameIds.map((id, index) => tx.learningGame.update({ where: { id }, data: { sortOrder: (index + 1) * 10 } })));
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: actor.userId,
        action: 'LEARNING_GAMES_REORDERED',
        targetType: 'LearningGameCollection',
        targetId: organizationId ?? 'global',
        metadata: { gameIds },
      },
    });
  });
}

export async function reorderOrganizationLearningGames(actor: Actor, gameIds: string[]) {
  requireOrganizationManager(actor);
  await reorderGames(actor, requireOrganization(actor), gameIds);
}

export async function reorderGlobalLearningGames(actor: Actor, gameIds: string[]) {
  requireSuperAdmin(actor);
  await reorderGames(actor, null, gameIds);
}
