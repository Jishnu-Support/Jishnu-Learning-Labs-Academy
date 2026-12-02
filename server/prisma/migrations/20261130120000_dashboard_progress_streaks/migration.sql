CREATE TABLE "user_activity_days" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "organization_id" TEXT,
    "activity_date" DATE NOT NULL,
    "activity_count" INTEGER NOT NULL DEFAULT 0,
    "login_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "user_activity_days_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_activity_days_user_id_activity_date_key"
    ON "user_activity_days"("user_id", "activity_date");
CREATE INDEX "user_activity_days_organization_id_role_activity_date_idx"
    ON "user_activity_days"("organization_id", "role", "activity_date");

ALTER TABLE "user_activity_days"
    ADD CONSTRAINT "user_activity_days_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_activity_days"
    ADD CONSTRAINT "user_activity_days_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
