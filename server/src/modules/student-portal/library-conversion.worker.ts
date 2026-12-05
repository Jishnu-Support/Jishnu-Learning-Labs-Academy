import { DocumentConversionStatus } from '@prisma/client';
import { extname } from 'node:path';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { localDiskStorage } from '../notes/storage.service.js';
import { convertOfficeDocumentToPdf } from './library-document.service.js';
import type { LibraryFile } from './library-document.service.js';

const pollIntervalMs = 5_000;
const queuedItems = new Set<string>();
let polling = false;

const officeExtensions = new Set(['.doc', '.docx', '.pptx']);

export function enqueueLibraryConversion(itemId: string) {
  queuedItems.add(itemId);
}

export async function processLibraryItemConversion(
  itemId: string,
  convert: (file: LibraryFile) => Promise<Buffer> = convertOfficeDocumentToPdf,
) {
  const item = await prisma.libraryItem.findFirst({
    where: { id: itemId, deletedAt: null, conversionStatus: DocumentConversionStatus.PENDING },
    select: { id: true, storageKey: true, mimeType: true, originalName: true },
  });
  if (!item) return;
  let renderedStorageKey: string | null = null;
  try {
    if (!item.storageKey || !item.originalName || !item.mimeType) throw new Error('Pending library document is missing its original file metadata');
    const source = await localDiskStorage.open(item.storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of source.stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const buffer = Buffer.concat(chunks);
    const file: LibraryFile = {
      buffer,
      originalName: item.originalName,
      mimeType: item.mimeType,
      extension: extname(item.originalName).toLowerCase(),
    };
    if (!officeExtensions.has(file.extension)) throw new Error('Pending library document does not have a supported Office extension');
    const pdf = await convert(file);
    renderedStorageKey = await localDiskStorage.save(pdf, '.pdf');
    const result = await prisma.libraryItem.updateMany({
      where: { id: item.id, conversionStatus: DocumentConversionStatus.PENDING, deletedAt: null },
      data: { renderedStorageKey, conversionStatus: DocumentConversionStatus.READY },
    });
    if (!result.count) await localDiskStorage.remove(renderedStorageKey);
  } catch (error) {
    if (renderedStorageKey) {
      try {
        await localDiskStorage.remove(renderedStorageKey);
      } catch (cleanupError) {
        logger.error({ err: cleanupError, itemId: item.id, renderedStorageKey }, 'Unable to remove an unreferenced Library preview');
      }
    }
    await prisma.libraryItem.updateMany({
      where: { id: item.id, conversionStatus: DocumentConversionStatus.PENDING, deletedAt: null },
      data: { renderedStorageKey: null, conversionStatus: DocumentConversionStatus.FAILED },
    });
    logger.warn({ err: error, itemId: item.id }, 'Library document preview conversion failed; original file remains available');
  }
}

async function processPendingLibraryConversions() {
  if (polling) return;
  polling = true;
  try {
    const ids = [...queuedItems];
    queuedItems.clear();
    const pending = ids.length
      ? ids
      : (await prisma.libraryItem.findMany({
        where: { conversionStatus: DocumentConversionStatus.PENDING, deletedAt: null },
        select: { id: true },
        take: 10,
        orderBy: { createdAt: 'asc' },
      })).map(({ id }) => id);
    for (const id of pending) await processLibraryItemConversion(id);
  } catch (error) {
    logger.error({ err: error }, 'Unable to process pending Library document conversions');
  } finally {
    polling = false;
  }
}

export function startLibraryConversionWorker() {
  void processPendingLibraryConversions();
  const timer = setInterval(() => void processPendingLibraryConversions(), pollIntervalMs);
  return () => clearInterval(timer);
}
