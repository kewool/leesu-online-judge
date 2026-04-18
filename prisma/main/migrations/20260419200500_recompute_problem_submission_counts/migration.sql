UPDATE "Problem" AS p
SET
  "submissionCount" = COALESCE(stats."submissionCount", 0),
  "acceptedCount" = COALESCE(stats."acceptedCount", 0)
FROM (
  SELECT
    p_inner."id" AS "problemId",
    COUNT(s."id") FILTER (
      WHERE
        s."id" IS NOT NULL
        AND s."kind" = 'NORMAL'
        AND s."verdict" <> 'SYSTEM_ERROR'
        AND s."userId" <> p_inner."createdById"
    )::int AS "submissionCount",
    COUNT(s."id") FILTER (
      WHERE
        s."id" IS NOT NULL
        AND s."kind" = 'NORMAL'
        AND s."verdict" = 'ACCEPTED'
        AND s."userId" <> p_inner."createdById"
    )::int AS "acceptedCount"
  FROM "Problem" AS p_inner
  LEFT JOIN "Submission" AS s ON s."problemId" = p_inner."id"
  GROUP BY p_inner."id", p_inner."createdById"
) AS stats
WHERE p."id" = stats."problemId";
