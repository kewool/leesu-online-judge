-- CreateEnum
CREATE TYPE "JudgeAttemptKind" AS ENUM ('INITIAL', 'REJUDGE');

-- CreateEnum
CREATE TYPE "JudgeAttemptStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN "currentJudgeAttemptId" TEXT;

-- CreateTable
CREATE TABLE "JudgeAttempt" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "kind" "JudgeAttemptKind" NOT NULL,
    "status" "JudgeAttemptStatus" NOT NULL DEFAULT 'RUNNING',
    "verdict" "SubmissionVerdict",
    "score" INTEGER,
    "runtimeMs" DOUBLE PRECISION,
    "memoryKb" INTEGER,
    "compilerOutput" TEXT,
    "stdoutPreview" TEXT,
    "stderrPreview" TEXT,
    "judgeBackend" VARCHAR(64),
    "judgeBatchId" TEXT,
    "rejudgeTaskId" TEXT,
    "triggeredById" TEXT,
    "reason" TEXT,
    "problemNumber" INTEGER,
    "languageKey" VARCHAR(32) NOT NULL,
    "sourceHash" VARCHAR(64),
    "judgeFingerprint" VARCHAR(64),
    "manifestSnapshot" JSONB,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JudgeAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JudgeAttemptCaseResult" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "caseIndex" INTEGER NOT NULL,
    "verdict" "SubmissionVerdict" NOT NULL,
    "runtimeMs" DOUBLE PRECISION,
    "memoryKb" INTEGER,
    "score" INTEGER NOT NULL DEFAULT 0,
    "stdoutPreview" TEXT,
    "stderrPreview" TEXT,
    "checkerMessage" TEXT,
    "compilerOutput" TEXT,

    CONSTRAINT "JudgeAttemptCaseResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Submission_currentJudgeAttemptId_key" ON "Submission"("currentJudgeAttemptId");

-- CreateIndex
CREATE UNIQUE INDEX "JudgeAttempt_submissionId_attemptNumber_key" ON "JudgeAttempt"("submissionId", "attemptNumber");

-- CreateIndex
CREATE INDEX "JudgeAttempt_submissionId_createdAt_idx" ON "JudgeAttempt"("submissionId", "createdAt");

-- CreateIndex
CREATE INDEX "JudgeAttempt_rejudgeTaskId_createdAt_idx" ON "JudgeAttempt"("rejudgeTaskId", "createdAt");

-- CreateIndex
CREATE INDEX "JudgeAttempt_status_createdAt_idx" ON "JudgeAttempt"("status", "createdAt");

-- CreateIndex
CREATE INDEX "JudgeAttempt_judgeBatchId_idx" ON "JudgeAttempt"("judgeBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "JudgeAttemptCaseResult_attemptId_caseIndex_key" ON "JudgeAttemptCaseResult"("attemptId", "caseIndex");

-- CreateIndex
CREATE INDEX "JudgeAttemptCaseResult_attemptId_caseIndex_idx" ON "JudgeAttemptCaseResult"("attemptId", "caseIndex");

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_currentJudgeAttemptId_fkey" FOREIGN KEY ("currentJudgeAttemptId") REFERENCES "JudgeAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JudgeAttempt" ADD CONSTRAINT "JudgeAttempt_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JudgeAttempt" ADD CONSTRAINT "JudgeAttempt_rejudgeTaskId_fkey" FOREIGN KEY ("rejudgeTaskId") REFERENCES "RejudgeTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JudgeAttempt" ADD CONSTRAINT "JudgeAttempt_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JudgeAttemptCaseResult" ADD CONSTRAINT "JudgeAttemptCaseResult_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "JudgeAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
