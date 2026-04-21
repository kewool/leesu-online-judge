WITH eligible AS (
  SELECT
    submissions."id",
    submissions."problemId",
    submissions."userId",
    submissions."verdict",
    ROW_NUMBER() OVER (
      PARTITION BY submissions."problemId", submissions."userId"
      ORDER BY submissions."submittedAt" ASC, submissions."id" ASC
    ) AS "submissionRank"
  FROM "Submission" submissions
  INNER JOIN "Problem" problems
    ON problems."id" = submissions."problemId"
  INNER JOIN "User" users
    ON users."id" = submissions."userId"
  WHERE submissions."kind" = 'NORMAL'
    AND submissions."verdict" <> 'SYSTEM_ERROR'
    AND submissions."userId" <> problems."createdById"
    AND users."role" = 'USER'
),
ranked AS (
  SELECT
    eligible.*,
    MIN(
      CASE
        WHEN eligible."verdict" = 'ACCEPTED'
        THEN eligible."submissionRank"
        ELSE NULL
      END
    ) OVER (
      PARTITION BY eligible."problemId", eligible."userId"
    ) AS "firstAcceptedRank"
  FROM eligible
),
stats AS (
  SELECT
    ranked."problemId",
    COUNT(*) FILTER (
      WHERE ranked."firstAcceptedRank" IS NULL
        OR ranked."submissionRank" <= ranked."firstAcceptedRank"
    )::int AS "submissionCount",
    COUNT(*) FILTER (
      WHERE ranked."verdict" = 'ACCEPTED'
        AND ranked."submissionRank" = ranked."firstAcceptedRank"
    )::int AS "acceptedCount"
  FROM ranked
  GROUP BY ranked."problemId"
),
all_problem_stats AS (
  SELECT
    problems."id" AS "problemId",
    COALESCE(stats."submissionCount", 0)::int AS "submissionCount",
    COALESCE(stats."acceptedCount", 0)::int AS "acceptedCount"
  FROM "Problem" problems
  LEFT JOIN stats
    ON stats."problemId" = problems."id"
)
UPDATE "Problem" problems
SET
  "submissionCount" = all_problem_stats."submissionCount",
  "acceptedCount" = all_problem_stats."acceptedCount"
FROM all_problem_stats
WHERE problems."id" = all_problem_stats."problemId";
