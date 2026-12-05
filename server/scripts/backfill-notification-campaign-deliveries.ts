import { logger } from '../src/config/logger.js';
import { prisma } from '../src/config/prisma.js';
import { backfillPublishedCampaignDeliveries } from '../src/modules/notifications/campaigns.service.js';

try {
  const campaigns = await backfillPublishedCampaignDeliveries();
  logger.info({ campaigns }, 'Published notification campaign delivery backfill completed');
} catch (error) {
  logger.error({ err: error }, 'Published notification campaign delivery backfill failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
