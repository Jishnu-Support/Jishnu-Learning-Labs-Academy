import type { Request, RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import { HttpError } from '../../utils/http-error.js';
import {
  courseListQuerySchema,
  enrollmentListQuerySchema,
  studentCourseListQuerySchema,
} from './courses.schemas.js';
import * as service from './courses.service.js';

function courseId(req: Request): string {
  const value = req.params.courseId;
  if (typeof value !== 'string') throw new HttpError(400, 'Invalid course ID');
  return value;
}

function topicId(req: Request): string {
  const value = req.params.topicId;
  if (typeof value !== 'string') throw new HttpError(400, 'Invalid topic ID');
  return value;
}

function enrollmentId(req: Request): string {
  const value = req.params.enrollmentId;
  if (typeof value !== 'string') throw new HttpError(400, 'Invalid enrollment ID');
  return value;
}

export const list: RequestHandler = async (req, res) => {
  res.json({
    data: {
      courses: await service.listCourses(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseListQuerySchema.parse(req.query),
      ),
    },
  });
};

export const listPlatform: RequestHandler = async (req, res) => {
  res.json({
    data: {
      courses: await service.listPlatformCourses(courseListQuerySchema.parse(req.query)),
    },
  });
};

export const listCatalog: RequestHandler = async (_req, res) => {
  res.json({ data: { courses: await service.listSharedCourseCatalog() } });
};

export const copyCatalog: RequestHandler = async (req, res) => {
  const course = await service.copySharedCatalogCourse(
    getOrganizationId(req),
    req.auth!.userId,
    req.body.catalogCourseId,
  );
  res.status(201).json({ data: { course } });
};

export const createOrganizationCourse: RequestHandler = async (req, res) => {
  const course = await service.createSimpleOrganizationCourse(
    getOrganizationId(req),
    req.auth!.userId,
    req.body,
  );
  res.status(201).json({ data: { course } });
};

export const instructors: RequestHandler = async (req, res) => {
  res.json({
    data: {
      instructors: await service.listAssignableInstructors(getOrganizationId(req), req.auth!.userId, req.auth!.role),
    },
  });
};

export const get: RequestHandler = async (req, res) => {
  res.json({
    data: {
      course: await service.getManagedCourse(getOrganizationId(req), req.auth!.userId, req.auth!.role, courseId(req)),
    },
  });
};

export const courseCertificates: RequestHandler = async (req, res) => {
  res.json({
    data: {
      certificates: await service.listCourseCertificates(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
      ),
    },
  });
};

export const getSyllabus: RequestHandler = async (req, res) => {
  res.json({
    data: {
      syllabus: await service.getCourseSyllabus(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
      ),
    },
  });
};

export const saveSyllabus: RequestHandler = async (req, res) => {
  res.json({
    data: {
      syllabus: await service.saveCourseSyllabus(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
        req.body,
      ),
    },
  });
};

export const uploadSyllabusDocument: RequestHandler = async (req, res) => {
  res.json({
    data: {
      syllabus: await service.uploadCourseSyllabusDocument(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
        req.file,
      ),
    },
  });
};

export const removeSyllabusDocument: RequestHandler = async (req, res) => {
  res.json({
    data: {
      syllabus: await service.removeCourseSyllabusDocument(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
      ),
    },
  });
};

export const viewSyllabusDocument: RequestHandler = async (req, res, next) => {
  const file = await service.openCourseSyllabusDocument(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
  );
  const fallbackName = file.originalName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.setHeader('Content-Length', file.size);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  file.stream.on('error', next);
  file.stream.pipe(res);
};

export const create: RequestHandler = async (req, res) => {
  const course = await service.createCourse(getOrganizationId(req), req.auth!.userId, req.auth!.role, req.body);
  res.status(201).json({ data: { course } });
};

export const update: RequestHandler = async (req, res) => {
  const course = await service.updateCourse(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
    req.body,
  );
  res.json({ data: { course } });
};

export const publish: RequestHandler = async (req, res) => {
  const course = await service.publishCourse(getOrganizationId(req), req.auth!.userId, req.auth!.role, courseId(req));
  res.json({ data: { course } });
};

export const archive: RequestHandler = async (req, res) => {
  const course = await service.archiveCourse(getOrganizationId(req), req.auth!.userId, req.auth!.role, courseId(req));
  res.json({ data: { course } });
};

export const addTopic: RequestHandler = async (req, res) => {
  const topic = await service.createTopic(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
    req.body,
  );
  res.status(201).json({ data: { topic } });
};

export const reorderTopics: RequestHandler = async (req, res) => {
  const course = await service.reorderTopics(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
    req.body.topicIds,
  );
  res.json({ data: { course } });
};

export const updateTopic: RequestHandler = async (req, res) => {
  const topic = await service.setTopicCovered(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
    topicId(req),
    req.body.covered,
  );
  res.json({ data: { topic } });
};

export const enrollments: RequestHandler = async (req, res) => {
  res.json({
    data: {
      enrollments: await service.listEnrollments(
        getOrganizationId(req),
        req.auth!.userId,
        req.auth!.role,
        courseId(req),
        enrollmentListQuerySchema.parse(req.query).search,
      ),
    },
  });
};

export const approveEnrollment: RequestHandler = async (req, res) => {
  const enrollment = await service.approveEnrollment(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.role,
    courseId(req),
    enrollmentId(req),
  );
  res.json({ data: { enrollment } });
};

export const studentBrowse: RequestHandler = async (req, res) => {
  res.json({
    data: {
      courses: await service.browseStudentCourses(
        getOrganizationId(req),
        req.auth!.userId,
        studentCourseListQuerySchema.parse(req.query),
      ),
    },
  });
};

export const studentEnrolled: RequestHandler = async (req, res) => {
  res.json({ data: { enrollments: await service.listStudentEnrollments(getOrganizationId(req), req.auth!.userId) } });
};

export const studentGet: RequestHandler = async (req, res) => {
  res.json({
    data: { course: await service.getStudentCourse(getOrganizationId(req), req.auth!.userId, courseId(req)) },
  });
};

export const studentSyllabus: RequestHandler = async (req, res) => {
  res.json({
    data: {
      syllabus: await service.getStudentCourseSyllabus(
        getOrganizationId(req),
        req.auth!.userId,
        courseId(req),
      ),
    },
  });
};

export const studentEnroll: RequestHandler = async (req, res) => {
  const selectedTutorId = typeof req.body?.selectedTutorId === 'string' && req.body.selectedTutorId.trim()
    ? req.body.selectedTutorId.trim()
    : undefined;
  const enrollment = await service.enrollStudent(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.userId,
    courseId(req),
    selectedTutorId,
  );
  res.status(201).json({ data: { enrollment } });
};

export const studentDrop: RequestHandler = async (req, res) => {
  const enrollment = await service.dropStudentCourse(
    getOrganizationId(req),
    req.auth!.userId,
    req.auth!.userId,
    courseId(req),
  );
  res.json({ data: { enrollment } });
};
