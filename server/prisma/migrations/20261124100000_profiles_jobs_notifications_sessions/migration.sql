CREATE TYPE "NotificationCampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED');
CREATE TYPE "NotificationAudience" AS ENUM ('STUDENTS', 'TUTORS', 'ALL');
CREATE TYPE "JobApplicationStatus" AS ENUM ('NEW', 'SHORTLISTED', 'REJECTED');

ALTER TABLE "User" ADD COLUMN "address" TEXT;
ALTER TABLE "ExpertSession" ADD COLUMN "meetingUrl" TEXT;

ALTER TABLE "JobApplication"
  ADD COLUMN "applicantName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "applicantEmail" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "contactNumber" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "coverNote" TEXT,
  ADD COLUMN "status" "JobApplicationStatus" NOT NULL DEFAULT 'NEW';
UPDATE "JobApplication" AS application
SET "applicantName" = student."name",
    "applicantEmail" = student."email",
    "contactNumber" = COALESCE(student."phone", '')
FROM "User" AS student
WHERE student."id" = application."studentId"
  AND student."organizationId" = application."organizationId";
ALTER TABLE "JobApplication"
  ALTER COLUMN "applicantName" DROP DEFAULT,
  ALTER COLUMN "applicantEmail" DROP DEFAULT,
  ALTER COLUMN "contactNumber" DROP DEFAULT;

CREATE TABLE "NotificationCampaign" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT,
  "createdById" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM',
  "audience" "NotificationAudience" NOT NULL,
  "status" "NotificationCampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "scheduledAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationCampaign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NotificationCampaign_organizationId_status_scheduledAt_idx"
  ON "NotificationCampaign"("organizationId", "status", "scheduledAt");
ALTER TABLE "NotificationCampaign"
  ADD CONSTRAINT "NotificationCampaign_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotificationCampaign"
  ADD CONSTRAINT "NotificationCampaign_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
