"use client";
import {useState} from "react";
import {CustomerPicker} from "../components/CustomerPicker";

export type InvoiceTarget = {accountId: string; enrollmentId: string};
/** Finance uploads the invoice prepared outside the system for a conference seat paid by bank transfer. */
export function InvoiceUpload({target, onTarget, onSaved}: {target: InvoiceTarget; onTarget: (t: InvoiceTarget) => void; onSaved: (note: string) => Promise<unknown>}) {
  const [amount, setAmount] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const save = async (form: HTMLFormElement) => {
    setBusy(true); setErr("");
    try {
      const fd = new FormData(form), due = String(fd.get("due") || ""); fd.delete("due");
      fd.set("accountId", target.accountId); fd.set("enrollmentId", target.enrollmentId);
      if (due) fd.set("dueAt", new Date(due + "T23:59:00+07:00").toISOString());
      const r = await fetch("/api/admin/invoices", {method: "POST", body: fd}), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(" ") || "The invoice could not be uploaded.");
      form.reset(); setAmount(""); onTarget({accountId: "", enrollmentId: ""});
      await onSaved(`Invoice ${j.number} uploaded. The customer can download it now. Verify the transfer in Payments once the money has arrived.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <form data-testid="invoice-upload" onSubmit={e => { e.preventDefault(); void save(e.currentTarget); }}>
    <h3>Upload a conference invoice</h3>
    <p className="micro">For customers who pay by bank transfer. Prepare the invoice outside the system and upload it here. Booth invoices are added in <a href="/admin/booths">Booth bookings</a>.</p>
    <CustomerPicker accountId={target.accountId} bookingId={target.enrollmentId} onChange={v => onTarget({accountId: v.accountId, enrollmentId: v.bookingId})} onFee={fee => setAmount(fee && fee !== "0" ? fee : "")} />
    <div className="form-grid"><label>Invoice number<input name="number" required minLength={3} maxLength={60} placeholder="Number on your invoice" /></label>
      <label>Invoice total (IDR)<input name="amountMinor" required type="number" min="1" step="1" value={amount} onChange={e => setAmount(e.target.value)} /></label></div>
    <div className="form-grid"><label>Due date (optional)<input name="due" type="date" /></label>
      <label>Invoice file (PDF, PNG, JPG or WebP, max 10 MB)<input name="file" type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" /></label></div>
    <button disabled={busy || !target.accountId || !target.enrollmentId}>{busy ? "Uploading…" : "Upload invoice"}</button>
    {err && <p role="alert" className="warning">{err}</p>}
  </form>;
}
