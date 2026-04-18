DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "User"
    GROUP BY "displayName"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate user display names exist. Resolve duplicates before applying the unique displayName constraint.';
  END IF;
END $$;

CREATE UNIQUE INDEX "User_displayName_key" ON "User"("displayName");
