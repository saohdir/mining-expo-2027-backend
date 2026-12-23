BEGIN;
-- Booth contracts and invoices prepared outside the system and added by staff. Additive only: one row per file.
-- The file itself is in the encrypted private storage ("fileKey"); removed documents keep their row for the audit trail.
CREATE TABLE "BoothDocument" (
  "id" TEXT NOT NULL,
  "boothRequestId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileKey" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt" TIMESTAMP(3),
  "removedBy" TEXT,
  CONSTRAINT "BoothDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BoothDocument_kind_check" CHECK ("kind" IN ('CONTRACT','INVOICE','OTHER'))
);
CREATE INDEX "BoothDocument_boothRequestId_createdAt_idx" ON "BoothDocument"("boothRequestId", "createdAt");
ALTER TABLE "BoothDocument" ADD CONSTRAINT "BoothDocument_boothRequestId_fkey" FOREIGN KEY ("boothRequestId") REFERENCES "BoothRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Conference invoices for manual bank transfer are also prepared outside the system: the uploaded file of an invoice.
-- Earlier invoices keep NULL here and are still shown as generated PDF.
ALTER TABLE "Invoice" ADD COLUMN "fileKey" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "fileName" TEXT;
COMMIT;
