import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {admin} from "@/lib/auth";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {resendStaffInvitation} from "@/lib/invitations";
import {requireEnabled} from "@/lib/policy";

/** Send an open invitation again with a new link; the earlier link stops working. */
export async function POST(_: NextRequest, {params}: {params: Promise<{id: string; inviteId: string}>}) {
  try {
    const actor = await admin(["SUPER_ADMIN", "OPERATIONS"]);
    requireEnabled("exhibitorStaff");
    const {id, inviteId} = z.object({id: z.string().uuid(), inviteId: z.string().uuid()}).parse(await params);
    const booth = await db.boothRequest.findUnique({where: {id}});
    if (!booth) throw new HttpError(404, "NOT_FOUND", "Booth booking missing.");
    await resendStaffInvitation(booth, inviteId, actor.id);
    return NextResponse.json({id: inviteId, status: "INVITED"}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
