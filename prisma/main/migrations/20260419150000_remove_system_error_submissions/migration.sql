DELETE FROM "Notification" AS n
USING "Submission" AS s
WHERE s."kind" = 'NORMAL'
  AND s."verdict" = 'SYSTEM_ERROR'
  AND n."type" = 'SUBMISSION'
  AND n."href" = '/submissions/' || s."id";

DELETE FROM "Submission"
WHERE "kind" = 'NORMAL'
  AND "verdict" = 'SYSTEM_ERROR';

UPDATE "User" AS u
SET
  "submissionCount" = COALESCE(stats."submissionCount", 0),
  "acceptedCount" = COALESCE(stats."acceptedCount", 0),
  "solvedCount" = COALESCE(stats."solvedCount", 0)
FROM (
  SELECT
    u0."id" AS "userId",
    (
      SELECT COUNT(*)::int
      FROM "Submission" AS s
      INNER JOIN "Problem" AS p ON p."id" = s."problemId"
      WHERE s."userId" = u0."id"
        AND s."kind" = 'NORMAL'
        AND s."verdict" <> 'SYSTEM_ERROR'
        AND p."createdById" <> u0."id"
    ) AS "submissionCount",
    (
      SELECT COUNT(*)::int
      FROM "Submission" AS s
      INNER JOIN "Problem" AS p ON p."id" = s."problemId"
      WHERE s."userId" = u0."id"
        AND s."kind" = 'NORMAL'
        AND s."verdict" = 'ACCEPTED'
        AND p."createdById" <> u0."id"
    ) AS "acceptedCount",
    (
      SELECT COUNT(DISTINCT s."problemId")::int
      FROM "Submission" AS s
      INNER JOIN "Problem" AS p ON p."id" = s."problemId"
      WHERE s."userId" = u0."id"
        AND s."kind" = 'NORMAL'
        AND s."verdict" = 'ACCEPTED'
        AND p."createdById" <> u0."id"
    ) AS "solvedCount"
  FROM "User" AS u0
) AS stats
WHERE u."id" = stats."userId";

UPDATE "Problem" AS p
SET
  "submissionCount" = COALESCE(stats."submissionCount", 0),
  "acceptedCount" = COALESCE(stats."acceptedCount", 0)
FROM (
  SELECT
    p0."id" AS "problemId",
    (
      SELECT COUNT(*)::int
      FROM "Submission" AS s
      WHERE s."problemId" = p0."id"
        AND s."kind" = 'NORMAL'
        AND s."verdict" <> 'SYSTEM_ERROR'
        AND s."userId" <> p0."createdById"
    ) AS "submissionCount",
    (
      SELECT COUNT(*)::int
      FROM "Submission" AS s
      WHERE s."problemId" = p0."id"
        AND s."kind" = 'NORMAL'
        AND s."verdict" = 'ACCEPTED'
        AND s."userId" <> p0."createdById"
    ) AS "acceptedCount"
  FROM "Problem" AS p0
) AS stats
WHERE p."id" = stats."problemId";
