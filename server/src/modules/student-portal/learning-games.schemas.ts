import { z } from 'zod';

const id = z.string().min(1).max(64);

const trackingParameter = /^(utm_.+|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|ref|referrer|source|campaign|tracking|trk)$/i;

export function normalizeLearningGameUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Learning game links must use HTTPS and cannot include credentials');
  }
  for (const key of [...url.searchParams.keys()]) {
    if (trackingParameter.test(key)) url.searchParams.delete(key);
  }
  return url.toString();
}

const secureGameUrlSchema = z.string().url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  }, 'Learning game links must use HTTPS and cannot include credentials')
  .transform(normalizeLearningGameUrl);

const gameFields = {
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).default(''),
  url: secureGameUrlSchema,
  skillTags: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  courseCodes: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  icon: z.string().trim().min(1).max(64),
  embeddable: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
};

export const gameIdParamsSchema = z.object({ gameId: id });
export const reorderLearningGamesSchema = z.object({ gameIds: z.array(id).min(1).max(500) });
export const createLearningGameSchema = z.object(gameFields);
export const updateLearningGameSchema = z.object({
  title: gameFields.title.optional(),
  description: gameFields.description.optional(),
  url: gameFields.url.optional(),
  skillTags: gameFields.skillTags.optional(),
  courseCodes: gameFields.courseCodes.optional(),
  icon: gameFields.icon.optional(),
  embeddable: gameFields.embeddable.optional(),
  isActive: gameFields.isActive.optional(),
  sortOrder: gameFields.sortOrder.optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required');
