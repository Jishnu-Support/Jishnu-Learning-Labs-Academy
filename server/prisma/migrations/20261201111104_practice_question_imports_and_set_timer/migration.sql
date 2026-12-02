-- CreateEnum
CREATE TYPE "PracticeQuestionImportStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- AlterTable
ALTER TABLE "PracticeQuestion" ADD COLUMN     "published" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PracticeSet" ADD COLUMN     "timeLimitMinutes" INTEGER;

-- CreateTable
CREATE TABLE "PracticeQuestionImport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "publishedQuestionIds" JSONB,
    "status" "PracticeQuestionImportStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeQuestionImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PracticeQuestionImport_organizationId_courseId_status_updat_idx" ON "PracticeQuestionImport"("organizationId", "courseId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "PracticeQuestionImport_organizationId_createdById_createdAt_idx" ON "PracticeQuestionImport"("organizationId", "createdById", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PracticeQuestionImport_organizationId_id_key" ON "PracticeQuestionImport"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "PracticeQuestionImport" ADD CONSTRAINT "PracticeQuestionImport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeQuestionImport" ADD CONSTRAINT "PracticeQuestionImport_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeQuestionImport" ADD CONSTRAINT "PracticeQuestionImport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "RegistrationPayment_organizationId_applicantRole_status_created" RENAME TO "RegistrationPayment_organizationId_applicantRole_status_cre_idx";
