UPDATE "User"
SET "preferredLanguage" = 'c17'
WHERE "preferredLanguage" = 'c';

UPDATE "Submission"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "JudgeAttempt"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "CheckerBuild"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "SubmissionSimilarityReview"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "SubmissionAutomationReview"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'c';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'c';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'c';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,language}' = 'c';
