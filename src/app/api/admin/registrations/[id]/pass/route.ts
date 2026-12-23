import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {admin} from "@/lib/auth";
import {conferencePassSelect, conferencePassState} from "@/lib/conference-pass";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {maskDestination} from "@/lib/finance-ledger";
import {isWriteConflict} from "@/lib/finance-tx";
import {issueConferencePasses} from "@/lib/passes";
import {passViews, passViewSelect} from "@/lib/pass-view";

type Params = {params: Promise<{id: string}>};
const noStore = {headers: {"Cache-Control": "private,no-store"}};
const HANDLE = ["SUPER_ADMIN", "OPERATIONS"] as const, SEND = [...HANDLE, "FINANCE"] as const;
const schema = z.object({action: z.enum(["SHOW", "SEND", "ISSUE"])}).strict();

async function seat(client: Pick<typeof db, "enrollment">, id: string) {
  z.string().uuid().parse(id);
  const e = await client.enrollment.findUnique({where: {id}, include: {...conferencePassSelect, account: {select: {email: true, profile: {select: {fullName: true}}}}}});
  if (!e || e.type !== "CONFERENCE") throw new HttpError(404, "NOT_FOUND", "Conference registration not found.");
  return {e, state: conferencePassState(e)};
}
function assertPaid(state: string) {
  if (state === "CLOSED") throw new HttpError(409, "REGISTRATION_CLOSED", "This registration was rejected or cancelled, so it cannot have a pass.");
  if (state === "WAITING_PAYMENT") throw new HttpError(409, "PAYMENT_REQUIRED", "The payment is not verified in full yet. Verify the transfer in Payments first.");
}
function assertIssued(state: string) {
  assertPaid(state);
  if (state !== "ISSUED") throw new HttpError(409, "PASS_MISSING", "This registration has no active pass yet. Issue it first.");
}

/** Pass status of a paid conference seat. Never returns the QR itself. */
export async function GET(_req: NextRequest, {params}: Params) {
  try {
    const actor = await admin(["SUPER_ADMIN", "OPERATIONS", "FINANCE", "SALES"]);
    const {id} = await params, {e, state} = await seat(db, id);
    const mail = await db.notificationOutbox.findFirst({where: {topic: "CONFERENCE_PASS_READY", dedupeKey: {startsWith: `conference-pass:${id}:`}}, orderBy: {createdAt: "desc"}, select: {state: true, createdAt: true}});
    const own = e.passes.filter(p => p.entitlement !== "EXPO_ENTRY"), active = own.find(p => p.status === "ACTIVE"), last = own[0];
    return NextResponse.json({id, state, status: e.status, conference: e.conference?.title ?? null, customerName: e.account.profile?.fullName || e.account.email, email: e.account.email ? maskDestination(e.account.email) : null,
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
      const {e, state} = await seat(tx, id);
      if (action === "SEND") {
        assertIssued(state);
        if (!e.account.email) throw new HttpError(409, "NO_EMAIL", "This customer has no e-mail address. Show the QR and hand it over instead.");
        if (await tx.notificationOutbox.count({where: {topic: "CONFERENCE_PASS_READY", dedupeKey: {startsWith: `conference-pass:${id}:`}, createdAt: {gt: new Date(Date.now() - 60000)}}}))
          throw new HttpError(409, "JUST_SENT", "An e-mail about this pass was sent less than a minute ago.");
        await tx.notificationOutbox.create({data: {topic: "CONFERENCE_PASS_READY", dedupeKey: `conference-pass:${id}:${Date.now()}`, payload: {enrollmentId: id}}});
        await tx.auditLog.create(audit("PASS_EMAIL_SENT"));
        return "SENT";
      }
      assertPaid(state);
      if (state === "ISSUED") throw new HttpError(409, "PASS_EXISTS", "This registration already has an active pass.");
      if (e.status !== "CONFIRMED") await tx.enrollment.update({where: {id}, data: {status: "CONFIRMED", confirmedAt: new Date()}});
      const issued = await issueConferencePasses(tx, id);
      await tx.auditLog.create(audit("PASS_ISSUED_BY_STAFF", {previousStatus: e.status, issued}));
      return "ISSUED";
    }, {isolationLevel: "Serializable"});
    try { return NextResponse.json({id, result: await run()}, {status: action === "ISSUE" ? 201 : 200, ...noStore}); }
    catch (e) { if (isWriteConflict(e)) throw new HttpError(409, "BUSY", "Someone else is updating this pass. Reload and try again."); throw e; }
  } catch (e) { return failure(e); }
}
