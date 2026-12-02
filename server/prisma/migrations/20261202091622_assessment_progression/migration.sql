-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('MOCK_TEST', 'FINAL_REVIEW');

-- CreateEnum
CREATE TYPE "AssessmentUnlockMode" AS ENUM ('SUBMIT', 'PASS');

-- CreateEnum
CREATE TYPE "FinalReviewUnlockMode" AS ENUM ('ALL_MOCKS_COMPLETED', 'ALL_MOCKS_PASSED', 'MANUAL_APPROVAL');

-- CreateEnum
CREATE TYPE "AssessmentProgressSource" AS ENUM ('SUBMISSION', 'PASS', 'MANUAL_UNLOCK', 'MANUAL_LOCK', 'RESTORE_SEQUENCE');

-- AlterTable
ALTER TABLE "Assessment" ADD COLUMN     "finalUnlockMode" "FinalReviewUnlockMode" NOT NULL DEFAULT 'ALL_MOCKS_COMPLETED',
ADD COLUMN     "kind" "AssessmentKind" NOT NULL DEFAULT 'MOCK_TEST',
ADD COLUMN     "manuallyLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passingPercentage" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sequenceOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sequentialUnlock" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "unlockMode" "AssessmentUnlockMode" NOT NULL DEFAULT 'SUBMIT';

-- Preserve existing assessments as mock tests and assign a stable course-relative sequence.
WITH sequenced AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "organizationId", "courseId"
      ORDER BY "createdAt" ASC, "id" ASC
    ) - 1 AS "sequenceOrder"
  FROM "Assessment"
)
UPDATE "Assessment" AS assessment
SET "sequenceOrder" = sequenced."sequenceOrder"
FROM sequenced
WHERE assessment."id" = sequenced."id";

-- CreateTable
CREATE TABLE "AssessmentProgress" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "unlocked" BOOLEAN NOT NULL DEFAULT false,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "bestPercentage" DOUBLE PRECISION,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "overrideSource" "AssessmentProgressSource",
    "overrideLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentProgressOverride" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "source" "AssessmentProgressSource" NOT NULL,
    "unlocked" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssessmentProgressOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssessmentProgress_organizationId_courseId_studentId_unlock_idx" ON "AssessmentProgress"("organizationId", "courseId", "studentId", "unlocked", "completed");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentProgress_organizationId_studentId_assessmentId_key" ON "AssessmentProgress"("organizationId", "studentId", "assessmentId");

-- CreateIndex
CREATE INDEX "AssessmentProgressOverride_organizationId_courseId_studentI_idx" ON "AssessmentProgressOverride"("organizationId", "courseId", "studentId", "assessmentId", "createdAt");

-- AddForeignKey
ALTER TABLE "AssessmentProgress" ADD CONSTRAINT "AssessmentProgress_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgress" ADD CONSTRAINT "AssessmentProgress_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgress" ADD CONSTRAINT "AssessmentProgress_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "User"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgress" ADD CONSTRAINT "AssessmentProgress_organizationId_assessmentId_fkey" FOREIGN KEY ("organizationId", "assessmentId") REFERENCES "Assessment"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgressOverride" ADD CONSTRAINT "AssessmentProgressOverride_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgressOverride" ADD CONSTRAINT "AssessmentProgressOverride_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgressOverride" ADD CONSTRAINT "AssessmentProgressOverride_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "User"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgressOverride" ADD CONSTRAINT "AssessmentProgressOverride_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProgressOverride" ADD CONSTRAINT "AssessmentProgressOverride_organizationId_assessmentId_fkey" FOREIGN KEY ("organizationId", "assessmentId") REFERENCES "Assessment"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
