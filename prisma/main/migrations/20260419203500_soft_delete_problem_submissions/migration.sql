ALTER TABLE "Problem"
ADD COLUMN "deletedAt" TIMESTAMP(3);

ALTER TABLE "Submission"
ADD COLUMN "problemNumberSnapshot" INTEGER,
ADD COLUMN "problemTitleSnapshot" TEXT;

UPDATE "Submission" s
SET
  "problemNumberSnapshot" = p."number",
  "problemTitleSnapshot" = p."title"
FROM "Problem" p
WHERE s."problemId" = p."id";

CREATE INDEX "Problem_deletedAt_idx" ON "Problem"("deletedAt");
