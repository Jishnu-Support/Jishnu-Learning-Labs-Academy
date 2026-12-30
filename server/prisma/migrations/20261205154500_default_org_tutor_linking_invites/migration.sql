-- CreateEnum
CREATE TYPE "TutorLinkStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "RegistrationLinkSource" AS ENUM ('DROPDOWN', 'REFERRAL_CODE', 'INVITE', 'DIRECT', 'DEFAULT_ORG');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

-- Backfill single default organization from existing platform owner if none is default yet
UPDATE "Organization"
SET "isDefault" = true
WHERE "isPlatformOwner" = true
  AND NOT EXISTS (SELECT 1 FROM "Organization" WHERE "isDefault" = true);

-- AlterTable
ALTER TABLE "StudentProfile"
ADD COLUMN "referredByTutorId" TEXT,
ADD COLUMN "registeredByUserId" TEXT,
ADD COLUMN "linkSource" "RegistrationLinkSource" NOT NULL DEFAULT 'DIRECT';

-- AlterTable
ALTER TABLE "TutorProfile" ADD COLUMN "referralCode" TEXT;

-- CreateTable
CREATE TABLE "TutorOrganizationLink" (
    "id" TEXT NOT NULL,
    "tutorUserId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tutorCode" TEXT,
    "status" "TutorLinkStatus" NOT NULL DEFAULT 'PENDING',
    "linkSource" "RegistrationLinkSource" NOT NULL DEFAULT 'DROPDOWN',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TutorOrganizationLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationInvite" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetRole" "Role" NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "tutorProfileId" TEXT,
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_single_default_idx" ON "Organization"("isDefault") WHERE "isDefault" = true;

-- CreateIndex
CREATE UNIQUE INDEX "User_independent_email_key" ON "User"("email") WHERE "organizationId" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "TutorProfile_referralCode_key" ON "TutorProfile"("referralCode");

-- CreateIndex
CREATE UNIQUE INDEX "TutorOrganizationLink_tutorUserId_organizationId_key" ON "TutorOrganizationLink"("tutorUserId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "TutorOrganizationLink_organizationId_tutorCode_key" ON "TutorOrganizationLink"("organizationId", "tutorCode");

-- CreateIndex
CREATE INDEX "TutorOrganizationLink_organizationId_status_createdAt_idx" ON "TutorOrganizationLink"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationInvite_tokenHash_key" ON "RegistrationInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "RegistrationInvite_organizationId_targetRole_createdAt_idx" ON "RegistrationInvite"("organizationId", "targetRole", "createdAt");

-- CreateIndex
CREATE INDEX "RegistrationInvite_createdByUserId_createdAt_idx" ON "RegistrationInvite"("createdByUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_referredByTutorId_fkey" FOREIGN KEY ("referredByTutorId") REFERENCES "TutorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_registeredByUserId_fkey" FOREIGN KEY ("registeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TutorOrganizationLink" ADD CONSTRAINT "TutorOrganizationLink_tutorUserId_fkey" FOREIGN KEY ("tutorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TutorOrganizationLink" ADD CONSTRAINT "TutorOrganizationLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TutorOrganizationLink" ADD CONSTRAINT "TutorOrganizationLink_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationInvite" ADD CONSTRAINT "RegistrationInvite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationInvite" ADD CONSTRAINT "RegistrationInvite_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationInvite" ADD CONSTRAINT "RegistrationInvite_tutorProfileId_fkey" FOREIGN KEY ("tutorProfileId") REFERENCES "TutorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill TutorOrganizationLink for existing tutors with an organizationId
INSERT INTO "TutorOrganizationLink" ("id", "tutorUserId", "organizationId", "tutorCode", "status", "linkSource", "approvedById", "approvedAt", "createdAt", "updatedAt")
SELECT
    'tol_' || md5(tp."id" || ':' || tp."organizationId"),
    tp."userId",
    tp."organizationId",
    tp."tutorId",
    CASE u."status"
        WHEN 'APPROVED' THEN 'APPROVED'::"TutorLinkStatus"
        WHEN 'REJECTED' THEN 'REJECTED'::"TutorLinkStatus"
        WHEN 'SUSPENDED' THEN 'SUSPENDED'::"TutorLinkStatus"
        ELSE 'PENDING'::"TutorLinkStatus"
    END,
    'DIRECT'::"RegistrationLinkSource",
    u."approvedById",
    u."approvedAt",
    tp."createdAt",
    CURRENT_TIMESTAMP
FROM "TutorProfile" tp
JOIN "User" u ON u."id" = tp."userId"
ON CONFLICT ("tutorUserId", "organizationId") DO NOTHING;
