-- Extend groups into full membership/content entities.

CREATE TYPE "GroupJoinPolicy" AS ENUM ('OPEN', 'APPROVAL', 'INVITE_ONLY', 'CLOSED');
CREATE TYPE "GroupMemberStatus" AS ENUM ('ACTIVE', 'BANNED', 'LEFT');
CREATE TYPE "GroupJoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE "GroupInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');
CREATE TYPE "GroupContentVisibility" AS ENUM ('PUBLIC', 'GROUP', 'MANAGER');

ALTER TABLE "Group"
  ADD COLUMN "joinPolicy" "GroupJoinPolicy" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "avatarUrl" TEXT,
  ADD COLUMN "createdByUserId" TEXT,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

UPDATE "Group" SET "createdByUserId" = "ownerId" WHERE "createdByUserId" IS NULL;

ALTER TABLE "Group"
  ADD CONSTRAINT "Group_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Group_visibility_deletedAt_createdAt_idx" ON "Group"("visibility", "deletedAt", "createdAt");
CREATE INDEX "Group_ownerId_idx" ON "Group"("ownerId");

ALTER TABLE "GroupMember"
  ADD COLUMN "status" "GroupMemberStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "leftAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "GroupMember_userId_status_idx" ON "GroupMember"("userId", "status");
CREATE INDEX "GroupMember_groupId_status_role_idx" ON "GroupMember"("groupId", "status", "role");

CREATE TABLE "GroupJoinRequest" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "message" TEXT,
  "status" "GroupJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupJoinRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupJoinRequest_pending_group_user_key"
  ON "GroupJoinRequest"("groupId", "userId")
  WHERE "status" = 'PENDING';
CREATE INDEX "GroupJoinRequest_groupId_status_createdAt_idx" ON "GroupJoinRequest"("groupId", "status", "createdAt");
CREATE INDEX "GroupJoinRequest_userId_status_createdAt_idx" ON "GroupJoinRequest"("userId", "status", "createdAt");
ALTER TABLE "GroupJoinRequest" ADD CONSTRAINT "GroupJoinRequest_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupJoinRequest" ADD CONSTRAINT "GroupJoinRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupJoinRequest" ADD CONSTRAINT "GroupJoinRequest_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "GroupInvite" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "email" TEXT,
  "userId" TEXT,
  "tokenHash" TEXT,
  "role" "GroupRole" NOT NULL DEFAULT 'MEMBER',
  "status" "GroupInviteStatus" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3),
  "createdByUserId" TEXT NOT NULL,
  "acceptedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acceptedAt" TIMESTAMP(3),
  CONSTRAINT "GroupInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupInvite_tokenHash_key" ON "GroupInvite"("tokenHash");
CREATE INDEX "GroupInvite_groupId_status_createdAt_idx" ON "GroupInvite"("groupId", "status", "createdAt");
CREATE INDEX "GroupInvite_userId_status_idx" ON "GroupInvite"("userId", "status");
CREATE INDEX "GroupInvite_email_status_idx" ON "GroupInvite"("email", "status");
ALTER TABLE "GroupInvite" ADD CONSTRAINT "GroupInvite_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupInvite" ADD CONSTRAINT "GroupInvite_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GroupInvite" ADD CONSTRAINT "GroupInvite_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "GroupAuditLog" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GroupAuditLog_groupId_createdAt_idx" ON "GroupAuditLog"("groupId", "createdAt");
CREATE INDEX "GroupAuditLog_actorId_createdAt_idx" ON "GroupAuditLog"("actorId", "createdAt");
ALTER TABLE "GroupAuditLog" ADD CONSTRAINT "GroupAuditLog_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupAuditLog" ADD CONSTRAINT "GroupAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GroupProblemSet" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "visibility" "GroupContentVisibility" NOT NULL DEFAULT 'GROUP',
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "GroupProblemSet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GroupProblemSet_groupId_visibility_deletedAt_idx" ON "GroupProblemSet"("groupId", "visibility", "deletedAt");
ALTER TABLE "GroupProblemSet" ADD CONSTRAINT "GroupProblemSet_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupProblemSet" ADD CONSTRAINT "GroupProblemSet_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GroupProblemSetItem" (
  "id" TEXT NOT NULL,
  "groupProblemSetId" TEXT NOT NULL,
  "problemId" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupProblemSetItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupProblemSetItem_groupProblemSetId_problemId_key" ON "GroupProblemSetItem"("groupProblemSetId", "problemId");
CREATE INDEX "GroupProblemSetItem_groupProblemSetId_order_idx" ON "GroupProblemSetItem"("groupProblemSetId", "order");
CREATE INDEX "GroupProblemSetItem_problemId_idx" ON "GroupProblemSetItem"("problemId");
ALTER TABLE "GroupProblemSetItem" ADD CONSTRAINT "GroupProblemSetItem_groupProblemSetId_fkey" FOREIGN KEY ("groupProblemSetId") REFERENCES "GroupProblemSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupProblemSetItem" ADD CONSTRAINT "GroupProblemSetItem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GroupProblemAccessGrant" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "problemId" TEXT NOT NULL,
  "grantedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "GroupProblemAccessGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupProblemAccessGrant_groupId_problemId_key" ON "GroupProblemAccessGrant"("groupId", "problemId");
CREATE INDEX "GroupProblemAccessGrant_problemId_revokedAt_idx" ON "GroupProblemAccessGrant"("problemId", "revokedAt");
CREATE INDEX "GroupProblemAccessGrant_groupId_revokedAt_idx" ON "GroupProblemAccessGrant"("groupId", "revokedAt");
ALTER TABLE "GroupProblemAccessGrant" ADD CONSTRAINT "GroupProblemAccessGrant_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupProblemAccessGrant" ADD CONSTRAINT "GroupProblemAccessGrant_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupProblemAccessGrant" ADD CONSTRAINT "GroupProblemAccessGrant_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GroupPractice" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "freshSolveRequired" BOOLEAN NOT NULL DEFAULT false,
  "showMemberProgress" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "GroupPractice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GroupPractice_groupId_deletedAt_idx" ON "GroupPractice"("groupId", "deletedAt");
ALTER TABLE "GroupPractice" ADD CONSTRAINT "GroupPractice_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupPractice" ADD CONSTRAINT "GroupPractice_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GroupPracticeItem" (
  "id" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "problemId" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "score" INTEGER,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupPracticeItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GroupPracticeItem_practiceId_problemId_key" ON "GroupPracticeItem"("practiceId", "problemId");
CREATE INDEX "GroupPracticeItem_practiceId_order_idx" ON "GroupPracticeItem"("practiceId", "order");
CREATE INDEX "GroupPracticeItem_problemId_idx" ON "GroupPracticeItem"("problemId");
ALTER TABLE "GroupPracticeItem" ADD CONSTRAINT "GroupPracticeItem_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "GroupPractice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupPracticeItem" ADD CONSTRAINT "GroupPracticeItem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing groups predate automatic default board creation.
-- Create the two default group boards for groups that do not have them.

INSERT INTO "Board" ("slug", "title", "description", "kind", "scope", "groupId", "createdAt", "updatedAt")
SELECT
  "Group"."slug" || '-announcements',
  '공지',
  '그룹 공지 게시판입니다.',
  'NOTICE',
  'GROUP',
  "Group"."id",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Group"
WHERE "Group"."deletedAt" IS NULL
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "Board" ("slug", "title", "description", "kind", "scope", "groupId", "createdAt", "updatedAt")
SELECT
  "Group"."slug" || '-general',
  '자유게시판',
  '그룹 멤버들이 자유롭게 이야기하는 게시판입니다.',
  'GENERAL',
  'GROUP',
  "Group"."id",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Group"
WHERE "Group"."deletedAt" IS NULL
ON CONFLICT ("slug") DO NOTHING;

CREATE TYPE "GroupAssignmentStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED');

CREATE TABLE "GroupAssignment" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "status" "GroupAssignmentStatus" NOT NULL DEFAULT 'DRAFT',
  "startsAt" TIMESTAMP(3),
  "dueAt" TIMESTAMP(3),
  "allowLateSubmissions" BOOLEAN NOT NULL DEFAULT false,
  "freshSolveRequired" BOOLEAN NOT NULL DEFAULT false,
  "showMemberProgress" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "GroupAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GroupAssignmentItem" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "problemId" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "score" INTEGER,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GroupAssignmentItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GroupAssignment_groupId_status_deletedAt_idx" ON "GroupAssignment"("groupId", "status", "deletedAt");
CREATE INDEX "GroupAssignment_dueAt_status_idx" ON "GroupAssignment"("dueAt", "status");

CREATE UNIQUE INDEX "GroupAssignmentItem_assignmentId_problemId_key" ON "GroupAssignmentItem"("assignmentId", "problemId");
CREATE INDEX "GroupAssignmentItem_assignmentId_order_idx" ON "GroupAssignmentItem"("assignmentId", "order");
CREATE INDEX "GroupAssignmentItem_problemId_idx" ON "GroupAssignmentItem"("problemId");

ALTER TABLE "GroupAssignment" ADD CONSTRAINT "GroupAssignment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupAssignment" ADD CONSTRAINT "GroupAssignment_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GroupAssignmentItem" ADD CONSTRAINT "GroupAssignmentItem_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "GroupAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupAssignmentItem" ADD CONSTRAINT "GroupAssignmentItem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GroupProblemSet" ADD COLUMN "number" INTEGER;
ALTER TABLE "GroupPractice" ADD COLUMN "number" INTEGER;
ALTER TABLE "GroupAssignment" ADD COLUMN "number" INTEGER;

WITH numbered AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "groupId" ORDER BY "createdAt" ASC, "id" ASC)::integer AS "number"
  FROM "GroupProblemSet"
)
UPDATE "GroupProblemSet"
SET "number" = numbered."number"
FROM numbered
WHERE "GroupProblemSet"."id" = numbered."id";

WITH numbered AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "groupId" ORDER BY "createdAt" ASC, "id" ASC)::integer AS "number"
  FROM "GroupPractice"
)
UPDATE "GroupPractice"
SET "number" = numbered."number"
FROM numbered
WHERE "GroupPractice"."id" = numbered."id";

WITH numbered AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "groupId" ORDER BY "createdAt" ASC, "id" ASC)::integer AS "number"
  FROM "GroupAssignment"
)
UPDATE "GroupAssignment"
SET "number" = numbered."number"
FROM numbered
WHERE "GroupAssignment"."id" = numbered."id";

ALTER TABLE "GroupProblemSet" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "GroupPractice" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "GroupAssignment" ALTER COLUMN "number" SET NOT NULL;

CREATE UNIQUE INDEX "GroupProblemSet_groupId_number_key" ON "GroupProblemSet"("groupId", "number");
CREATE UNIQUE INDEX "GroupPractice_groupId_number_key" ON "GroupPractice"("groupId", "number");
CREATE UNIQUE INDEX "GroupAssignment_groupId_number_key" ON "GroupAssignment"("groupId", "number");
