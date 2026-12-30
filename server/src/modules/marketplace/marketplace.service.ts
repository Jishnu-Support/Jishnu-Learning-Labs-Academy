import { isPlatformRole } from '../../utils/roles.js';
import { CouponDiscountType, CourseStatus, EnrollmentStatus, Prisma, Role } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import {
  catalogQuerySchema,
  checkoutSchema,
  courseReviewSchema,
  createBundleSchema,
  createCouponSchema,
  updateCourseMarketplaceSchema,
} from './marketplace.schemas.js';

function effectiveCoursePrice(course: { isFree: boolean; price: Prisma.Decimal | null; registrationMonthlyFee: Prisma.Decimal | null }): number {
  if (course.isFree) return 0;
  if (course.price !== null) return Number(course.price);
  if (course.registrationMonthlyFee !== null) return Number(course.registrationMonthlyFee);
  return 0;
}

export async function searchCatalog(organizationId: string, userId: string, query: z.infer<typeof catalogQuerySchema>) {
  const term = query.search?.trim();
  const where: Prisma.CourseWhereInput = {
    organizationId,
    status: CourseStatus.PUBLISHED,
    ...(query.difficulty ? { difficulty: query.difficulty } : {}),
    ...(query.tag ? { tags: { has: query.tag } } : {}),
    ...(query.minRating ? { averageRating: { gte: query.minRating } } : {}),
    ...(query.maxHours ? { plannedHours: { lte: query.maxHours } } : {}),
    ...(term ? {
      OR: [
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { category: { contains: term, mode: 'insensitive' } },
        { code: { contains: term, mode: 'insensitive' } },
      ],
    } : {}),
  };

  const [courses, wishlistRows, cartRows, enrollments, bundles] = await Promise.all([
    prisma.course.findMany({
      where,
      orderBy: query.sort === 'rating'
        ? [{ averageRating: 'desc' }, { reviewCount: 'desc' }]
        : [{ updatedAt: 'desc' }],
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        category: true,
        difficulty: true,
        tags: true,
        plannedHours: true,
        price: true,
        isFree: true,
        registrationMonthlyFee: true,
        averageRating: true,
        reviewCount: true,
        thumbnailUrl: true,
        _count: { select: { enrollments: true, sections: true } },
      },
    }),
    prisma.courseWishlistItem.findMany({ where: { organizationId, studentUserId: userId }, select: { courseId: true } }),
    prisma.courseCartItem.findMany({ where: { organizationId, studentUserId: userId }, select: { courseId: true } }),
    prisma.enrollment.findMany({
      where: { organizationId, studentId: userId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } },
      select: { courseId: true },
    }),
    prisma.courseBundle.findMany({
      where: { organizationId, published: true },
      orderBy: { createdAt: 'desc' },
      include: {
        items: { include: { course: { select: { id: true, code: true, title: true, price: true, isFree: true } } } },
      },
    }),
  ]);

  const wishlistSet = new Set(wishlistRows.map((w) => w.courseId));
  const cartSet = new Set(cartRows.map((c) => c.courseId));
  const enrolledSet = new Set(enrollments.map((e) => e.courseId));

  let mapped = courses.map((course) => {
    const computedPrice = effectiveCoursePrice(course);
    return {
      ...course,
      effectivePrice: computedPrice,
      isFreeCourse: computedPrice === 0,
      inWishlist: wishlistSet.has(course.id),
      inCart: cartSet.has(course.id),
      enrolled: enrolledSet.has(course.id),
      enrollmentCount: course._count.enrollments,
      sectionCount: course._count.sections,
    };
  });

  if (query.priceType === 'FREE') mapped = mapped.filter((c) => c.isFreeCourse);
  if (query.priceType === 'PAID') mapped = mapped.filter((c) => !c.isFreeCourse);

  if (query.sort === 'popular') mapped.sort((a, b) => b.enrollmentCount - a.enrollmentCount);
  if (query.sort === 'price_asc') mapped.sort((a, b) => a.effectivePrice - b.effectivePrice);
  if (query.sort === 'price_desc') mapped.sort((a, b) => b.effectivePrice - a.effectivePrice);

  return {
    courses: mapped,
    bundles: bundles.map((b) => ({
      ...b,
      bundlePrice: Number(b.bundlePrice),
      courses: b.items.map((item) => item.course),
    })),
  };
}

export async function getCourseReviews(organizationId: string, courseId: string) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId },
    select: { id: true, averageRating: true, reviewCount: true },
  });
  if (!course) throw new HttpError(404, 'Course not found');

  const reviews = await prisma.courseReview.findMany({
    where: { organizationId, courseId },
    orderBy: { createdAt: 'desc' },
    include: { studentUser: { select: { id: true, name: true } } },
  });

  const histogram: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const r of reviews) {
    histogram[r.rating] = (histogram[r.rating] ?? 0) + 1;
  }

  return {
    averageRating: course.averageRating,
    reviewCount: course.reviewCount,
    histogram,
    reviews,
  };
}

export async function upsertCourseReview(
  organizationId: string,
  courseId: string,
  studentUserId: string,
  input: z.infer<typeof courseReviewSchema>,
) {
  const course = await prisma.course.findFirst({ where: { id: courseId, organizationId }, select: { id: true } });
  if (!course) throw new HttpError(404, 'Course not found');
  const enrollment = await prisma.enrollment.findFirst({
    where: { organizationId, courseId, studentId: studentUserId, status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } },
    select: { id: true },
  });

  return prisma.$transaction(async (tx) => {
    const review = await tx.courseReview.upsert({
      where: { organizationId_courseId_studentUserId: { organizationId, courseId, studentUserId } },
      create: {
        organizationId,
        courseId,
        studentUserId,
        rating: input.rating,
        comment: input.comment,
        verifiedLearner: Boolean(enrollment),
      },
      update: {
        rating: input.rating,
        comment: input.comment,
        verifiedLearner: Boolean(enrollment),
      },
    });

    const stats = await tx.courseReview.aggregate({
      where: { organizationId, courseId },
      _avg: { rating: true },
      _count: { _all: true },
    });

    await tx.course.update({
      where: { id: courseId },
      data: {
        averageRating: stats._avg.rating ? Math.round(stats._avg.rating * 10) / 10 : 0,
        reviewCount: stats._count._all,
      },
    });
    return review;
  });
}

export async function toggleWishlist(organizationId: string, courseId: string, studentUserId: string) {
  const existing = await prisma.courseWishlistItem.findUnique({
    where: { organizationId_courseId_studentUserId: { organizationId, courseId, studentUserId } },
  });
  if (existing) {
    await prisma.courseWishlistItem.delete({ where: { id: existing.id } });
    return { inWishlist: false };
  }
  await prisma.courseWishlistItem.create({ data: { organizationId, courseId, studentUserId } });
  return { inWishlist: true };
}

export async function toggleCart(organizationId: string, courseId: string, studentUserId: string) {
  const existing = await prisma.courseCartItem.findUnique({
    where: { organizationId_courseId_studentUserId: { organizationId, courseId, studentUserId } },
  });
  if (existing) {
    await prisma.courseCartItem.delete({ where: { id: existing.id } });
    return { inCart: false };
  }
  await prisma.courseCartItem.create({ data: { organizationId, courseId, studentUserId } });
  return { inCart: true };
}

export async function getCartSummary(organizationId: string, studentUserId: string, couponCode?: string) {
  const items = await prisma.courseCartItem.findMany({
    where: { organizationId, studentUserId },
    include: {
      course: {
        select: { id: true, code: true, title: true, price: true, isFree: true, registrationMonthlyFee: true },
      },
    },
  });
  const subtotal = items.reduce((sum, item) => sum + effectiveCoursePrice(item.course), 0);
  let discount = 0;
  let appliedCoupon: { id: string; code: string; discountType: CouponDiscountType; discountValue: number } | null = null;

  if (couponCode?.trim()) {
    const coupon = await validateCouponForSubtotal(organizationId, couponCode.trim(), subtotal);
    discount = coupon.discount;
    appliedCoupon = {
      id: coupon.record.id,
      code: coupon.record.code,
      discountType: coupon.record.discountType,
      discountValue: Number(coupon.record.discountValue),
    };
  }

  return {
    items: items.map((item) => ({
      id: item.id,
      courseId: item.courseId,
      code: item.course.code,
      title: item.course.title,
      price: effectiveCoursePrice(item.course),
    })),
    subtotal,
    discount,
    total: Math.max(0, Math.round((subtotal - discount) * 100) / 100),
    appliedCoupon,
  };
}

async function validateCouponForSubtotal(organizationId: string, code: string, subtotal: number) {
  const record = await prisma.coupon.findFirst({
    where: { organizationId, code: { equals: code, mode: 'insensitive' }, active: true },
  });
  if (!record) throw new HttpError(404, 'Coupon code not found or inactive');
  const now = new Date();
  if (record.expiresAt && record.expiresAt <= now) throw new HttpError(410, 'Coupon has expired');
  if (record.flashSaleEndsAt && record.flashSaleEndsAt <= now) throw new HttpError(410, 'Flash sale has ended');
  if (record.maxUses !== null && record.usedCount >= record.maxUses) throw new HttpError(410, 'Coupon usage limit reached');

  const rawDiscount = record.discountType === CouponDiscountType.PERCENTAGE
    ? (subtotal * Number(record.discountValue)) / 100
    : Number(record.discountValue);
  const discount = Math.min(subtotal, Math.round(rawDiscount * 100) / 100);
  return { record, discount };
}

export async function checkoutCart(organizationId: string, studentUserId: string, input: z.infer<typeof checkoutSchema>) {
  const summary = await getCartSummary(organizationId, studentUserId, input.couponCode);
  if (summary.items.length === 0) throw new HttpError(400, 'Your cart is empty');

  const studentProfile = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { referredByTutorId: true, referredByTutor: { select: { userId: true } } },
  });

  return prisma.$transaction(async (tx) => {
    for (const item of summary.items) {
      await tx.enrollment.upsert({
        where: { organizationId_courseId_studentId: { organizationId, courseId: item.courseId, studentId: studentUserId } },
        create: { organizationId, courseId: item.courseId, studentId: studentUserId, status: EnrollmentStatus.ACTIVE },
        update: { status: EnrollmentStatus.ACTIVE },
      });
      if (input.emiInstallments > 1 && item.price > 0) {
        await tx.courseEmiPlan.create({
          data: {
            organizationId,
            courseId: item.courseId,
            studentUserId,
            totalAmount: new Prisma.Decimal(item.price),
            installmentsCount: input.emiInstallments,
            paidInstallments: 1,
            nextDueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            status: 'ACTIVE',
          },
        });
      }
    }

    if (summary.appliedCoupon) {
      await tx.coupon.update({
        where: { id: summary.appliedCoupon.id },
        data: { usedCount: { increment: 1 } },
      });
    }

    if (studentProfile?.referredByTutor?.userId && summary.total > 0) {
      await tx.referralReward.create({
        data: {
          organizationId,
          referrerUserId: studentProfile.referredByTutor.userId,
          referredStudentId: studentUserId,
          courseId: summary.items[0]?.courseId ?? null,
          amount: new Prisma.Decimal(Math.round(summary.total * 0.1 * 100) / 100),
          status: 'EARNED',
        },
      });
    }

    await tx.courseCartItem.deleteMany({ where: { organizationId, studentUserId } });
    return { enrolledCount: summary.items.length, totalPaid: summary.total, emiInstallments: input.emiInstallments };
  });
}

export async function checkoutBundle(organizationId: string, studentUserId: string, bundleId: string) {
  const bundle = await prisma.courseBundle.findFirst({
    where: { id: bundleId, organizationId, published: true },
    include: { items: true },
  });
  if (!bundle) throw new HttpError(404, 'Course bundle not found');

  await prisma.$transaction(async (tx) => {
    for (const item of bundle.items) {
      await tx.enrollment.upsert({
        where: { organizationId_courseId_studentId: { organizationId, courseId: item.courseId, studentId: studentUserId } },
        create: { organizationId, courseId: item.courseId, studentId: studentUserId, status: EnrollmentStatus.ACTIVE },
        update: { status: EnrollmentStatus.ACTIVE },
      });
    }
  });
  return { enrolledCount: bundle.items.length, bundlePrice: Number(bundle.bundlePrice) };
}

export async function listCoupons(organizationId: string) {
  return prisma.coupon.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' } });
}

export async function createCoupon(organizationId: string, actorId: string, input: z.infer<typeof createCouponSchema>) {
  return prisma.coupon.create({
    data: {
      organizationId,
      createdById: actorId,
      code: input.code,
      discountType: input.discountType,
      discountValue: new Prisma.Decimal(input.discountValue),
      maxUses: input.maxUses ?? null,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000) : null,
      flashSaleEndsAt: input.flashSaleHours ? new Date(Date.now() + input.flashSaleHours * 60 * 60 * 1000) : null,
    },
  });
}

export async function toggleCoupon(organizationId: string, couponId: string) {
  const coupon = await prisma.coupon.findFirst({ where: { id: couponId, organizationId } });
  if (!coupon) throw new HttpError(404, 'Coupon not found');
  return prisma.coupon.update({ where: { id: coupon.id }, data: { active: !coupon.active } });
}

export async function createBundle(organizationId: string, input: z.infer<typeof createBundleSchema>) {
  return prisma.courseBundle.create({
    data: {
      organizationId,
      title: input.title,
      description: input.description ?? null,
      bundlePrice: new Prisma.Decimal(input.bundlePrice),
      items: { create: input.courseIds.map((courseId) => ({ courseId })) },
    },
    include: { items: true },
  });
}

export async function listEmiPlans(organizationId: string, studentUserId: string) {
  return prisma.courseEmiPlan.findMany({
    where: { organizationId, studentUserId },
    orderBy: { createdAt: 'desc' },
    include: { course: { select: { id: true, code: true, title: true } } },
  });
}

export async function payEmiInstallment(organizationId: string, studentUserId: string, planId: string) {
  const plan = await prisma.courseEmiPlan.findFirst({ where: { id: planId, organizationId, studentUserId } });
  if (!plan) throw new HttpError(404, 'EMI plan not found');
  if (plan.paidInstallments >= plan.installmentsCount) throw new HttpError(400, 'All installments are already paid');
  const nextPaid = plan.paidInstallments + 1;
  return prisma.courseEmiPlan.update({
    where: { id: plan.id },
    data: {
      paidInstallments: nextPaid,
      status: nextPaid >= plan.installmentsCount ? 'COMPLETED' : 'ACTIVE',
      nextDueDate: nextPaid >= plan.installmentsCount ? null : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
}

export async function listReferralRewards(organizationId: string, userId: string, role: Role) {
  return prisma.referralReward.findMany({
    where: {
      organizationId,
      ...(role === Role.ORG_ADMIN || isPlatformRole(role) ? {} : { referrerUserId: userId }),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      referrerUser: { select: { id: true, name: true, email: true } },
      referredStudent: { select: { id: true, name: true } },
      course: { select: { id: true, title: true } },
    },
  });
}

export async function updateCourseMarketplaceMeta(
  organizationId: string,
  courseId: string,
  input: z.infer<typeof updateCourseMarketplaceSchema>,
) {
  const course = await prisma.course.findFirst({ where: { id: courseId, organizationId }, select: { id: true } });
  if (!course) throw new HttpError(404, 'Course not found');
  return prisma.course.update({
    where: { id: course.id },
    data: {
      ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.price !== undefined ? { price: input.price === null ? null : new Prisma.Decimal(input.price) } : {}),
      ...(input.isFree !== undefined ? { isFree: input.isFree } : {}),
    },
    select: { id: true, difficulty: true, tags: true, price: true, isFree: true },
  });
}
