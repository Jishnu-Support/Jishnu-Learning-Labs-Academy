CREATE TYPE "DocumentConversionStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

ALTER TABLE "LibraryItem"
ADD COLUMN "conversionStatus" "DocumentConversionStatus" NOT NULL DEFAULT 'READY';

UPDATE "LibraryItem"
SET "conversionStatus" = 'PENDING'
WHERE "storageKey" IS NOT NULL
  AND "renderedStorageKey" IS NULL
  AND "mimeType" IN (
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
