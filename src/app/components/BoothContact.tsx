"use client";
import {useEffect, useState} from "react";
import "./booth-contact.css";

type Contact = {available: boolean; name: string | null; whatsapp: string | null; whatsappUrl: string | null; wechatId: string | null};
const Icon = ({d}: {d: string}) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>;

/** Booths are arranged with the exhibition PIC. Name, WhatsApp number and WeChat ID come from the CMS (Exhibition > Booth PIC contact). */
export function BoothContact({booth, title = "Contact the exhibition PIC", preview}: {booth?: string; title?: string; preview?: Contact}) {
  const [loaded, setLoaded] = useState<Contact | null>(null), [failed, setFailed] = useState(false), [copied, setCopied] = useState("");
  const isPreview = Boolean(preview);
  useEffect(() => {
    if (isPreview) return;
    fetch("/api/public/booth-contact", {cache: "no-store"}).then(r => r.ok ? r.json() : Promise.reject()).then(setLoaded).catch(() => setFailed(true));
  }, [isPreview]);
  const c = preview || loaded;
  const text = "Hello, I would like to ask about " + (booth ? "booth " + booth : "a booth") + " at IMDX 2027.";
  const copy = async () => { try { await navigator.clipboard.writeText(c!.wechatId!); setCopied("WeChat ID copied. Open WeChat and search for it to add the PIC."); } catch { setCopied("Search for this ID in WeChat: " + c!.wechatId); } };
  return <section className="booth-pic" aria-label={title} data-testid="booth-contact">
    <h3>{title}</h3>
    <p>{booth ? <>Interested in booth <strong>{booth}</strong>? </> : null}Booths are arranged directly with {c?.name ? <strong>{c.name}</strong> : "our exhibition PIC"}. Contacting the PIC does not reserve a booth.</p>
    {!c && !failed ? <p role="status">Loading contact…</p>
      : c?.available ? <div className="booth-pic-actions">
        {c.whatsappUrl && <a className="booth-pic-wa" href={c.whatsappUrl + "?text=" + encodeURIComponent(text)} target="_blank" rel="noopener noreferrer"><Icon d="M4 20l1.4-4.2A8 8 0 1 1 8.4 18.7zM9 9.5c.4 2.6 2.9 5 5.5 5.5" /><span>Chat on WhatsApp<small>{c.whatsapp}</small></span></a>}
        {c.wechatId && <button type="button" className="booth-pic-wechat ghost portal-plain" onClick={() => void copy()}><Icon d="M9 4a6 5 0 0 0-4 8.7L4.5 15l2.5-1.200A6 5 0 1 0 9 4zM15 10a5.5 4.5 0 1 0 1.8 8.7L19 20l-.4-2A4.5 4.5 0 0 0 15 10z" /><span>Copy WeChat ID<small>{c.wechatId}</small></span></button>}
      </div> : <p role="status">The PIC contact has not been published yet. Please use our <a href="/contact/">contact form</a>.</p>}
    {copied && <p role="status">{copied}</p>}
  </section>;
}
