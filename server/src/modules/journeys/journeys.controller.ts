import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import * as service from './journeys.service.js';

export const listJourneys: RequestHandler = async (req, res) => {
  res.json({ data: { journeys: await service.listJourneys(getOrganizationId(req), req.auth!.userId, req.auth!.role) } });
};

export const createJourney: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { journey: await service.createJourney(getOrganizationId(req), req.body) } });
};

export const listAssignments: RequestHandler = async (req, res) => {
  res.json({ data: { assignments: await service.listAssignments(getOrganizationId(req), req.auth!.userId, req.auth!.role) } });
};

export const createAssignment: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { assignment: await service.createAssignment(getOrganizationId(req), req.body) } });
};

export const submitAssignment: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: {
      submission: await service.submitAssignment(
        getOrganizationId(req),
        req.params.assignmentId as string,
        req.auth!.userId,
        req.body.submissionText,
      ),
    },
  });
};

export const gradeSubmission: RequestHandler = async (req, res) => {
  res.json({
    data: {
      submission: await service.gradeSubmission(getOrganizationId(req), req.params.submissionId as string, req.body),
    },
  });
};

export const listBadges: RequestHandler = async (req, res) => {
  res.json({ data: { badges: await service.listBadges(getOrganizationId(req), req.auth!.userId, req.auth!.role) } });
};

export const awardBadge: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { badge: await service.awardBadge(getOrganizationId(req), req.body) } });
};

export const verifyCredential: RequestHandler = async (req, res) => {
  res.json({ data: { credential: await service.verifyPublicCredential(req.params.code as string) } });
};

export const listMockInterviews: RequestHandler = async (req, res) => {
  res.json({ data: { interviews: await service.listMockInterviews(getOrganizationId(req), req.auth!.userId, req.auth!.role) } });
};

export const requestMockInterview: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: { interview: await service.requestMockInterview(getOrganizationId(req), req.auth!.userId, req.body) },
  });
};

export const updateMockInterview: RequestHandler = async (req, res) => {
  res.json({
    data: {
      interview: await service.updateMockInterview(
        getOrganizationId(req),
        req.params.interviewId as string,
        req.auth!.userId,
        req.body,
      ),
    },
  });
};

export const placementShortlist: RequestHandler = async (req, res) => {
  res.json({ data: { candidates: await service.getPlacementShortlist(getOrganizationId(req)) } });
};
