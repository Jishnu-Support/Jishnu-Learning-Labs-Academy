CREATE TYPE "LibraryItemScope" AS ENUM ('ORGANIZATION', 'PLATFORM');

ALTER TABLE "LibraryItem"
  ADD COLUMN "scope" "LibraryItemScope" NOT NULL DEFAULT 'ORGANIZATION',
  ADD COLUMN "subject" TEXT,
  ADD COLUMN "renderedStorageKey" TEXT,
  ALTER COLUMN "organizationId" DROP NOT NULL;

ALTER TABLE "LibraryItem"
  ADD CONSTRAINT "LibraryItem_scope_owner_check"
  CHECK (
    ("scope" = 'ORGANIZATION' AND "organizationId" IS NOT NULL) OR
    ("scope" = 'PLATFORM' AND "organizationId" IS NULL AND "courseId" IS NULL)
  );

CREATE UNIQUE INDEX "Batch_organizationId_id_key" ON "Batch"("organizationId", "id");

ALTER TABLE "LibraryItem"
  DROP CONSTRAINT "LibraryItem_organizationId_createdById_fkey",
  ADD CONSTRAINT "LibraryItem_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SavedLibraryItem"
  DROP CONSTRAINT "SavedLibraryItem_organizationId_itemId_fkey",
  ADD CONSTRAINT "SavedLibraryItem_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "LibraryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "LibraryItem_scope_published_category_kind_updatedAt_idx"
  ON "LibraryItem"("scope", "published", "category", "kind", "updatedAt");

CREATE TABLE "LibraryItemCourseAssignment" (
  "organizationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryItemCourseAssignment_pkey" PRIMARY KEY ("organizationId", "itemId", "courseId")
);

CREATE TABLE "LibraryItemTutorAssignment" (
  "organizationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "tutorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryItemTutorAssignment_pkey" PRIMARY KEY ("organizationId", "itemId", "tutorId")
);

CREATE TABLE "LibraryItemBatchAssignment" (
  "organizationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryItemBatchAssignment_pkey" PRIMARY KEY ("organizationId", "itemId", "batchId")
);

CREATE INDEX "LibraryItemCourseAssignment_organizationId_courseId_idx"
  ON "LibraryItemCourseAssignment"("organizationId", "courseId");
CREATE INDEX "LibraryItemTutorAssignment_organizationId_tutorId_idx"
  ON "LibraryItemTutorAssignment"("organizationId", "tutorId");
CREATE INDEX "LibraryItemBatchAssignment_organizationId_batchId_idx"
  ON "LibraryItemBatchAssignment"("organizationId", "batchId");

ALTER TABLE "LibraryItemCourseAssignment"
  ADD CONSTRAINT "LibraryItemCourseAssignment_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemCourseAssignment_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "LibraryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemCourseAssignment_organizationId_courseId_fkey"
    FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryItemTutorAssignment"
  ADD CONSTRAINT "LibraryItemTutorAssignment_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemTutorAssignment_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "LibraryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemTutorAssignment_organizationId_tutorId_fkey"
    FOREIGN KEY ("organizationId", "tutorId") REFERENCES "User"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryItemBatchAssignment"
  ADD CONSTRAINT "LibraryItemBatchAssignment_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemBatchAssignment_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "LibraryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LibraryItemBatchAssignment_organizationId_batchId_fkey"
    FOREIGN KEY ("organizationId", "batchId") REFERENCES "Batch"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
