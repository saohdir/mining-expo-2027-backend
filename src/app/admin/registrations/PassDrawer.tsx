"use client";
import {useCallback, useEffect, useRef, useState} from "react";
import {PassCard, type PassView} from "../../account/PassCard";
import CmsStatus from "../components/CmsStatus";
import {useConfirm} from "../components/Confirm";

type Info = {id: string; kind: "CONFERENCE" | "BOOTH_STAFF"; boothRequestId: string | null; state: string; status: string; conference: string | null; customerName: string | null; email: string | null; free: boolean; invoice: string | null; issuedAt: string | null;
  revokeReason: string | null; lastEmail: {at: string; state: string} | null; can: {handle: boolean; send: boolean}};
const wib = (v: string) => new Date(v).toLocaleString("en-GB", {timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short"}) + " WIB";
const MAIL: Record<string, string> = {SENT: "Sent", FAILED: "Not delivered yet, trying again"};
const HINT: Record<string, string> = {
  WAITING_PAYMENT: "The pass is created automatically once the payment is verified in full.",
  MISSING: "The payment is verified, but there is no active pass.",
  CLOSED: "This registration was rejected or cancelled, so it cannot have a pass."};

const STAFF_HINT: Record<string, string> = {
  WAITING_PAYMENT: "The booth is not marked as paid. The pass comes back once it is.",
  MISSING: "The booth is paid, but this person has no active pass.",
  CLOSED: "This person was removed from the booth staff, or the booking is no longer confirmed."};

/** QR pass of one conference registration or booth staff member: status, hand over (show, download, print), e-mail, and issue when missing. */
export function PassDrawer({id, onClose, onChanged}: {id: string; onClose: () => void; onChanged: () => void}) {
  const url = "/api/admin/registrations/" + id + "/pass", ask = useConfirm(), box = useRef<HTMLElement>(null);
  const [info, setInfo] = useState<Info | null>(null), [passes, setPasses] = useState<PassView[]>([]), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const call = useCallback(async (action?: string) => {
    const r = await fetch(url, {cache: "no-store", ...(action ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action})} : {})}), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || "The pass could not be loaded.");
    return j;
  }, [url]);
  const load = useCallback(async () => { try { setInfo(await call()); } catch (e) { setMsg((e as Error).message); } }, [call]);
  useEffect(() => { setInfo(null); setPasses([]); setMsg(""); void load(); box.current?.focus(); }, [load]);
  const staff = info?.kind === "BOOTH_STAFF", hint = info && (staff ? STAFF_HINT : HINT)[info.state];
  const act = async (fn: () => Promise<void>) => { setBusy(true); setMsg(""); try { await fn(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); } };
  const show = () => act(async () => setPasses((await call("SHOW")).passes));
  const send = () => act(async () => { await call("SEND"); await load(); setMsg("E-mail queued. It links to My pass after sign-in."); });
  const issue = async () => {
    if (!await ask({title: "Issue the QR pass?", tone: "info", confirmLabel: "Yes, issue pass", changes: [staff ? "A new QR pass is created for this person." : "The seat is confirmed and a new QR pass is created.", staff ? "They see it in My pass and get an e-mail." : "The customer sees it in My pass and gets an e-mail."]})) return;
    await act(async () => { await call("ISSUE"); await load(); onChanged(); setMsg("Pass issued. An e-mail is on its way."); });
  };
  return <><button type="button" className="cms-drawer-backdrop" aria-label="Close QR pass" onClick={onClose}/>
    <section className="cms-card cms-record cms-drawer pass-drawer" role="dialog" aria-modal="true" aria-labelledby="pass-h" ref={box} tabIndex={-1} onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <div className="cms-record-head"><div><h2 id="pass-h">QR pass</h2><p className="micro">{info ? `${info.customerName || "Customer"} · ${staff ? "Booth staff of " + (info.conference || "an exhibitor") : info.conference || "Conference"}` : "Loading…"}</p></div>
        <button type="button" className="ghost cms-small" onClick={onClose}>Close</button></div>
      {msg && <p className="notice" role="status">{msg}</p>}
      {info && <>
        <dl className="pass-facts">
          <div><dt>Payment</dt><dd>{staff ? info.state === "CLOSED" ? "—" : info.state === "WAITING_PAYMENT" ? "Booth not paid yet" : "Booth paid" : info.free ? "Free programme" : info.state === "WAITING_PAYMENT" ? "Not verified in full yet" : info.state === "CLOSED" ? "—" : "Verified in full"}{info.invoice ? " · " + info.invoice : ""}</dd></div>
          <div><dt>Pass</dt><dd><CmsStatus domain="Pass" value={info.state}/>{info.issuedAt && <span className="cms-sub">Issued {wib(info.issuedAt)}</span>}{info.revokeReason && <span className="cms-sub">Last pass withdrawn: {info.revokeReason}</span>}</dd></div>
          <div><dt>E-mail</dt><dd>{info.lastEmail ? `${MAIL[info.lastEmail.state] || "Waiting to be sent"} · ${wib(info.lastEmail.at)}` : "None sent yet"}{info.email && <span className="cms-sub">To {info.email}</span>}</dd></div>
        </dl>
        {hint && <p className="micro">{hint}</p>}
        <div className="cms-row-actions">
          {info.state === "ISSUED" && info.can.handle && !passes.length && <button type="button" disabled={busy} onClick={() => void show()}>Show QR</button>}
          {info.state === "ISSUED" && info.can.send && <button type="button" className="ghost" disabled={busy} onClick={() => void send()}>{info.lastEmail ? "Send e-mail again" : "Send e-mail"}</button>}
          {info.state === "MISSING" && info.can.handle && <button type="button" disabled={busy} onClick={() => void issue()}>Issue pass</button>}
          {info.state === "WAITING_PAYMENT" && info.invoice && <a className="ghost button-link" href={"/admin/payments?invoice=" + encodeURIComponent(info.invoice)}>Open payment</a>}
        </div>
        {passes.length > 0 && <><p className="micro">Give these only to {info.customerName || "this customer"}. Anyone holding a QR can enter with it. To withdraw or replace a pass, open <a href="/admin/check-in/settings">Gates &amp; passes</a>.</p>
          {passes.map(p => <PassCard key={p.passId} p={p}/>)}</>}
      </>}
    </section></>;
}
