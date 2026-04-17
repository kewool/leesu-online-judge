-- CreateEnum
CREATE TYPE "JudgeBatchState" AS ENUM ('PENDING', 'DISPATCHING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "JudgeExecutionStage" AS ENUM ('PROGRAM', 'CHECKER');

-- CreateEnum
CREATE TYPE "JudgeExecutionState" AS ENUM ('PENDING', 'SENT', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "JudgeBatch" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "problemNumber" INTEGER NOT NULL,
    "strategy" TEXT NOT NULL,
    "state" "JudgeBatchState" NOT NULL DEFAULT 'PENDING',
    "pollAttempts" INTEGER NOT NULL DEFAULT 0,
    "callbackDelivered" BOOLEAN NOT NULL DEFAULT false,
    "manifestSnapshot" JSONB NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JudgeBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JudgeExecution" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "caseIndex" INTEGER NOT NULL,
    "stage" "JudgeExecutionStage" NOT NULL,
    "state" "JudgeExecutionState" NOT NULL DEFAULT 'PENDING',
    "languageKey" TEXT NOT NULL,
    "token" TEXT,
    "statusId" INTEGER,
    "statusDescription" TEXT,
    "sourceHash" TEXT,
    "stdinKey" TEXT,
    "expectedKey" TEXT,
    "actualOutputKey" TEXT,
    "additionalFilesKey" TEXT,
    "checkerMessage" TEXT,
    "stdout" TEXT,
    "stderr" TEXT,
    "compileOutput" TEXT,
    "timeSeconds" DOUBLE PRECISION,
    "memoryKb" INTEGER,
    "exitCode" INTEGER,
    "exitSignal" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JudgeExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JudgeCallbackEvent" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JudgeCallbackEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JudgeBatch_submissionId_key" ON "JudgeBatch"("submissionId");

-- CreateIndex
CREATE INDEX "JudgeBatch_state_createdAt_idx" ON "JudgeBatch"("state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "JudgeExecution_token_key" ON "JudgeExecution"("token");

-- CreateIndex
CREATE INDEX "JudgeExecution_state_updatedAt_idx" ON "JudgeExecution"("state", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "JudgeExecution_batchId_caseIndex_stage_key" ON "JudgeExecution"("batchId", "caseIndex", "stage");

-- CreateIndex
CREATE INDEX "JudgeCallbackEvent_token_createdAt_idx" ON "JudgeCallbackEvent"("token", "createdAt");

-- AddForeignKey
ALTER TABLE "JudgeExecution" ADD CONSTRAINT "JudgeExecution_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "JudgeBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

