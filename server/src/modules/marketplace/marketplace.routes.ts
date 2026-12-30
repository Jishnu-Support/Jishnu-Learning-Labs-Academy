import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, requireOrganization, requireRoles } from '../../middleware/authenticate.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import * as controller from './marketplace.controller.js';
import {
  bundleParamSchema,
  checkoutSchema,
  couponParamSchema,
  courseParamSchema,
  courseReviewSchema,
  createBundleSchema,
  createCouponSchema,
  emiParamSchema,
  updateCourseMarketplaceSchema,
} from './marketplace.schemas.js';

const managers = [Role.ORG_ADMIN, Role.TUTOR, Role.SUPER_ADMIN, Role.COMPANY_ADMIN] as const;
const allMembers = [...managers, Role.STUDENT] as const;

export const marketplaceRouter = Router();
marketplaceRouter.use(authenticate, requireOrganization);

marketplaceRouter.get('/catalog', requireRoles(...allMembers), controller.catalog);
marketplaceRouter.get('/courses/:courseId/reviews', requireRoles(...allMembers), validateParams(courseParamSchema), controller.reviews);
marketplaceRouter.post('/courses/:courseId/reviews', requireRoles(Role.STUDENT), validateParams(courseParamSchema), validateBody(courseReviewSchema), controller.upsertReview);
marketplaceRouter.post('/courses/:courseId/wishlist', requireRoles(Role.STUDENT), validateParams(courseParamSchema), controller.toggleWishlist);
marketplaceRouter.post('/courses/:courseId/cart', requireRoles(Role.STUDENT), validateParams(courseParamSchema), controller.toggleCart);
marketplaceRouter.get('/cart', requireRoles(Role.STUDENT), controller.cart);
marketplaceRouter.post('/checkout', requireRoles(Role.STUDENT), validateBody(checkoutSchema), controller.checkout);
marketplaceRouter.post('/bundles/:bundleId/checkout', requireRoles(Role.STUDENT), validateParams(bundleParamSchema), controller.checkoutBundle);

marketplaceRouter.get('/emi-plans', requireRoles(Role.STUDENT), controller.listEmiPlans);
marketplaceRouter.post('/emi-plans/:planId/pay', requireRoles(Role.STUDENT), validateParams(emiParamSchema), controller.payEmiInstallment);
marketplaceRouter.get('/referral-rewards', requireRoles(...allMembers), controller.listReferralRewards);

marketplaceRouter.get('/coupons', requireRoles(...managers), controller.listCoupons);
marketplaceRouter.post('/coupons', requireRoles(...managers), validateBody(createCouponSchema), controller.createCoupon);
marketplaceRouter.post('/coupons/:couponId/toggle', requireRoles(...managers), validateParams(couponParamSchema), controller.toggleCoupon);
marketplaceRouter.post('/bundles', requireRoles(...managers), validateBody(createBundleSchema), controller.createBundle);
marketplaceRouter.patch('/courses/:courseId/meta', requireRoles(...managers), validateParams(courseParamSchema), validateBody(updateCourseMarketplaceSchema), controller.updateCourseMarketplaceMeta);
