ALTER TYPE "ExpertSessionStatus" ADD VALUE 'DRAFT';

CREATE TYPE "SessionMeetingPlatform" AS ENUM (
  'GOOGLE_MEET',
  'ZOOM',
  'MICROSOFT_TEAMS',
  'OTHER',
  'PLATFORM_ROOM'
);

ALTER TABLE "ExpertSession"
ADD COLUMN "meetingPlatform" "SessionMeetingPlatform" NOT NULL DEFAULT 'PLATFORM_ROOM',
ADD COLUMN "hostJoinedAt" TIMESTAMP(3),
ADD COLUMN "meetingLink" TEXT,
ADD COLUMN "meetingId" TEXT,
ADD COLUMN "passcode" TEXT,
ADD COLUMN "recordingUrl" TEXT;

UPDATE "ExpertSession"
SET "meetingPlatform" = 'GOOGLE_MEET',
    "meetingLink" = "meetingUrl"
WHERE "meetingUrl" IS NOT NULL;
