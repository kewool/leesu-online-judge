-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'MODERATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "ProblemVisibility" AS ENUM ('DRAFT', 'PUBLIC');

-- CreateEnum
CREATE TYPE "ProblemJudgeDataStatus" AS ENUM ('EMPTY', 'READY');

-- CreateEnum
CREATE TYPE "ProblemVerificationStatus" AS ENUM ('PENDING', 'VERIFIED');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "SubmissionVerdict" AS ENUM ('PENDING', 'RUNNING', 'ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILATION_ERROR', 'OUTPUT_LIMIT_EXCEEDED', 'PRESENTATION_ERROR', 'SYSTEM_ERROR', 'PARTIAL');

-- CreateEnum
CREATE TYPE "ContestVisibility" AS ENUM ('PUBLIC', 'PRIVATE', 'GROUP_ONLY');

-- CreateEnum
CREATE TYPE "ContestStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'RUNNING', 'FROZEN', 'FINISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ParticipationStatus" AS ENUM ('REGISTERED', 'ACTIVE', 'FINISHED', 'DISQUALIFIED');

-- CreateEnum
CREATE TYPE "GroupVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "GroupRole" AS ENUM ('OWNER', 'MANAGER', 'MEMBER');

-- CreateEnum
CREATE TYPE "BoardScope" AS ENUM ('GLOBAL', 'GROUP', 'CONTEST');

-- CreateEnum
CREATE TYPE "BoardKind" AS ENUM ('GENERAL', 'NOTICE', 'TIPS', 'QNA');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('SUBMISSION', 'CONTEST', 'GROUP', 'POST', 'SYSTEM');

-- CreateEnum
CREATE TYPE "WorkbookVisibility" AS ENUM ('PUBLIC', 'PRIVATE', 'GROUP_ONLY');

-- CreateEnum
CREATE TYPE "RejudgeTaskStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "JudgeStrategy" AS ENUM ('STANDARD', 'SPECIAL', 'INTERACTIVE');

-- CreateEnum
CREATE TYPE "DuelMatchStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubmissionSimilarityReviewStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "SubmissionAutomationReviewStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "SubmissionAutomationRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "accountBlocked" BOOLEAN NOT NULL DEFAULT false,
    "accountBlockedUntil" TIMESTAMP(3),
    "accountBlockedReason" TEXT,
    "boardBlocked" BOOLEAN NOT NULL DEFAULT false,
    "boardBlockedUntil" TIMESTAMP(3),
    "boardBlockedReason" TEXT,
    "submissionBlocked" BOOLEAN NOT NULL DEFAULT false,
    "submissionBlockedUntil" TIMESTAMP(3),
    "submissionBlockedReason" TEXT,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "avatarKey" TEXT,
    "school" TEXT,
    "countryCode" VARCHAR(2),
    "rating" INTEGER NOT NULL DEFAULT 0,
    "duelRating" INTEGER NOT NULL DEFAULT 1000,
    "duelWins" INTEGER NOT NULL DEFAULT 0,
    "duelLosses" INTEGER NOT NULL DEFAULT 0,
    "duelDraws" INTEGER NOT NULL DEFAULT 0,
    "solvedCount" INTEGER NOT NULL DEFAULT 0,
    "submissionCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "locale" TEXT NOT NULL DEFAULT 'ko',
    "preferredLanguage" TEXT NOT NULL DEFAULT 'python3',
    "emailNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "submissionAlertsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Problem" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "difficulty" INTEGER,
    "visibility" "ProblemVisibility" NOT NULL DEFAULT 'DRAFT',
    "judgeDataStatus" "ProblemJudgeDataStatus" NOT NULL DEFAULT 'EMPTY',
    "verificationStatus" "ProblemVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verificationRequiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "verifiedSubmissionId" TEXT,
    "judgeStrategy" "JudgeStrategy" NOT NULL DEFAULT 'STANDARD',
    "summary" TEXT,
    "statementMd" TEXT NOT NULL,
    "inputSpecMd" TEXT NOT NULL,
    "outputSpecMd" TEXT NOT NULL,
    "constraintMd" TEXT,
    "constraints" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "examplesJson" JSONB,
    "hintMd" TEXT,
    "source" TEXT,
    "timeLimitMs" INTEGER NOT NULL,
    "memoryLimitKb" INTEGER NOT NULL,
    "outputLimitKb" INTEGER NOT NULL DEFAULT 1024,
    "submissionCooldownSec" INTEGER NOT NULL DEFAULT 3,
    "duelEligible" BOOLEAN NOT NULL DEFAULT true,
    "bundleManifestKey" TEXT NOT NULL,
    "testcaseBundleKey" TEXT NOT NULL,
    "assetPrefix" TEXT,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "submissionCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Problem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuelQueueEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "duelRatingSnapshot" INTEGER NOT NULL,
    "standardScoreSnapshot" INTEGER NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuelQueueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuelMatch" (
    "id" TEXT NOT NULL,
    "status" "DuelMatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "playerAId" TEXT NOT NULL,
    "playerBId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "playerAStandardScore" INTEGER NOT NULL,
    "playerBStandardScore" INTEGER NOT NULL,
    "playerARatingBefore" INTEGER NOT NULL,
    "playerBRatingBefore" INTEGER NOT NULL,
    "playerARatingAfter" INTEGER,
    "playerBRatingAfter" INTEGER,
    "ratingDeltaA" INTEGER,
    "ratingDeltaB" INTEGER,
    "winnerId" TEXT,
    "loserId" TEXT,
    "isDraw" BOOLEAN NOT NULL DEFAULT false,
    "drawRequestedByA" BOOLEAN NOT NULL DEFAULT false,
    "drawRequestedByB" BOOLEAN NOT NULL DEFAULT false,
    "problemDifficultySnapshot" INTEGER NOT NULL,
    "problemScoreSnapshot" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "DuelMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemDifficultyVote" (
    "userId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "tierIndex" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProblemDifficultyVote_pkey" PRIMARY KEY ("userId","problemId")
);

-- CreateTable
CREATE TABLE "ProblemBookmark" (
    "userId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemBookmark_pkey" PRIMARY KEY ("userId","problemId")
);

-- CreateTable
CREATE TABLE "ProblemTag" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#265CFF',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemTagOnProblem" (
    "problemId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "ProblemTagOnProblem_pkey" PRIMARY KEY ("problemId","tagId")
);

-- CreateTable
CREATE TABLE "Contest" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "descriptionMd" TEXT NOT NULL,
    "visibility" "ContestVisibility" NOT NULL DEFAULT 'PUBLIC',
    "status" "ContestStatus" NOT NULL DEFAULT 'DRAFT',
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "freezeAt" TIMESTAMP(3),
    "leaderboardSize" INTEGER NOT NULL DEFAULT 100,
    "rulesJson" JSONB,
    "hostId" TEXT NOT NULL,
    "groupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContestProblem" (
    "contestId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 100,
    "code" TEXT NOT NULL,

    CONSTRAINT "ContestProblem_pkey" PRIMARY KEY ("contestId","problemId")
);

-- CreateTable
CREATE TABLE "ContestParticipant" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "ParticipationStatus" NOT NULL DEFAULT 'REGISTERED',
    "totalScore" INTEGER NOT NULL DEFAULT 0,
    "penalty" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSubmissionAt" TIMESTAMP(3),

    CONSTRAINT "ContestParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Group" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "visibility" "GroupVisibility" NOT NULL DEFAULT 'PUBLIC',
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "GroupRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupMember_pkey" PRIMARY KEY ("groupId","userId")
);

-- CreateTable
CREATE TABLE "Workbook" (
    "id" TEXT NOT NULL,
    "publicId" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "visibility" "WorkbookVisibility" NOT NULL DEFAULT 'PUBLIC',
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "ownerId" TEXT NOT NULL,
    "groupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workbook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkbookProblem" (
    "workbookId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "WorkbookProblem_pkey" PRIMARY KEY ("workbookId","problemId")
);

-- CreateTable
CREATE TABLE "WorkbookLike" (
    "workbookId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkbookLike_pkey" PRIMARY KEY ("workbookId","userId")
);

-- CreateTable
CREATE TABLE "Board" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "BoardKind" NOT NULL DEFAULT 'GENERAL',
    "scope" "BoardScope" NOT NULL DEFAULT 'GLOBAL',
    "groupId" TEXT,
    "contestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Board_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "problemId" TEXT,
    "title" TEXT NOT NULL,
    "contentMd" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "contentMd" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "contentMd" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProblemNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "contestId" TEXT,
    "sourceHash" VARCHAR(64),
    "judgeFingerprint" VARCHAR(64),
    "sourceStorageKey" TEXT NOT NULL,
    "sourceLength" INTEGER NOT NULL DEFAULT 0,
    "languageKey" TEXT NOT NULL,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'QUEUED',
    "verdict" "SubmissionVerdict" NOT NULL DEFAULT 'PENDING',
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER NOT NULL DEFAULT 0,
    "runtimeMs" DOUBLE PRECISION,
    "memoryKb" INTEGER,
    "compilerOutput" TEXT,
    "stdoutPreview" TEXT,
    "stderrPreview" TEXT,
    "judgeBatchId" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmissionCaseResult" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "caseIndex" INTEGER NOT NULL,
    "verdict" "SubmissionVerdict" NOT NULL,
    "runtimeMs" DOUBLE PRECISION,
    "memoryKb" INTEGER,
    "score" INTEGER NOT NULL DEFAULT 0,
    "stdoutPreview" TEXT,
    "stderrPreview" TEXT,
    "checkerMessage" TEXT,

    CONSTRAINT "SubmissionCaseResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmissionSimilarityProfile" (
    "submissionId" TEXT NOT NULL,
    "detectorVersion" INTEGER NOT NULL,
    "tokenCount" INTEGER NOT NULL,
    "normalizedLength" INTEGER NOT NULL,
    "normalizedHash" VARCHAR(64) NOT NULL,
    "shingleHashes" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubmissionSimilarityProfile_pkey" PRIMARY KEY ("submissionId")
);

-- CreateTable
CREATE TABLE "SubmissionSimilarityReview" (
    "id" TEXT NOT NULL,
    "detectorVersion" INTEGER NOT NULL,
    "status" "SubmissionSimilarityReviewStatus" NOT NULL DEFAULT 'PENDING',
    "problemId" TEXT NOT NULL,
    "languageKey" TEXT NOT NULL,
    "baselineSubmissionId" TEXT NOT NULL,
    "candidateSubmissionId" TEXT NOT NULL,
    "baselineUserId" TEXT NOT NULL,
    "candidateUserId" TEXT NOT NULL,
    "similarityScore" DOUBLE PRECISION NOT NULL,
    "overlapScore" DOUBLE PRECISION NOT NULL,
    "sharedFingerprintCount" INTEGER NOT NULL,
    "baselineTokenCount" INTEGER NOT NULL,
    "candidateTokenCount" INTEGER NOT NULL,
    "baselineNormalizedHash" VARCHAR(64) NOT NULL,
    "candidateNormalizedHash" VARCHAR(64) NOT NULL,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubmissionSimilarityReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmissionAutomationReview" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "languageKey" TEXT NOT NULL,
    "status" "SubmissionAutomationReviewStatus" NOT NULL DEFAULT 'PENDING',
    "riskLevel" "SubmissionAutomationRiskLevel" NOT NULL,
    "suspicionScore" INTEGER NOT NULL,
    "triggeredByCaptcha" BOOLEAN NOT NULL DEFAULT false,
    "sourceLength" INTEGER NOT NULL,
    "riskFactorsJson" JSONB,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubmissionAutomationReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RejudgeTask" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "problemId" TEXT,
    "submissionId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "RejudgeTaskStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "RejudgeTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_handle_key" ON "User"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_expiresAt_idx" ON "RefreshToken"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Problem_number_key" ON "Problem"("number");

-- CreateIndex
CREATE UNIQUE INDEX "DuelQueueEntry_userId_key" ON "DuelQueueEntry"("userId");

-- CreateIndex
CREATE INDEX "DuelQueueEntry_joinedAt_idx" ON "DuelQueueEntry"("joinedAt");

-- CreateIndex
CREATE INDEX "DuelQueueEntry_duelRatingSnapshot_joinedAt_idx" ON "DuelQueueEntry"("duelRatingSnapshot", "joinedAt");

-- CreateIndex
CREATE INDEX "DuelMatch_status_startedAt_idx" ON "DuelMatch"("status", "startedAt");

-- CreateIndex
CREATE INDEX "DuelMatch_playerAId_status_idx" ON "DuelMatch"("playerAId", "status");

-- CreateIndex
CREATE INDEX "DuelMatch_playerBId_status_idx" ON "DuelMatch"("playerBId", "status");

-- CreateIndex
CREATE INDEX "DuelMatch_problemId_status_idx" ON "DuelMatch"("problemId", "status");

-- CreateIndex
CREATE INDEX "ProblemDifficultyVote_problemId_idx" ON "ProblemDifficultyVote"("problemId");

-- CreateIndex
CREATE INDEX "ProblemBookmark_problemId_createdAt_idx" ON "ProblemBookmark"("problemId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemTag_slug_key" ON "ProblemTag"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemTag_name_key" ON "ProblemTag"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Contest_slug_key" ON "Contest"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ContestProblem_contestId_code_key" ON "ContestProblem"("contestId", "code");

-- CreateIndex
CREATE INDEX "ContestParticipant_contestId_rank_idx" ON "ContestParticipant"("contestId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "ContestParticipant_contestId_userId_key" ON "ContestParticipant"("contestId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Group_slug_key" ON "Group"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Workbook_publicId_key" ON "Workbook"("publicId");

-- CreateIndex
CREATE INDEX "WorkbookLike_userId_createdAt_idx" ON "WorkbookLike"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Board_slug_key" ON "Board"("slug");

-- CreateIndex
CREATE INDEX "Post_problemId_createdAt_idx" ON "Post"("problemId", "createdAt");

-- CreateIndex
CREATE INDEX "ProblemNote_problemId_updatedAt_idx" ON "ProblemNote"("problemId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemNote_userId_problemId_key" ON "ProblemNote"("userId", "problemId");

-- CreateIndex
CREATE INDEX "Submission_problemId_verdict_idx" ON "Submission"("problemId", "verdict");

-- CreateIndex
CREATE INDEX "Submission_problemId_verdict_sourceLength_submittedAt_idx" ON "Submission"("problemId", "verdict", "sourceLength", "submittedAt");

-- CreateIndex
CREATE INDEX "Submission_userId_submittedAt_idx" ON "Submission"("userId", "submittedAt");

-- CreateIndex
CREATE INDEX "Submission_contestId_submittedAt_idx" ON "Submission"("contestId", "submittedAt");

-- CreateIndex
CREATE INDEX "Submission_problemId_languageKey_sourceHash_judgeFingerprin_idx" ON "Submission"("problemId", "languageKey", "sourceHash", "judgeFingerprint", "finishedAt");

-- CreateIndex
CREATE INDEX "Submission_userId_problemId_languageKey_sourceHash_judgeFin_idx" ON "Submission"("userId", "problemId", "languageKey", "sourceHash", "judgeFingerprint", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionCaseResult_submissionId_caseIndex_key" ON "SubmissionCaseResult"("submissionId", "caseIndex");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityProfile_detectorVersion_idx" ON "SubmissionSimilarityProfile"("detectorVersion");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityProfile_normalizedHash_idx" ON "SubmissionSimilarityProfile"("normalizedHash");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityReview_status_createdAt_idx" ON "SubmissionSimilarityReview"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityReview_problemId_status_createdAt_idx" ON "SubmissionSimilarityReview"("problemId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityReview_candidateUserId_status_createdAt_idx" ON "SubmissionSimilarityReview"("candidateUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionSimilarityReview_baselineUserId_status_createdAt_idx" ON "SubmissionSimilarityReview"("baselineUserId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionSimilarityReview_baselineSubmissionId_candidateSu_key" ON "SubmissionSimilarityReview"("baselineSubmissionId", "candidateSubmissionId", "detectorVersion");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionAutomationReview_submissionId_key" ON "SubmissionAutomationReview"("submissionId");

-- CreateIndex
CREATE INDEX "SubmissionAutomationReview_status_createdAt_idx" ON "SubmissionAutomationReview"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionAutomationReview_riskLevel_createdAt_idx" ON "SubmissionAutomationReview"("riskLevel", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionAutomationReview_problemId_status_createdAt_idx" ON "SubmissionAutomationReview"("problemId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SubmissionAutomationReview_userId_status_createdAt_idx" ON "SubmissionAutomationReview"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "RejudgeTask_status_createdAt_idx" ON "RejudgeTask"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_createdAt_idx" ON "AuditLog"("targetType", "targetId", "createdAt");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelQueueEntry" ADD CONSTRAINT "DuelQueueEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelMatch" ADD CONSTRAINT "DuelMatch_playerAId_fkey" FOREIGN KEY ("playerAId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelMatch" ADD CONSTRAINT "DuelMatch_playerBId_fkey" FOREIGN KEY ("playerBId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelMatch" ADD CONSTRAINT "DuelMatch_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemDifficultyVote" ADD CONSTRAINT "ProblemDifficultyVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemDifficultyVote" ADD CONSTRAINT "ProblemDifficultyVote_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemBookmark" ADD CONSTRAINT "ProblemBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemBookmark" ADD CONSTRAINT "ProblemBookmark_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemTagOnProblem" ADD CONSTRAINT "ProblemTagOnProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemTagOnProblem" ADD CONSTRAINT "ProblemTagOnProblem_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "ProblemTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contest" ADD CONSTRAINT "Contest_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contest" ADD CONSTRAINT "Contest_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContestProblem" ADD CONSTRAINT "ContestProblem_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContestProblem" ADD CONSTRAINT "ContestProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContestParticipant" ADD CONSTRAINT "ContestParticipant_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContestParticipant" ADD CONSTRAINT "ContestParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Group" ADD CONSTRAINT "Group_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workbook" ADD CONSTRAINT "Workbook_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workbook" ADD CONSTRAINT "Workbook_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkbookProblem" ADD CONSTRAINT "WorkbookProblem_workbookId_fkey" FOREIGN KEY ("workbookId") REFERENCES "Workbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkbookProblem" ADD CONSTRAINT "WorkbookProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkbookLike" ADD CONSTRAINT "WorkbookLike_workbookId_fkey" FOREIGN KEY ("workbookId") REFERENCES "Workbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkbookLike" ADD CONSTRAINT "WorkbookLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Board" ADD CONSTRAINT "Board_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Board" ADD CONSTRAINT "Board_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemNote" ADD CONSTRAINT "ProblemNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemNote" ADD CONSTRAINT "ProblemNote_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionCaseResult" ADD CONSTRAINT "SubmissionCaseResult_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityProfile" ADD CONSTRAINT "SubmissionSimilarityProfile_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_baselineSubmissionId_fkey" FOREIGN KEY ("baselineSubmissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_candidateSubmissionId_fkey" FOREIGN KEY ("candidateSubmissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_baselineUserId_fkey" FOREIGN KEY ("baselineUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_candidateUserId_fkey" FOREIGN KEY ("candidateUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionSimilarityReview" ADD CONSTRAINT "SubmissionSimilarityReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionAutomationReview" ADD CONSTRAINT "SubmissionAutomationReview_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionAutomationReview" ADD CONSTRAINT "SubmissionAutomationReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionAutomationReview" ADD CONSTRAINT "SubmissionAutomationReview_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionAutomationReview" ADD CONSTRAINT "SubmissionAutomationReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RejudgeTask" ADD CONSTRAINT "RejudgeTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

