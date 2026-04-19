ALTER TABLE "Problem"
ADD COLUMN "domjudgeProblemId" TEXT,
ADD COLUMN "domjudgeSyncHash" TEXT,
ADD COLUMN "domjudgeSyncedAt" TIMESTAMP(3),
ADD COLUMN "domjudgeSyncError" TEXT;
