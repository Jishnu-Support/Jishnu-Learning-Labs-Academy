-- CreateEnum
CREATE TYPE "MockInterviewStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "LearningJourney" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "roleTrack" TEXT NOT NULL,
    "description" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningJourney_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningJourneyStep" (
    "id" TEXT NOT NULL,
    "journeyId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "stageLabel" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "prerequisite" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LearningJourneyStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CohortAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "maxScore" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CohortAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CohortSubmission" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "studentUserId" TEXT NOT NULL,
    "submissionText" TEXT NOT NULL,
    "score" INTEGER,
    "feedback" TEXT,
    "gradedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CohortSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillBadge" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "skillTag" TEXT NOT NULL,
    "verifyCode" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkillBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockInterview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentUserId" TEXT NOT NULL,
    "mentorUserId" TEXT,
    "targetRole" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "meetingUrl" TEXT,
    "status" "MockInterviewStatus" NOT NULL DEFAULT 'REQUESTED',
    "feedback" TEXT,
    "score" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MockInterview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LearningJourney_organizationId_published_createdAt_idx" ON "LearningJourney"("organizationId", "published", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningJourneyStep_journeyId_courseId_key" ON "LearningJourneyStep"("journeyId", "courseId");

-- CreateIndex
CREATE INDEX "LearningJourneyStep_journeyId_sortOrder_idx" ON "LearningJourneyStep"("journeyId", "sortOrder");

-- CreateIndex
CREATE INDEX "CohortAssignment_organizationId_courseId_dueAt_idx" ON "CohortAssignment"("organizationId", "courseId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "CohortSubmission_assignmentId_studentUserId_key" ON "CohortSubmission"("assignmentId", "studentUserId");

-- CreateIndex
CREATE INDEX "CohortSubmission_organizationId_assignmentId_idx" ON "CohortSubmission"("organizationId", "assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "SkillBadge_verifyCode_key" ON "SkillBadge"("verifyCode");

-- CreateIndex
CREATE INDEX "SkillBadge_organizationId_studentUserId_issuedAt_idx" ON "SkillBadge"("organizationId", "studentUserId", "issuedAt");

-- CreateIndex
CREATE INDEX "MockInterview_organizationId_studentUserId_scheduledFor_idx" ON "MockInterview"("organizationId", "studentUserId", "scheduledFor");

-- AddForeignKey
ALTER TABLE "LearningJourney" ADD CONSTRAINT "LearningJourney_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningJourneyStep" ADD CONSTRAINT "LearningJourneyStep_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "LearningJourney"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningJourneyStep" ADD CONSTRAINT "LearningJourneyStep_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortAssignment" ADD CONSTRAINT "CohortAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortAssignment" ADD CONSTRAINT "CohortAssignment_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortSubmission" ADD CONSTRAINT "CohortSubmission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortSubmission" ADD CONSTRAINT "CohortSubmission_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CohortAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortSubmission" ADD CONSTRAINT "CohortSubmission_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBadge" ADD CONSTRAINT "SkillBadge_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBadge" ADD CONSTRAINT "SkillBadge_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockInterview" ADD CONSTRAINT "MockInterview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockInterview" ADD CONSTRAINT "MockInterview_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockInterview" ADD CONSTRAINT "MockInterview_mentorUserId_fkey" FOREIGN KEY ("mentorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
