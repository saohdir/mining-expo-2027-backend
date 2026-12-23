import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {DOCUMENT_KINDS, DOCUMENTS_PER_BOOKING, documentSelect} from "@/lib/booth-booking";
import {removePrivate, storePrivate} from "@/lib/private-files";
import {readUploadedDocument} from "@/lib/uploaded-documents";

export const runtime = "nodejs";
const fields = z.object({kind: z.enum(DOCUMENT_KINDS), title: z.string().trim().min(2).max(160)}).strict();

/** Booth contracts and invoices are prepared outside the system. Staff add them to the booking; its owner can download them from
 * the account page once the booking is confirmed. */
export async function GET(_req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    await admin(["SUPER_ADMIN", "SALES", "OPERATIONS", "FINANCE"]);
    const id = z.string().uuid().parse((await params).id);
    if (!await db.boothRequest.count({where: {id}})) throw new HttpError(404, "NOT_FOUND", "Booth booking not found.");
    const documents = await db.boothDocument.findMany({where: {boothRequestId: id, removedAt: null}, orderBy: {createdAt: "desc"}, select: documentSelect});
    return NextResponse.json({documents}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}

export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  let fileKey: string | null = null;
  try {
    const actor = await admin(["SUPER_ADMIN", "SALES", "OPERATIONS", "FINANCE"]);
    const id = z.string().uuid().parse((await params).id);
    const fd = await req.formData();
    const x = fields.parse({kind: fd.get("kind"), title: fd.get("title")});
    const booking = await db.boothRequest.findUnique({where: {id}, select: {status: true, accountId: true, _count: {select: {documents: {where: {removedAt: null}}}}}});
    if (!booking) throw new HttpError(404, "NOT_FOUND", "Booth booking not found.");
    if (["CANCELLED", "REJECTED"].includes(booking.status)) throw new HttpError(409, "BOOKING_CLOSED", "This booking is closed. Documents can only be added to an open or confirmed booking.");
    if (booking._count.documents >= DOCUMENTS_PER_BOOKING) throw new HttpError(409, "TOO_MANY_DOCUMENTS", `A booking can have up to ${DOCUMENTS_PER_BOOKING} documents. Remove one first.`);
    const file = await readUploadedDocument(fd.get("file"));
    const key = fileKey = await storePrivate(file.bytes, file.ext);
    const document = await db.$transaction(async tx => {
      const d = await tx.boothDocument.create({data: {boothRequestId: id, kind: x.kind, title: x.title, fileName: file.fileName, fileKey: key, sizeBytes: file.bytes.length, uploadedBy: actor.id}, select: documentSelect});
      await tx.auditLog.create({data: {adminId: actor.id, accountId: booking.accountId, action: "BOOTH_DOCUMENT_ADDED", resourceType: "BoothRequest", resourceId: id, afterState: {documentId: d.id, kind: d.kind, title: d.title, sizeBytes: d.sizeBytes}}});
      // Before the booking is confirmed the customer cannot see it yet; the confirmation email covers these documents.
      if (booking.status === "CONFIRMED") await tx.notificationOutbox.create({data: {topic: "BOOTH_DOCUMENT_ADDED", dedupeKey: "booth-document:" + d.id, payload: {boothRequestId: id}}});
      return d;
    });
    return NextResponse.json({document}, {status: 201, headers: {"Cache-Control": "private,no-store"}});
  } catch (e) {
    if (fileKey) await removePrivate(fileKey);
    return failure(e);
  }
}
