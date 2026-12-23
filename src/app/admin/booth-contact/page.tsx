"use client";
import {useEffect, useState} from "react";
import {BoothContact} from "../../components/BoothContact";
import {useConfirm} from "../components/Confirm";

type Contact = {name: string; whatsapp: string; wechatId: string};
type Preview = {available: boolean; name: string | null; whatsapp: string | null; whatsappUrl: string | null; wechatId: string | null};
async function call(method: string, body?: unknown) {
  const r = await fetch("/api/admin/booth-contact", {method, cache: "no-store", headers: body ? {"Content-Type": "application/json"} : undefined, body: body ? JSON.stringify(body) : undefined});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(" ") || "Request failed");
  return j as {contact: Contact; preview: Preview};
}
/** The exhibition PIC shown wherever a visitor asks for a booth. Changes are live immediately; nothing is hardcoded. */
export default function BoothContactPage() {
  const ask = useConfirm();
  const [saved, setSaved] = useState<Contact | null>(null), [f, setF] = useState<Contact>({name: "", whatsapp: "", wechatId: ""}), [preview, setPreview] = useState<Preview | null>(null);
  const [role, setRole] = useState(""), [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    call("GET").then(d => { setSaved(d.contact); setF(d.contact); setPreview(d.preview); }).catch(e => setErr((e as Error).message));
    fetch("/api/admin/me", {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(m => setRole(m?.role || "")).catch(() => {});
  }, []);
  const canEdit = ["SUPER_ADMIN", "SALES"].includes(role);
  const dirty = saved && (["name", "whatsapp", "wechatId"] as const).some(k => f[k].trim() !== saved[k]);
  const save = async () => {
    const show = (v: string) => v.trim() || "(empty, hidden)";
    const ok = await ask({title: "Change the PIC contact?", tone: !f.whatsapp.trim() && !f.wechatId.trim() ? "danger" : "info", confirmLabel: "Yes, save contact",
      changes: [`Name: ${show(f.name)}`, `WhatsApp: ${show(f.whatsapp)}`, `WeChat ID: ${show(f.wechatId)}`],
      impact: ["Visitors see the new contact immediately on the website, the floorplan and in their account.", ...(!f.whatsapp.trim() && !f.wechatId.trim() ? ["Without WhatsApp and WeChat, visitors are sent to the contact form instead."] : [])], reason: {min: 8}});
    if (!ok) return;
    setBusy(true); setErr(""); setMsg("");
    try { const d = await call("PUT", {contact: f, reason: ok.reason}); setSaved(d.contact); setF(d.contact); setPreview(d.preview); setMsg("PIC contact saved. It is live now."); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <main className="cms-page"><header><p className="eyebrow">EXHIBITION</p><h1>Booth PIC contact</h1>
    <p>Customers who want a booth are sent to this person by WhatsApp or WeChat. Leave a field empty to hide it.</p></header>
    {err && <p role="alert" className="warning">{err}</p>}{msg && <p role="status" className="notice">{msg}</p>}
    <section className="cms-panel"><h2>Contact details</h2>
      <form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={!canEdit || busy || !saved} style={{border: 0, padding: 0, margin: 0}}>
        <label>PIC name<input value={f.name} maxLength={120} onChange={e => setF({...f, name: e.target.value})} placeholder="Name shown to customers" /></label>
        <label>WhatsApp number<input value={f.whatsapp} type="tel" inputMode="tel" maxLength={30} onChange={e => setF({...f, whatsapp: e.target.value})} placeholder="0812 3456 7890 or +86 138 0013 8000" /></label>
        <label>WeChat ID<input value={f.wechatId} maxLength={30} autoCapitalize="none" spellCheck={false} onChange={e => setF({...f, wechatId: e.target.value})} placeholder="WeChat ID, not the display name" /></label>
        <button disabled={!dirty}>Save contact</button></fieldset></form>
      {role && !canEdit && <p className="micro">Only Super Admin and Sales can change this contact.</p>}</section>
    {preview && <section className="cms-panel"><h2>What customers see now</h2><BoothContact preview={preview} /></section>}
  </main>;
}
