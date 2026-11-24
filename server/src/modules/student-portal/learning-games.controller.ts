import type { Request, RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import { HttpError } from '../../utils/http-error.js';
import * as service from './learning-games.service.js';
import { createLearningGameSchema, gameIdParamsSchema, reorderLearningGamesSchema, updateLearningGameSchema } from './learning-games.schemas.js';

function actor(req: Request) {
  if (!req.auth) throw new HttpError(401, 'Authentication required');
  return { organizationId: getOrganizationId(req), userId: req.auth.userId, role: req.auth.role };
}

function gameId(req: Request) {
  return gameIdParamsSchema.parse(req.params).gameId;
}

export const listStudentGames: RequestHandler = async (req, res) => {
  res.json({ data: await service.listStudentLearningGames(actor(req)) });
};

export const openStudentGame: RequestHandler = async (req, res) => {
  res.json({ data: await service.recordStudentGameOpened(actor(req), gameId(req)) });
};

export const completeStudentGame: RequestHandler = async (req, res) => {
  res.json({ data: await service.recordStudentGameCompleted(actor(req), gameId(req)) });
};

export const listOrganizationGames: RequestHandler = async (req, res) => {
  res.json({ data: { games: await service.listOrganizationLearningGames(actor(req)) } });
};

export const createOrganizationGame: RequestHandler = async (req, res) => {
  const input = createLearningGameSchema.parse(req.body);
  res.status(201).json({ data: { game: await service.createOrganizationLearningGame(actor(req), input) } });
};

export const updateOrganizationGame: RequestHandler = async (req, res) => {
  const input = updateLearningGameSchema.parse(req.body);
  res.json({ data: { game: await service.updateOrganizationLearningGame(actor(req), gameId(req), input) } });
};

export const listGlobalGames: RequestHandler = async (req, res) => {
  res.json({ data: { games: await service.listGlobalLearningGames(actor(req)) } });
};

export const createGlobalGame: RequestHandler = async (req, res) => {
  const input = createLearningGameSchema.parse(req.body);
  res.status(201).json({ data: { game: await service.createGlobalLearningGame(actor(req), input) } });
};

export const updateGlobalGame: RequestHandler = async (req, res) => {
  const input = updateLearningGameSchema.parse(req.body);
  res.json({ data: { game: await service.updateGlobalLearningGame(actor(req), gameId(req), input) } });
};

export const reorderOrganizationGames: RequestHandler = async (req, res) => {
  const input = reorderLearningGamesSchema.parse(req.body);
  await service.reorderOrganizationLearningGames(actor(req), input.gameIds);
  res.json({ data: { success: true } });
};

export const reorderGlobalGames: RequestHandler = async (req, res) => {
  const input = reorderLearningGamesSchema.parse(req.body);
  await service.reorderGlobalLearningGames(actor(req), input.gameIds);
  res.json({ data: { success: true } });
};
