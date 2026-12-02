import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/authenticate.js';
import { myStreak } from './activity.controller.js';
import * as studentDashboard from './student-dashboard.controller.js';

export const activityRouter = Router();
activityRouter.get('/streak/me', authenticate, myStreak);
activityRouter.get('/student/progress', authenticate, requireRoles(Role.STUDENT), studentDashboard.progress);
activityRouter.get('/student/achievements', authenticate, requireRoles(Role.STUDENT), studentDashboard.achievements);
