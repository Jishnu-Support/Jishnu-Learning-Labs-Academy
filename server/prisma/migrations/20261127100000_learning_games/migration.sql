CREATE TABLE "LearningGame" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "skillTags" TEXT[] NOT NULL,
    "courseCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "icon" TEXT NOT NULL,
    "embeddable" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LearningGame_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LearningGameProgress" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LearningGameProgress_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LearningGame_organizationId_isActive_sortOrder_idx"
    ON "LearningGame"("organizationId", "isActive", "sortOrder");
CREATE INDEX "LearningGame_createdById_idx"
    ON "LearningGame"("createdById");
CREATE UNIQUE INDEX "LearningGameProgress_organizationId_studentId_gameId_key"
    ON "LearningGameProgress"("organizationId", "studentId", "gameId");
CREATE INDEX "LearningGameProgress_organizationId_gameId_idx"
    ON "LearningGameProgress"("organizationId", "gameId");

ALTER TABLE "LearningGame"
    ADD CONSTRAINT "LearningGame_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LearningGame"
    ADD CONSTRAINT "LearningGame_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LearningGameProgress"
    ADD CONSTRAINT "LearningGameProgress_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LearningGameProgress"
    ADD CONSTRAINT "LearningGameProgress_organizationId_studentId_fkey"
    FOREIGN KEY ("organizationId", "studentId") REFERENCES "User"("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LearningGameProgress"
    ADD CONSTRAINT "LearningGameProgress_gameId_fkey"
    FOREIGN KEY ("gameId") REFERENCES "LearningGame"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
