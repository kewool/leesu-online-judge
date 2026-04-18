DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Problem"
    GROUP BY "title"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate problem titles exist. Resolve duplicates before applying the unique title constraint.';
  END IF;
END $$;

CREATE UNIQUE INDEX "Problem_title_key" ON "Problem"("title");
