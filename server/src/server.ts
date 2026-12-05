import { createServer } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';
import { startMediaWorker } from './modules/media/media.worker.js';
import { startLearningWorker } from './modules/learning/learning.worker.js';
import { startNotificationScheduler } from './modules/notifications/notifications.scheduler.js';
import { assertPaymentProviderAllowed } from './modules/payments/payment.provider.js';
import { attachLiveClassSignaling } from './modules/student-portal/live-class-signaling.js';
import { resolveLibreOfficeCommand } from './modules/student-portal/libreoffice.js';
import { startLibraryConversionWorker } from './modules/student-portal/library-conversion.worker.js';

assertPaymentProviderAllowed();
const libreOfficeCommand = resolveLibreOfficeCommand();
logger.info({ found: Boolean(libreOfficeCommand), command: libreOfficeCommand }, 'LibreOffice detection completed');
const server = createServer(app);
const stopLiveClassSignaling = attachLiveClassSignaling(server);
server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'API server listening'));
server.headersTimeout = 2 * 60 * 1000;
server.requestTimeout = 60 * 60 * 1000;
const stopMediaWorker = startMediaWorker();
const stopLearningWorker = startLearningWorker();
const stopNotificationScheduler = startNotificationScheduler();
const stopLibraryConversionWorker = startLibraryConversionWorker();

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down API server');
  stopMediaWorker();
  stopLearningWorker();
  stopNotificationScheduler();
  stopLibraryConversionWorker();
  stopLiveClassSignaling();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
