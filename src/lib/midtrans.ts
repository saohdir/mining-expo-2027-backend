import {createHash, randomUUID} from "node:crypto";
import {Prisma} from "@prisma/client";
import {db} from "./db";
import {HttpError} from "./errors";
import {constantEqual} from "./security";
import {bankRefHash, isWriteConflict, nextInvoiceNumber, queueCustomerNotice, recomputeInvoice} from "./finance-tx";
import {ledgerTotals} from "./finance-ledger";
import {computeCharges, groupDiscount} from "./invoice-charges";
import {loadCharges} from "./invoice-charges-store";
import {switchOn} from "./app-settings";

/** Midtrans Snap (hosted payment page) for PAID CONFERENCES only (client feedback, Dec 2026). Booth invoices stay manual.
 * - The server key is read from the environment and never leaves the server; card data is entered on Midtrans' page.
 * - A notification is only a trigger: after the signature check, the payment status is read again from Midtrans' API.
 * - Money is posted once per order into the same append-only ledger as bank transfers (ManualTransfer, source "MIDTRANS"). */
export const MIDTRANS_SWITCH = "payment.midtrans.enabled";
const TTL_MS = 24 * 3600000;
const serverKey = () => process.env.MIDTRANS_SERVER_KEY?.trim() || "";
export const midtransConfigured = () => Boolean(serverKey());
export const midtransProduction = () => process.env.MIDTRANS_IS_PRODUCTION === "true";
export const midtransAvailable = async () => midtransConfigured() && await switchOn(MIDTRANS_SWITCH);
const snapBase = () => (process.env.MIDTRANS_SNAP_URL || (midtransProduction() ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com")).replace(/\/$/, "");
const apiBase = () => (process.env.MIDTRANS_API_URL || (midtransProduction() ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com")).replace(/\/$/, "");

async function call(url: string, body?: unknown) {
  let r: Response;
  try {
    r = await fetch(url, {method: body ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: {Accept: "application/json", "Content-Type": "application/json", Authorization: "Basic " + Buffer.from(serverKey() + ":").toString("base64")}, ...(body ? {body: JSON.stringify(body)} : {})});
  } catch { throw new HttpError(502, "GATEWAY_UNAVAILABLE", "The online payment service did not answer. Try again, or pay by bank transfer."); }
  return {status: r.status, json: await r.json().catch(() => ({})) as Record<string, unknown>};
}

export type MidtransStatus = {order_id?: string; status_code?: string; gross_amount?: string; signature_key?: string; transaction_status?: string; fraud_status?: string; transaction_id?: string; payment_type?: string; settlement_time?: string; transaction_time?: string};
export function validSignature(n: MidtransStatus, key = serverKey()) {
  if (!key || !n.order_id || !n.status_code || !n.gross_amount || !n.signature_key) return false;
  return constantEqual(createHash("sha512").update(n.order_id + n.status_code + n.gross_amount + key).digest("hex"), n.signature_key.toLowerCase());
}
/** Midtrans status → what it means for us. A card "capture" under fraud challenge is not money yet; "deny" lets the customer retry. */
export function outcome(s: MidtransStatus): "PAID" | "PENDING" | "EXPIRED" | "FAILED" | "REFUNDED" {
  const t = s.transaction_status;
  if ((t === "settlement" || t === "capture") && (!s.fraud_status || s.fraud_status === "accept")) return "PAID";
  if (t === "expire") return "EXPIRED";
  if (t === "cancel" || t === "failure") return "FAILED";
  if (t && ["refund", "partial_refund", "chargeback", "partial_chargeback"].includes(t)) return "REFUNDED";
  return "PENDING";
}
/** Midtrans times are WIB without a zone ("2027-01-31 14:05:00"). */
const wibDate = (v?: string) => { const d = v ? new Date(v.replace(" ", "T") + "+07:00") : new Date(); return Number.isNaN(d.getTime()) ? new Date() : d; };
const wibStamp = (d: Date) => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 19).replace("T", " ") + " +0700";

async function retrying<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (!isWriteConflict(e)) throw e; if (i >= 3) throw new HttpError(409, "CONCURRENT_UPDATE", "This booking changed during processing. Refresh and try again."); }
  }
}
const serializable = {isolationLevel: Prisma.TransactionIsolationLevel.Serializable};
const PAYABLE = ["ISSUED", "SENT", "PARTIALLY_PAID", "OVERDUE"];

/** The conference invoice to pay online: the one Finance already issued, or a new one issued automatically from the approved
 * fee (same group discount and tax rules as invoices drafted in the CMS). */
async function invoiceForEnrollment(accountId: string, enrollmentId: string) {
  const charges = await loadCharges();
  return retrying(() => db.$transaction(async tx => {
    const e = await tx.enrollment.findFirst({where: {id: enrollmentId, accountId, type: "CONFERENCE"}, include: {conference: true, invoices: {where: {status: {notIn: ["CANCELLED", "VOID"]}}, orderBy: {createdAt: "desc"}}}});
    if (!e) throw new HttpError(404, "BOOKING_NOT_FOUND", "Conference booking not found.");
    if (!["SUBMITTED", "PENDING_REVIEW"].includes(e.status)) throw new HttpError(409, "BOOKING_NOT_PAYABLE", "This conference booking is not waiting for payment.");
    const current = e.invoices[0];
    if (current?.status === "DRAFT") throw new HttpError(409, "INVOICE_IN_PREPARATION", "The organizer is preparing your invoice. You can pay as soon as it is issued.");
    if (current) return current.id;
    const fee = e.conference?.feeMinor;
    if (fee === null || fee === undefined) throw new HttpError(409, "FEE_NOT_APPROVED", "Conference fee has not been approved.");
    if (fee === 0n) throw new HttpError(409, "FREE_CONFERENCE", "This conference is free; no payment is needed.");
    const size = e.groupId ? await tx.enrollment.count({where: {groupId: e.groupId, status: {notIn: ["CANCELLED", "REJECTED"]}}}) : 0;
    const discount = size ? groupDiscount(charges, fee, size) : null;
    const items = [{description: ("Conference: " + e.conference!.title).slice(0, 200), quantity: 1, unitPriceMinor: fee, amountMinor: fee, kind: "ITEM"},
      ...(discount ? [discount] : []), ...computeCharges(charges, fee + (discount?.amountMinor ?? 0n), "CONFERENCE")];
    const total = items.reduce((a, i) => a + i.amountMinor, 0n);
    const number = await nextInvoiceNumber(tx);
    const inv = await tx.invoice.create({data: {number, accountId, enrollmentId, status: "ISSUED", issuedAt: new Date(), totalMinor: total, items: {create: items}}});
    await tx.manualPaymentRequest.updateMany({where: {enrollmentId, status: {in: ["NEW", "REVIEWING"]}}, data: {status: "INVOICED"}});
    await tx.notificationOutbox.create({data: {topic: "INVOICE_ISSUED", dedupeKey: "invoice-issued:" + inv.id, payload: {invoiceId: inv.id, accountId}}});
    await tx.auditLog.create({data: {accountId, action: "INVOICE_ISSUED", resourceType: "Invoice", resourceId: inv.id, afterState: {number, automatic: true, reason: "ONLINE_PAYMENT"}}});
    return inv.id;
  }, serializable));
}

/** Starts (or continues) an online payment and returns Midtrans' payment page address. */
export async function startOnlinePayment(accountId: string, target: {enrollmentId?: string; invoiceId?: string}, returnBase: string) {
  if (!await midtransAvailable()) throw new HttpError(503, "ONLINE_PAYMENT_UNAVAILABLE", "Online payment is not available right now. Please pay by bank transfer.");
  const invoiceId = target.invoiceId || await invoiceForEnrollment(accountId, target.enrollmentId!);
  const inv = await db.invoice.findFirst({where: {id: invoiceId, accountId}, include: {transfers: true, adjustments: true, enrollment: true, account: {include: {profile: true}}, gatewayPayments: {where: {status: "PENDING"}, orderBy: {createdAt: "desc"}}}});
  if (!inv) throw new HttpError(404, "NOT_FOUND", "Invoice not found.");
  if (inv.enrollment?.type !== "CONFERENCE") throw new HttpError(409, "MANUAL_TRANSFER_ONLY", "Online payment is only for conference invoices. Pay this invoice by bank transfer.");
  if (!PAYABLE.includes(inv.status) || !["SUBMITTED", "PENDING_REVIEW"].includes(inv.enrollment.status)) throw new HttpError(409, "INVOICE_NOT_PAYABLE", "This invoice is not awaiting payment.");
  if (inv.transfers.some(t => t.status === "PENDING_VERIFICATION")) throw new HttpError(409, "TRANSFER_BEING_CHECKED", "Finance is still checking your bank transfer. Wait for the result before paying online.");
  const amount = ledgerTotals(inv.totalMinor, inv.transfers, inv.adjustments).outstanding;
  // An earlier attempt may already be paid (missed notification): check before opening another one.
  for (const p of inv.gatewayPayments) {
    const now = await syncOrder(p.orderId);
    if (now === "PAID" || now === "REVIEW") throw new HttpError(409, "ALREADY_PAID", "Your online payment was already received. Refresh this page to see the result.");
    if (now === "PENDING" && p.redirectUrl && p.amountMinor === amount && p.expiresAt.getTime() - Date.now() > 30 * 60000) return {redirectUrl: p.redirectUrl, orderId: p.orderId, invoiceId: inv.id, invoiceNumber: inv.number};
  }
  const orderId = "IMDX-" + randomUUID(), start = new Date();
  // Stored first: if our server stops after Midtrans accepted the order, its notification can still be matched.
  const row = await db.gatewayPayment.create({data: {orderId, invoiceId: inv.id, amountMinor: amount, expiresAt: new Date(start.getTime() + TTL_MS)}});
  const fail = async (e: HttpError) => { await db.gatewayPayment.updateMany({where: {id: row.id, status: "PENDING"}, data: {status: "FAILED", note: e.code}}); throw e; };
  const r = await call(snapBase() + "/snap/v1/transactions", {
    transaction_details: {order_id: orderId, gross_amount: Number(amount)},
    item_details: [{id: inv.number, price: Number(amount), quantity: 1, name: ("Invoice " + inv.number).slice(0, 50)}],
    customer_details: {first_name: (inv.account.profile?.fullName || "Participant").slice(0, 255), email: inv.account.email || undefined, phone: inv.account.phone || undefined},
    callbacks: {finish: returnBase + "/account?tab=payments&online=1"},
    expiry: {start_time: wibStamp(start), unit: "hour", duration: 24}, page_expiry: {unit: "hour", duration: 24}
  }).catch(fail);
  const redirectUrl = typeof r.json.redirect_url === "string" ? r.json.redirect_url : "";
  if (r.status !== 201 || !redirectUrl.startsWith(snapBase() + "/")) {
    console.error("Midtrans refused a transaction", r.status, JSON.stringify(r.json.error_messages ?? "").slice(0, 300));
    return fail(new HttpError(502, "GATEWAY_REFUSED", "The online payment could not be started. Try again later, or pay by bank transfer."));
  }
  await db.gatewayPayment.update({where: {id: row.id}, data: {redirectUrl}});
  await db.auditLog.create({data: {accountId, action: "ONLINE_PAYMENT_STARTED", resourceType: "Invoice", resourceId: inv.id, afterState: {orderId, amountMinor: amount.toString()}}});
  return {redirectUrl, orderId, invoiceId: inv.id, invoiceNumber: inv.number};
}

/** Reads the authoritative status from Midtrans and applies it. Safe to call any number of times. */
export async function syncOrder(orderId: string): Promise<string | null> {
  const p = await db.gatewayPayment.findUnique({where: {orderId}});
  if (!p) return null;
  const r = await call(apiBase() + "/v2/" + encodeURIComponent(orderId) + "/status");
  await db.gatewayPayment.update({where: {id: p.id}, data: {lastCheckedAt: new Date()}});
  const s = r.json as MidtransStatus;
  // 404 = the customer opened the page but has not chosen a payment method yet.
  if (r.status === 404 || s.status_code === "404") {
    if (p.status !== "PENDING" || p.expiresAt.getTime() + 3600000 > Date.now()) return p.status;
    await db.gatewayPayment.updateMany({where: {id: p.id, status: "PENDING"}, data: {status: "EXPIRED"}});
    return "EXPIRED";
  }
  if (r.status >= 400 || s.order_id !== orderId || !s.transaction_status) throw new HttpError(502, "GATEWAY_UNAVAILABLE", "The payment status could not be read. Try again in a moment.");
  const o = outcome(s);
  if (o === "PAID") return postPayment(orderId, s);
  if (o === "REFUNDED") return flagRefund(orderId, s);
  if (o === "PENDING") { await db.gatewayPayment.updateMany({where: {id: p.id, status: "PENDING"}, data: {paymentType: s.payment_type, transactionId: s.transaction_id}}); return p.status; }
  await db.gatewayPayment.updateMany({where: {id: p.id, status: "PENDING"}, data: {status: o, paymentType: s.payment_type, transactionId: s.transaction_id}});
  return (await db.gatewayPayment.findUniqueOrThrow({where: {id: p.id}})).status;
}

/** Posts one confirmed payment to the ledger; full payment confirms the seat and issues the pass (recomputeInvoice).
 * Money that no longer fits the invoice (cancelled, already paid, other amount) is never dropped: it goes to Finance review. */
async function postPayment(orderId: string, s: MidtransStatus) {
  return retrying(() => db.$transaction(async tx => {
    const p = await tx.gatewayPayment.findUniqueOrThrow({where: {orderId}, include: {invoice: {include: {transfers: true, adjustments: true, enrollment: true}}}});
    if (["PAID", "REVIEW", "REFUNDED"].includes(p.status)) return p.status;
    const inv = p.invoice, paidAt = wibDate(s.settlement_time || s.transaction_time);
    const base = {paymentType: s.payment_type, transactionId: s.transaction_id, paidAt};
    const problem = Number(s.gross_amount) !== Number(p.amountMinor) ? "AMOUNT_MISMATCH"
      : !PAYABLE.includes(inv.status) ? "INVOICE_" + inv.status
      : !["SUBMITTED", "PENDING_REVIEW"].includes(inv.enrollment?.status || "") ? "BOOKING_" + (inv.enrollment?.status || "MISSING")
      : p.amountMinor > ledgerTotals(inv.totalMinor, inv.transfers, inv.adjustments).outstanding ? "EXCEEDS_OUTSTANDING" : null;
    if (problem) {
      await tx.gatewayPayment.update({where: {id: p.id}, data: {...base, status: "REVIEW", note: problem}});
      await tx.notification.create({data: {audienceRole: "FINANCE", type: "ONLINE_PAYMENT_NEEDS_REVIEW", recordType: "Invoice", recordId: inv.id}});
      await tx.auditLog.create({data: {accountId: inv.accountId, action: "ONLINE_PAYMENT_NEEDS_REVIEW", resourceType: "Invoice", resourceId: inv.id, afterState: {orderId, problem, amountMinor: p.amountMinor.toString()}}});
      return "REVIEW";
    }
    const t = await tx.manualTransfer.create({data: {invoiceId: inv.id, amountMinor: p.amountMinor, source: "MIDTRANS", status: "VERIFIED", bankReference: bankRefHash("MIDTRANS:" + (s.transaction_id || orderId)),
      transferredAt: paidAt, verifiedAt: new Date(), verifiedBy: "MIDTRANS", decisionReason: "Confirmed by Midtrans" + (s.payment_type ? " (" + s.payment_type + ")" : "")}});
    await tx.gatewayPayment.update({where: {id: p.id}, data: {...base, status: "PAID", transferId: t.id}});
    await recomputeInvoice(tx, inv.id);
    await queueCustomerNotice(tx, "ONLINE_PAYMENT_RECEIVED", inv.id, t.id);
    await tx.auditLog.create({data: {accountId: inv.accountId, action: "ONLINE_PAYMENT_RECEIVED", resourceType: "ManualTransfer", resourceId: t.id, afterState: {invoiceId: inv.id, orderId, amountMinor: p.amountMinor.toString(), paymentType: s.payment_type ?? null}}});
    return "PAID";
  }, serializable));
}

/** Refunds and chargebacks happen in the Midtrans dashboard. We flag them; Finance appends the correction in the ledger. */
async function flagRefund(orderId: string, s: MidtransStatus) {
  await db.$transaction(async tx => {
    const p = await tx.gatewayPayment.findUniqueOrThrow({where: {orderId}});
    if (p.note === s.transaction_status) return; // already flagged
    const n = await tx.gatewayPayment.updateMany({where: {id: p.id, status: p.status, note: p.note}, data: {status: "REFUNDED", note: s.transaction_status}});
    if (n.count !== 1) return;
    await tx.notification.create({data: {audienceRole: "FINANCE", type: "ONLINE_PAYMENT_REFUND_REPORTED", recordType: "Invoice", recordId: p.invoiceId}});
    await tx.auditLog.create({data: {action: "ONLINE_PAYMENT_REFUND_REPORTED", resourceType: "Invoice", resourceId: p.invoiceId, afterState: {orderId, status: s.transaction_status}}});
  });
  return "REFUNDED";
}

/** Worker step: picks up payments whose notification never arrived (checked at most every 10 minutes). */
export async function syncPendingPayments(limit = 20) {
  if (!midtransConfigured()) return;
  const before = new Date(Date.now() - 10 * 60000);
  const rows = await db.gatewayPayment.findMany({where: {status: "PENDING", createdAt: {lt: before}, OR: [{lastCheckedAt: null}, {lastCheckedAt: {lt: before}}]}, orderBy: {createdAt: "asc"}, take: limit, select: {id: true, orderId: true}});
  for (const r of rows) await syncOrder(r.orderId).catch(async () => { await db.gatewayPayment.update({where: {id: r.id}, data: {lastCheckedAt: new Date()}}); console.error("Midtrans status check failed for one order"); });
}
