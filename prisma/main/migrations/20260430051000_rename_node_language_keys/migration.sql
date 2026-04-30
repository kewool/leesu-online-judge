UPDATE "User"
SET "preferredLanguage" = 'node22'
WHERE "preferredLanguage" = 'javascript';

UPDATE "User"
SET "preferredLanguage" = 'typescript-node22'
WHERE "preferredLanguage" = 'typescript';

UPDATE "Submission"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "Submission"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "JudgeAttempt"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "JudgeAttempt"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "CheckerBuild"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "CheckerBuild"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "SubmissionSimilarityReview"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "SubmissionSimilarityReview"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "SubmissionAutomationReview"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "SubmissionAutomationReview"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'javascript';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'typescript';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'javascript';

UPDATE "ProblemJudgeRevision"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'typescript';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'javascript';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'typescript';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,language}' = 'javascript';

UPDATE "JudgeAttempt"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot" IS NOT NULL
  AND "manifestSnapshot"::jsonb #>> '{checker,language}' = 'typescript';
