import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {admin} from "@/lib/auth";
import {staffPassBlock} from "@/lib/booth-staff";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {isWriteConflict} from "@/lib/finance-tx";
import {pauseBoothStaff, resumeBoothStaff} from "@/lib/invitations";

const schema = z.object({paid: z.boolean(), reason: z.string().trim().min(8).max(500)}).strict();

/** Booths are paid manually through the PIC. Staff who verify payments record here whether a confirmed booking is paid.
 * Booth staff passes follow it: they stop working when a booking turns unpaid and come back when it is paid again. */
export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const actor = await admin(["FINANCE", "SUPER_ADMIN"]);
    const id = z.string().uuid().parse((await params).id);
    const {paid, reason} = schema.parse(await req.json());
    const out = await db.$transaction(async tx => {
      const before = await tx.boothRequest.findUnique({where: {id}, select: {status: true, paidAt: true, paymentNote: true}});
      if (!before) throw new HttpError(404, "NOT_FOUND", "Booth booking missing.");
      if (Boolean(before.paidAt) === paid) throw new HttpError(409, "PAYMENT_UNCHANGED", paid ? "This booking is already marked as paid." : "This booking is not marked as paid.");
      if (paid && before.status !== "CONFIRMED") throw new HttpError(409, "BOOTH_NOT_CONFIRMED", "Only a confirmed booking can be marked as paid.");
      const after = await tx.boothRequest.update({where: {id}, data: paid ? {paidAt: new Date(), paidBy: actor.id, paymentNote: reason} : {paidAt: null, paidBy: null, paymentNote: null}, select: {status: true, paidAt: true}});
      const passes = staffPassBlock(after) ? {paused: await pauseBoothStaff(tx, id, "Booth not paid")} : {resumed: await resumeBoothStaff(tx, id)};
      await tx.auditLog.create({data: {adminId: actor.id, action: paid ? "BOOTH_MARKED_PAID" : "BOOTH_MARKED_NOT_PAID", resourceType: "BoothRequest", resourceId: id,
        beforeState: {paidAt: before.paidAt, note: before.paymentNote}, afterState: {paidAt: after.paidAt, reason, staffPasses: passes}}});
      return {id, paidAt: after.paidAt};
    }, {isolationLevel: "Serializable"});
    return NextResponse.json(out, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(isWriteConflict(e) ? new HttpError(409, "CONCURRENT_UPDATE", "The booking changed while saving. Refresh and try again.") : e); }
}
