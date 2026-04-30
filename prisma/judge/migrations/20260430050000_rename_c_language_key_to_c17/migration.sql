UPDATE "JudgeExecution"
SET "languageKey" = 'c17'
WHERE "languageKey" = 'c';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,languageKey}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,languageKey}' = 'c';

UPDATE "JudgeBatch"
SET "manifestSnapshot" = jsonb_set(
  "manifestSnapshot"::jsonb,
  '{checker,language}',
  '"c17"'::jsonb,
  false
)
WHERE "manifestSnapshot"::jsonb #>> '{checker,language}' = 'c';
