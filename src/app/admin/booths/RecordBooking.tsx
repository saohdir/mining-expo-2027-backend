"use client";
import {useEffect, useState} from "react";
import {CustomerPicker} from "../components/CustomerPicker";

type Unit = {id: string; code: string; hall: string | null; areaSqm: string; status: string};
type Plan = {state: string; id?: string; floors?: {id: string; title: string}[]; units?: Unit[]};
/** Records a booth deal agreed with the PIC for a customer who has an account. Quotation, invoice and assignment follow below.
 * A company without an account is entered as "Booked by" on the live floorplan instead. */
export function RecordBooking({onSaved, onCancel}: {onSaved: (id: string) => void; onCancel: () => void}) {
  const [plan, setPlan] = useState<Plan | null>(null), [accountId, setAccountId] = useState(""), [units, setUnits] = useState<string[]>([]), [q, setQ] = useState("");
  const [f, setF] = useState({company: "", picName: "", products: "", customSize: "", notes: "", reason: ""}), [area, setArea] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const loadPlan = (floor?: string) => { setUnits([]); setArea(""); fetch("/api/public/floorplan" + (floor ? "?floor=" + encodeURIComponent(floor) : ""), {cache: "no-store"}).then(r => r.json()).then(setPlan).catch(() => setErr("The floorplan could not be loaded.")); };
  useEffect(() => loadPlan(), []);
  useEffect(() => { // company and contact start from the customer's own profile
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return;
    let live = true;
    fetch("/api/admin/customers/" + accountId, {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(d => { if (live && d) setF(x => ({...x, company: d.profile?.organization || "", picName: d.profile?.fullName || ""})); }).catch(() => {});
    return () => { live = false; };
  }, [accountId]);
  const toggle = (u: Unit) => { const next = units.includes(u.id) ? units.filter(x => x !== u.id) : [...units, u.id]; setUnits(next);
    setArea(next.length ? String(Math.round((plan?.units || []).filter(x => next.includes(x.id)).reduce((a, x) => a + Number(x.areaSqm), 0) * 100) / 100) : ""); };
  const set = (k: keyof typeof f) => (e: {target: {value: string}}) => setF({...f, [k]: e.target.value});
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/admin/booth-requests", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({accountId, floorplanId: plan!.id, preferredUnitIds: units, requestedAreaSqm: Number(area),
        company: f.company, picName: f.picName, products: f.products, reason: f.reason, ...(f.customSize.trim() ? {customSize: f.customSize} : {}), ...(f.notes.trim() ? {notes: f.notes} : {})})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || j.issues?.map((i: {field: string; message: string}) => (i.field ? i.field + ": " : "") + i.message).join("; ") || "The booking could not be saved.");
      onSaved(j.id);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (plan && plan.state !== "PUBLISHED") return <section className="cms-panel"><p>Publish a floorplan before recording booth bookings.</p><button type="button" className="ghost" onClick={onCancel}>Close</button></section>;
  const free = (plan?.units || []).filter(u => u.status === "AVAILABLE" && (!q || u.code.toLowerCase().includes(q.toLowerCase())));
  return <section className="cms-panel" aria-labelledby="record-h" data-testid="record-booking"><h2 id="record-h">Record booth booking</h2>
    <p className="micro">For a deal agreed with the PIC by WhatsApp or WeChat. The customer needs an account. For a company without an account, open <a href="/admin/floorplans">Floorplans</a> and fill in “Booked by” on the booth.</p>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <CustomerPicker accountOnly accountId={accountId} bookingId="" kind="boothRequestId" onChange={v => setAccountId(v.accountId)} />
      <div className="form-grid"><label>Company<input required minLength={2} maxLength={180} value={f.company} onChange={set("company")} /></label>
        <label>Contact person<input required minLength={2} maxLength={120} value={f.picName} onChange={set("picName")} /></label></div>
      {(plan?.floors?.length || 0) > 1 && <label>Floor<select value={plan!.id} onChange={e => loadPlan(e.target.value)}>{plan!.floors!.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}
      <label>Find an available booth<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Booth code" /></label>
      <div className="booth-admin-units" role="group" aria-label="Booths in this booking">{free.map(u => <label key={u.id} className="booth-admin-option"><input type="checkbox" checked={units.includes(u.id)} onChange={() => toggle(u)} />
        <span><strong>{u.code}</strong><small>{u.hall || "Hall TBA"} · {u.areaSqm} m²</small></span></label>)}{plan && !free.length && <p className="micro">No available booth matches.</p>}</div>
      <div className="form-grid"><label>Total area (m²)<input required type="number" min="1" max="10000" step="0.01" value={area} onChange={e => setArea(e.target.value)} /></label>
        <label>Size, if not on the floorplan (optional)<input maxLength={120} value={f.customSize} onChange={set("customSize")} /></label></div>
      <label>Products to display<textarea required minLength={3} maxLength={1000} value={f.products} onChange={set("products")} /></label>
      <label>Notes (optional, visible to staff)<textarea maxLength={1000} value={f.notes} onChange={set("notes")} /></label>
      <label>Reason / audit note<input required minLength={8} maxLength={500} value={f.reason} onChange={set("reason")} placeholder="e.g. Agreed by WhatsApp on 12 January" /></label>
      {err && <p role="alert" className="warning">{err}</p>}
      <div className="cms-row-actions"><button disabled={busy || !accountId || !plan?.id || (!units.length && !f.customSize.trim())}>{busy ? "Saving…" : "Save booking"}</button><button type="button" className="ghost" onClick={onCancel}>Cancel</button></div>
    </form></section>;
}
