"use client";
import {useEffect, useState} from "react";
import {MailoutsPanel} from "./MailoutsPanel";

/** FR-154: badge printing, scheduled e-mails and attendance reconciliation. Requires ENABLE_BULK_TOOLS. */
export default function BadgesAndEmails() {
  const [counts, setCounts] = useState<Record<string, number> | null>(null), [category, setCategory] = useState(""), [msg, setMsg] = useState("");
  useEffect(() => { fetch("/api/admin/badges", {cache: "no-store"}).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || "Request failed"); setCounts(j.byCategory); }).catch(e => setMsg((e as Error).message)); }, []);
  return <main className="cms-page"><header><p className="eyebrow">OPERATIONS</p><h1>Badges & e-mails</h1>
    <p>Print name badges, schedule service e-mails to participants and compare arrivals with an expected list.</p></header>
    {msg && <p role="status" className="micro">{msg}</p>}
    <section className="cms-card"><h2>Badge printing</h2>
      <p className="micro">A6 name badges for people holding an active pass. Badges show identity only; entry always uses the person&apos;s own QR pass.</p>
      {counts && <p>{Object.entries(counts).map(([k, v]) => k + ": " + v).join(" · ")}</p>}
      <label>Category<select value={category} onChange={e => setCategory(e.target.value)}><option value="">All</option>{["VISITOR", "DELEGATE", "EXHIBITOR"].map(c => <option key={c}>{c}</option>)}</select></label>
      <a className="button-link" href={"/api/admin/badges?format=pdf" + (category ? "&category=" + category : "")}>Download badge PDF</a>
    </section>
    <MailoutsPanel />
  </main>;
}
