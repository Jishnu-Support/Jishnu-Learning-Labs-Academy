import { Router } from 'express';
import multer from 'multer';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { selectActiveOrganizationForSuperAdmin } from '../../middleware/super-admin-organization.js';
import * as controller from './courses.controller.js';
import * as learningController from '../learning/learning.controller.js';
import { studentAssessmentListSchema } from '../learning/learning.schemas.js';
import {
  courseIdSchema,
  catalogCourseCopySchema,
  courseSyllabusSchema,
  createCourseSchema,
  createTopicSchema,
  enrollmentIdSchema,
  reorderTopicsSchema,
  simpleOrganizationCourseSchema,
  topicIdSchema,
  updateCourseSchema,
  updateTopicSchema,
} from './courses.schemas.js';

const courseEditors = [Role.ORG_ADMIN, Role.TUTOR] as const;
const studentRouter = Router();
const syllabusUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

export const coursesRouter = Router();
coursesRouter.use(authenticate, requireOrganization, requireRoles(...courseEditors));
coursesRouter.get('/', controller.list);
coursesRouter.get('/catalog', requireRoles(Role.ORG_ADMIN), controller.listCatalog);
coursesRouter.post('/catalog', requireRoles(Role.ORG_ADMIN), validateBody(catalogCourseCopySchema), controller.copyCatalog);
coursesRouter.post('/mine', requireRoles(Role.ORG_ADMIN), validateBody(simpleOrganizationCourseSchema), controller.createOrganizationCourse);
coursesRouter.get('/faculty', controller.instructors);
coursesRouter.post('/', requireRoles(Role.ORG_ADMIN), validateBody(createCourseSchema), controller.create);
coursesRouter.get('/:courseId/enrollments', validateParams(courseIdSchema), controller.enrollments);
coursesRouter.post('/:courseId/enrollments/:enrollmentId/approve', validateParams(enrollmentIdSchema), controller.approveEnrollment);
coursesRouter.post('/:courseId/topics', validateParams(courseIdSchema), validateBody(createTopicSchema), controller.addTopic);
coursesRouter.patch('/:courseId/topics/reorder', validateParams(courseIdSchema), validateBody(reorderTopicsSchema), controller.reorderTopics);
coursesRouter.patch('/:courseId/topics/:topicId', validateParams(topicIdSchema), validateBody(updateTopicSchema), controller.updateTopic);
coursesRouter.get('/:courseId/syllabus', validateParams(courseIdSchema), controller.getSyllabus);
coursesRouter.post('/:courseId/syllabus/document', validateParams(courseIdSchema), syllabusUpload.single('file'), controller.uploadSyllabusDocument);
coursesRouter.delete('/:courseId/syllabus/document', validateParams(courseIdSchema), controller.removeSyllabusDocument);
coursesRouter.get('/:courseId/syllabus/document', validateParams(courseIdSchema), controller.viewSyllabusDocument);
coursesRouter.put('/:courseId/syllabus', validateParams(courseIdSchema), validateBody(courseSyllabusSchema), controller.saveSyllabus);
coursesRouter.get('/:courseId/certificates', validateParams(courseIdSchema), controller.courseCertificates);
coursesRouter.get('/:courseId', validateParams(courseIdSchema), controller.get);
coursesRouter.patch('/:courseId', validateParams(courseIdSchema), validateBody(updateCourseSchema), controller.update);
coursesRouter.post('/:courseId/publish', validateParams(courseIdSchema), controller.publish);
coursesRouter.post('/:courseId/archive', validateParams(courseIdSchema), controller.archive);

studentRouter.use(authenticate, requireOrganization, requireRoles(Role.STUDENT));
studentRouter.get('/browse', controller.studentBrowse);
studentRouter.get('/enrolled', controller.studentEnrolled);
studentRouter.post('/:courseId/enroll', validateParams(courseIdSchema), controller.studentEnroll);
studentRouter.post('/:courseId/drop', validateParams(courseIdSchema), controller.studentDrop);
studentRouter.get('/:courseId/assessments', validateParams(courseIdSchema), validateQuery(studentAssessmentListSchema), learningController.studentCourseAssessments);
studentRouter.get('/:courseId/syllabus', validateParams(courseIdSchema), controller.studentSyllabus);
studentRouter.get('/:courseId/syllabus/document', validateParams(courseIdSchema), controller.viewSyllabusDocument);
studentRouter.get('/:courseId', validateParams(courseIdSchema), controller.studentGet);

export const studentCoursesRouter = studentRouter;

export const superAdminCoursesRouter = Router({ mergeParams: true });
superAdminCoursesRouter.use(
  authenticate,
  requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN),
  selectActiveOrganizationForSuperAdmin,
);
superAdminCoursesRouter.get('/', controller.list);
superAdminCoursesRouter.get('/faculty', controller.instructors);
superAdminCoursesRouter.post('/', validateBody(createCourseSchema), controller.create);
superAdminCoursesRouter.get('/:courseId', validateParams(courseIdSchema), controller.get);
superAdminCoursesRouter.patch('/:courseId', validateParams(courseIdSchema), validateBody(updateCourseSchema), controller.update);
superAdminCoursesRouter.post('/:courseId/publish', validateParams(courseIdSchema), controller.publish);
superAdminCoursesRouter.post('/:courseId/archive', validateParams(courseIdSchema), controller.archive);
superAdminCoursesRouter.get('/:courseId/enrollments', validateParams(courseIdSchema), controller.enrollments);
superAdminCoursesRouter.post('/:courseId/enrollments/:enrollmentId/approve', validateParams(enrollmentIdSchema), controller.approveEnrollment);
superAdminCoursesRouter.post('/:courseId/topics', validateParams(courseIdSchema), validateBody(createTopicSchema), controller.addTopic);
superAdminCoursesRouter.patch('/:courseId/topics/reorder', validateParams(courseIdSchema), validateBody(reorderTopicsSchema), controller.reorderTopics);
superAdminCoursesRouter.patch('/:courseId/topics/:topicId', validateParams(topicIdSchema), validateBody(updateTopicSchema), controller.updateTopic);
export const superAdminPlatformCoursesRouter = Router();
superAdminPlatformCoursesRouter.use(authenticate, requireRoles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN));
superAdminPlatformCoursesRouter.get('/', controller.listPlatform);
