CREATE TYPE "tutor_game_status" AS ENUM ('DRAFT', 'PUBLISHED');

CREATE TABLE "tutor_games" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "tutor_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "description" VARCHAR(500),
    "status" "tutor_game_status" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tutor_games_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "tutor_games_organization_id_tutor_id_status_created_at_idx"
    ON "tutor_games"("organization_id", "tutor_id", "status", "created_at");
CREATE INDEX "tutor_games_organization_id_course_id_status_idx"
    ON "tutor_games"("organization_id", "course_id", "status");

ALTER TABLE "tutor_games"
    ADD CONSTRAINT "tutor_games_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tutor_games"
    ADD CONSTRAINT "tutor_games_organization_id_tutor_id_fkey"
    FOREIGN KEY ("organization_id", "tutor_id") REFERENCES "User"("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tutor_games"
    ADD CONSTRAINT "tutor_games_organization_id_course_id_fkey"
    FOREIGN KEY ("organization_id", "course_id") REFERENCES "Course"("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
