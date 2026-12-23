import {z} from "zod";
import {db} from "./db";

/** Booths are sold only through the exhibition PIC (client feedback, Dec 2026). The contact is edited in the CMS
 * (Exhibition › Booth PIC contact) and never hardcoded; an empty channel is simply not shown to visitors. */
export const BOOTH_CONTACT_KEY = "booth.pic.contact";
/** Indonesian-friendly number → international digits as used by wa.me ("0812…" → "62812…"). */
export function waDigits(input: string) {
  const raw = input.replace(/[\s().-]/g, "");
  const digits = raw.startsWith("+") ? raw.slice(1) : raw.startsWith("0") ? "62" + raw.slice(1) : raw;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
export const boothContactSchema = z.object({
  name: z.string().trim().max(120).default(""),
  whatsapp: z.string().trim().max(30).default("").refine(v => !v || waDigits(v) !== null, "Enter a valid WhatsApp number, e.g. 0812 3456 7890 or +86 138 0013 8000."),
  wechatId: z.string().trim().default("").refine(v => !v || /^[A-Za-z0-9_-]{5,30}$/.test(v), "A WeChat ID has 5–30 letters, numbers, - or _.")
}).strict();
export type BoothContact = z.infer<typeof boothContactSchema>;
export const EMPTY_CONTACT: BoothContact = {name: "", whatsapp: "", wechatId: ""};

export async function loadBoothContact(): Promise<BoothContact> {
  const row = await db.appSetting.findUnique({where: {key: BOOTH_CONTACT_KEY}});
  if (!row) return EMPTY_CONTACT;
  try { return boothContactSchema.parse(JSON.parse(row.value)); } catch { return EMPTY_CONTACT; }
}
/** What a customer may see: only channels that are filled in. */
export function publicBoothContact(c: BoothContact) {
  const wa = c.whatsapp ? waDigits(c.whatsapp) : null;
  return {available: Boolean(wa || c.wechatId), name: c.name || null, whatsapp: wa ? "+" + wa : null, whatsappUrl: wa ? "https://wa.me/" + wa : null, wechatId: c.wechatId || null};
}
/** LOGIN: not signed in. DETAILS: signed in, but company, WhatsApp number etc. are still missing. OK: contact is shown. */
export type BoothContactAccess = "OK" | "LOGIN" | "DETAILS";
/** Without access only `available` is sent, never the name, number or ID. */
export function gatedBoothContact(c: BoothContact, access: BoothContactAccess) {
  const p = publicBoothContact(c);
  return access === "OK" ? {access, ...p} : {access, available: p.available, name: null, whatsapp: null, whatsappUrl: null, wechatId: null};
}
