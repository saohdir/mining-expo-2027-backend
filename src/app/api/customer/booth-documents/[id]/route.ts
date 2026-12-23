import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {customer} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {CUSTOMER_VISIBLE} from "@/lib/booth-booking";
import {documentHeaders} from "@/lib/uploaded-documents";
import {readPrivate} from "@/lib/private-files";

/** A booth contract or invoice added by staff: only for the owner of the booking, and only once the booking is confirmed. */
export async function GET(_req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const account = await customer();
    const id = z.string().uuid().parse((await params).id);
    const d = await db.boothDocument.findFirst({where: {id, removedAt: null, boothRequest: {accountId: account.id, ...CUSTOMER_VISIBLE}}});
    if (!d) throw new HttpError(404, "NOT_FOUND", "Document not found.");
    return new NextResponse(new Uint8Array(await readPrivate(d.fileKey)), {headers: documentHeaders(d.fileName, d.fileKey)});
  } catch (e) { return failure(e); }
}
