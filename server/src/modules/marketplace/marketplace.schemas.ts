import { CouponDiscountType, CourseDifficulty } from '@prisma/client';
import { z } from 'zod';

export const courseParamSchema = z.object({
  courseId: z.string().trim().min(1).max(64),
});

export const couponParamSchema = z.object({
  couponId: z.string().trim().min(1).max(64),
});

export const bundleParamSchema = z.object({
  bundleId: z.string().trim().min(1).max(64),
});

export const emiParamSchema = z.object({
  planId: z.string().trim().min(1).max(64),
});

export const catalogQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  tag: z.string().trim().max(60).optional(),
  difficulty: z.nativeEnum(CourseDifficulty).optional(),
  priceType: z.enum(['FREE', 'PAID']).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxHours: z.coerce.number().int().positive().max(10000).optional(),
  sort: z.enum(['popular', 'rating', 'newest', 'price_asc', 'price_desc']).optional().default('newest'),
});

export const courseReviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(3000),
});

export const createCouponSchema = z.object({
  code: z.string().trim().min(3).max(32).transform((v) => v.toUpperCase()),
  discountType: z.nativeEnum(CouponDiscountType),
  discountValue: z.coerce.number().positive().max(100000),
  maxUses: z.coerce.number().int().positive().max(100000).optional(),
  expiresInDays: z.coerce.number().int().positive().max(365).optional(),
  flashSaleHours: z.coerce.number().int().positive().max(720).optional(),
});

export const createBundleSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(3000).optional(),
  bundlePrice: z.coerce.number().min(0).max(1000000),
  courseIds: z.array(z.string().trim().min(1)).min(2).max(20),
});

export const checkoutSchema = z.object({
  couponCode: z.string().trim().max(32).optional(),
  emiInstallments: z.coerce.number().int().refine((v) => [1, 3, 6].includes(v), 'Choose 1, 3, or 6 installments').optional().default(1),
});

export const updateCourseMarketplaceSchema = z.object({
  difficulty: z.nativeEnum(CourseDifficulty).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  price: z.coerce.number().min(0).max(1000000).optional().nullable(),
  isFree: z.boolean().optional(),
});
