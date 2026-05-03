CREATE TYPE "ExternalSystem" AS ENUM ('SOLVED_AC');

CREATE TYPE "IntegrationEventStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'DISABLED');

CREATE TABLE "OAuthClient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "secretHash" TEXT,
    "redirectUris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allowedScopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "confidential" BOOLEAN NOT NULL DEFAULT true,
    "trusted" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthClient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OAuthAuthorizationCode" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "codeChallenge" TEXT,
    "codeChallengeMethod" TEXT,
    "state" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthAuthorizationCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OAuthToken" (
    "id" TEXT NOT NULL,
    "accessTokenHash" TEXT NOT NULL,
    "refreshTokenHash" TEXT,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "accessTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalProblemMapping" (
    "id" TEXT NOT NULL,
    "system" "ExternalSystem" NOT NULL,
    "problemId" TEXT NOT NULL,
    "externalProblemId" TEXT NOT NULL,
    "externalUrl" TEXT,
    "matchType" TEXT NOT NULL DEFAULT 'NATIVE',
    "confidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalProblemMapping_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalProblemMetadata" (
    "id" TEXT NOT NULL,
    "system" "ExternalSystem" NOT NULL,
    "problemId" TEXT NOT NULL,
    "level" INTEGER,
    "tagsJson" JSONB,
    "metadataJson" JSONB,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalProblemMetadata_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationEventOutbox" (
    "id" TEXT NOT NULL,
    "system" "ExternalSystem" NOT NULL,
    "eventType" VARCHAR(80) NOT NULL,
    "aggregateType" VARCHAR(80) NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payloadVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "IntegrationEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationEventOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OAuthAuthorizationCode_codeHash_key" ON "OAuthAuthorizationCode"("codeHash");
CREATE UNIQUE INDEX "OAuthToken_accessTokenHash_key" ON "OAuthToken"("accessTokenHash");
CREATE UNIQUE INDEX "OAuthToken_refreshTokenHash_key" ON "OAuthToken"("refreshTokenHash");
CREATE UNIQUE INDEX "ExternalProblemMapping_system_problemId_key" ON "ExternalProblemMapping"("system", "problemId");
CREATE UNIQUE INDEX "ExternalProblemMapping_system_externalProblemId_key" ON "ExternalProblemMapping"("system", "externalProblemId");
CREATE UNIQUE INDEX "ExternalProblemMetadata_system_problemId_key" ON "ExternalProblemMetadata"("system", "problemId");

CREATE INDEX "OAuthClient_enabled_createdAt_idx" ON "OAuthClient"("enabled", "createdAt");
CREATE INDEX "OAuthAuthorizationCode_clientId_expiresAt_idx" ON "OAuthAuthorizationCode"("clientId", "expiresAt");
CREATE INDEX "OAuthAuthorizationCode_userId_createdAt_idx" ON "OAuthAuthorizationCode"("userId", "createdAt");
CREATE INDEX "OAuthAuthorizationCode_expiresAt_idx" ON "OAuthAuthorizationCode"("expiresAt");
CREATE INDEX "OAuthToken_clientId_userId_createdAt_idx" ON "OAuthToken"("clientId", "userId", "createdAt");
CREATE INDEX "OAuthToken_userId_createdAt_idx" ON "OAuthToken"("userId", "createdAt");
CREATE INDEX "OAuthToken_accessTokenExpiresAt_idx" ON "OAuthToken"("accessTokenExpiresAt");
CREATE INDEX "OAuthToken_refreshTokenExpiresAt_idx" ON "OAuthToken"("refreshTokenExpiresAt");
CREATE INDEX "OAuthToken_revokedAt_idx" ON "OAuthToken"("revokedAt");
CREATE INDEX "ExternalProblemMapping_problemId_idx" ON "ExternalProblemMapping"("problemId");
CREATE INDEX "ExternalProblemMetadata_problemId_idx" ON "ExternalProblemMetadata"("problemId");
CREATE INDEX "ExternalProblemMetadata_system_syncedAt_idx" ON "ExternalProblemMetadata"("system", "syncedAt");
CREATE INDEX "IntegrationEventOutbox_system_status_nextAttemptAt_createdAt_idx" ON "IntegrationEventOutbox"("system", "status", "nextAttemptAt", "createdAt");
CREATE INDEX "IntegrationEventOutbox_aggregateType_aggregateId_createdAt_idx" ON "IntegrationEventOutbox"("aggregateType", "aggregateId", "createdAt");
CREATE INDEX "IntegrationEventOutbox_eventType_createdAt_idx" ON "IntegrationEventOutbox"("eventType", "createdAt");

ALTER TABLE "OAuthClient" ADD CONSTRAINT "OAuthClient_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OAuthAuthorizationCode" ADD CONSTRAINT "OAuthAuthorizationCode_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "OAuthClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthAuthorizationCode" ADD CONSTRAINT "OAuthAuthorizationCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthToken" ADD CONSTRAINT "OAuthToken_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "OAuthClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthToken" ADD CONSTRAINT "OAuthToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalProblemMapping" ADD CONSTRAINT "ExternalProblemMapping_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExternalProblemMetadata" ADD CONSTRAINT "ExternalProblemMetadata_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
