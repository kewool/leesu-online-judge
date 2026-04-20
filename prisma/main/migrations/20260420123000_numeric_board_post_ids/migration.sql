-- Re-key boards and posts from cuid strings to numeric ids while preserving existing rows.
-- Existing records are assigned stable numbers by creation time, then slug/title as tie breakers.

ALTER TABLE "PostLike" DROP CONSTRAINT IF EXISTS "PostLike_postId_fkey";
ALTER TABLE "PostLike" DROP CONSTRAINT IF EXISTS "PostLike_pkey";
ALTER TABLE "PostReport" DROP CONSTRAINT IF EXISTS "PostReport_postId_fkey";
ALTER TABLE "PostReport" DROP CONSTRAINT IF EXISTS "PostReport_postId_reporterId_key";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_postId_fkey";
ALTER TABLE "Post" DROP CONSTRAINT IF EXISTS "Post_boardId_fkey";
ALTER TABLE "Post" DROP CONSTRAINT IF EXISTS "Post_pkey";
ALTER TABLE "Board" DROP CONSTRAINT IF EXISTS "Board_pkey";

DROP INDEX IF EXISTS "PostReport_postId_status_createdAt_idx";

ALTER TABLE "Board" ADD COLUMN "idNew" INTEGER;
ALTER TABLE "Post" ADD COLUMN "idNew" INTEGER;
ALTER TABLE "Post" ADD COLUMN "boardIdNew" INTEGER;
ALTER TABLE "Comment" ADD COLUMN "postIdNew" INTEGER;
ALTER TABLE "PostReport" ADD COLUMN "postIdNew" INTEGER;
ALTER TABLE "PostLike" ADD COLUMN "postIdNew" INTEGER;

WITH numbered_boards AS (
  SELECT
    "id",
    row_number() OVER (ORDER BY "createdAt", "slug", "id")::integer AS "nextId"
  FROM "Board"
)
UPDATE "Board"
SET "idNew" = numbered_boards."nextId"
FROM numbered_boards
WHERE "Board"."id" = numbered_boards."id";

WITH numbered_posts AS (
  SELECT
    "id",
    row_number() OVER (ORDER BY "createdAt", "title", "id")::integer AS "nextId"
  FROM "Post"
)
UPDATE "Post"
SET "idNew" = numbered_posts."nextId"
FROM numbered_posts
WHERE "Post"."id" = numbered_posts."id";

UPDATE "Post"
SET "boardIdNew" = "Board"."idNew"
FROM "Board"
WHERE "Post"."boardId" = "Board"."id";

UPDATE "Comment"
SET "postIdNew" = "Post"."idNew"
FROM "Post"
WHERE "Comment"."postId" = "Post"."id";

UPDATE "PostReport"
SET "postIdNew" = "Post"."idNew"
FROM "Post"
WHERE "PostReport"."postId" = "Post"."id";

UPDATE "PostLike"
SET "postIdNew" = "Post"."idNew"
FROM "Post"
WHERE "PostLike"."postId" = "Post"."id";

ALTER TABLE "Board" ALTER COLUMN "idNew" SET NOT NULL;
ALTER TABLE "Post" ALTER COLUMN "idNew" SET NOT NULL;
ALTER TABLE "Post" ALTER COLUMN "boardIdNew" SET NOT NULL;
ALTER TABLE "Comment" ALTER COLUMN "postIdNew" SET NOT NULL;
ALTER TABLE "PostReport" ALTER COLUMN "postIdNew" SET NOT NULL;
ALTER TABLE "PostLike" ALTER COLUMN "postIdNew" SET NOT NULL;

ALTER TABLE "Comment" DROP COLUMN "postId";
ALTER TABLE "PostReport" DROP COLUMN "postId";
ALTER TABLE "PostLike" DROP COLUMN "postId";
ALTER TABLE "Post" DROP COLUMN "boardId";
ALTER TABLE "Post" DROP COLUMN "id";
ALTER TABLE "Board" DROP COLUMN "id";

ALTER TABLE "Board" RENAME COLUMN "idNew" TO "id";
ALTER TABLE "Post" RENAME COLUMN "idNew" TO "id";
ALTER TABLE "Post" RENAME COLUMN "boardIdNew" TO "boardId";
ALTER TABLE "Comment" RENAME COLUMN "postIdNew" TO "postId";
ALTER TABLE "PostReport" RENAME COLUMN "postIdNew" TO "postId";
ALTER TABLE "PostLike" RENAME COLUMN "postIdNew" TO "postId";

CREATE SEQUENCE IF NOT EXISTS "Board_id_seq";
CREATE SEQUENCE IF NOT EXISTS "Post_id_seq";

SELECT setval('"Board_id_seq"', COALESCE((SELECT MAX("id") FROM "Board"), 0) + 1, false);
SELECT setval('"Post_id_seq"', COALESCE((SELECT MAX("id") FROM "Post"), 0) + 1, false);

ALTER TABLE "Board" ALTER COLUMN "id" SET DEFAULT nextval('"Board_id_seq"');
ALTER TABLE "Post" ALTER COLUMN "id" SET DEFAULT nextval('"Post_id_seq"');
ALTER SEQUENCE "Board_id_seq" OWNED BY "Board"."id";
ALTER SEQUENCE "Post_id_seq" OWNED BY "Post"."id";

ALTER TABLE "Board" ADD CONSTRAINT "Board_pkey" PRIMARY KEY ("id");
ALTER TABLE "Post" ADD CONSTRAINT "Post_pkey" PRIMARY KEY ("id");
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_pkey" PRIMARY KEY ("postId", "userId");
ALTER TABLE "PostReport" ADD CONSTRAINT "PostReport_postId_reporterId_key" UNIQUE ("postId", "reporterId");

CREATE INDEX "PostReport_postId_status_createdAt_idx" ON "PostReport"("postId", "status", "createdAt");

ALTER TABLE "Post" ADD CONSTRAINT "Post_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostReport" ADD CONSTRAINT "PostReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
