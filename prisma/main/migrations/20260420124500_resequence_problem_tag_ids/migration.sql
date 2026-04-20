-- Compact category ids so existing categories occupy 1..N and future inserts can
-- reuse the lowest available id through application-side allocation.

ALTER TABLE "ProblemTagOnProblem" DROP CONSTRAINT IF EXISTS "ProblemTagOnProblem_tagId_fkey";

UPDATE "ProblemTagOnProblem"
SET "tagId" = -"tagId"
WHERE "tagId" > 0;

UPDATE "ProblemTag"
SET "id" = -"id"
WHERE "id" > 0;

WITH ordered_tags AS (
  SELECT
    "id" AS "tempId",
    row_number() OVER (ORDER BY "createdAt" ASC, "name" ASC, (-"id") ASC)::integer AS "newId"
  FROM "ProblemTag"
)
UPDATE "ProblemTagOnProblem"
SET "tagId" = ordered_tags."newId"
FROM ordered_tags
WHERE "ProblemTagOnProblem"."tagId" = ordered_tags."tempId";

WITH ordered_tags AS (
  SELECT
    "id" AS "tempId",
    row_number() OVER (ORDER BY "createdAt" ASC, "name" ASC, (-"id") ASC)::integer AS "newId"
  FROM "ProblemTag"
)
UPDATE "ProblemTag"
SET "id" = ordered_tags."newId"
FROM ordered_tags
WHERE "ProblemTag"."id" = ordered_tags."tempId";

CREATE SEQUENCE IF NOT EXISTS "ProblemTag_id_seq";
ALTER SEQUENCE "ProblemTag_id_seq" OWNED BY "ProblemTag"."id";
ALTER TABLE "ProblemTag" ALTER COLUMN "id" SET DEFAULT nextval('"ProblemTag_id_seq"');
SELECT setval(
  '"ProblemTag_id_seq"',
  COALESCE((SELECT MAX("id") FROM "ProblemTag"), 0) + 1,
  false
);

ALTER TABLE "ProblemTagOnProblem"
  ADD CONSTRAINT "ProblemTagOnProblem_tagId_fkey"
  FOREIGN KEY ("tagId") REFERENCES "ProblemTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
