ALTER TABLE "Organization"
ADD COLUMN "isSystem" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "StudentProfile"
ADD COLUMN "professionalDesignation" TEXT;

ALTER TABLE "TutorProfile"
ADD COLUMN "educationQualification" TEXT;

CREATE TYPE "TutorProofType" AS ENUM ('DEGREE_CERTIFICATE', 'AADHAAR_CARD');

CREATE TABLE "TutorProofDocument" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "tutorId" TEXT NOT NULL,
  "type" "TutorProofType" NOT NULL,
  "storageKey" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TutorProofDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TutorProofDocument_storageKey_key"
ON "TutorProofDocument"("storageKey");

CREATE UNIQUE INDEX "TutorProofDocument_organizationId_tutorId_type_key"
ON "TutorProofDocument"("organizationId", "tutorId", "type");

CREATE INDEX "TutorProofDocument_organizationId_tutorId_idx"
ON "TutorProofDocument"("organizationId", "tutorId");

CREATE UNIQUE INDEX "TutorProfile_organizationId_userId_key"
ON "TutorProfile"("organizationId", "userId");

ALTER TABLE "TutorProofDocument"
ADD CONSTRAINT "TutorProofDocument_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TutorProofDocument"
ADD CONSTRAINT "TutorProofDocument_organizationId_tutorId_fkey"
FOREIGN KEY ("organizationId", "tutorId") REFERENCES "TutorProfile"("organizationId", "userId")
ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Organization"
    WHERE "code" = 'SELF' AND ("isSystem" = false OR "name" <> 'Independent')
  ) THEN
    RAISE EXCEPTION 'Organization code SELF is already assigned to a non-system organization; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "Organization"
    WHERE "email" = 'self@jishnu.invalid' AND "code" IS DISTINCT FROM 'SELF'
  ) THEN
    RAISE EXCEPTION 'The reserved SELF system organization email is already in use';
  END IF;

  UPDATE "Organization"
  SET "isPlatformOwner" = false
  WHERE "code" = 'SELF';

  IF NOT EXISTS (SELECT 1 FROM "Organization" WHERE "code" = 'SELF') THEN
    INSERT INTO "Organization" (
      "id", "name", "code", "description", "profileCompleted", "headName",
      "contactNumber", "email", "address", "city", "state", "country",
      "status", "isPlatformOwner", "isSystem", "paymentsEnabled",
      "ratingRequiresActivity", "currency", "createdAt", "updatedAt"
    ) VALUES (
      'self-system-organization', 'Independent', 'SELF',
      'System tenant for independent learners and Tutors.', true, 'Independent',
      'Not provided', 'self@jishnu.invalid', 'Not provided', 'Not provided',
      'Not provided', 'Not provided', 'ACTIVE', false, true, false,
      true, 'INR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    );
  END IF;
END $$;

ALTER TABLE "Organization"
ADD CONSTRAINT "Organization_system_not_platform_owner_check"
CHECK (NOT ("isSystem" AND "isPlatformOwner"));
