UPDATE "Submission" s
SET "kind" = 'VERIFICATION'
FROM "Problem" p
WHERE p."verifiedSubmissionId" = s."id"
  AND s."kind" <> 'VERIFICATION';

UPDATE "User" u
SET
  "submissionCount" = COALESCE(stats."submissionCount", 0),
  "acceptedCount" = COALESCE(stats."acceptedCount", 0),
  "solvedCount" = COALESCE(stats."solvedCount", 0)
FROM (
  SELECT
    u0."id" AS "userId",
    COUNT(s."id") FILTER (WHERE s."kind" = 'NORMAL')::int AS "submissionCount",
    COUNT(s."id") FILTER (WHERE s."kind" = 'NORMAL' AND s."verdict" = 'ACCEPTED')::int AS "acceptedCount",
    COUNT(DISTINCT s."problemId") FILTER (
      WHERE s."kind" = 'NORMAL'
        AND s."verdict" = 'ACCEPTED'
        AND p."createdById" <> u0."id"
    )::int AS "solvedCount"
  FROM "User" u0
  LEFT JOIN "Submission" s
    ON s."userId" = u0."id"
  LEFT JOIN "Problem" p
    ON p."id" = s."problemId"
  GROUP BY u0."id"
) stats
WHERE stats."userId" = u."id";

UPDATE "Problem" p
SET
  "submissionCount" = COALESCE(stats."submissionCount", 0),
  "acceptedCount" = COALESCE(stats."acceptedCount", 0)
FROM (
  SELECT
    p0."id" AS "problemId",
    COUNT(s."id") FILTER (WHERE s."kind" = 'NORMAL')::int AS "submissionCount",
    COUNT(s."id") FILTER (WHERE s."kind" = 'NORMAL' AND s."verdict" = 'ACCEPTED')::int AS "acceptedCount"
  FROM "Problem" p0
  LEFT JOIN "Submission" s
    ON s."problemId" = p0."id"
  GROUP BY p0."id"
) stats
WHERE stats."problemId" = p."id";
