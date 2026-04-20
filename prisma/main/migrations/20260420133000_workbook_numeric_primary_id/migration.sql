-- Promote the existing numeric public workbook id to the primary key.
-- This preserves current /workbooks/:id URLs while removing the internal cuid key.

ALTER TABLE "WorkbookProblem" ADD COLUMN "workbookIdNew" INTEGER;
ALTER TABLE "WorkbookLike" ADD COLUMN "workbookIdNew" INTEGER;
ALTER TABLE "Workbook" ADD COLUMN "idNew" INTEGER;

UPDATE "WorkbookProblem" AS wp
SET "workbookIdNew" = w."publicId"
FROM "Workbook" AS w
WHERE wp."workbookId" = w."id";

UPDATE "WorkbookLike" AS wl
SET "workbookIdNew" = w."publicId"
FROM "Workbook" AS w
WHERE wl."workbookId" = w."id";

UPDATE "Workbook"
SET "idNew" = "publicId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "WorkbookProblem" WHERE "workbookIdNew" IS NULL) THEN
    RAISE EXCEPTION 'WorkbookProblem contains rows that cannot be mapped to Workbook.publicId';
  END IF;

  IF EXISTS (SELECT 1 FROM "WorkbookLike" WHERE "workbookIdNew" IS NULL) THEN
    RAISE EXCEPTION 'WorkbookLike contains rows that cannot be mapped to Workbook.publicId';
  END IF;

  IF EXISTS (SELECT 1 FROM "Workbook" WHERE "idNew" IS NULL) THEN
    RAISE EXCEPTION 'Workbook contains rows with null publicId';
  END IF;
END $$;

ALTER TABLE "WorkbookProblem" DROP CONSTRAINT "WorkbookProblem_workbookId_fkey";
ALTER TABLE "WorkbookLike" DROP CONSTRAINT "WorkbookLike_workbookId_fkey";
ALTER TABLE "WorkbookProblem" DROP CONSTRAINT "WorkbookProblem_pkey";
ALTER TABLE "WorkbookLike" DROP CONSTRAINT "WorkbookLike_pkey";
ALTER TABLE "Workbook" DROP CONSTRAINT "Workbook_pkey";

DROP INDEX "Workbook_publicId_key";

ALTER TABLE "WorkbookProblem" DROP COLUMN "workbookId";
ALTER TABLE "WorkbookProblem" RENAME COLUMN "workbookIdNew" TO "workbookId";
ALTER TABLE "WorkbookProblem" ALTER COLUMN "workbookId" SET NOT NULL;

ALTER TABLE "WorkbookLike" DROP COLUMN "workbookId";
ALTER TABLE "WorkbookLike" RENAME COLUMN "workbookIdNew" TO "workbookId";
ALTER TABLE "WorkbookLike" ALTER COLUMN "workbookId" SET NOT NULL;

ALTER TABLE "Workbook" DROP COLUMN "id";
ALTER TABLE "Workbook" DROP COLUMN "publicId";
ALTER TABLE "Workbook" RENAME COLUMN "idNew" TO "id";
ALTER TABLE "Workbook" ALTER COLUMN "id" SET NOT NULL;

CREATE SEQUENCE "Workbook_id_seq";
SELECT setval('"Workbook_id_seq"', COALESCE((SELECT MAX("id") FROM "Workbook"), 0) + 1, false);
ALTER TABLE "Workbook" ALTER COLUMN "id" SET DEFAULT nextval('"Workbook_id_seq"');
ALTER SEQUENCE "Workbook_id_seq" OWNED BY "Workbook"."id";

ALTER TABLE "Workbook" ADD CONSTRAINT "Workbook_pkey" PRIMARY KEY ("id");
ALTER TABLE "WorkbookProblem" ADD CONSTRAINT "WorkbookProblem_pkey" PRIMARY KEY ("workbookId","problemId");
ALTER TABLE "WorkbookLike" ADD CONSTRAINT "WorkbookLike_pkey" PRIMARY KEY ("workbookId","userId");

ALTER TABLE "WorkbookProblem" ADD CONSTRAINT "WorkbookProblem_workbookId_fkey" FOREIGN KEY ("workbookId") REFERENCES "Workbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkbookLike" ADD CONSTRAINT "WorkbookLike_workbookId_fkey" FOREIGN KEY ("workbookId") REFERENCES "Workbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
