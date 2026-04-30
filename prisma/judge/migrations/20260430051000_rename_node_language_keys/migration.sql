UPDATE "JudgeExecution"
SET "languageKey" = 'node22'
WHERE "languageKey" = 'javascript';

UPDATE "JudgeExecution"
SET "languageKey" = 'typescript-node22'
WHERE "languageKey" = 'typescript';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'javascript';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'typescript';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'javascript';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"typescript-node22"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'typescript';
