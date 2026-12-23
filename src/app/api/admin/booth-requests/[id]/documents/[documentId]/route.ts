import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {documentHeaders} from "@/lib/uploaded-documents";
import {readPrivate} from "@/lib/private-files";

type Ctx = {params: Promise<{id: string; documentId: string}>};
const ids = z.object({id: z.string().uuid(), documentId: z.string().uuid()});
const missing = () => new HttpError(404, "NOT_FOUND", "Document not found.");

/** Staff download of a booth document. */
export async function GET(_req: NextRequest, {params}: Ctx) {
  try {
    await admin(["SUPER_ADMIN", "SALES", "OPERATIONS", "FINANCE"]);
    const {id, documentId} = ids.parse(await params);
    const d = await db.boothDocument.findFirst({where: {id: documentId, boothRequestId: id, removedAt: null}});
    if (!d) throw missing();
    return new NextResponse(new Uint8Array(await readPrivate(d.fileKey)), {headers: documentHeaders(d.fileName, d.fileKey)});
  } catch (e) { return failure(e); }
}

/** Take a document off the customer's page. The row and the encrypted file stay for the audit trail. */
export async function DELETE(req: NextRequest, {params}: Ctx) {
  try {
    const actor = await admin(["SUPER_ADMIN", "SALES", "OPERATIONS", "FINANCE"]);
    const {id, documentId} = ids.parse(await params);
    const {reason} = z.object({reason: z.string().trim().min(8).max(500)}).strict().parse(await req.json());
    await db.$transaction(async tx => {
      const changed = await tx.boothDocument.updateMany({where: {id: documentId, boothRequestId: id, removedAt: null}, data: {removedAt: new Date(), removedBy: actor.id}});
      if (changed.count !== 1) throw missing();
      await tx.auditLog.create({data: {adminId: actor.id, action: "BOOTH_DOCUMENT_REMOVED", resourceType: "BoothRequest", resourceId: id, beforeState: {documentId}, afterState: {reason}}});
    });
    return NextResponse.json({removed: true}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
