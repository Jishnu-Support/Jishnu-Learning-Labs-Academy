import type { RequestHandler } from 'express';
import { getOrganizationId } from '../../middleware/authenticate.js';
import { catalogQuerySchema } from './marketplace.schemas.js';
import * as service from './marketplace.service.js';

export const catalog: RequestHandler = async (req, res) => {
  const query = catalogQuerySchema.parse(req.query);
  res.json({ data: await service.searchCatalog(getOrganizationId(req), req.auth!.userId, query) });
};

export const reviews: RequestHandler = async (req, res) => {
  res.json({ data: await service.getCourseReviews(getOrganizationId(req), req.params.courseId as string) });
};

export const upsertReview: RequestHandler = async (req, res) => {
  const review = await service.upsertCourseReview(
    getOrganizationId(req),
    req.params.courseId as string,
    req.auth!.userId,
    req.body,
  );
  res.status(201).json({ data: { review } });
};

export const toggleWishlist: RequestHandler = async (req, res) => {
  res.json({ data: await service.toggleWishlist(getOrganizationId(req), req.params.courseId as string, req.auth!.userId) });
};

export const toggleCart: RequestHandler = async (req, res) => {
  res.json({ data: await service.toggleCart(getOrganizationId(req), req.params.courseId as string, req.auth!.userId) });
};

export const cart: RequestHandler = async (req, res) => {
  const couponCode = typeof req.query.couponCode === 'string' ? req.query.couponCode : undefined;
  res.json({ data: await service.getCartSummary(getOrganizationId(req), req.auth!.userId, couponCode) });
};

export const checkout: RequestHandler = async (req, res) => {
  res.status(201).json({ data: await service.checkoutCart(getOrganizationId(req), req.auth!.userId, req.body) });
};

export const checkoutBundle: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await service.checkoutBundle(getOrganizationId(req), req.auth!.userId, req.params.bundleId as string),
  });
};

export const listCoupons: RequestHandler = async (req, res) => {
  res.json({ data: { coupons: await service.listCoupons(getOrganizationId(req)) } });
};

export const createCoupon: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { coupon: await service.createCoupon(getOrganizationId(req), req.auth!.userId, req.body) } });
};

export const toggleCoupon: RequestHandler = async (req, res) => {
  res.json({ data: { coupon: await service.toggleCoupon(getOrganizationId(req), req.params.couponId as string) } });
};

export const createBundle: RequestHandler = async (req, res) => {
  res.status(201).json({ data: { bundle: await service.createBundle(getOrganizationId(req), req.body) } });
};

export const listEmiPlans: RequestHandler = async (req, res) => {
  res.json({ data: { plans: await service.listEmiPlans(getOrganizationId(req), req.auth!.userId) } });
};

export const payEmiInstallment: RequestHandler = async (req, res) => {
  res.json({
    data: { plan: await service.payEmiInstallment(getOrganizationId(req), req.auth!.userId, req.params.planId as string) },
  });
};

export const listReferralRewards: RequestHandler = async (req, res) => {
  res.json({
    data: { rewards: await service.listReferralRewards(getOrganizationId(req), req.auth!.userId, req.auth!.role) },
  });
};

export const updateCourseMarketplaceMeta: RequestHandler = async (req, res) => {
  res.json({
    data: { course: await service.updateCourseMarketplaceMeta(getOrganizationId(req), req.params.courseId as string, req.body) },
  });
};
