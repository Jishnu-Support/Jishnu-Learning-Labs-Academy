-- AlterEnum
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'ONE_WORD';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'TWO_WORD';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'DESCRIPTIVE';

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "SessionDeliveryMode" AS ENUM ('ONLINE', 'OFFLINE', 'HYBRID');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "PlacementSelectionStatus" AS ENUM ('SHORTLISTED', 'INTERVIEWING', 'SELECTED', 'OFFERED', 'HIRED', 'DECLINED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "Course" ADD COLUMN IF NOT EXISTS "requirePaymentBeforeAccess" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "AssessmentQuestion" ADD COLUMN IF NOT EXISTS "rubric" TEXT;
ALTER TABLE "AssessmentQuestion" ADD COLUMN IF NOT EXISTS "maxWords" INTEGER;

-- AlterTable
ALTER TABLE "PracticeQuestion" ADD COLUMN IF NOT EXISTS "rubric" TEXT;
ALTER TABLE "PracticeQuestion" ADD COLUMN IF NOT EXISTS "maxWords" INTEGER;

-- AlterTable
ALTER TABLE "AssessmentAttemptAnswer" ADD COLUMN IF NOT EXISTS "aiScore" DOUBLE PRECISION;
ALTER TABLE "AssessmentAttemptAnswer" ADD COLUMN IF NOT EXISTS "aiFeedback" TEXT;
ALTER TABLE "AssessmentAttemptAnswer" ADD COLUMN IF NOT EXISTS "aiEvaluatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ExpertSession" ADD COLUMN IF NOT EXISTS "deliveryMode" "SessionDeliveryMode" NOT NULL DEFAULT 'ONLINE';
ALTER TABLE "ExpertSession" ADD COLUMN IF NOT EXISTS "venue" TEXT;

-- AlterTable
ALTER TABLE "LibraryItem" ADD COLUMN IF NOT EXISTS "authorName" TEXT;
ALTER TABLE "LibraryItem" ADD COLUMN IF NOT EXISTS "materialSubType" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "CompanyPartner" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industry" TEXT,
    "website" TEXT,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "experienceRequired" TEXT,
    "certificateRequired" BOOLEAN NOT NULL DEFAULT true,
    "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyPartner_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CompanyPlacementSelection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "roleTitle" TEXT,
    "status" "PlacementSelectionStatus" NOT NULL DEFAULT 'SHORTLISTED',
    "notes" TEXT,
    "selectedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyPlacementSelection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CompanyPartner_organizationId_status_createdAt_idx" ON "CompanyPartner"("organizationId", "status", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyPlacementSelection_organizationId_companyId_studentId_key" ON "CompanyPlacementSelection"("organizationId", "companyId", "studentId");
CREATE INDEX IF NOT EXISTS "CompanyPlacementSelection_organizationId_status_createdAt_idx" ON "CompanyPlacementSelection"("organizationId", "status", "createdAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "CompanyPartner" ADD CONSTRAINT "CompanyPartner_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CompanyPlacementSelection" ADD CONSTRAINT "CompanyPlacementSelection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CompanyPlacementSelection" ADD CONSTRAINT "CompanyPlacementSelection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyPartner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CompanyPlacementSelection" ADD CONSTRAINT "CompanyPlacementSelection_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "User"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CompanyPlacementSelection" ADD CONSTRAINT "CompanyPlacementSelection_selectedById_fkey" FOREIGN KEY ("selectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
