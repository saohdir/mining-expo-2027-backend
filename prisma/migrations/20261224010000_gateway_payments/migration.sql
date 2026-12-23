BEGIN;
-- Online payments (Midtrans Snap) for paid conference invoices. Additive only: one row per payment attempt.
-- The money itself is recorded in "ManualTransfer" (source = 'MIDTRANS') so the ledger stays the single source of truth.
CREATE TABLE "GatewayPayment" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "redirectUrl" TEXT,
  "paymentType" TEXT,
  "transactionId" TEXT,
  "note" TEXT,
  "transferId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "paidAt" TIMESTAMP(3),
  "lastCheckedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GatewayPayment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GatewayPayment_orderId_key" ON "GatewayPayment"("orderId");
CREATE INDEX "GatewayPayment_invoiceId_createdAt_idx" ON "GatewayPayment"("invoiceId", "createdAt");
CREATE INDEX "GatewayPayment_status_lastCheckedAt_idx" ON "GatewayPayment"("status", "lastCheckedAt");
ALTER TABLE "GatewayPayment" ADD CONSTRAINT "GatewayPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Registration step 3 (WhatsApp number): one more code purpose and one more token purpose. Existing rows stay valid.
ALTER TABLE "OtpChallenge" DROP CONSTRAINT IF EXISTS "OtpChallenge_purpose_check";
ALTER TABLE "OtpChallenge" ADD CONSTRAINT "OtpChallenge_purpose_check" CHECK ("purpose" IN ('LOGIN','REGISTER','CONTACT_CHANGE','REGISTER_PHONE'));
ALTER TABLE "AuthToken" DROP CONSTRAINT IF EXISTS "AuthToken_purpose_check";
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_purpose_check" CHECK ("purpose" IN ('REGISTER','RESET','SETUP','PHONE'));
-- Money received through Midtrans in the existing ledger.
ALTER TABLE "ManualTransfer" DROP CONSTRAINT IF EXISTS "ManualTransfer_source_check";
ALTER TABLE "ManualTransfer" ADD CONSTRAINT "ManualTransfer_source_check" CHECK ("source" IN ('FINANCE','CUSTOMER_PROOF','MIDTRANS'));
COMMIT;
