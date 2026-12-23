import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {admin} from "@/lib/auth";
import {staffPassBlock, staffPassState, staffSnapshot} from "@/lib/booth-staff";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {expireStale, inviteBoothStaff, OPEN_INVITE_STATUSES, staffInviteSchema, staffLimit} from "@/lib/invitations";
import {policies, requireEnabled} from "@/lib/policy";

type Params = {params: Promise<{id: string}>};
const H = {headers: {"Cache-Control": "private,no-store"}};
const MANAGE = ["SUPER_ADMIN", "OPERATIONS"] as const;

async function booking(params: Params["params"]) {
  const id = z.string().uuid().parse((await params).id);
  const b = await db.boothRequest.findUnique({where: {id}, include: {account: {select: {email: true}}}});
  if (!b) throw new HttpError(404, "NOT_FOUND", "Booth booking missing.");
  return b;
}

/** Booth staff of one booking with the status of their QR pass. Never returns the QR itself (see /registrations/[id]/pass). */
export async function GET(_: NextRequest, {params}: Params) {
  try {
    const actor = await admin([...MANAGE, "SALES", "FINANCE"]);
    const b = await booking(params), block = staffPassBlock(b);
    if (!policies.exhibitorStaff()) return NextResponse.json({enabled: false, block, limit: 0, used: 0, manage: false, staff: []}, H);
    await expireStale();
    const rows = await db.invitation.findMany({where: {kind: "EXHIBITOR_STAFF", boothRequestId: b.id}, orderBy: {createdAt: "desc"},
      select: {id: true, email: true, fullName: true, status: true, expiresAt: true, enrollmentId: true, acceptedAccountId: true}});
    const enrollments = await db.enrollment.findMany({where: {id: {in: rows.flatMap(r => r.enrollmentId ?? [])}}, select: {id: true, status: true, profileSnapshot: true}});
    const holders = new Set((await db.eventPass.findMany({where: {eventId: b.eventId, status: "ACTIVE", entitlement: "EXPO_ENTRY", accountId: {in: rows.flatMap(r => r.acceptedAccountId ?? [])}}, select: {accountId: true}})).map(p => p.accountId));
    return NextResponse.json({enabled: true, block, limit: staffLimit(), used: rows.filter(r => OPEN_INVITE_STATUSES.includes(r.status)).length, manage: (MANAGE as readonly string[]).includes(actor.role),
      staff: rows.map(({acceptedAccountId, ...r}) => {
        const e = r.status === "ACCEPTED" && enrollments.find(x => x.id === r.enrollmentId);
        return {...r, pass: e ? staffPassState({enrollmentStatus: e.status, paused: Boolean(staffSnapshot(e.profileSnapshot).pausedForPayment), block, hasExpoPass: holders.has(acceptedAccountId!)}) : null};
      })}, H);
  } catch (e) { return failure(e); }
}

/** Invite a booth staff member for the exhibitor, for example when the names were sent to the PIC by WhatsApp or WeChat. */
export async function POST(req: NextRequest, {params}: Params) {
  try {
    const actor = await admin([...MANAGE]);
    requireEnabled("exhibitorStaff");
    const x = staffInviteSchema.parse(await req.json());
    const invitation = await inviteBoothStaff(await booking(params), x, {adminId: actor.id});
    return NextResponse.json({id: invitation.id, status: invitation.status}, {status: 201, ...H});
  } catch (e) { return failure(e); }
}
