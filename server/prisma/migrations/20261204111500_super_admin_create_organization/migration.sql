ALTER TABLE "Organization"
ADD COLUMN "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN "profileCompleted" BOOLEAN NOT NULL DEFAULT true;
