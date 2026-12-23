"use client";
import {useEffect, useState, type ReactNode} from "react";
import {signInUrl} from "@/lib/return-page";
import "./booth-contact.css";

type Contact = {access?: "OK" | "LOGIN" | "DETAILS"; available: boolean; name: string | null; whatsapp: string | null; whatsappUrl: string | null; wechatId: string | null};
const Icon = ({d}: {d: string}) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>;

/** Booths are arranged with the exhibition PIC. Name, WhatsApp number and WeChat ID come from the CMS (Exhibition > PIC contacts).
 * kind="conference" is the contact for conference payments by bank transfer, with its own `message` and `intro`.
 * Visitors sign in or register first; the server sends the contact only to customers with complete details. `returnTo` brings them back. */
export function BoothContact({booth, title = "Contact the exhibition PIC", returnTo = "/floorplan", preview, kind = "booth", message, intro}: {kind?: "booth" | "conference"; message?: string; intro?: ReactNode; booth?: string; title?: string; returnTo?: string; preview?: Contact}) {
  const [loaded, setLoaded] = useState<Contact | null>(null), [failed, setFailed] = useState(false), [copied, setCopied] = useState("");
  const isPreview = Boolean(preview);
  useEffect(() => {
    if (isPreview) return;
    fetch("/api/public/booth-contact" + (kind === "conference" ? "?for=conference" : ""), {cache: "no-store"}).then(r => r.ok ? r.json() : Promise.reject()).then(setLoaded).catch(() => setFailed(true));
  }, [isPreview, kind]);
  const c = preview || loaded;
  const text = message || "Hello, I would like to ask about " + (booth ? "booth " + booth : "a booth") + " at IMDX 2027.";
  const copy = async () => { try { await navigator.clipboard.writeText(c!.wechatId!); setCopied("WeChat ID copied. Open WeChat and search for it to add the PIC."); } catch { setCopied("Search for this ID in WeChat: " + c!.wechatId); } };
  if (c && !failed && (c.access === "LOGIN" || c.access === "DETAILS")) return <section className="booth-pic" aria-label={title} data-testid="booth-contact">
    <h3>{c.access === "LOGIN" ? "Sign in to continue" : "Complete your details"}</h3>
    {c.access === "LOGIN" ? <p>{booth ? <>Interested in booth <strong>{booth}</strong>? </> : null}Sign in or create an account first. You can then contact our exhibition PIC{booth ? " about this booth" : ""}.</p>
      : <p>Complete your details, including your company and WhatsApp number, to see the contact of our exhibition PIC.</p>}
    <div className="booth-pic-actions">{c.access === "LOGIN" ? <><a className="booth-pic-login" href={signInUrl(returnTo, true)}>Create an account</a><a className="booth-pic-login is-secondary" href={signInUrl(returnTo)}>Sign in</a></>
      : <a className="booth-pic-login" href="/account?tab=booth">Complete my details</a>}</div>
  </section>;
  return <section className="booth-pic" aria-label={title} data-testid="booth-contact">
    <h3>{title}</h3>
    <p>{intro ? intro : <>{booth ? <>Interested in booth <strong>{booth}</strong>? </> : null}Booths are arranged directly with {c?.name ? <strong>{c.name}</strong> : "our exhibition PIC"}. Contacting the PIC does not reserve a booth.</>}</p>
    {!c && !failed ? <p role="status">Loading contact…</p>
      : c?.available ? <div className="booth-pic-actions">
        {c.whatsappUrl && <a className="booth-pic-wa" href={c.whatsappUrl + "?text=" + encodeURIComponent(text)} target="_blank" rel="noopener noreferrer"><Icon d="M4 20l1.4-4.2A8 8 0 1 1 8.4 18.7zM9 9.5c.4 2.6 2.9 5 5.5 5.5" /><span>Chat on WhatsApp<small>{c.whatsapp}</small></span></a>}
        {c.wechatId && <button type="button" className="booth-pic-wechat ghost portal-plain" onClick={() => void copy()}><Icon d="M9 4a6 5 0 0 0-4 8.7L4.5 15l2.5-1.200A6 5 0 1 0 9 4zM15 10a5.5 4.5 0 1 0 1.8 8.7L19 20l-.4-2A4.5 4.5 0 0 0 15 10z" /><span>Copy WeChat ID<small>{c.wechatId}</small></span></button>}
      </div> : <p role="status">The PIC contact has not been published yet. Please use the details on our <a href="/contact/">contact page</a>.</p>}
    {copied && <p role="status">{copied}</p>}
  </section>;
}
