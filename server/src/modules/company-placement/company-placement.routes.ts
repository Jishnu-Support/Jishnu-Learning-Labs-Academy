import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import * as controller from './company-placement.controller.js';
import { companyStatusSchema, placementSelectionSchema, registerCompanySchema } from './company-placement.schemas.js';

export const companyPlacementRouter = Router();

companyPlacementRouter.post('/public/register', validateBody(registerCompanySchema), controller.publicRegister);

const managers = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.COMPANY_PARTNER] as const;

companyPlacementRouter.get('/companies', authenticate, requireOrganization, requireRoles(...managers), controller.listCompanies);
companyPlacementRouter.post('/companies', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), validateBody(registerCompanySchema), controller.createCompany);
companyPlacementRouter.post('/companies/:companyId/create-login', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), controller.createCompanyLogin);
companyPlacementRouter.patch('/companies/:companyId/status', authenticate, requireOrganization, requireRoles(Role.ORG_ADMIN, Role.SUPER_ADMIN, Role.COMPANY_ADMIN), validateBody(companyStatusSchema), controller.updateCompanyStatus);
companyPlacementRouter.get('/candidates', authenticate, requireOrganization, requireRoles(...managers), controller.listCandidates);
companyPlacementRouter.get('/selections', authenticate, requireOrganization, requireRoles(...managers), controller.listSelections);
companyPlacementRouter.post('/selections', authenticate, requireOrganization, requireRoles(...managers), validateBody(placementSelectionSchema), controller.upsertSelection);

companyPlacementRouter.get('/student/selections', authenticate, requireOrganization, requireRoles(Role.STUDENT), controller.studentSelections);
