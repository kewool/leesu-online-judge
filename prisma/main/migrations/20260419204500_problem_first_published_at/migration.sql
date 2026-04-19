ALTER TABLE "Problem"
ADD COLUMN "firstPublishedAt" TIMESTAMP(3);

UPDATE "Problem"
SET "firstPublishedAt" = COALESCE("verifiedAt", "updatedAt", "createdAt")
WHERE "deletedAt" IS NULL
  AND (
    "visibility" = 'PUBLIC'
    OR EXISTS (
      SELECT 1
      FROM "Submission" s
      WHERE s."problemId" = "Problem"."id"
        AND s."kind" = 'NORMAL'
        AND s."userId" <> "Problem"."createdById"
        AND s."verdict" <> 'SYSTEM_ERROR'
    )
    OR EXISTS (
      SELECT 1
      FROM "DuelMatch" d
      WHERE d."problemId" = "Problem"."id"
    )
  );
