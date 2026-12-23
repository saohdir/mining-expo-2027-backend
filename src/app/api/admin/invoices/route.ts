import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {isWriteConflict} from "@/lib/finance-tx";
import {invoiceNumber, wholeRupiah} from "@/lib/invoice-fields";
import {requireEnabled} from "@/lib/policy";
import {removePrivate, storePrivate} from "@/lib/private-files";
import {readUploadedDocument} from "@/lib/uploaded-documents";

export const runtime = "nodejs";
const headers = {"Cache-Control": "private,no-store"};
const fields = z.object({
  accountId: z.string().uuid(), enrollmentId: z.string().uuid(),
  number: invoiceNumber, amountMinor: wholeRupiah,
  dueAt: z.string().datetime().optional()
}).strict();

export async function GET() {
  try {
    await admin(["FINANCE", "SALES", "SUPER_ADMIN"]);
    const records = await db.invoice.findMany({take: 100, orderBy: {createdAt: "desc"}, select: {id: true, number: true, status: true, accountId: true, totalMinor: true, minimumDpMinor: true, issuedAt: true, dueAt: true, createdAt: true, fileName: true}});
    return NextResponse.json({records: records.map(r => ({...r, totalMinor: String(r.totalMinor), minimumDpMinor: String(r.minimumDpMinor)}))}, {headers});
  } catch (e) { return failure(e); }
}

/** Upload the invoice of a paid conference seat that is paid by bank transfer. The invoice is prepared outside the system; its total
 * is what Finance later verifies against the bank statement, which confirms the seat and the pass. */
export async function POST(req: NextRequest) {
  let fileKey: string | null = null;
  try {
    requireEnabled("invoices");
    const actor = await admin(["FINANCE", "SUPER_ADMIN"]);
    const fd = await req.formData();
    const x = fields.parse(Object.fromEntries([...fd].filter(([k, v]) => k !== "file" && v !== "")));
    const enrollment = await db.enrollment.findFirst({where: {id: x.enrollmentId, accountId: x.accountId, type: "CONFERENCE"}, select: {id: true}});
    if (!enrollment) throw new HttpError(404, "BOOKING_NOT_FOUND", "Conference booking not found.");
    const file = await readUploadedDocument(fd.get("file"));
    const key = fileKey = await storePrivate(file.bytes, file.ext), total = BigInt(x.amountMinor);
    const invoice = await db.$transaction(async tx => {
      const booking = await tx.enrollment.findUniqueOrThrow({where: {id: enrollment.id}, include: {conference: {select: {title: true}}, invoices: {where: {status: {notIn: ["CANCELLED", "VOID"]}}, select: {number: true, status: true}}}});
      if (!["SUBMITTED", "PENDING_REVIEW"].includes(booking.status)) throw new HttpError(409, "BOOKING_NOT_PAYABLE", "This conference booking is not waiting for payment.");
      if (booking.invoices[0]) throw new HttpError(409, "INVOICE_EXISTS", booking.invoices[0].status === "DRAFT" ? "This booking has an invoice draft. Issue or cancel it first." : `Invoice ${booking.invoices[0].number} is already open for this booking. Cancel it first to upload a new one.`);
      if (await tx.invoice.count({where: {number: x.number}})) throw new HttpError(409, "INVOICE_NUMBER_USED", "This invoice number is already used.");
      const created = await tx.invoice.create({data: {number: x.number, accountId: x.accountId, enrollmentId: booking.id, status: "ISSUED", issuedAt: new Date(), dueAt: x.dueAt ? new Date(x.dueAt) : null, totalMinor: total, fileKey: key, fileName: file.fileName,
        items: {create: [{description: ("Conference: " + (booking.conference?.title || "seat")).slice(0, 200), quantity: 1, unitPriceMinor: total, amountMinor: total, kind: "ITEM"}]}}});
      await tx.manualPaymentRequest.updateMany({where: {enrollmentId: booking.id, status: {in: ["NEW", "REVIEWING"]}}, data: {status: "INVOICED"}});
      await tx.notificationOutbox.create({data: {topic: "INVOICE_ISSUED", dedupeKey: "invoice-issued:" + created.id, payload: {invoiceId: created.id, accountId: x.accountId}}});
      await tx.auditLog.create({data: {adminId: actor.id, accountId: x.accountId, action: "INVOICE_ISSUED", resourceType: "Invoice", resourceId: created.id, afterState: {number: x.number, uploaded: true, totalMinor: x.amountMinor, enrollmentId: booking.id}}});
      return created;
    }, {isolationLevel: "Serializable"});
    return NextResponse.json({id: invoice.id, number: invoice.number, status: invoice.status, totalMinor: x.amountMinor, message: "Invoice uploaded. The customer can download it now."}, {status: 201, headers});
  } catch (e) {
    if (fileKey) await removePrivate(fileKey);
    return failure(isWriteConflict(e) ? new HttpError(409, "CONCURRENT_UPDATE", "This booking changed while saving. Refresh and try again.") : e);
  }
}
