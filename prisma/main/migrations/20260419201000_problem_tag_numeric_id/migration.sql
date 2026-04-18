ALTER TABLE "ProblemTagOnProblem" DROP CONSTRAINT IF EXISTS "ProblemTagOnProblem_tagId_fkey";
ALTER TABLE "ProblemTagOnProblem" DROP CONSTRAINT IF EXISTS "ProblemTagOnProblem_pkey";
ALTER TABLE "ProblemTag" DROP CONSTRAINT IF EXISTS "ProblemTag_pkey";

CREATE SEQUENCE IF NOT EXISTS "ProblemTag_id_seq";

ALTER TABLE "ProblemTag" ADD COLUMN "id_int" INTEGER;

WITH ordered_tags AS (
  SELECT
    "id" AS "oldId",
    row_number() OVER (ORDER BY "createdAt" ASC, "name" ASC, "id" ASC)::integer AS "newId"
  FROM "ProblemTag"
)
UPDATE "ProblemTag"
SET "id_int" = ordered_tags."newId"
FROM ordered_tags
WHERE "ProblemTag"."id" = ordered_tags."oldId";

ALTER TABLE "ProblemTag" ALTER COLUMN "id_int" SET NOT NULL;

ALTER TABLE "ProblemTagOnProblem" ADD COLUMN "tagId_int" INTEGER;

UPDATE "ProblemTagOnProblem"
SET "tagId_int" = "ProblemTag"."id_int"
FROM "ProblemTag"
WHERE "ProblemTagOnProblem"."tagId" = "ProblemTag"."id";

ALTER TABLE "ProblemTagOnProblem" ALTER COLUMN "tagId_int" SET NOT NULL;

ALTER TABLE "ProblemTagOnProblem" DROP COLUMN "tagId";
ALTER TABLE "ProblemTag" DROP COLUMN "id";

ALTER TABLE "ProblemTag" RENAME COLUMN "id_int" TO "id";
ALTER TABLE "ProblemTagOnProblem" RENAME COLUMN "tagId_int" TO "tagId";

ALTER SEQUENCE "ProblemTag_id_seq" OWNED BY "ProblemTag"."id";
ALTER TABLE "ProblemTag" ALTER COLUMN "id" SET DEFAULT nextval('"ProblemTag_id_seq"');
SELECT setval(
  '"ProblemTag_id_seq"',
  COALESCE((SELECT MAX("id") FROM "ProblemTag"), 0) + 1,
  false
);

ALTER TABLE "ProblemTag" ADD CONSTRAINT "ProblemTag_pkey" PRIMARY KEY ("id");
ALTER TABLE "ProblemTagOnProblem" ADD CONSTRAINT "ProblemTagOnProblem_pkey" PRIMARY KEY ("problemId", "tagId");
ALTER TABLE "ProblemTagOnProblem"
  ADD CONSTRAINT "ProblemTagOnProblem_tagId_fkey"
  FOREIGN KEY ("tagId") REFERENCES "ProblemTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
