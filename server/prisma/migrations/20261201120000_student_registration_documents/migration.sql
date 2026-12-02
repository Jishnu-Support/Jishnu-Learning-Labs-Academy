CREATE TYPE "StudentGender" AS ENUM ('MALE', 'FEMALE');

CREATE TYPE "StudentProfessionalRole" AS ENUM ('EMPLOYEE', 'ENTREPRENEUR', 'HOMEMAKER');

CREATE TYPE "StudentRegistrationDocumentType" AS ENUM (
    'AADHAAR_CARD',
    'SCHOOL_10TH_MARKSHEET',
    'SCHOOL_COURSE_CERTIFICATE',
    'SCHOOL_STUDENT_ID_CARD',
    'COLLEGE_12TH_MARKSHEET',
    'COLLEGE_ID_CARD',
    'PROFESSIONAL_10TH_CERTIFICATE',
    'PROFESSIONAL_12TH_CERTIFICATE',
    'PROFESSIONAL_DEGREE_CERTIFICATE'
);

ALTER TABLE "StudentProfile"
ADD COLUMN "gender" "StudentGender",
ADD COLUMN "registerNumber" TEXT,
ADD COLUMN "collegeName" TEXT,
ADD COLUMN "pursuingYear" TEXT,
ADD COLUMN "passedOutYear" INTEGER,
ADD COLUMN "professionalRole" "StudentProfessionalRole",
ADD COLUMN "organizationName" TEXT;

CREATE UNIQUE INDEX "StudentProfile_organizationId_id_key" ON "StudentProfile"("organizationId", "id");
CREATE UNIQUE INDEX "StudentProfile_organizationId_collegeName_registerNumber_key" ON "StudentProfile"("organizationId", "collegeName", "registerNumber");

CREATE TABLE "StudentRegistrationDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentProfileId" TEXT NOT NULL,
    "type" "StudentRegistrationDocumentType" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentRegistrationDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentRegistrationDocument_storageKey_key" ON "StudentRegistrationDocument"("storageKey");
CREATE UNIQUE INDEX "StudentRegistrationDocument_organizationId_studentProfileId_key"
ON "StudentRegistrationDocument"("organizationId", "studentProfileId", "type");
CREATE INDEX "StudentRegistrationDocument_organizationId_studentProfileId_idx"
ON "StudentRegistrationDocument"("organizationId", "studentProfileId", "createdAt");

ALTER TABLE "StudentRegistrationDocument"
ADD CONSTRAINT "StudentRegistrationDocument_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StudentRegistrationDocument"
ADD CONSTRAINT "StudentRegistrationDocument_organizationId_studentProfileI_fkey"
FOREIGN KEY ("organizationId", "studentProfileId")
REFERENCES "StudentProfile"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
