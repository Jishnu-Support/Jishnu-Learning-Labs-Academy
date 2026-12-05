ALTER TABLE "Course"
ADD COLUMN "catalogSourceId" TEXT;

CREATE INDEX "Course_catalogSourceId_idx"
ON "Course"("catalogSourceId");

ALTER TABLE "Course"
ADD CONSTRAINT "Course_catalogSourceId_fkey"
FOREIGN KEY ("catalogSourceId") REFERENCES "Course"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
