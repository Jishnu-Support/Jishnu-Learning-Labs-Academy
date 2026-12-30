import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { errorHandler } from './middleware/error-handler.js';
import { approvalsRouter, orgAdminApprovalsRouter, superAdminApprovalsRouter } from './modules/approvals/approvals.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { activityRouter } from './modules/activity/activity.routes.js';
import { coursesRouter, studentCoursesRouter, superAdminCoursesRouter, superAdminPlatformCoursesRouter } from './modules/courses/courses.routes.js';
import { curriculumRouter } from './modules/curriculum/curriculum.routes.js';
import { marketplaceRouter } from './modules/marketplace/marketplace.routes.js';
import { interactiveRouter } from './modules/interactive/interactive.routes.js';
import { journeysRouter, publicCredentialRouter } from './modules/journeys/journeys.routes.js';
import { enterpriseRouter, publicParentRouter } from './modules/enterprise/enterprise.routes.js';
import { notesRouter, superAdminNotesRouter } from './modules/notes/notes.routes.js';
import { mediaRouter, studentMediaRouter, superAdminMediaRouter } from './modules/media/media.routes.js';
import { organizationAdminSettingsRouter, organizationsRouter, publicBrandRouter, superAdminOrganizationsRouter } from './modules/organizations/organizations.routes.js';
import { tutorRouter } from './modules/tutors/tutor.routes.js';
import { studentsRouter } from './modules/students/students.routes.js';
import {
  learningRouter, studentAssessmentReviewRouter, superAdminLearningRouter, tutorAssessmentRouter,
} from './modules/learning/learning.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import {
  publicStudentPortalRouter, studentPortalRouter, superAdminPlatformLibraryRouter, superAdminStudentPortalRouter,
} from './modules/student-portal/student-portal.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import {
  orgAdminOpportunitiesRouter,
  studentOpportunitiesRouter,
  superAdminOpportunitiesRouter,
  tutorOpportunitiesRouter,
} from './modules/opportunities/opportunities.routes.js';
import {
  orgAdminCustomizationRouter,
  publicCustomizationRouter,
  studentCustomizationRouter,
  superAdminCustomizationRouter,
} from './modules/customization/customization.routes.js';
import { superAdminAuditRouter } from './modules/super-admin/audit.routes.js';
import { orgAdminAdminsRouter, superAdminAdminsRouter } from './modules/super-admin/admins.routes.js';
import { companyPlacementRouter } from './modules/company-placement/company-placement.routes.js';
import { calendarRouter } from './modules/calendar/calendar.routes.js';
import { superAdminDirectoriesRouter } from './modules/super-admin/directories.routes.js';
import { superAdminPeopleRouter } from './modules/super-admin/people.routes.js';
import { profilesRouter } from './modules/profiles/profiles.routes.js';
import {
  globalLearningGamesRouter,
  organizationLearningGamesRouter,
  studentLearningGamesRouter,
} from './modules/student-portal/learning-games.routes.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY_HOPS);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", `https://${env.JITSI_DOMAIN}`],
      'frame-src': ["'self'", 'http:', 'https:', 'https://www.youtube-nocookie.com', 'https://meet.google.com'],
    },
  },
}));
app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());
app.use(pinoHttp({ logger }));
app.get('/api/health', (_req, res) => res.json({ data: { status: 'ok' } }));
app.use('/api/public', publicBrandRouter);
app.use('/api/public', publicCredentialRouter);
app.use('/api/public', publicParentRouter);
app.use('/api/public', publicStudentPortalRouter);
app.use('/api/auth', authRouter);
app.use('/api', activityRouter);
app.use('/api/profiles', profilesRouter);
app.use('/api/organizations', organizationsRouter);
app.use('/api/organizations/settings', organizationAdminSettingsRouter);
app.use('/api/super-admin/organizations', superAdminOrganizationsRouter);
app.use('/api/super-admin/admins', superAdminAdminsRouter);
app.use('/api/org-admin/admins', orgAdminAdminsRouter);
app.use('/api/company-placement', companyPlacementRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/super-admin/audit', superAdminAuditRouter);
app.use('/api/super-admin', superAdminPeopleRouter);
app.use('/api/super-admin/organizations/:organizationId/directories', superAdminDirectoriesRouter);
app.use('/api/students', studentsRouter);
app.use('/api/tutors', tutorRouter);
app.use('/api/tutor', tutorAssessmentRouter);
app.use('/api/courses', coursesRouter);
app.use('/api/curriculum', curriculumRouter);
app.use('/api/marketplace', marketplaceRouter);
app.use('/api/interactive', interactiveRouter);
app.use('/api/journeys', journeysRouter);
app.use('/api/enterprise', enterpriseRouter);
app.use('/api/student/courses', studentCoursesRouter);
app.use('/api/student/assessments', studentAssessmentReviewRouter);
app.use('/api/super-admin/courses', superAdminPlatformCoursesRouter);
app.use('/api/super-admin/organizations/:organizationId/courses', superAdminCoursesRouter);
app.use('/api/super-admin/organizations/:organizationId/learning', superAdminLearningRouter);
app.use('/api/super-admin/organizations/:organizationId/portal', superAdminStudentPortalRouter);
app.use('/api/super-admin/platform-library', superAdminPlatformLibraryRouter);
app.use('/api/notes', notesRouter);
app.use('/api/media', mediaRouter);
app.use('/api/super-admin/organizations/:organizationId/notes', superAdminNotesRouter);
app.use('/api/super-admin/organizations/:organizationId/media', superAdminMediaRouter);
app.use('/api/student/media', studentMediaRouter);
app.use('/api/portal/student/games', studentLearningGamesRouter);
app.use('/api/portal/manage/games', organizationLearningGamesRouter);
app.use('/api/super-admin/learning-games', globalLearningGamesRouter);
app.use('/api/learning', learningRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/portal', studentPortalRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/opportunities', studentOpportunitiesRouter);
app.use('/api/tutor/opportunities', tutorOpportunitiesRouter);
app.use('/api/org-admin/opportunities', orgAdminOpportunitiesRouter);
app.use('/api/super-admin/opportunities', superAdminOpportunitiesRouter);
app.use('/api/org-admin/customization', orgAdminCustomizationRouter);
app.use('/api/super-admin/customization', superAdminCustomizationRouter);
app.use('/api/customization', publicCustomizationRouter);
app.use('/api/student/customization', studentCustomizationRouter);
app.use('/api/tutor/registrations', approvalsRouter);
app.use('/api/org-admin', orgAdminApprovalsRouter);
app.use('/api/super-admin/approvals', superAdminApprovalsRouter);
const clientDistDir = path.resolve(process.cwd(), '../client/dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}
app.use((_req, res) => res.status(404).json({ error: { message: 'Route not found' } }));
app.use(errorHandler);
