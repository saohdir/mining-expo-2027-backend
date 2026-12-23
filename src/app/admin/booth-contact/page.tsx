"use client";
import {useEffect, useState} from "react";
import {BoothContact} from "../../components/BoothContact";
import {useConfirm} from "../components/Confirm";

type Contact = {name: string; whatsapp: string; wechatId: string};
type Preview = {available: boolean; name: string | null; whatsapp: string | null; whatsappUrl: string | null; wechatId: string | null};
type Kind = "booth" | "conference";
async function call(kind: Kind, body?: {contact: Contact; reason?: string}) {
  const r = await fetch("/api/admin/booth-contact" + (body ? "" : "?for=" + kind), {method: body ? "PUT" : "GET", cache: "no-store", headers: body ? {"Content-Type": "application/json"} : undefined, body: body ? JSON.stringify({for: kind, ...body}) : undefined});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(" ") || "Request failed");
  return j as {contact: Contact; preview: Preview};
}
const TEXT: Record<Kind, {title: string; intro: string; empty: string; live: string}> = {
  booth: {title: "Booth PIC", intro: "Customers who want a booth are sent to this person by WhatsApp or WeChat. “Send us a message” on the Contact page shows the same contact to everyone, without signing in.", empty: "Without WhatsApp and WeChat, visitors are sent to the details on the Contact page instead.", live: "Visitors see the new contact immediately on the floorplan and in their account."},
  conference: {title: "Conference payment contact", intro: "Customers who choose bank transfer for a paid conference are sent to this contact. Leave it empty to use the booth PIC.", empty: "Without WhatsApp and WeChat, customers are sent to the booth PIC.", live: "Customers see the new contact immediately on their conference card."}
};
function ContactForm({kind, role, version, onSaved}: {kind: Kind; role: string; version: number; onSaved: () => void}) {
  const ask = useConfirm(), t = TEXT[kind];
  const [saved, setSaved] = useState<Contact | null>(null), [f, setF] = useState<Contact>({name: "", whatsapp: "", wechatId: ""}), [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { call(kind).then(d => { setSaved(d.contact); setF(d.contact); setPreview(d.preview); }).catch(e => setErr((e as Error).message)); }, [kind]);
  // The conference preview can fall back to the booth PIC, so it follows a change of that contact.
  useEffect(() => { if (version && kind === "conference") call(kind).then(d => setPreview(d.preview)).catch(() => {}); }, [kind, version]);
  const canEdit = ["SUPER_ADMIN", "SALES"].includes(role);
  const dirty = saved && (["name", "whatsapp", "wechatId"] as const).some(k => f[k].trim() !== saved[k]);
  const save = async () => {
    const show = (v: string) => v.trim() || "(empty, hidden)", empty = !f.whatsapp.trim() && !f.wechatId.trim();
    const ok = await ask({title: "Change the " + t.title.replace("Conference", "conference").replace("Booth", "booth") + "?", tone: empty && kind === "booth" ? "danger" : "info", confirmLabel: "Yes, save contact",
      changes: [`Name: ${show(f.name)}`, `WhatsApp: ${show(f.whatsapp)}`, `WeChat ID: ${show(f.wechatId)}`],
      impact: [t.live, ...(empty ? [t.empty] : [])], reason: {min: 8}});
    if (!ok) return;
    setBusy(true); setErr(""); setMsg("");
    try { const d = await call(kind, {contact: f, reason: ok.reason}); setSaved(d.contact); setF(d.contact); setPreview(d.preview); setMsg("Contact saved. It is live now."); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <section className="cms-panel" data-testid={"contact-" + kind}><h2>{t.title}</h2><p className="micro">{t.intro}</p>
    {err && <p role="alert" className="warning">{err}</p>}{msg && <p role="status" className="notice">{msg}</p>}
    <form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={!canEdit || busy || !saved} style={{border: 0, padding: 0, margin: 0}}>
      <label>PIC name<input value={f.name} maxLength={120} onChange={e => setF({...f, name: e.target.value})} placeholder="Name shown to customers" /></label>
      <label>WhatsApp number<input value={f.whatsapp} type="tel" inputMode="tel" maxLength={30} onChange={e => setF({...f, whatsapp: e.target.value})} placeholder="0812 3456 7890 or +86 138 0013 8000" /></label>
      <label>WeChat ID<input value={f.wechatId} maxLength={30} autoCapitalize="none" spellCheck={false} onChange={e => setF({...f, wechatId: e.target.value})} placeholder="WeChat ID, not the display name" /></label>
      <button disabled={!dirty}>Save contact</button></fieldset></form>
    {role && !canEdit && <p className="micro">Only Super Admin and Sales can change this contact.</p>}
    {preview && <><h3>What customers see now</h3><BoothContact preview={preview} {...(kind === "conference" ? {title: "Contact us to pay by bank transfer", intro: "Send us your registration reference. We then add your invoice under Invoices."} : {})} /></>}
  </section>;
}
/** The contacts customers chat with for booths and for conference payments by bank transfer. Changes are live immediately; nothing is hardcoded. */
export default function PicContactsPage() {
  const [role, setRole] = useState(""), [version, setVersion] = useState(0);
  useEffect(() => { fetch("/api/admin/me", {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(m => setRole(m?.role || "")).catch(() => {}); }, []);
  return <main className="cms-page"><header><p className="eyebrow">EXHIBITION</p><h1>PIC contacts</h1>
    <p>Who customers chat with on WhatsApp or WeChat. An empty field is hidden.</p></header>
    <ContactForm kind="booth" role={role} version={version} onSaved={() => setVersion(v => v + 1)} />
    <ContactForm kind="conference" role={role} version={version} onSaved={() => {}} />
  </main>;
}
