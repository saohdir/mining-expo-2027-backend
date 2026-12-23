"use client";
import {useEffect, useState} from "react";
import {CustomerPicker} from "../components/CustomerPicker";

type Unit = {id: string; code: string; hall: string | null; areaSqm: string; status: string};
type Floor = {id: string; title: string};
type Plan = {id: string; units: Unit[]};
async function api(url: string, method = "GET", body?: unknown) {
  const r = await fetch(url, {method, cache: "no-store", headers: body ? {"Content-Type": "application/json"} : undefined, body: body ? JSON.stringify(body) : undefined});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.issues?.map((i: {field: string; message: string}) => (i.field ? i.field + ": " : "") + i.message).join("; ") || "The booking could not be saved.");
  return j;
}
/** Records a booth deal agreed with the PIC for a customer who has an account. The customer sees it once it is
 * confirmed: here right away (Operations, Super Admin) or later in the booking. A company without an account is entered as "Booked by" on the live floorplan instead. */
export function RecordBooking({canConfirm, onSaved, onCancel}: {canConfirm: boolean; onSaved: (id: string, note: string) => void; onCancel: () => void}) {
  const [floors, setFloors] = useState<Floor[] | null>(null), [plan, setPlan] = useState<Plan | null>(null), [final, setFinal] = useState(false), [accountId, setAccountId] = useState(""), [units, setUnits] = useState<string[]>([]), [q, setQ] = useState("");
  const [f, setF] = useState({company: "", picName: "", products: "", customSize: "", notes: "", reason: ""}), [area, setArea] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  // Staff data, not the public map: availability may be hidden there.
  const loadPlan = (floor: string) => { setUnits([]); setArea(""); api("/api/admin/floorplans/" + floor).then(j => setPlan({id: j.plan.id, units: j.plan.units.filter((u: {placed: boolean}) => u.placed)})).catch(() => setErr("The floorplan could not be loaded.")); };
  useEffect(() => { api("/api/admin/floorplans").then(j => { const live = j.plans.filter((p: {status: string; active: boolean}) => p.status === "PUBLISHED" && p.active) as Floor[]; setFloors(live); if (live[0]) loadPlan(live[0].id); }).catch(() => setErr("The floorplan could not be loaded.")); }, []);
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
      const j = await api("/api/admin/booth-requests", "POST", {accountId, floorplanId: plan!.id, preferredUnitIds: units, requestedAreaSqm: Number(area),
        company: f.company, picName: f.picName, products: f.products, reason: f.reason, ...(f.customSize.trim() ? {customSize: f.customSize} : {}), ...(f.notes.trim() ? {notes: f.notes} : {})});
      if (!final || !units.length) return onSaved(j.id, canConfirm ? "Booking recorded. Confirm it below once the customer agreed." : "Booking recorded. Operations or Super Admin confirms it.");
      try { await api("/api/admin/booth-requests/" + j.id + "/assign", "POST", {reason: f.reason}); onSaved(j.id, "Booking recorded and confirmed. The customer now sees the booth. Add the contract and invoice below."); }
      catch (e) { onSaved(j.id, "Booking recorded, but not confirmed yet: " + (e as Error).message); }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (floors && !floors.length) return <section className="cms-panel"><p>Publish a floorplan before recording booth bookings.</p><button type="button" className="ghost" onClick={onCancel}>Close</button></section>;
  const free = (plan?.units || []).filter(u => u.status === "AVAILABLE" && (!q || u.code.toLowerCase().includes(q.toLowerCase())));
  return <section className="cms-panel" aria-labelledby="record-h" data-testid="record-booking"><h2 id="record-h">Record booth booking</h2>
    <p className="micro">For a deal agreed with the PIC by WhatsApp or WeChat. The customer needs an account. For a company without an account, open <a href="/admin/floorplans">Floorplans</a> and fill in “Booked by” on the booth.</p>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <CustomerPicker accountOnly accountId={accountId} onChange={v => setAccountId(v.accountId)} />
      <div className="form-grid"><label>Company<input required minLength={2} maxLength={180} value={f.company} onChange={set("company")} /></label>
        <label>Contact person<input required minLength={2} maxLength={120} value={f.picName} onChange={set("picName")} /></label></div>
      {plan && (floors?.length || 0) > 1 && <label>Floor<select value={plan.id} onChange={e => loadPlan(e.target.value)}>{floors!.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}
      <label>Find an available booth<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Booth code" /></label>
      <div className="booth-admin-units" role="group" aria-label="Booths in this booking">{free.map(u => <label key={u.id} className="booth-admin-option"><input type="checkbox" checked={units.includes(u.id)} onChange={() => toggle(u)} />
        <span><strong>{u.code}</strong><small>{u.hall || "Hall TBA"} · {u.areaSqm} m²</small></span></label>)}{plan && !free.length && <p className="micro">No available booth matches.</p>}</div>
      <div className="form-grid"><label>Total area (m²)<input required type="number" min="1" max="10000" step="0.01" value={area} onChange={e => setArea(e.target.value)} /></label>
        <label>Size, if not on the floorplan (optional)<input maxLength={120} value={f.customSize} onChange={set("customSize")} /></label></div>
      <label>Products to display<textarea required minLength={3} maxLength={1000} value={f.products} onChange={set("products")} /></label>
      <label>Notes (optional, visible to staff)<textarea maxLength={1000} value={f.notes} onChange={set("notes")} /></label>
      <label>Reason / audit note<input required minLength={8} maxLength={500} value={f.reason} onChange={set("reason")} placeholder="e.g. Agreed by WhatsApp on 12 January" /></label>
      {canConfirm && <label className="consent"><input type="checkbox" checked={final && units.length > 0} disabled={!units.length} onChange={e => setFinal(e.target.checked)} /> The deal is final: confirm it now and show the booth on the customer&apos;s page</label>}
      {err && <p role="alert" className="warning">{err}</p>}
      <div className="cms-row-actions"><button disabled={busy || !accountId || !plan?.id || (!units.length && !f.customSize.trim())}>{busy ? "Saving…" : "Save booking"}</button><button type="button" className="ghost" onClick={onCancel}>Cancel</button></div>
    </form></section>;
}
