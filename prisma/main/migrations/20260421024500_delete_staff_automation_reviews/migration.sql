DELETE FROM "SubmissionAutomationReview" review
USING "User" candidate
WHERE review."userId" = candidate."id"
  AND candidate."role" IN ('ADMIN', 'MODERATOR');
