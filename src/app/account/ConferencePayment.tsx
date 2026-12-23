"use client";
import {useState} from "react";
import {BoothContact} from "../components/BoothContact";
import "../components/booth-contact.css";
import type {CustomerInvoice} from "./InvoicePanel";

async function send(url: string, body: unknown) {
  const r = await fetch(url, {method: "POST", cache: "no-store", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(", ") || "Request failed"), {code: j.error as string});
  return j;
}
/** Opens Midtrans' payment page for a booking or an issued invoice. */
export async function payOnline(target: {enrollmentId: string} | {invoiceId: string}) {
  const r = await send("/api/customer/online-payment", target);
  window.location.assign(r.redirectUrl);
}

/** Paid conference: the customer chooses online payment (Midtrans) or manual bank transfer. Manual transfers are
 * arranged by WhatsApp or WeChat: the organizer uploads the invoice, the customer downloads it and Finance verifies the transfer. */
export function ConferencePayment({enrollmentId, conference, invoice, online, onChanged, openInvoices}: {enrollmentId: string; conference: string; invoice?: CustomerInvoice; online: boolean; onChanged: () => void; openInvoices: () => void}) {
  const [method, setMethod] = useState<"online" | "manual">(online ? "online" : "manual"), [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [requested, setRequested] = useState(false);
  const checking = invoice?.proofs.some(p => p.status === "PENDING_VERIFICATION");
  if (checking) return <p className="micro" role="status">We received your transfer details. The organizer is checking the payment.</p>;
  if (invoice?.onlinePayment === "REVIEW") return <p className="micro" role="status">Your online payment was received and is being checked by the organizer.</p>;
  const go = async () => {
    setBusy(true); setMsg("");
    try {
      if (method === "online") { await payOnline({enrollmentId}); return; }
      await send("/api/customer/manual-payment-request", {enrollmentId}); setRequested(true); onChanged();
    } catch (e) { if ((e as {code?: string}).code === "PAYMENT_REQUEST_EXISTS") setRequested(true); else setMsg((e as Error).message); setBusy(false); return; }
    setBusy(false);
  };
  const manualReady = method === "manual" && Boolean(invoice);
  return <fieldset className="pay-choice" data-testid="payment-choice"><legend>Choose how to pay</legend>
    <div className="pay-options">
      <label className="pay-option"><input type="radio" name={"pay-" + enrollmentId} checked={method === "online"} disabled={!online} onChange={() => setMethod("online")} />
        <span><strong>Pay online</strong><small>{online ? "Choose from the payment options on the secure Midtrans page. Your seat and pass are confirmed automatically." : "Not available yet. Please use bank transfer."}</small></span></label>
      <label className="pay-option"><input type="radio" name={"pay-" + enrollmentId} checked={method === "manual"} onChange={() => setMethod("manual")} />
        <span><strong>Manual bank transfer</strong><small>Chat with us on WhatsApp or WeChat to get your invoice. Your seat and pass are confirmed after the organizer checks the transfer.</small></span></label>
    </div>
    {method === "manual" && !invoice && requested ? <div style={{marginTop: 12}}><BoothContact kind="conference" title="Contact us to pay by bank transfer"
        message={`Hello, I would like to pay for the conference "${conference}" at IMDX 2027 by bank transfer. My registration reference is ${enrollmentId.slice(0, 8)}.`}
        intro={<>Send us your registration reference <strong>{enrollmentId.slice(0, 8)}</strong>. We then add your invoice under Invoices, where you can download it and send your transfer proof.</>} /></div>
      : <button type="button" className="pay-go" disabled={busy} onClick={() => manualReady ? openInvoices() : void go()}>{busy ? "Please wait…" : method === "online" ? "Continue to payment" : manualReady ? "View invoice" : "Continue on WhatsApp or WeChat"}</button>}
    {msg && <p className="micro warning" role="alert">{msg}</p>}
  </fieldset>;
}
