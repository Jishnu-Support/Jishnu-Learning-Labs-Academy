ALTER TABLE "PracticeQuestionImport"
ADD COLUMN "mimeType" TEXT,
ADD COLUMN "renderedStorageKey" TEXT,
ADD COLUMN "questionOnlyConfirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "assessmentId" TEXT;

CREATE UNIQUE INDEX "PracticeQuestionImport_organizationId_assessmentId_key"
ON "PracticeQuestionImport"("organizationId", "assessmentId");

ALTER TABLE "PracticeQuestionImport"
ADD CONSTRAINT "PracticeQuestionImport_organizationId_assessmentId_fkey"
FOREIGN KEY ("organizationId", "assessmentId")
REFERENCES "Assessment"("organizationId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;
