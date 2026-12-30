-- AlterTable
ALTER TABLE "Organization"
ADD COLUMN "seatLimit" INTEGER,
ADD COLUMN "ssoEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "ssoProvider" TEXT;

-- CreateTable
CREATE TABLE "ParentStudentLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentUserId" TEXT NOT NULL,
    "parentName" TEXT NOT NULL,
    "parentEmail" TEXT NOT NULL,
    "accessCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParentStudentLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ParentStudentLink_accessCode_key" ON "ParentStudentLink"("accessCode");

-- CreateIndex
CREATE UNIQUE INDEX "ParentStudentLink_organizationId_studentUserId_parentEmail_key" ON "ParentStudentLink"("organizationId", "studentUserId", "parentEmail");

-- CreateIndex
CREATE INDEX "ParentStudentLink_organizationId_studentUserId_idx" ON "ParentStudentLink"("organizationId", "studentUserId");

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
