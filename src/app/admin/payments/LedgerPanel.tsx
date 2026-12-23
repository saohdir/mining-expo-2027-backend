"use client";
import {useConfirm, type ConfirmOptions} from "../components/Confirm";
import {useCallback, useEffect, useState} from "react";

type Ledger = {
  id: string; number: string; status: string; fileName: string | null; replaceable: boolean; totalMinor: string;
  summary: {state: string; overdue: boolean; paidMinor: string; outstandingMinor: string; refundedMinor: string; pendingProofs: number};
  receipts: {id: string; source: string; status: string; amountMinor: string; transferredAt: string | null; approvalRequired: boolean; submittedBy: string | null; verifiedBy: string | null; decisionReason?: string | null; payerName?: string | null; hasProof: boolean; createdAt: string}[];
  onlinePayments: {orderId: string; status: string; amountMinor: string; paymentType: string | null; note: string | null; paidAt: string | null; createdAt: string}[];
  adjustments: {id: string; type: string; transferId: string | null; amountMinor: string; reason: string; createdAt: string}[];
  deliveries: {id: string; channel: string; destinationMasked: string; status: string; createdAt: string; sentAt: string | null}[];
};
const rp = (v: string) => "Rp " + Number(v).toLocaleString("id-ID");
const wib = (d?: string | null) => d ? new Date(d).toLocaleString("en-GB", {timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short"}) + " WIB" : "—";
async function call(url: string, method = "GET", data?: unknown) {
  const r = await fetch(url, {method, cache: "no-store", headers: data ? {"Content-Type": "application/json"} : undefined, body: data ? JSON.stringify(data) : undefined});
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.message || body.error || "Request failed");
  return body;
}

/** Finance ledger (FR-128/129/131/132, AT-063/064/069/087): customer proofs, approvals,
 * undoing a wrong verification, refund records, replacing the invoice file, cancellation with entitlement revocation, delivery log. */
export function LedgerPanel({invoiceId, me, onChanged}: {invoiceId: string; me: {id?: string; role: string}; onChanged: () => void}) {
  const [l, setL] = useState<Ledger | null>(null), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(""), [amount, setAmount] = useState(""), [ref, setRef] = useState("");
  const finance = ["FINANCE", "SUPER_ADMIN"].includes(me.role);
  const load = useCallback(async () => { try { setL(await call("/api/admin/invoices/" + invoiceId + "/ledger")); } catch (e) { setMsg(e instanceof Error ? e.message : "Unable to load ledger"); } }, [invoiceId]);
  useEffect(() => { void load(); }, [load]);
  const ask = useConfirm();
  const act = async (fn: (why: string) => Promise<unknown>, ok: string, o: ConfirmOptions) => {
    const r = await ask({...o, reason: {min: 10, initial: reason.trim()}}); if (!r) return;
    setBusy(true); setMsg("");
    try { await fn(r.reason); setMsg(ok); setReason(""); setAmount(""); setRef(""); await load(); onChanged(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  };
  if (!l) return <p className="micro">{msg || "Loading ledger…"}</p>;
  const pending = l.receipts.filter(r => r.status === "PENDING_VERIFICATION");
  const undone = (id: string) => l.adjustments.filter(a => a.type === "REVERSAL" && a.transferId === id).reduce((n, a) => n + Number(a.amountMinor), 0);
  const verified = l.receipts.filter(r => r.status === "VERIFIED").map(r => ({...r, left: String(Number(r.amountMinor) - undone(r.id))})).filter(r => r.left !== "0");
  return <section className="cms-card ledger-panel" aria-label="Payment ledger">
    <h3>Payment records</h3>
    {l.fileName && <p><a href={"/api/admin/invoices/" + invoiceId + "/file"}>Download the uploaded invoice ({l.fileName})</a></p>}
    <p className="micro">Customer view: <strong>{l.summary.state.replaceAll("_", " ")}</strong>{l.summary.overdue ? " · OVERDUE" : ""} · refunded {rp(l.summary.refundedMinor)}</p>
    <table className="cms-table"><thead><tr><th>Entry</th><th>Amount</th><th>Status</th><th>Date</th><th /></tr></thead><tbody>
      {l.receipts.map(r => <tr key={r.id}>
        <td>{r.source === "CUSTOMER_PROOF" ? "Customer proof" : r.source === "MIDTRANS" ? "Online payment (Midtrans)" : "Finance receipt"}{r.approvalRequired ? " (needs 2nd approval)" : ""}{r.payerName ? " · " + r.payerName : ""}</td>
        <td>{rp(r.amountMinor)}</td><td>{r.status.replaceAll("_", " ")}{r.decisionReason ? " — " + r.decisionReason : ""}</td><td>{wib(r.transferredAt || r.createdAt)}</td>
        <td>{r.hasProof && finance && <a href={"/api/admin/manual-transfers/" + r.id + "/proof"} target="_blank" rel="noreferrer">View proof</a>}</td></tr>)}
      {l.adjustments.map(a => <tr key={a.id}><td>{a.type === "REVERSAL" ? "Verification undone" : "Refund payout"}</td><td>−{rp(a.amountMinor)}</td><td>{a.reason}</td><td>{wib(a.createdAt)}</td><td /></tr>)}
    </tbody></table>
    {l.onlinePayments.some(o => o.status === "REVIEW") && <p className="warning" role="alert">Midtrans received money that could not be applied to this invoice (see below). Refund it in the Midtrans dashboard, or record it here after checking.</p>}
    {l.onlinePayments.some(o => o.status === "REFUNDED") && <p className="warning" role="alert">Midtrans reported a refund or chargeback. Undo the verification of that payment below.</p>}
    {l.onlinePayments.length > 0 && <><h4>Online payment attempts</h4><ul className="micro">{l.onlinePayments.map(o => <li key={o.orderId}>{o.status === "REVIEW" ? "NEEDS REVIEW" : o.status} · {rp(o.amountMinor)}{o.paymentType ? " · " + o.paymentType.replaceAll("_", " ") : ""}{o.note ? " · " + o.note.replaceAll("_", " ").toLowerCase() : ""} · {wib(o.paidAt || o.createdAt)} · order {o.orderId}</li>)}</ul></>}
    {finance && <div className="form-grid">
      <label>Reason / audit note (optional here; asked again when you confirm)<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={400} /></label>
      {pending.map(p => <div key={p.id} className="cms-row-actions">
        <span className="micro">{p.source === "CUSTOMER_PROOF" ? "Proof" : "Receipt"} {rp(p.amountMinor)} pending.</span>
        {p.approvalRequired ? <button disabled={busy} onClick={() => void act(why => call("/api/admin/manual-transfers/" + p.id + "/approve", "POST", {reason: why}), "Second approval recorded.", {title: `Approve the ${rp(p.amountMinor)} receipt?`, tone: "warning", confirmLabel: "Yes, approve receipt", changes: ["The receipt becomes VERIFIED and the invoice balance is recalculated."], impact: ["The customer is notified that payment was verified.", "Paid bookings may be confirmed and passes issued automatically."]})}>Approve receipt</button>
          : p.source === "CUSTOMER_PROOF" && <>
            <input aria-label="Amount on bank statement (IDR)" placeholder="Amount on bank statement" inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ""))} />
            <input aria-label="Bank statement reference" placeholder="Bank statement reference" value={ref} onChange={e => setRef(e.target.value)} />
            <button disabled={busy || !amount || ref.length < 4} onClick={() => void act(why => call("/api/admin/invoices/" + invoiceId + "/verify-transfer", "POST",
              {amountMinor: amount, bankReference: ref, transferredAt: p.transferredAt || new Date().toISOString(), bankVerified: true, reason: why, proofTransferId: p.id}), "Funds verified against bank statement.", {title: `Verify ${rp(amount || "0")} against the bank statement?`, tone: "warning", confirmLabel: "Yes, verify funds", changes: [`A verified receipt of ${rp(amount || "0")} (reference ${ref}) is added to the ledger.`], impact: ["The invoice balance and status change; the customer is notified.", "Large amounts may need a second approver (maker-checker)."]})}>Verify this proof (bank checked)</button></>}
        <button className="ghost" disabled={busy} onClick={() => void act(why => call("/api/admin/manual-transfers/" + p.id + "/reject", "POST", {reason: why}), "Marked as not matched.", {title: "Reject this proof or receipt?", tone: "danger", confirmLabel: "Yes, reject", changes: ["It is marked as not matched and does not count toward the paid amount."], impact: ["The customer sees that the transfer could not be matched and may send a new proof."]})}>Reject</button>
      </div>)}
      {verified.length > 0 && <fieldset><legend>Verified by mistake?</legend>
        {verified.map(r => <div className="cms-row-actions" key={r.id}><span className="micro">{rp(r.left)} · {wib(r.transferredAt)}</span>
          <button type="button" className="ghost" disabled={busy} onClick={() => void act(why => call("/api/admin/invoices/" + invoiceId + "/adjustments", "POST", {type: "REVERSAL", transferId: r.id, amountMinor: r.left, reason: why}), "Verification undone.", {title: `Undo the verification of ${rp(r.left)}?`, tone: "danger", confirmLabel: "Yes, undo verification", changes: [`${rp(r.left)} no longer counts as paid. The original entry stays in the history.`], impact: ["The invoice may return to awaiting payment.", "A seat that was confirmed by this payment goes back to review and its pass stops working.", "The customer is notified."]})}>Undo verification</button></div>)}
      </fieldset>}
      {["CANCELLED", "VOID"].includes(l.status) && l.summary.state === "REFUND_PENDING" && <fieldset><legend>Record executed refund payout</legend>
        <label>Refund amount (IDR)<input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ""))} /></label>
        <label>Outgoing bank reference<input value={ref} onChange={e => setRef(e.target.value)} /></label>
        <button disabled={busy || !amount || ref.length < 4} onClick={() => void act(why => call("/api/admin/invoices/" + invoiceId + "/adjustments", "POST", {type: "REFUND", amountMinor: amount, payoutReference: ref, reason: why, bankVerified: true}), "Refund recorded.", {title: `Record a refund payout of ${rp(amount || "0")}?`, tone: "danger", confirmLabel: "Yes, record refund", changes: [`Refund with outgoing bank reference ${ref} is added to the ledger.`], impact: ["The customer sees the invoice as refunded.", "Only record this after the bank transfer was actually sent."]})}>Record refund (bank payout confirmed)</button>
      </fieldset>}
      {l.replaceable && <form onSubmit={e => { e.preventDefault(); const form = e.currentTarget, fd = new FormData(form); void act(async why => {
          fd.set("reason", why); const r = await fetch("/api/admin/invoices/" + invoiceId + "/file", {method: "PUT", body: fd}), j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(" ") || "The file could not be uploaded."); form.reset();
        }, "Invoice replaced. The customer now downloads the new file.", {title: "Replace this invoice?", tone: "warning", confirmLabel: "Yes, replace invoice", changes: ["The customer downloads the new file from now on and is told by email."], impact: ["The previous file is no longer shown to the customer."]}); }}>
        <fieldset data-testid="replace-invoice"><legend>Wrong invoice? Upload a new file</legend>
          <label>Invoice number<input name="number" required minLength={3} maxLength={60} defaultValue={/^IMDX\/\d{4}\/\d+$/.test(l.number) ? "" : l.number} key={l.number} /></label>
          <label>Invoice total (IDR)<input name="amountMinor" required type="number" min="1" step="1" defaultValue={l.totalMinor} key={l.totalMinor} /></label>
          <label>New invoice file (PDF, PNG, JPG or WebP, max 10 MB)<input name="file" type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" /></label>
          <button className="ghost" disabled={busy}>Replace invoice</button></fieldset></form>}
      {!["CANCELLED", "VOID"].includes(l.status) && <fieldset><legend>Cancel invoice</legend>
        <p className="micro">Verified receipts stay in the ledger; the customer sees “refund pending” until a payout is recorded.</p>
        <button className="ghost" disabled={busy} onClick={() => void act(why => call("/api/admin/invoices/" + invoiceId + "/cancel", "POST", {reason: why, cancelBooking: false}), "Invoice cancelled.", {title: "Cancel this invoice only?", tone: "danger", confirmLabel: "Yes, cancel invoice", changes: ["The invoice is cancelled; the booking stays."], impact: ["Verified receipts stay in the ledger; the customer sees refund pending until a payout is recorded."]})}>Cancel invoice only</button>
        <button className="ghost" disabled={busy} onClick={() => void act(why => call("/api/admin/invoices/" + invoiceId + "/cancel", "POST", {reason: why, cancelBooking: true}), "Invoice and booking cancelled; passes revoked.", {title: "Cancel the invoice AND the booking?", tone: "danger", confirmLabel: "Yes, cancel both", typed: "CANCEL", changes: ["The invoice and its booking are cancelled.", "Event passes linked to the booking are revoked."], impact: ["The customer can no longer enter with those passes.", "A booth booking keeps its booths; take them back in Booth bookings.", "Verified receipts stay; record a refund payout separately."]})}>Cancel invoice and booking (revoke passes)</button>
      </fieldset>}
    </div>}
    <h4>Delivery history</h4>
    {l.deliveries.length ? <ul className="micro">{l.deliveries.map(d => <li key={d.id}>{d.channel} → {d.destinationMasked} · {d.status} · {wib(d.sentAt || d.createdAt)}</li>)}</ul> : <p className="micro">Not shared yet.</p>}
    {msg && <p role="status" className="micro">{msg}</p>}
  </section>;
}
