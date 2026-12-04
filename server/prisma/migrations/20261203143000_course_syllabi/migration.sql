CREATE TYPE "SyllabusStatus" AS ENUM ('DRAFT', 'PUBLISHED');

CREATE TABLE "CourseSyllabus" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" "SyllabusStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseSyllabus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseSyllabus_organizationId_courseId_key"
    ON "CourseSyllabus"("organizationId", "courseId");

CREATE INDEX "CourseSyllabus_organizationId_status_idx"
    ON "CourseSyllabus"("organizationId", "status");

ALTER TABLE "CourseSyllabus"
    ADD CONSTRAINT "CourseSyllabus_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourseSyllabus"
    ADD CONSTRAINT "CourseSyllabus_organizationId_courseId_fkey"
    FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
