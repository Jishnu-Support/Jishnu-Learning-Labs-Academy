import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import * as service from './curriculum.service.js';

export const getCurriculum: RequestHandler = async (req, res) => {
  const data = await service.getCourseCurriculum(
    getOrganizationId(req),
    req.params.courseId as string,
    req.auth!.userId,
    req.auth!.role,
  );
  res.json({ data });
};

export const createSection: RequestHandler = async (req, res) => {
  const section = await service.createSection(
    getOrganizationId(req),
    req.params.courseId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body,
  );
  res.status(201).json({ data: { section } });
};

export const updateSection: RequestHandler = async (req, res) => {
  const section = await service.updateSection(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.sectionId as string,
    req.body,
  );
  res.json({ data: { section } });
};

export const deleteSection: RequestHandler = async (req, res) => {
  await service.deleteSection(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.sectionId as string,
  );
  res.status(204).end();
};

export const createLesson: RequestHandler = async (req, res) => {
  const lesson = await service.createLesson(
    getOrganizationId(req),
    req.params.courseId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body,
  );
  res.status(201).json({ data: { lesson } });
};

export const updateLesson: RequestHandler = async (req, res) => {
  const lesson = await service.updateLesson(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.body,
  );
  res.json({ data: { lesson } });
};

export const deleteLesson: RequestHandler = async (req, res) => {
  await service.deleteLesson(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
  );
  res.status(204).end();
};

export const updateProgress: RequestHandler = async (req, res) => {
  const progress = await service.upsertLessonProgress(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body,
  );
  res.json({ data: { progress } });
};

export const listQuestions: RequestHandler = async (req, res) => {
  const questions = await service.listLessonQuestions(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.auth!.userId,
    req.auth!.role,
  );
  res.json({ data: { questions } });
};

export const createQuestion: RequestHandler = async (req, res) => {
  const question = await service.createLessonQuestion(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body,
  );
  res.status(201).json({ data: { question } });
};

export const replyToQuestion: RequestHandler = async (req, res) => {
  const reply = await service.replyToQuestion(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.questionId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body.body,
  );
  res.status(201).json({ data: { reply } });
};

export const togglePinQuestion: RequestHandler = async (req, res) => {
  const question = await service.togglePinQuestion(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.questionId as string,
  );
  res.json({ data: { question } });
};

export const toggleTopAnswer: RequestHandler = async (req, res) => {
  const reply = await service.toggleTopAnswer(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.replyId as string,
  );
  res.json({ data: { reply } });
};

export const listStudentNotes: RequestHandler = async (req, res) => {
  const notes = await service.listStudentLessonNotes(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.auth!.userId,
    req.auth!.role,
  );
  res.json({ data: { notes } });
};

export const createStudentNote: RequestHandler = async (req, res) => {
  const note = await service.createStudentLessonNote(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.lessonId as string,
    req.auth!.userId,
    req.auth!.role,
    req.body,
  );
  res.status(201).json({ data: { note } });
};

export const deleteStudentNote: RequestHandler = async (req, res) => {
  await service.deleteStudentLessonNote(
    getOrganizationId(req),
    req.params.courseId as string,
    req.params.noteId as string,
    req.auth!.userId,
  );
  res.status(204).end();
};
