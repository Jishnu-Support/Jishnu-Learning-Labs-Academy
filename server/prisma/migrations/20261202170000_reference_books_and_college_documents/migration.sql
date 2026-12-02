ALTER TYPE "StudentRegistrationDocumentType" ADD VALUE IF NOT EXISTS 'COLLEGE_10TH_MARKSHEET';

ALTER TABLE "LibraryItem"
ADD COLUMN "coverStorageKey" TEXT,
ADD COLUMN "coverOriginalName" TEXT,
ADD COLUMN "coverMimeType" TEXT;
