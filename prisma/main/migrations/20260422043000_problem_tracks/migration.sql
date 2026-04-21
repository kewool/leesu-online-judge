-- CreateEnum
CREATE TYPE "ProblemTrack" AS ENUM ('ALGORITHM', 'AI_ML');

-- CreateEnum
CREATE TYPE "ProblemJudgeType" AS ENUM ('FASTRUNNER', 'AI_NUMERIC');

-- AlterTable
ALTER TABLE "Problem"
  ADD COLUMN "track" "ProblemTrack" NOT NULL DEFAULT 'ALGORITHM',
  ADD COLUMN "trackNumber" INTEGER,
  ADD COLUMN "judgeType" "ProblemJudgeType" NOT NULL DEFAULT 'FASTRUNNER';

-- Backfill existing algorithm problems to preserve their displayed numbers.
UPDATE "Problem"
SET "trackNumber" = "number"
WHERE "trackNumber" IS NULL;

-- Enforce track-local numbering after backfill.
ALTER TABLE "Problem" ALTER COLUMN "trackNumber" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Problem_track_deletedAt_idx" ON "Problem"("track", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Problem_track_trackNumber_key" ON "Problem"("track", "trackNumber");
