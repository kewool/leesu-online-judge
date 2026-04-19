CREATE TEMP TABLE "_loj_judge_execution_case_index_shift" ON COMMIT DROP AS
SELECT "batchId", "stage"
FROM "JudgeExecution"
GROUP BY "batchId", "stage"
HAVING
  MIN("caseIndex") = 1
  AND MAX("caseIndex") = COUNT(*)::int
  AND COUNT(*) = COUNT(DISTINCT "caseIndex");

UPDATE "JudgeExecution" AS execution
SET "caseIndex" = execution."caseIndex" + 100000
FROM "_loj_judge_execution_case_index_shift" AS affected
WHERE
  execution."batchId" = affected."batchId"
  AND execution."stage" = affected."stage";

UPDATE "JudgeExecution" AS execution
SET "caseIndex" = execution."caseIndex" - 100001
FROM "_loj_judge_execution_case_index_shift" AS affected
WHERE
  execution."batchId" = affected."batchId"
  AND execution."stage" = affected."stage"
  AND execution."caseIndex" >= 100001;
