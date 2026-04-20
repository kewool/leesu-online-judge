-- CreateEnum
CREATE TYPE "RejudgeTaskItemStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "RejudgeTask" ADD COLUMN "targetCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RejudgeTask" ADD COLUMN "completedCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RejudgeTask" ADD COLUMN "failedCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RejudgeTask" ADD COLUMN "errorMessage" TEXT;

-- CreateTable
CREATE TABLE "RejudgeTaskItem" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "status" "RejudgeTaskItemStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "RejudgeTaskItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RejudgeTaskItem_taskId_submissionId_key" ON "RejudgeTaskItem"("taskId", "submissionId");

-- CreateIndex
CREATE INDEX "RejudgeTaskItem_status_createdAt_idx" ON "RejudgeTaskItem"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RejudgeTaskItem_submissionId_createdAt_idx" ON "RejudgeTaskItem"("submissionId", "createdAt");

-- AddForeignKey
ALTER TABLE "RejudgeTaskItem" ADD CONSTRAINT "RejudgeTaskItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "RejudgeTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RejudgeTaskItem" ADD CONSTRAINT "RejudgeTaskItem_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
