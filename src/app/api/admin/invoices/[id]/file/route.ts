import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {ledgerTotals} from "@/lib/finance-ledger";
import {isWriteConflict} from "@/lib/finance-tx";
import {invoiceNumber, wholeRupiah} from "@/lib/invoice-fields";
import {readPrivate, removePrivate, storePrivate} from "@/lib/private-files";
import {documentHeaders, readUploadedDocument} from "@/lib/uploaded-documents";

export const runtime = "nodejs";
const fields = z.object({number: invoiceNumber, amountMinor: wholeRupiah, reason: z.string().trim().min(10).max(400)}).strict();

/** Staff download of an uploaded invoice document. */
export async function GET(_req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    await admin(["FINANCE", "SALES", "SUPER_ADMIN"]);
    const id = z.string().uuid().parse((await params).id);
    const inv = await db.invoice.findUnique({where: {id}, select: {fileKey: true, fileName: true}});
    if (!inv?.fileKey) throw new HttpError(404, "NO_FILE", "This invoice has no uploaded file.");
    return new NextResponse(new Uint8Array(await readPrivate(inv.fileKey)), {headers: documentHeaders(inv.fileName || "invoice", inv.fileKey)});
  } catch (e) { return failure(e); }
}

/** A wrong conference invoice is replaced by uploading a new file. Number and total can change only while no payment was received or
 * is being made. The previous file stays in the private storage and its key in the audit log. */
export async function PUT(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  let fileKey: string | null = null;
  try {
    const actor = await admin(["FINANCE", "SUPER_ADMIN"]);
    const id = z.string().uuid().parse((await params).id);
    const fd = await req.formData();
    const x = fields.parse(Object.fromEntries([...fd].filter(([k]) => k !== "file")));
    const file = await readUploadedDocument(fd.get("file"));
    const key = fileKey = await storePrivate(file.bytes, file.ext), total = BigInt(x.amountMinor);
    await db.$transaction(async tx => {
      const inv = await tx.invoice.findUnique({where: {id}, include: {transfers: true, adjustments: true, gatewayPayments: {where: {status: "PENDING"}, select: {id: true}}, items: true}});
      if (!inv) throw new HttpError(404, "NOT_FOUND", "Invoice not found.");
      if (!inv.enrollmentId) throw new HttpError(409, "BOOTH_INVOICE", "Booth invoices are added as documents in Booth bookings.");
      if (!["ISSUED", "SENT", "OVERDUE", "PARTIALLY_PAID", "PAID"].includes(inv.status)) throw new HttpError(409, "INVALID_STATUS", "Only an open or paid invoice can be replaced.");
      const changed = x.number !== inv.number || total !== inv.totalMinor;
      if (changed && (ledgerTotals(inv.totalMinor, inv.transfers, inv.adjustments).paid > 0n || inv.transfers.some(t => t.status === "PENDING_VERIFICATION"))) throw new HttpError(409, "HAS_PAYMENTS", "A payment is already recorded for this invoice, so its number and total cannot change.");
      if (changed && inv.gatewayPayments.length) throw new HttpError(409, "ONLINE_PAYMENT_OPEN", "The customer has an open online payment for this invoice. Its number and total can change once that payment is finished or expired.");
      if (x.number !== inv.number && await tx.invoice.count({where: {number: x.number}})) throw new HttpError(409, "INVOICE_NUMBER_USED", "This invoice number is already used.");
      await tx.invoice.update({where: {id}, data: {number: x.number, totalMinor: total, fileKey: key, fileName: file.fileName}});
      if (total !== inv.totalMinor) {
        await tx.invoiceItem.deleteMany({where: {invoiceId: id}});
        await tx.invoiceItem.create({data: {invoiceId: id, description: inv.items[0]?.description || "Conference seat", quantity: 1, unitPriceMinor: total, amountMinor: total, kind: "ITEM"}});
      }
      await tx.auditLog.create({data: {adminId: actor.id, accountId: inv.accountId, action: "INVOICE_REPLACED", resourceType: "Invoice", resourceId: id,
        beforeState: {number: inv.number, totalMinor: inv.totalMinor.toString(), fileKey: inv.fileKey}, afterState: {number: x.number, totalMinor: x.amountMinor, reason: x.reason}}});
      await tx.notificationOutbox.create({data: {topic: "INVOICE_ISSUED", dedupeKey: "invoice-replaced:" + key, payload: {invoiceId: id, accountId: inv.accountId}}});
    }, {isolationLevel: "Serializable"});
    return NextResponse.json({id, number: x.number, totalMinor: x.amountMinor}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) {
    if (fileKey) await removePrivate(fileKey);
    return failure(isWriteConflict(e) ? new HttpError(409, "CONCURRENT_UPDATE", "This invoice changed while saving. Refresh and try again.") : e);
  }
}
