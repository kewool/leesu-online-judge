ALTER TABLE "GroupPractice"
  ADD COLUMN "closedAt" TIMESTAMP(3),
  ADD COLUMN "closedByUserId" TEXT,
  ALTER COLUMN "freshSolveRequired" SET DEFAULT true;

ALTER TABLE "GroupAssignment"
  ADD COLUMN "lateUntil" TIMESTAMP(3),
  ADD COLUMN "closedAt" TIMESTAMP(3),
  ADD COLUMN "closedByUserId" TEXT,
  ALTER COLUMN "freshSolveRequired" SET DEFAULT true;
