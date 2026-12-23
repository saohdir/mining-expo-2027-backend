import {NextRequest, NextResponse} from "next/server";
import {customer} from "@/lib/auth";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {requireEnabled} from "@/lib/policy";
import {assertSameOrigin} from "@/lib/customer-auth";
import {staffPassBlock} from "@/lib/booth-staff";
import {expireStale, inviteBoothStaff, OPEN_INVITE_STATUSES, staffInviteSchema, staffLimit} from "@/lib/invitations";

const H = {headers: {"Cache-Control": "private,no-store"}};

async function ownBooth(id: string, accountId: string) {
  const b = await db.boothRequest.findFirst({where: {id, accountId}, include: {account: {select: {email: true}}}});
  if (!b) throw new HttpError(404, "NOT_FOUND", "Booking not found.");
  return b;
}
async function list(boothRequestId: string) {
  await expireStale();
  const rows = await db.invitation.findMany({where: {kind: "EXHIBITOR_STAFF", boothRequestId}, orderBy: {createdAt: "desc"},
    select: {id: true, email: true, fullName: true, status: true, expiresAt: true, createdAt: true, respondedAt: true}});
  return {limit: staffLimit(), used: rows.filter(r => OPEN_INVITE_STATUSES.includes(r.status)).length, staff: rows};
}

/** FR-156: booth representatives of a confirmed exhibitor booking (individual accounts + expo QR). */
export async function GET(_: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    requireEnabled("exhibitorStaff");
    const acc = await customer(); const {id} = await params;
    const b = await ownBooth(id, acc.id);
    return NextResponse.json({boothStatus: b.status, block: staffPassBlock(b), ...(await list(b.id))}, H);
  } catch (e) { return failure(e); }
}

export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    requireEnabled("exhibitorStaff"); assertSameOrigin(req);
    const acc = await customer(); const {id} = await params;
    const x = staffInviteSchema.parse(await req.json());
    const b = await ownBooth(id, acc.id);
    await inviteBoothStaff(b, x, {accountId: acc.id});
    return NextResponse.json({block: null, ...(await list(b.id))}, {status: 201, ...H});
  } catch (e) { return failure(e); }
}
