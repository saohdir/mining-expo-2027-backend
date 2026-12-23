"use client";
import {useState} from "react";
import {useConfirm} from "../components/Confirm";

export type BoothDocument = {id: string; kind: string; title: string; fileName: string; sizeBytes: number; createdAt: string};
const KIND: Record<string, string> = {CONTRACT: "Contract (cooperation or purchase)", INVOICE: "Invoice", OTHER: "Other document"};
const size = (b: number) => b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";

/** Contract and invoice files of one booking, prepared outside the system. The customer downloads them from the account page. */
export function BoothDocuments({bookingId, documents, visible, onChanged}: {bookingId: string; documents: BoothDocument[]; visible: boolean; onChanged: (note: string) => Promise<unknown>}) {
  const ask = useConfirm(), url = "/api/admin/booth-requests/" + bookingId + "/documents";
  const [kind, setKind] = useState("CONTRACT"), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const send = async (path: string, init: RequestInit, note: string) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(path, {...init, cache: "no-store"}), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || j.issues?.map((i: {message: string}) => i.message).join(" ") || "The document could not be saved.");
      await onChanged(note); return true;
    } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  };
  const remove = async (d: BoothDocument) => {
    const ok = await ask({title: `Remove “${d.title}”?`, tone: "danger", confirmLabel: "Yes, remove", changes: ["The customer can no longer see or download this document."], impact: ["To replace it, upload the new file afterwards."], reason: {min: 8}});
    if (ok) await send(url + "/" + d.id, {method: "DELETE", headers: {"Content-Type": "application/json"}, body: JSON.stringify({reason: ok.reason})}, "Document removed.");
  };
  return <div className="booth-admin-actions" data-testid="booth-documents"><h3>Contract and invoice</h3>
    <p className="micro">Upload the files you prepared. {visible ? "The customer can download them on the account page and is told by email." : "The customer can download them once the booking is confirmed."}</p>
    {documents.map(d => <div className="record" key={d.id}><div><strong>{d.title}</strong><p className="micro">{KIND[d.kind] || d.kind} · {d.fileName} · {size(d.sizeBytes)}</p></div>
      <div className="cms-row-actions"><a className="button-link cms-small" href={url + "/" + d.id}>Download</a><button type="button" className="ghost cms-small" disabled={busy} onClick={() => void remove(d)}>Remove</button></div></div>)}
    <form className="form-grid" onSubmit={async e => { e.preventDefault(); const form = e.currentTarget; if (await send(url, {method: "POST", body: new FormData(form)}, "Document added.")) { form.reset(); setKind("CONTRACT"); } }}>
      <label>Type<select name="kind" value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Title shown to the customer<input name="title" required minLength={2} maxLength={160} placeholder={kind === "INVOICE" ? "e.g. Booth invoice INV-012" : kind === "CONTRACT" ? "e.g. Booth contract A12" : "e.g. Exhibitor letter"} /></label>
      <label>File (PDF, PNG, JPG or WebP, max 10 MB)<input name="file" type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" /></label>
      <button disabled={busy}>{busy ? "Saving…" : "Upload document"}</button>
    </form>
    {err && <p role="alert" className="warning">{err}</p>}
  </div>;
}
