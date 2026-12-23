"use client";
import {useEffect, useMemo, useRef, useState} from "react";
import {BoothContact} from "./BoothContact";
import {BoothLegend, BoothShape, STATUS_LABEL as LABEL} from "./BoothMap";

type Unit = {id: string; code: string; category: string; hall: string | null; zone: string | null; x: number; y: number; w: number; h: number; rotation?: number;
  areaSqm: string; lengthM: string | null; widthM: string | null; dimensionLabel: string | null; status: string; approvedPublicName: string | null; categoryColor: string | null; categoryName?: string | null};
type Plan = {state: "PUBLISHED" | "COMING_SOON"; id?: string; floors?: {id: string; title: string; version: number}[]; version?: number; title?: string; backgroundUrl?: string | null; backgroundAlt?: string | null; canvas?: {width: number; height: number}; categories?: {name: string; colorHex: string | null}[]; display?: "names" | "status" | "hidden"; units: Unit[]};
const who = (u: Unit) => u.approvedPublicName ? (u.status === "RESERVED" ? "Reserved by " : "Occupied by ") + u.approvedPublicName : LABEL[u.status] || u.status;
/** Booths a visitor may ask the PIC about: available ones, or any booth while the organizer hides availability. */
const canAsk = (u: Unit) => u.status === "AVAILABLE" || u.status === "HIDDEN";
const size = (u: Unit) => u.lengthM && u.widthM ? `${u.lengthM} by ${u.widthM} metres` : (u.dimensionLabel || "");
export const accessibleName = (u: Unit) => [u.code, size(u), u.areaSqm + " square metres", u.status === "HIDDEN" ? u.categoryName : u.status === "AVAILABLE" && u.categoryName ? "available, " + u.categoryName : who(u)].filter(Boolean).join(", ");

/** Public, read-only published map (FR-015/104/105/106/108/109, AT-091/092). Selecting an
 * available unit (or any unit while availability is hidden) asks visitors to sign in or register and then shows the exhibition PIC contact; ?floor=&booth= reopens the
 * booth they chose. Booths are not requested or reserved online. */
export function FloorplanViewer() {
  const [plan, setPlan] = useState<Plan | null>(null), [err, setErr] = useState("");
  const [q, setQ] = useState(""), [hall, setHall] = useState(""), [zone, setZone] = useState(""), [onlyAvailable, setOnlyAvailable] = useState(false);
  const [view, setView] = useState<"map" | "list">("map"), [zoom, setZoom] = useState(1), [pan, setPan] = useState({x: 0, y: 0}), [focus, setFocus] = useState<Unit | null>(null);
  const drag = useRef<{x: number; y: number; px: number; py: number} | null>(null);
  // The detail panel sits below the map or a long table: bring it into view.
  const detail = useRef<HTMLElement | null>(null);
  useEffect(() => { if (focus) detail.current?.scrollIntoView({block: view === "list" ? "center" : "nearest"}); }, [focus, view]);
  const [floor, setFloor] = useState("");
  const linked = useRef<{floor: string; booth: string} | null>(null);
  useEffect(() => {
    // First load only: a link such as /floorplan?floor=…&booth=… (used after signing in) opens that booth again.
    const q = new URLSearchParams(window.location.search), first = !linked.current;
    if (first) linked.current = {floor: q.get("floor") || "", booth: q.get("booth") || ""};
    const wanted = floor || (first ? linked.current!.floor : "");
    fetch("/api/public/floorplan" + (wanted ? "?floor=" + encodeURIComponent(wanted) : ""), {cache: "no-store"}).then(r => r.json()).then((p: Plan) => { setPlan(p); setFocus((first && p.units?.find(u => u.id === linked.current!.booth)) || null); setHall(""); setZone(""); }).catch(() => setErr("Floorplan is temporarily unavailable."));
  }, [floor]);
  const units = useMemo(() => (plan?.units || []).filter(u => (!hall || u.hall === hall) && (!zone || u.zone === zone) && (!onlyAvailable || u.status === "AVAILABLE") &&
    (!q || (u.code + " " + (u.approvedPublicName || "") + " " + (u.categoryName || "")).toLowerCase().includes(q.toLowerCase()))), [plan, hall, zone, onlyAvailable, q]);
  if (err) return <p role="alert">{err}</p>;
  if (!plan) return <p role="status">Loading floorplan…</p>;
  if (plan.state !== "PUBLISHED" || !plan.canvas) return <section className="floorplan-empty"><h2>Floorplan coming soon</h2><p>The organizer has not published an approved booth map yet. No availability is shown until it is published.</p></section>;
  const halls = [...new Set(plan.units.map(u => u.hall).filter(Boolean))] as string[], zones = [...new Set(plan.units.map(u => u.zone).filter(Boolean))] as string[];
  const vb = {w: plan.canvas.width / zoom, h: plan.canvas.height / zoom};
  const clampPan = (p: {x: number; y: number}) => ({x: Math.max(0, Math.min(plan.canvas!.width - vb.w, p.x)), y: Math.max(0, Math.min(plan.canvas!.height - vb.h, p.y))});
  const setZ = (z: number) => { const nz = Math.max(1, Math.min(6, Math.round(z * 10) / 10)); setZoom(nz); setPan(p => ({x: Math.min(p.x, plan.canvas!.width - plan.canvas!.width / nz), y: Math.min(p.y, plan.canvas!.height - plan.canvas!.height / nz)})); };
  const move = (dx: number, dy: number) => setPan(p => clampPan({x: p.x + dx * vb.w * 0.2, y: p.y + dy * vb.h * 0.2}));
  const hidden = plan.display === "hidden";
  const noneAvailable = !hidden && !plan.units.some(u => u.status === "AVAILABLE");
  return <section className="floorplan-viewer" aria-label={"Published floorplan " + (plan.title || "")}>
    {(plan.floors?.length || 0) > 1 && <div className="seg floor-switch" role="group" aria-label="Floor">{plan.floors!.map(f => <button type="button" key={f.id} aria-pressed={f.id === plan.id} className={f.id === plan.id ? "chosen" : "ghost"} onClick={() => setFloor(f.id)}>{f.title}</button>)}</div>}
    <div className="floorplan-toolbar" role="toolbar" aria-label="Floorplan filters and view">
      <label>{plan.display === "names" ? "Search booth or exhibitor" : "Search booth"}<input type="search" value={q} onChange={e => setQ(e.target.value)} /></label>
      {halls.length > 0 && <label>Hall<select value={hall} onChange={e => setHall(e.target.value)}><option value="">All halls</option>{halls.map(h => <option key={h}>{h}</option>)}</select></label>}
      {zones.length > 0 && <label>Zone<select value={zone} onChange={e => setZone(e.target.value)}><option value="">All zones</option>{zones.map(z => <option key={z}>{z}</option>)}</select></label>}
      {!hidden && <label className="consent"><input type="checkbox" checked={onlyAvailable} onChange={e => setOnlyAvailable(e.target.checked)} /> Available only</label>}
      <button type="button" aria-pressed={view === "list"} onClick={() => setView(v => v === "map" ? "list" : "map")}>{view === "map" ? "Show list view" : "Show map view"}</button>
    </div>
    {noneAvailable && <p role="status" className="warning">No booth is currently available on the published map. You may still contact the exhibition PIC.</p>}
    <BoothLegend categories={plan.categories} units={plan.units} display={plan.display} note={hidden ? "Select a booth to ask the exhibition PIC about it." : "Select an available booth to contact the exhibition PIC. Availability can change until the organizer confirms a booking."} />
    {view === "map" ? <>
      <div className="cms-row-actions" role="group" aria-label="Zoom and pan">
        <button type="button" onClick={() => setZ(zoom + 0.5)} aria-label="Zoom in">+</button><button type="button" onClick={() => setZ(zoom - 0.5)} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => { setZoom(1); setPan({x: 0, y: 0}); }}>Reset</button>
        <button type="button" onClick={() => move(-1, 0)} aria-label="Pan left">←</button><button type="button" onClick={() => move(1, 0)} aria-label="Pan right">→</button>
        <button type="button" onClick={() => move(0, -1)} aria-label="Pan up">↑</button><button type="button" onClick={() => move(0, 1)} aria-label="Pan down">↓</button>
        <span className="micro">Zoom {Math.round(zoom * 100)}%</span>
      </div>
      <div className="floorplan-frame" style={{touchAction: "none", overflow: "hidden"}}>
        <svg viewBox={`${pan.x} ${pan.y} ${vb.w} ${vb.h}`} role="group" aria-label="Booth map. Use Tab to move between booths." style={{width: "100%", height: "auto", maxHeight: "75vh"}}
          onKeyDown={e => { if (e.key === "+" || e.key === "=") setZ(zoom + 0.5); if (e.key === "-") setZ(zoom - 0.5); }}
          onPointerDown={e => { drag.current = {x: e.clientX, y: e.clientY, px: pan.x, py: pan.y}; }}
          onPointerMove={e => { const d = drag.current; if (!d || zoom === 1) return; const sc = vb.w / (e.currentTarget.clientWidth || 1); setPan(clampPan({x: d.px - (e.clientX - d.x) * sc, y: d.py - (e.clientY - d.y) * sc})); }}
          onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}
          onWheel={e => { if (e.ctrlKey) { e.preventDefault(); setZ(zoom - Math.sign(e.deltaY) * 0.25); } }}>
          {plan.backgroundUrl && <image href={plan.backgroundUrl} x={0} y={0} width={plan.canvas.width} height={plan.canvas.height}><title>{plan.backgroundAlt || "Floorplan background"}</title></image>}
          {units.map(u => <BoothShape key={u.id} u={u} label={accessibleName(u)} focused={focus?.id === u.id} onActivate={() => setFocus(u)} />)}
        </svg>
      </div>
    </> : <div className="table-scroll" role="region" aria-label="Booth list" tabIndex={0}><table className="cms-table"><caption>Booths ({units.length})</caption><thead><tr><th>Booth</th><th>Hall / zone</th><th>Size</th><th>Area</th>{!hidden && <th>Status</th>}<th /></tr></thead><tbody>
      {units.map(u => <tr key={u.id}><td>{u.code}</td><td>{[u.hall, u.zone].filter(Boolean).join(" / ") || "—"}</td><td>{u.dimensionLabel || "—"}</td><td>{u.areaSqm} m²</td>
        {!hidden && <td>{u.status === "AVAILABLE" ? "Available" + (u.categoryName ? " · " + u.categoryName : "") : who(u)}</td>}
        <td>{canAsk(u) && <button type="button" className="ghost" aria-label={"Contact the PIC about booth " + u.code} onClick={() => setFocus(u)}>Contact PIC</button>}</td></tr>)}</tbody></table></div>}
    {focus && <aside ref={detail} className="floorplan-detail" aria-live="polite"><h3>Booth {focus.code}</h3><p>{[focus.hall && "Hall " + focus.hall, focus.zone && "Zone " + focus.zone, focus.dimensionLabel, focus.areaSqm + " m²", focus.category].filter(Boolean).join(" · ")}</p>
      {!hidden && <p><strong>{focus.status === "AVAILABLE" ? "Available" : who(focus)}</strong></p>}
      {canAsk(focus) ? <BoothContact booth={focus.code} returnTo={`/floorplan?floor=${plan.id}&booth=${focus.id}`} /> : <p className="micro">This booth is no longer available.</p>}
    </aside>}
    {!(focus && canAsk(focus)) && <BoothContact title="Interested in a booth?" returnTo={plan.id ? "/floorplan?floor=" + plan.id : "/floorplan"} />}
  </section>;
}
