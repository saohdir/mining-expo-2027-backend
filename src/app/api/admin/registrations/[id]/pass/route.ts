import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {admin} from "@/lib/auth";
import {staffPassBlock, staffPassState, staffSnapshot} from "@/lib/booth-staff";
import {conferencePassSelect, conferencePassState} from "@/lib/conference-pass";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {maskDestination} from "@/lib/finance-ledger";
import {isWriteConflict} from "@/lib/finance-tx";
import {issueStaffPass} from "@/lib/invitations";
import {issueConferencePasses} from "@/lib/passes";
import {passViews, passViewSelect} from "@/lib/pass-view";

type Params = {params: Promise<{id: string}>};
const noStore = {headers: {"Cache-Control": "private,no-store"}};
const HANDLE = ["SUPER_ADMIN", "OPERATIONS"] as const, SEND = [...HANDLE, "FINANCE"] as const;
const schema = z.object({action: z.enum(["SHOW", "SEND", "ISSUE"])}).strict();

// The e-mail job of each kind of pass; the worker checks again that the registration is still confirmed.
const MAIL = {CONFERENCE: {topic: "CONFERENCE_PASS_READY", key: "conference-pass:"}, BOOTH_STAFF: {topic: "PASS_READY", key: "pass-ready:"}} as const;

/** A conference seat, or a booth staff member whose pass depends on the booth payment. */
async function seat(client: Pick<typeof db, "enrollment" | "boothRequest" | "eventPass">, id: string) {
  z.string().uuid().parse(id);
  const e = await client.enrollment.findUnique({where: {id}, include: {...conferencePassSelect, account: {select: {email: true, profile: {select: {fullName: true}}}}}});
  const staff = staffSnapshot(e?.profileSnapshot);
  if (e?.type === "VISITOR" && staff.role === "EXHIBITOR_STAFF" && staff.boothRequestId) {
    const booth = await client.boothRequest.findUniqueOrThrow({where: {id: staff.boothRequestId}, select: {id: true, status: true, paidAt: true, companySnapshot: true}});
    const expo = await client.eventPass.findFirst({where: {accountId: e.accountId, eventId: e.eventId, status: "ACTIVE", entitlement: "EXPO_ENTRY"}, select: {status: true, issuedAt: true}});
    return {e, booth, kind: "BOOTH_STAFF" as const, expo, state: staffPassState({enrollmentStatus: e.status, paused: Boolean(staff.pausedForPayment), block: staffPassBlock(booth), hasExpoPass: Boolean(expo)})};
  }
  if (!e || e.type !== "CONFERENCE") throw new HttpError(404, "NOT_FOUND", "Registration with a managed pass not found.");
  return {e, booth: null, kind: "CONFERENCE" as const, expo: null, state: conferencePassState(e)};
}
function assertPaid(state: string) {
  if (state === "CLOSED") throw new HttpError(409, "REGISTRATION_CLOSED", "This registration was rejected or cancelled, so it cannot have a pass.");
  if (state === "WAITING_PAYMENT") throw new HttpError(409, "PAYMENT_REQUIRED", "The payment is not confirmed yet. Verify the transfer in Payments, or mark the booth as paid in Booth bookings, first.");
}
function assertIssued(state: string) {
  assertPaid(state);
  if (state !== "ISSUED") throw new HttpError(409, "PASS_MISSING", "This registration has no active pass yet. Issue it first.");
}

/** Pass status of a paid conference seat or a booth staff member. Never returns the QR itself. */
export async function GET(_req: NextRequest, {params}: Params) {
  try {
    const actor = await admin(["SUPER_ADMIN", "OPERATIONS", "FINANCE", "SALES"]);
    const {id} = await params, {e, state, kind, booth, expo} = await seat(db, id);
    const mail = await db.notificationOutbox.findFirst({where: {topic: MAIL[kind].topic, dedupeKey: {startsWith: MAIL[kind].key + id}}, orderBy: {createdAt: "desc"}, select: {state: true, createdAt: true}});
    const own = booth ? e.passes : e.passes.filter(p => p.entitlement !== "EXPO_ENTRY"), active = expo ?? own.find(p => p.status === "ACTIVE"), last = own[0];
    return NextResponse.json({id, kind, state, status: e.status, conference: booth ? (booth.companySnapshot as {name?: string} | null)?.name ?? null : e.conference?.title ?? null, boothRequestId: booth?.id ?? null, customerName: e.account.profile?.fullName || e.account.email, email: e.account.email ? maskDestination(e.account.email) : null,
      free: e.conference?.feeMinor === 0n, invoice: e.invoices.find(i => i.status === "PAID")?.number ?? e.invoices.find(i => !["VOID", "CANCELLED"].includes(i.status))?.number ?? null,
      issuedAt: state === "ISSUED" ? active?.issuedAt ?? null : null, revokeReason: !active && last?.status === "REVOKED" ? last.revokeReason : null,
      lastEmail: mail && {at: mail.createdAt, state: mail.state},
      can: {handle: (HANDLE as readonly string[]).includes(actor.role), send: (SEND as readonly string[]).includes(actor.role)}}, noStore);
  } catch (e) { return failure(e); }
}

/** SHOW the QR to hand it over, SEND the "pass ready" e-mail, or ISSUE a pass that is missing. Only once the payment is verified. */
export async function POST(req: NextRequest, {params}: Params) {
  try {
    const {action} = schema.parse(await req.json());
    const actor = await admin(action === "SEND" ? [...SEND] : [...HANDLE]);
    const {id} = await params;
    const audit = (name: string, afterState = {}) => ({data: {adminId: actor.id, action: name, resourceType: "Enrollment", resourceId: id, afterState}});
    if (action === "SHOW") {
      const {e, state} = await seat(db, id); assertIssued(state);
      // The customer also needs the exhibition pass at the main entrance; it may come from another registration of the same account.
      const passes = await db.eventPass.findMany({where: {accountId: e.accountId, eventId: e.eventId, status: "ACTIVE", OR: [{enrollmentId: id}, {entitlement: "EXPO_ENTRY"}]}, include: passViewSelect});
      await db.auditLog.create(audit("PASS_SHOWN_TO_STAFF", {passIds: passes.map(p => p.id)}));
      return NextResponse.json({passes: await passViews(passes)}, noStore);
    }
    const run = () => db.$transaction(async tx => {
      const {e, state, kind} = await seat(tx, id);
      if (action === "SEND") {
        assertIssued(state);
        if (!e.account.email) throw new HttpError(409, "NO_EMAIL", "This customer has no e-mail address. Show the QR and hand it over instead.");
        if (await tx.notificationOutbox.count({where: {topic: MAIL[kind].topic, dedupeKey: {startsWith: MAIL[kind].key + id}, createdAt: {gt: new Date(Date.now() - 60000)}}}))
          throw new HttpError(409, "JUST_SENT", "An e-mail about this pass was sent less than a minute ago.");
        await tx.notificationOutbox.create({data: {topic: MAIL[kind].topic, dedupeKey: `${MAIL[kind].key}${id}:${Date.now()}`, payload: {enrollmentId: id}}});
        await tx.auditLog.create(audit("PASS_EMAIL_SENT"));
        return "SENT";
      }
      assertPaid(state);
      if (state === "ISSUED") throw new HttpError(409, "PASS_EXISTS", "This registration already has an active pass.");
      let issued;
      if (kind === "BOOTH_STAFF") issued = Number(await issueStaffPass(tx, id));
      else {
        if (e.status !== "CONFIRMED") await tx.enrollment.update({where: {id}, data: {status: "CONFIRMED", confirmedAt: new Date()}});
        issued = await issueConferencePasses(tx, id);
      }
      await tx.auditLog.create(audit("PASS_ISSUED_BY_STAFF", {previousStatus: e.status, issued}));
      return "ISSUED";
    }, {isolationLevel: "Serializable"});
    try { return NextResponse.json({id, result: await run()}, {status: action === "ISSUE" ? 201 : 200, ...noStore}); }
    catch (e) { if (isWriteConflict(e)) throw new HttpError(409, "BUSY", "Someone else is updating this pass. Reload and try again."); throw e; }
  } catch (e) { return failure(e); }
}
