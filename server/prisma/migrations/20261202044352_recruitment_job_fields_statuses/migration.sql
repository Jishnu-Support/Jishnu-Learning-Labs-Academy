-- CreateEnum
CREATE TYPE "JobOpeningStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JobApplicationStatus" ADD VALUE 'UNDER_REVIEW';
ALTER TYPE "JobApplicationStatus" ADD VALUE 'SELECTED';

-- DropIndex
DROP INDEX "JobOpening_organizationId_isActive_postedAt_idx";

-- AlterTable
ALTER TABLE "JobOpening" ADD COLUMN     "applicationInstructions" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "contactEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "experienceLevel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "jobType" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "location" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "qualifications" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "salary" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "status" "JobOpeningStatus" NOT NULL DEFAULT 'PUBLISHED',
ADD COLUMN     "vacancies" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "workMode" TEXT NOT NULL DEFAULT '';

-- Preserve existing closed job records as CLOSED while keeping active jobs PUBLISHED.
UPDATE "JobOpening"
SET "status" = 'CLOSED'
WHERE "isActive" = false;

-- CreateIndex
CREATE INDEX "JobOpening_organizationId_status_isActive_postedAt_idx" ON "JobOpening"("organizationId", "status", "isActive", "postedAt");
