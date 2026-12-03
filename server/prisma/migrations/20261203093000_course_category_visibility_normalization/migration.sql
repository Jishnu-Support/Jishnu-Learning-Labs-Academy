-- Preserve existing course records and ownership. Normalize each course to the
-- registration learner category that owns it.
UPDATE "Course"
SET "eligibleLearnerCategories" = ARRAY["learnerCategory"]
WHERE "eligibleLearnerCategories" IS DISTINCT FROM ARRAY["learnerCategory"];

-- Registration-Customize courses that were created as drafts should become
-- published so they are visible to eligible students.
UPDATE "Course" course
SET "status" = 'PUBLISHED'
FROM "RegistrationCourseVisibility" visibility
WHERE visibility."courseId" = course."id"
  AND visibility."enabled" = true
  AND course."status" = 'DRAFT';

-- Infer legacy student categories from their latest active/completed enrollment
-- when the profile has no category. Profiles with no enrollment remain unchanged.
UPDATE "StudentProfile" profile
SET "learnerCategory" = inferred."learnerCategory"
FROM (
  SELECT DISTINCT ON (enrollment."studentId")
    enrollment."organizationId",
    enrollment."studentId",
    course."learnerCategory"
  FROM "Enrollment" enrollment
  JOIN "Course" course
    ON course."organizationId" = enrollment."organizationId"
   AND course."id" = enrollment."courseId"
  WHERE enrollment."status" IN ('ACTIVE', 'COMPLETED')
  ORDER BY enrollment."studentId", enrollment."enrolledAt" DESC
) inferred
WHERE profile."organizationId" = inferred."organizationId"
  AND profile."userId" = inferred."studentId"
  AND profile."learnerCategory" IS NULL;
