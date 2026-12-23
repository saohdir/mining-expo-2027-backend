"use client";
import {useConfirm} from "../components/Confirm";
import {useEffect, useState} from "react";

/** Read-only configuration status (no secret values). Changes go through the server environment with owner approval. */
import {OpsStatus} from "./OpsStatus";
export default function SettingsPage() {
  const ask = useConfirm();
  const [s, setS] = useState<Record<string, unknown> | null>(null), [err, setErr] = useState("");
  useEffect(() => { fetch("/api/admin/settings", {cache: "no-store"}).then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.message); setS(j); }).catch(e => setErr(e.message)); }, []);
  return <main className="cms-page"><header><p className="eyebrow">SYSTEM</p><h1>Settings status</h1>
    <p>Feature flags, OTP providers and bank details are server configuration. Enabling live registration, invoices or admission requires Product Owner / Finance / Operations / Legal approval (NFR-32).</p></header><OpsStatus/>
    {err && <p role="alert">{err}</p>}
    {s && Object.entries(s).map(([group, v]) => <section key={group} className="cms-card"><h2>{group}</h2>
      {typeof v === "object" && v ? <dl>{Object.entries(v as Record<string, unknown>).map(([k, val]) => <div key={k} className="cms-row-actions"><dt>{k}</dt><dd style={{overflowWrap: "anywhere", minWidth: 0}}><strong>{String(val)}</strong></dd></div>)}</dl> : <p>{String(v)}</p>}
    </section>)}
    {s && <section className="cms-card"><h2>OTP channel switches (FR-115)</h2><p className="micro">Turn a channel off immediately (e.g. provider outage or SMS cost incident). A channel can only be used when the server provider is also configured.</p>
      {(["email", "sms"] as const).map(ch => { const on = (s.otpSwitches as Record<string, boolean>)[ch + "OtpSwitch"]; return <div key={ch} className="cms-row-actions"><strong>{ch.toUpperCase()} OTP</strong> <span>{on ? "switch ON" : "switch OFF"}</span>
        <button type="button" className="ghost" onClick={async () => { const ok = await ask(on ? {title: `Switch ${ch} OTP off?`, tone: "danger", confirmLabel: "Yes, switch off", changes: [`One-time codes are no longer sent by ${ch}.`], impact: ["Customers who rely on this channel cannot sign up, verify or change contact details until it is switched on again (immediate)."], reason: {min: 8}}
          : {title: `Switch ${ch} OTP on?`, tone: "info", confirmLabel: "Yes, switch on", changes: [`One-time codes are sent by ${ch} again.`], reason: {min: 8}}); if (!ok) return; const reason = ok.reason;
          const r = await fetch("/api/admin/settings", {method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify({channel: ch, enabled: !on, reason})});
          if (r.ok) setS({...s, otpSwitches: {...(s.otpSwitches as object), [ch + "OtpSwitch"]: !on}}); else setErr((await r.json()).message); }}>{on ? "Switch off" : "Switch on"}</button></div>; })}</section>}
    {s && (() => { const o = s.onlinePayment as {configured: boolean; switchedOn: boolean; notificationUrl: string}; const on = o.switchedOn; return <section className="cms-card"><h2>Online payment (Midtrans)</h2>
      <p className="micro">{o.configured ? "The Midtrans server key is set." : "The Midtrans server key is not set on the server yet, so customers only see bank transfer."} In the Midtrans dashboard, set the payment notification URL to <code style={{overflowWrap: "anywhere"}}>{o.notificationUrl}</code>.</p>
      <div className="cms-row-actions"><strong>Pay online</strong> <span>{on ? "switch ON" : "switch OFF"}</span>
        <button type="button" className="ghost" onClick={async () => { const ok = await ask(on ? {title: "Switch online payment off?", tone: "warning", confirmLabel: "Yes, switch off", changes: ["Customers can no longer start an online payment."], impact: ["Bank transfer stays available.", "Payments already started on the Midtrans page are still recorded."], reason: {min: 8}}
          : {title: "Switch online payment on?", tone: "info", confirmLabel: "Yes, switch on", changes: ["Customers with a paid conference can pay online again (when the server key is set)."], reason: {min: 8}}); if (!ok) return;
          const r = await fetch("/api/admin/settings", {method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify({channel: "midtrans", enabled: !on, reason: ok.reason})});
          if (r.ok) setS({...s, onlinePayment: {...o, switchedOn: !on, effective: !on && o.configured}}); else setErr((await r.json()).message); }}>{on ? "Switch off" : "Switch on"}</button></div></section>; })()}
    <p className="micro">Gates and re-entry policy: <a href="/admin/check-in/settings">Gates &amp; Passes</a>. Staff and roles: <a href="/admin/staff">Staff</a>.</p>
  </main>;
}
