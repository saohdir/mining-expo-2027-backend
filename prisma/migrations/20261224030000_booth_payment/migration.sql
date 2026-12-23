BEGIN;
-- Payment status of a booth booking. Booths are paid manually through the PIC, so staff record it: "paidAt" NULL = not paid yet.
-- Additive only. Existing bookings start as not paid; staff mark the paid ones.
ALTER TABLE "BoothRequest" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "BoothRequest" ADD COLUMN "paidBy" TEXT;
ALTER TABLE "BoothRequest" ADD COLUMN "paymentNote" TEXT;
COMMIT;
