CREATE TYPE "LearnerCategory" AS ENUM ('SCHOOL', 'COLLEGE', 'PROFESSIONAL');

ALTER TABLE "Course"
  ADD COLUMN "learnerCategory" "LearnerCategory" NOT NULL DEFAULT 'PROFESSIONAL';

ALTER TABLE "StudentProfile"
  ADD COLUMN "learnerCategory" "LearnerCategory";

ALTER TABLE "TutorProfile"
  ADD COLUMN "learnerCategory" "LearnerCategory";

UPDATE "Course"
SET "learnerCategory" = 'COLLEGE'
WHERE "code" IN ('ENG101', 'TAM101', 'MAT101', 'SOC101', 'SCI101', 'PY101', 'CPP101', 'JAV101', 'JS101', 'HTML101', 'CSS101');

CREATE INDEX "Course_organizationId_learnerCategory_status_idx"
  ON "Course"("organizationId", "learnerCategory", "status");
