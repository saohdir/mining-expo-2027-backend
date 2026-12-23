import {ledgerTotals, type LedgerAdjustment, type LedgerReceipt} from "./finance-ledger";

/** What staff see for the QR pass of a conference registration. */
export type ConferencePassState = "WAITING_PAYMENT" | "MISSING" | "ISSUED" | "CLOSED";
type Seat = {status: string; conference: {feeMinor: bigint | null} | null; passes: {status: string; entitlement: string}[];
  invoices: {status: string; totalMinor: bigint; transfers: LedgerReceipt[]; adjustments: LedgerAdjustment[]}[]};

/** Paid means a free programme, or an invoice whose verified receipts (less undone ones) cover the total. */
export function conferencePaid(e: Pick<Seat, "conference" | "invoices">) {
  if (e.conference?.feeMinor === 0n) return true;
  return e.invoices.some(i => i.status === "PAID" && ledgerTotals(i.totalMinor, i.transfers, i.adjustments).invoiceState === "PAID");
}

export function conferencePassState(e: Seat): ConferencePassState {
  if (["REJECTED", "CANCELLED"].includes(e.status)) return "CLOSED";
  if (!conferencePaid(e)) return "WAITING_PAYMENT";
  return e.status === "CONFIRMED" && e.passes.some(p => p.status === "ACTIVE" && p.entitlement !== "EXPO_ENTRY") ? "ISSUED" : "MISSING";
}

export const conferencePassSelect = {conference: {select: {title: true, feeMinor: true}}, passes: {select: {status: true, entitlement: true, issuedAt: true, revokeReason: true, replacedById: true}, orderBy: {issuedAt: "desc"}},
  invoices: {select: {number: true, status: true, totalMinor: true, transfers: {select: {status: true, amountMinor: true}}, adjustments: {select: {type: true, amountMinor: true}}}}} as const;
