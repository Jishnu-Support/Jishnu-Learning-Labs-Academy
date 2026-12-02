ALTER TABLE "MediaItem"
  ADD COLUMN "mimeType" TEXT,
  ADD COLUMN "originalExtension" TEXT;

UPDATE "MediaItem"
SET "mimeType" = 'audio/mp4'
WHERE "type" = 'AUDIO';

UPDATE "MediaItem"
SET "originalExtension" = lower(regexp_replace("originalKey", '^.*(\.[^./]+)$', '\1'))
WHERE "originalKey" IS NOT NULL;
