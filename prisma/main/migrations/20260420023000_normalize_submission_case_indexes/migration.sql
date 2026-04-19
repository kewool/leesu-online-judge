CREATE TEMP TABLE "_loj_submission_case_index_shift" ON COMMIT DROP AS
SELECT "submissionId"
FROM "SubmissionCaseResult"
GROUP BY "submissionId"
HAVING
  MIN("caseIndex") = 1
  AND MAX("caseIndex") = COUNT(*)::int
  AND COUNT(*) = COUNT(DISTINCT "caseIndex");

UPDATE "SubmissionCaseResult"
SET "caseIndex" = "caseIndex" + 100000
WHERE "submissionId" IN (
  SELECT "submissionId"
  FROM "_loj_submission_case_index_shift"
);

UPDATE "SubmissionCaseResult"
SET "caseIndex" = "caseIndex" - 100001
WHERE
  "caseIndex" >= 100001
  AND "submissionId" IN (
    SELECT "submissionId"
    FROM "_loj_submission_case_index_shift"
  );
