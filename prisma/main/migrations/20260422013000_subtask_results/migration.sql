-- CreateTable
CREATE TABLE "SubmissionSubtaskResult" (
    "submissionId" TEXT NOT NULL,
    "subtaskIndex" INTEGER NOT NULL,
    "title" TEXT,
    "verdict" "SubmissionVerdict" NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "maxScore" INTEGER NOT NULL,
    "caseIndexes" INTEGER[] DEFAULT ARRAY[]::INTEGER[],

    CONSTRAINT "SubmissionSubtaskResult_pkey" PRIMARY KEY ("submissionId", "subtaskIndex")
);

-- CreateTable
CREATE TABLE "JudgeAttemptSubtaskResult" (
    "attemptId" TEXT NOT NULL,
    "subtaskIndex" INTEGER NOT NULL,
    "title" TEXT,
    "verdict" "SubmissionVerdict" NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "maxScore" INTEGER NOT NULL,
    "caseIndexes" INTEGER[] DEFAULT ARRAY[]::INTEGER[],

    CONSTRAINT "JudgeAttemptSubtaskResult_pkey" PRIMARY KEY ("attemptId", "subtaskIndex")
);

-- Backfill legacy positive testcase scores as subtask rows so old score details are not lost before rejudge.
INSERT INTO "SubmissionSubtaskResult" (
    "submissionId",
    "subtaskIndex",
    "title",
    "verdict",
    "score",
    "maxScore",
    "caseIndexes"
)
SELECT
    "submissionId",
    "caseIndex",
    NULL,
    "verdict",
    "score",
    "score",
    ARRAY["caseIndex"]::INTEGER[]
FROM "SubmissionCaseResult"
WHERE "score" > 0
ON CONFLICT DO NOTHING;

INSERT INTO "JudgeAttemptSubtaskResult" (
    "attemptId",
    "subtaskIndex",
    "title",
    "verdict",
    "score",
    "maxScore",
    "caseIndexes"
)
SELECT
    "attemptId",
    "caseIndex",
    NULL,
    "verdict",
    "score",
    "score",
    ARRAY["caseIndex"]::INTEGER[]
FROM "JudgeAttemptCaseResult"
WHERE "score" > 0
ON CONFLICT DO NOTHING;

-- AddForeignKey
ALTER TABLE "SubmissionSubtaskResult" ADD CONSTRAINT "SubmissionSubtaskResult_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JudgeAttemptSubtaskResult" ADD CONSTRAINT "JudgeAttemptSubtaskResult_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "JudgeAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Drop legacy testcase score columns. Subtask score is the source of truth now.
ALTER TABLE "SubmissionCaseResult" DROP COLUMN "score";
ALTER TABLE "JudgeAttemptCaseResult" DROP COLUMN "score";
