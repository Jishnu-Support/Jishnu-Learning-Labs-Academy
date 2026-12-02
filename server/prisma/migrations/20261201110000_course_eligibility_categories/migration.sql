ALTER TABLE "Course"
  ADD COLUMN "eligibleLearnerCategories" "LearnerCategory"[] NOT NULL
  DEFAULT ARRAY['PROFESSIONAL'::"LearnerCategory"];

UPDATE "Course"
SET "eligibleLearnerCategories" = CASE
  WHEN "learnerCategory" = 'SCHOOL'::"LearnerCategory"
    THEN ARRAY['SCHOOL'::"LearnerCategory"]
  ELSE ARRAY['COLLEGE'::"LearnerCategory", 'PROFESSIONAL'::"LearnerCategory"]
END;
