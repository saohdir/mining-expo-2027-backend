"use client";
import {useEffect, useState} from "react";
import {BoothShape, type BoothShapeUnit} from "../components/BoothMap";
import {BoothStaffPanel} from "./TeamPanels";

export type BoothDocument = {id: string; kind: string; title: string; fileName: string; sizeBytes: number; createdAt: string};
export type CustomerBooth = {id: string; createdAt: string; status: string; requestedAreaSqm: string; company: string | null; floorplan: {id: string; title: string | null};
  assignments: {boothUnit: {id: string; code: string; hall: string | null; areaSqm: string; dimensionLabel: string | null}}[]; documents: BoothDocument[]};
const fileSize = (b: number) => b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const extension = (name: string) => (name.split(".").pop() || "file").slice(0, 4).toUpperCase();

export function BoothDocumentItem({d}: {d: BoothDocument}) {
  return <li><span className="doc-icon" aria-hidden="true">{extension(d.fileName)}</span>
    <div><strong>{d.title}</strong><span className="micro">{[d.kind === "CONTRACT" ? "Contract" : d.kind === "INVOICE" ? "Invoice" : "Document", fileSize(d.sizeBytes), new Date(d.createdAt).toLocaleDateString("en-GB", {timeZone: "Asia/Jakarta", dateStyle: "medium"})].join(" · ")}</span></div>
    <div className="doc-actions"><a href={"/api/customer/booth-documents/" + d.id} aria-label={"Download " + d.title}>Download</a></div></li>;
}

type Plan = {state: string; id?: string; backgroundUrl?: string | null; canvas?: {width: number; height: number}; units: BoothShapeUnit[]};
/** The published floor with the customer's own booths highlighted. Nothing here can be selected or booked. */
function OwnBoothMap({floorplanId, unitIds, codes}: {floorplanId: string; unitIds: string[]; codes: string}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/public/floorplan?floor=" + encodeURIComponent(floorplanId), {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(p => { if (live) setPlan(p); }).catch(() => {});
    return () => { live = false; };
  }, [floorplanId]);
  // An inactive floor is not public; the endpoint then answers with another floor, which would be misleading here.
  if (!plan?.canvas || plan.id !== floorplanId || !plan.units.some(u => unitIds.includes(u.id))) return null;
  return <div className="floorplan-frame booth-own-map"><svg viewBox={`0 0 ${plan.canvas.width} ${plan.canvas.height}`} role="img" aria-label={"Floorplan with your booth " + codes + " highlighted"}>
    {plan.backgroundUrl && <image href={plan.backgroundUrl} x={0} y={0} width={plan.canvas.width} height={plan.canvas.height} />}
    <g aria-hidden="true">{plan.units.map(u => <BoothShape key={u.id} u={u} label={u.code} selected={unitIds.includes(u.id)} selectedLabel="Your booth" focusable={false} />)}</g>
  </svg></div>;
}

/** Booths the customer bought or agreed with the PIC, as confirmed by the organizer. Read only, with the files the organizer added. */
export function BoothBookings({bookings, staff}: {bookings: CustomerBooth[]; staff: boolean}) {
  return <>{bookings.map(b => {
    const units = b.assignments.map(a => a.boothUnit), codes = units.map(u => u.code).join(", ");
    return <article className="booth-customer-card" key={b.id} data-testid="booth-booking">
      <div className="booth-card-top"><div><p className="eyebrow">YOUR BOOTH{units.length > 1 ? "S" : ""}</p><h3>{codes ? "Booth " + codes : "Booth to be announced"}</h3></div><span className="status">Confirmed</span></div>
      <p className="micro">{[b.company, b.floorplan.title, ...units.map(u => [units.length > 1 ? u.code + ":" : "", u.hall && "Hall " + u.hall, u.dimensionLabel, u.areaSqm + " m²"].filter(Boolean).join(" "))].filter(Boolean).join(" · ")}</p>
      {units.length > 0 && <OwnBoothMap floorplanId={b.floorplan.id} unitIds={units.map(u => u.id)} codes={codes} />}
      <h4>Contract and invoice</h4>
      {b.documents.length ? <ul className="doc-list">{b.documents.map(d => <BoothDocumentItem key={d.id} d={d} />)}</ul>
        : <p className="micro">No files yet. Your contract and invoice appear here once the organizer adds them.</p>}
      {staff && <BoothStaffPanel boothRequestId={b.id} />}
    </article>;
  })}</>;
}
