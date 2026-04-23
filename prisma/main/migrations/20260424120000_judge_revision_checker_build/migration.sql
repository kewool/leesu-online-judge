ALTER TYPE "ProblemJudgeDataStatus" ADD VALUE IF NOT EXISTS 'BUILDING';
ALTER TYPE "ProblemJudgeDataStatus" ADD VALUE IF NOT EXISTS 'FAILED';

CREATE TYPE "ProblemJudgeRevisionStatus" AS ENUM ('BUILDING', 'READY', 'FAILED');
CREATE TYPE "CheckerBuildStatus" AS ENUM ('BUILDING', 'READY', 'FAILED');

CREATE TABLE "CheckerBuild" (
    "id" TEXT NOT NULL,
    "checkerSpecHash" VARCHAR(64) NOT NULL,
    "toolchainFingerprint" VARCHAR(64) NOT NULL,
    "status" "CheckerBuildStatus" NOT NULL DEFAULT 'BUILDING',
    "languageKey" VARCHAR(32) NOT NULL,
    "sourceHash" VARCHAR(64) NOT NULL,
    "artifactKey" TEXT,
    "artifactSha256" VARCHAR(64),
    "artifactSizeBytes" INTEGER,
    "compileOutput" TEXT,
    "buildError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buildStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "CheckerBuild_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProblemJudgeRevision" (
    "id" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "status" "ProblemJudgeRevisionStatus" NOT NULL DEFAULT 'BUILDING',
    "strategy" "JudgeStrategy" NOT NULL,
    "manifestSnapshot" JSONB NOT NULL,
    "manifestHash" VARCHAR(64) NOT NULL,
    "checkerSpecHash" VARCHAR(64),
    "checkerBuildId" TEXT,
    "storageManifestKey" TEXT NOT NULL,
    "storageBundleKey" TEXT NOT NULL,
    "assetPrefix" TEXT,
    "buildError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buildStartedAt" TIMESTAMP(3),
    "buildCompletedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "ProblemJudgeRevision_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Problem"
    ADD COLUMN "activeJudgeRevisionId" TEXT;

ALTER TABLE "JudgeAttempt"
    ADD COLUMN "judgeRevisionId" TEXT,
    ADD COLUMN "checkerBuildId" TEXT;

CREATE UNIQUE INDEX "Problem_activeJudgeRevisionId_key" ON "Problem"("activeJudgeRevisionId");
CREATE INDEX "Problem_activeJudgeRevisionId_idx" ON "Problem"("activeJudgeRevisionId");

CREATE UNIQUE INDEX "ProblemJudgeRevision_problemId_revisionNumber_key" ON "ProblemJudgeRevision"("problemId", "revisionNumber");
CREATE INDEX "ProblemJudgeRevision_problemId_createdAt_idx" ON "ProblemJudgeRevision"("problemId", "createdAt");
CREATE INDEX "ProblemJudgeRevision_status_createdAt_idx" ON "ProblemJudgeRevision"("status", "createdAt");
CREATE INDEX "ProblemJudgeRevision_checkerBuildId_idx" ON "ProblemJudgeRevision"("checkerBuildId");

CREATE UNIQUE INDEX "CheckerBuild_checkerSpecHash_toolchainFingerprint_key" ON "CheckerBuild"("checkerSpecHash", "toolchainFingerprint");
CREATE INDEX "CheckerBuild_status_createdAt_idx" ON "CheckerBuild"("status", "createdAt");

CREATE INDEX "JudgeAttempt_judgeRevisionId_idx" ON "JudgeAttempt"("judgeRevisionId");
CREATE INDEX "JudgeAttempt_checkerBuildId_idx" ON "JudgeAttempt"("checkerBuildId");

ALTER TABLE "Problem"
    ADD CONSTRAINT "Problem_activeJudgeRevisionId_fkey"
    FOREIGN KEY ("activeJudgeRevisionId") REFERENCES "ProblemJudgeRevision"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProblemJudgeRevision"
    ADD CONSTRAINT "ProblemJudgeRevision_problemId_fkey"
    FOREIGN KEY ("problemId") REFERENCES "Problem"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProblemJudgeRevision"
    ADD CONSTRAINT "ProblemJudgeRevision_checkerBuildId_fkey"
    FOREIGN KEY ("checkerBuildId") REFERENCES "CheckerBuild"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "JudgeAttempt"
    ADD CONSTRAINT "JudgeAttempt_judgeRevisionId_fkey"
    FOREIGN KEY ("judgeRevisionId") REFERENCES "ProblemJudgeRevision"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "JudgeAttempt"
    ADD CONSTRAINT "JudgeAttempt_checkerBuildId_fkey"
    FOREIGN KEY ("checkerBuildId") REFERENCES "CheckerBuild"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
