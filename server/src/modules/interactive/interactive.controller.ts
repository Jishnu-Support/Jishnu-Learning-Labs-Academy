import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import * as service from './interactive.service.js';

export const listProblems: RequestHandler = async (req, res) => {
  const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : undefined;
  res.json({ data: { problems: await service.listCodingProblems(getOrganizationId(req), courseId) } });
};

export const createProblem: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: { problem: await service.createCodingProblem(getOrganizationId(req), req.auth!.userId, req.body) },
  });
};

export const submitSolution: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      submission: await service.submitCodingSolution(
        getOrganizationId(req),
        req.params.problemId as string,
        req.auth!.userId,
        req.body,
      ),
    },
  });
};

export const listCheckpoints: RequestHandler = async (req, res) => {
  res.json({
    data: {
      checkpoints: await service.listVideoCheckpoints(
        getOrganizationId(req),
        req.params.lessonId as string,
        req.auth!.role,
      ),
    },
  });
};

export const createCheckpoint: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      checkpoint: await service.createVideoCheckpoint(
        getOrganizationId(req),
        req.params.lessonId as string,
        req.body,
      ),
    },
  });
};

export const deleteCheckpoint: RequestHandler = async (req, res) => {
  await service.deleteVideoCheckpoint(getOrganizationId(req), req.params.checkpointId as string);
  res.status(204).end();
};

export const verifyCheckpoint: RequestHandler = async (req, res) => {
  res.json({
    data: await service.verifyVideoCheckpoint(
      getOrganizationId(req),
      req.params.checkpointId as string,
      req.body.selectedIndex,
    ),
  });
};

export const adaptiveRecommendations: RequestHandler = async (req, res) => {
  res.json({ data: await service.getAdaptiveRecommendations(getOrganizationId(req), req.auth!.userId) });
};

export const listDoubts: RequestHandler = async (req, res) => {
  res.json({
    data: { tickets: await service.listDoubtTickets(getOrganizationId(req), req.auth!.userId, req.auth!.role) },
  });
};

export const createDoubt: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: { ticket: await service.createDoubtTicket(getOrganizationId(req), req.auth!.userId, req.body) },
  });
};

export const assignDoubt: RequestHandler = async (req, res) => {
  res.json({
    data: { ticket: await service.assignDoubtTicket(getOrganizationId(req), req.params.ticketId as string, req.auth!.userId) },
  });
};

export const replyDoubt: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      message: await service.replyDoubtTicket(
        getOrganizationId(req),
        req.params.ticketId as string,
        req.auth!.userId,
        req.body.body,
      ),
    },
  });
};

export const resolveDoubt: RequestHandler = async (req, res) => {
  res.json({ data: { ticket: await service.resolveDoubtTicket(getOrganizationId(req), req.params.ticketId as string) } });
};
