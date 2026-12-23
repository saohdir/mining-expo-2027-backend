"use client";
import {useCallback, useEffect, useState} from "react";
import CmsStatus from "../components/CmsStatus";
import {useConfirm} from "../components/Confirm";
import {PassDrawer} from "../registrations/PassDrawer";

type Person = {id: string; email: string; fullName: string; status: string; expiresAt: string; enrollmentId: string | null; pass: string | null};
type Data = {enabled: boolean; block: string | null; limit: number; used: number; manage: boolean; staff: Person[]};
const INVITE: Record<string, string> = {INVITED: "Invited, not accepted yet", EXPIRED: "Invitation expired", REVOKED: "Removed"};
const day = (v: string) => new Date(v).toLocaleDateString("en-GB", {timeZone: "Asia/Jakarta", dateStyle: "medium"});
async function call(path: string, method = "GET", body?: unknown) {
  const r = await fetch(path, {method, cache: "no-store", headers: body ? {"Content-Type": "application/json"} : undefined, body: body ? JSON.stringify(body) : undefined});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(", ") || "Request failed");
  return j;
}

/** People who staff the booth, each with an own account and expo QR pass. Hidden while the feature is switched off on the server.
 * Give it a key that changes with the booking and its payment, so that it loads again. */
export function BoothStaff({bookingId}: {bookingId: string}) {
  const url = "/api/admin/booth-requests/" + bookingId + "/staff", ask = useConfirm();
  const [data, setData] = useState<Data | null>(null), [name, setName] = useState(""), [email, setEmail] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), [pass, setPass] = useState("");
  const load = useCallback(() => call(url).then(setData).catch(e => setMsg(e.message)), [url]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setMsg(""); try { await fn(); await load(); setMsg(done); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); } };
  const remove = async (p: Person) => {
    const accepted = p.status === "ACCEPTED";
    const ok = await ask({title: `Remove ${p.fullName} from the booth staff?`, tone: "danger", confirmLabel: "Yes, remove", changes: [accepted ? "The QR pass of this person for the booth stops working." : "The invitation link stops working."], reason: {min: 8}});
    if (ok) void run(() => call("/api/admin/invitations/" + p.id + "/revoke", "POST", {reason: ok.reason}), p.fullName + " was removed.");
  };
  if (data && !data.enabled) return null;
  return <div className="booth-admin-actions" data-testid="booth-staff-admin"><h3>Booth staff passes</h3>
    <p className="micro">Each person who works at the booth gets an own QR pass. The exhibitor invites them from the account page, or you do it here.{data && ` ${data.used} of ${data.limit} used.`}</p>
    {data?.block === "BOOTH_NOT_PAID" && <p className="notice">Available once this booth is marked as paid.</p>}
    {data?.block === "BOOTH_NOT_CONFIRMED" && <p className="notice">Available once this booking is confirmed.</p>}
    {msg && <p role="status" className="micro">{msg}</p>}
    {data && data.staff.length > 0 && <ul className="booth-staff-list">{data.staff.map(p => <li key={p.id}>
      <div><strong>{p.fullName}</strong><span className="cms-sub">{p.email}</span></div>
      <div>{p.pass ? <CmsStatus domain="Pass" value={p.pass}/> : <span className="micro">{INVITE[p.status] || p.status.toLowerCase()}{p.status === "INVITED" && " · valid until " + day(p.expiresAt)}</span>}</div>
      <div className="cms-row-actions">
        {p.pass && p.enrollmentId && <button type="button" className="ghost cms-small" onClick={() => setPass(p.enrollmentId!)} aria-label={"QR pass of " + p.fullName}>QR pass</button>}
        {data.manage && p.status === "INVITED" && !data.block && <button type="button" className="ghost cms-small" disabled={busy} onClick={() => void run(() => call(url + "/" + p.id, "POST"), "Invitation sent again. The earlier link no longer works.")} aria-label={"Send invitation again to " + p.fullName}>Send again</button>}
        {data.manage && ["INVITED", "ACCEPTED"].includes(p.status) && <button type="button" className="ghost cms-small" disabled={busy} onClick={() => void remove(p)} aria-label={"Remove " + p.fullName}>Remove</button>}
      </div></li>)}</ul>}
    {data?.manage && !data.block && data.used < data.limit && <form onSubmit={e => { e.preventDefault(); void run(() => call(url, "POST", {fullName: name, email}).then(() => { setName(""); setEmail(""); }), "Invitation sent. The pass is created when the person accepts."); }}>
      <div className="form-grid"><label>Full name<input required minLength={2} maxLength={120} value={name} onChange={e => setName(e.target.value)}/></label>
        <label>Email<input required type="email" maxLength={200} value={email} onChange={e => setEmail(e.target.value)}/></label></div>
      <button disabled={busy}>Send invitation</button></form>}
    {pass && <PassDrawer id={pass} onClose={() => setPass("")} onChanged={() => void load()}/>}
  </div>;
}
