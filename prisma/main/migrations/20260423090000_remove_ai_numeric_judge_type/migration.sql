UPDATE "Problem"
SET "judgeType" = 'FASTRUNNER'
WHERE "judgeType" = 'AI_NUMERIC';

ALTER TABLE "Problem" ALTER COLUMN "judgeType" DROP DEFAULT;

CREATE TYPE "ProblemJudgeType_new" AS ENUM ('FASTRUNNER');

ALTER TABLE "Problem"
  ALTER COLUMN "judgeType" TYPE "ProblemJudgeType_new"
  USING ("judgeType"::text::"ProblemJudgeType_new");

DROP TYPE "ProblemJudgeType";

ALTER TYPE "ProblemJudgeType_new" RENAME TO "ProblemJudgeType";

ALTER TABLE "Problem" ALTER COLUMN "judgeType" SET DEFAULT 'FASTRUNNER';
