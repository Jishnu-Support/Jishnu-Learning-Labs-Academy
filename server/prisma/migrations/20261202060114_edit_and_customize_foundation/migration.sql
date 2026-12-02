-- CreateEnum
CREATE TYPE "RegistrationFieldType" AS ENUM ('SHORT_TEXT', 'LONG_TEXT', 'EMAIL', 'PHONE', 'NUMBER', 'DROPDOWN', 'RADIO', 'CHECKBOX', 'DATE', 'FILE_UPLOAD');

-- CreateEnum
CREATE TYPE "CustomizationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CourseAdvertisementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'EXPIRED', 'UNPUBLISHED');

-- CreateEnum
CREATE TYPE "CourseAdvertisementOfferType" AS ENUM ('SPECIAL_COURSE_OFFER', 'LIMITED_TIME_DISCOUNT', 'NEW_COURSE_LAUNCH', 'EARLY_BIRD_OFFER', 'PROMOTIONAL_ANNOUNCEMENT');

-- CreateEnum
CREATE TYPE "CourseAdvertisementAudience" AS ENUM ('ALL', 'SCHOOL', 'COLLEGE', 'PROFESSIONAL');

-- CreateTable
CREATE TABLE "RegistrationFieldDefinition" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "placeholder" TEXT NOT NULL DEFAULT '',
    "type" "RegistrationFieldType" NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "learnerCategory" "LearnerCategory",
    "status" "CustomizationStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationFieldDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentRegistrationFieldValue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentProfileId" TEXT NOT NULL,
    "fieldDefinitionId" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentRegistrationFieldValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationCourseVisibility" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "learnerCategory" "LearnerCategory" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationCourseVisibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseAdvertisement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "courseId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "fullDescription" TEXT NOT NULL DEFAULT '',
    "bannerStorageKey" TEXT,
    "bannerOriginalName" TEXT,
    "offerType" "CourseAdvertisementOfferType" NOT NULL,
    "originalPrice" DECIMAL(12,2),
    "offerPrice" DECIMAL(12,2),
    "discountPercent" INTEGER,
    "startAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "audience" "CourseAdvertisementAudience" NOT NULL DEFAULT 'ALL',
    "ctaText" TEXT NOT NULL DEFAULT 'View Course',
    "status" "CourseAdvertisementStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseAdvertisement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistrationFieldDefinition_organizationId_learnerCategory__idx" ON "RegistrationFieldDefinition"("organizationId", "learnerCategory", "status", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationFieldDefinition_organizationId_key_key" ON "RegistrationFieldDefinition"("organizationId", "key");

-- CreateIndex
CREATE INDEX "StudentRegistrationFieldValue_organizationId_fieldDefinitio_idx" ON "StudentRegistrationFieldValue"("organizationId", "fieldDefinitionId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentRegistrationFieldValue_organizationId_studentProfile_key" ON "StudentRegistrationFieldValue"("organizationId", "studentProfileId", "fieldDefinitionId");

-- CreateIndex
CREATE INDEX "RegistrationCourseVisibility_organizationId_learnerCategory_idx" ON "RegistrationCourseVisibility"("organizationId", "learnerCategory", "enabled", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationCourseVisibility_organizationId_courseId_learne_key" ON "RegistrationCourseVisibility"("organizationId", "courseId", "learnerCategory");

-- CreateIndex
CREATE INDEX "CourseAdvertisement_organizationId_status_audience_startAt__idx" ON "CourseAdvertisement"("organizationId", "status", "audience", "startAt", "expiresAt");

-- CreateIndex
CREATE INDEX "CourseAdvertisement_organizationId_courseId_status_idx" ON "CourseAdvertisement"("organizationId", "courseId", "status");

-- AddForeignKey
ALTER TABLE "RegistrationFieldDefinition" ADD CONSTRAINT "RegistrationFieldDefinition_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationFieldDefinition" ADD CONSTRAINT "RegistrationFieldDefinition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentRegistrationFieldValue" ADD CONSTRAINT "StudentRegistrationFieldValue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentRegistrationFieldValue" ADD CONSTRAINT "StudentRegistrationFieldValue_organizationId_studentProfil_fkey" FOREIGN KEY ("organizationId", "studentProfileId") REFERENCES "StudentProfile"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentRegistrationFieldValue" ADD CONSTRAINT "StudentRegistrationFieldValue_fieldDefinitionId_fkey" FOREIGN KEY ("fieldDefinitionId") REFERENCES "RegistrationFieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationCourseVisibility" ADD CONSTRAINT "RegistrationCourseVisibility_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationCourseVisibility" ADD CONSTRAINT "RegistrationCourseVisibility_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseAdvertisement" ADD CONSTRAINT "CourseAdvertisement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseAdvertisement" ADD CONSTRAINT "CourseAdvertisement_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseAdvertisement" ADD CONSTRAINT "CourseAdvertisement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
