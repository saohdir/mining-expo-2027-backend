"use client";
import {useEffect, useMemo, useState} from "react";
import CmsStatus from "../components/CmsStatus";
import {RecordBooking} from "./RecordBooking";
import {BoothStaff} from "./BoothStaff";
import {BoothDocuments,type BoothDocument} from "./BoothDocuments";
import {useConfirm} from "../components/Confirm";

type Offer = {id:string;revision:number;offeredUnits:{code:string}[];offeredUnitIds:string[];quotedPriceMinor:string;acceptedAt:string|null};
type Unit = {id:string;code:string;hall:string|null;areaSqm:string;status:string};
type Booth = {id:string;accountId:string;status:string;paidAt:string|null;paymentNote:string|null;requestedAreaSqm:string;preferredUnitIds:string[];notes:string|null;invoices:{id:string;number:string;status:string}[];documents:BoothDocument[];account:{email:string|null;profile:{fullName:string;organization:string|null}|null};companySnapshot?:{name?:string|null;customSize?:string|null;products?:string|null}|null;floorplan:{title:string;versionNo:number;status:string;units:Unit[]};offers:Offer[];assignments:{id:string;boothUnit:{code:string;hall:string|null}}[]};
type Actor = {role:string;email:string};
type HoldView={id:string;status:string;expiresAt:string;endedAt:string|null;boothUnit:{code:string;hall:string|null}};

async function api(url:string, method="GET", body?:unknown) {
  const response = await fetch(url,{method,cache:"no-store",
    headers:body?{"Content-Type":"application/json"}:undefined,
    body:body?JSON.stringify(body):undefined});
  const value = await response.json().catch(()=>({}));
  if(!response.ok)throw Error(value.message||value.error||"Request failed");
  return value;
}
// Preserve the request list after changes, including an exact deep-linked request that may fall outside the current page.
// Never replace the list with a one-record result after confirming a booking or releasing a hold.
type ListQuery={page:number;q:string;status:string;sort:string};
async function fetchBoothList(target:string|undefined,query:ListQuery):Promise<{records:Booth[];total:number}>{
  const p=new URLSearchParams({page:String(query.page),pageSize:"25",sort:query.sort||"created:desc",...(query.q?{q:query.q}:{}),...(query.status?{status:query.status}:{})});
  const data=await api("/api/admin/booth-requests?"+p);
  const records=(data.records||[]) as Booth[];
  if(target&&!records.some(record=>record.id===target)){
    const detail=await api("/api/admin/booth-requests?id="+encodeURIComponent(target));
    const selected=(detail.records||[])[0] as Booth|undefined;
    if(selected)return {records:[selected,...records],total:data.total??records.length};
  }
  return {records,total:data.total??records.length};
}
const BOOTH_STATUSES=["NEW","UNDER_REVIEW","OFFERED","ACCEPTED","WAITING_INVOICE","INVOICED","ALLOCATION_PENDING","CONFIRMED","CANCELLED","REJECTED"];
const OPEN=["NEW","UNDER_REVIEW","OFFERED","ACCEPTED","WAITING_INVOICE","INVOICED","ALLOCATION_PENDING"];
const idr=(n:string)=>"Rp "+Number(n||0).toLocaleString("id-ID");
const wib=(date:string)=>new Date(date).toLocaleString("en-GB",{timeZone:"Asia/Jakarta",dateStyle:"medium",timeStyle:"short"})+" WIB";

/** Company named on the booth request (snapshot taken when it was sent), falling back to the customer profile. */
const companyOf=(b:Booth)=>b.companySnapshot?.name?.trim()||b.account.profile?.organization||"";
export default function BoothManagement(){
  const [actor,setActor]=useState<Actor|null>(null);
  const ask=useConfirm();
  const [recording,setRecording]=useState(false);
  const [force,setForce]=useState("");
  const [records,setRecords]=useState<Booth[]>([]);
  const [id,setId]=useState("");
  const [search,setSearch]=useState(""),[query,setQuery]=useState<ListQuery>({page:1,q:"",status:"",sort:"created:desc"}),[total,setTotal]=useState(0);
  const [units,setUnits]=useState<string[]>([]);
  const [areaReason,setAreaReason]=useState("");
  const [reason,setReason]=useState("");
  const [publicName,setPublicName]=useState(false);
  const [saving,setSaving]=useState(false);
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState("");
  const [holds,setHolds]=useState<HoldView[]>([]);
  const [holdHours,setHoldHours]=useState("24"),[holdReason,setHoldReason]=useState("");
  const selected=useMemo(()=>records.find(r=>r.id===id)||null,[records,id]);
  const canRecord=actor?.role==="SALES"||actor?.role==="OPERATIONS"||actor?.role==="SUPER_ADMIN";
  const canAssign=actor?.role==="OPERATIONS"||actor?.role==="SUPER_ADMIN";
  const canMarkPaid=actor?.role==="FINANCE"||actor?.role==="SUPER_ADMIN";
  const latest=selected?.offers[0];
  const invoice=selected?.invoices[0];
  const open=Boolean(selected&&OPEN.includes(selected.status)&&!selected.assignments.length);
  const live=selected?.floorplan.status==="PUBLISHED";
  const chosenArea=selected?selected.floorplan.units.filter(u=>units.includes(u.id)).reduce((a,u)=>a+Number(u.areaSqm),0):0;
  const areaDiffers=Boolean(selected&&units.length&&Math.round(chosenArea*10)!==Math.round(Number(selected.requestedAreaSqm)*10));
  const filtered=records;

  const updateSelection=(record:Booth)=> {
    setId(record.id);
    setHolds([]);
    void api("/api/admin/booth-requests/"+record.id+"/holds").then((data:{holds:HoldView[]})=>setHolds(data.holds||[])).catch(()=>{});
    const former=record.offers[0];
    const proposal=former?.acceptedAt?former.offeredUnitIds:record.preferredUnitIds;
    setUnits(proposal.filter(unitId=>record.floorplan.units.some(u=>u.id===unitId)));
    setReason("");setAreaReason("");setHoldReason("");setPublicName(false);setMessage("");
  };
  const load=async(preserveId?:string)=>{
    const target=preserveId||id;
    const {records:next,total:count}=await fetchBoothList(target,query);
    setRecords(next);setTotal(count);
    const current=next.find(r=>r.id===(preserveId||id))||next[0];
    if(current)updateSelection(current);else setId("");
  };
  useEffect(()=>{let alive=true;(async()=>{try{
    const person=await api("/api/admin/me");
    if(!alive)return;setActor(person);
    const sp=new URLSearchParams(window.location.search);const target=sp.get("request");
    const initial={...query,status:BOOTH_STATUSES.includes(sp.get("status")||"")?sp.get("status")!:""};
    if(initial.status)setQuery(initial);
    const {records:next,total:count}=await fetchBoothList(target||undefined,initial);
    if(!alive)return;setRecords(next);setTotal(count);
    const chosen=next.find(record=>record.id===target)||next[0];
    if(chosen)updateSelection(chosen);
  }catch(e){if(alive)setMessage(e instanceof Error?e.message:"Unable to load CMS")}
  finally{if(alive)setLoading(false)}})();return()=>{alive=false}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  // List controls: server-side search, status filter, sort and pages (the selected request stays open).
  const [listBusy,setListBusy]=useState(false);
  const relist=async(next:ListQuery)=>{setQuery(next);setListBusy(true);try{const {records:r,total:count}=await fetchBoothList(id||undefined,next);setRecords(r);setTotal(count)}catch(e){setMessage(e instanceof Error?e.message:"Unable to load requests")}finally{setListBusy(false)}};
  const run=async(action:()=>Promise<unknown>,success:string)=>{
    setSaving(true);setMessage("");
    try{await action();const current=id;await load(current);setMessage(success)}
    catch(e){setMessage(e instanceof Error?e.message:"Unable to complete action")}
    finally{setSaving(false)}
  };

  const confirmBooking=()=>{
    if(!selected)throw Error("Select a booking.");
    return api("/api/admin/booth-requests/"+selected.id+"/assign","POST",{unitIds:units,reason:reason.trim(),approvedForPublic:publicName,...(areaDiffers?{areaOverrideReason:areaReason.trim()}:{})});
  };
  const setPaid=async(paid:boolean)=>{
    if(!selected)return;
    const id=selected.id,ok=await ask(paid?{title:"Mark this booth as paid?",tone:"info",confirmLabel:"Yes, mark as paid",
      changes:["The booking shows as paid.","QR passes for the booth staff become available, if this feature is switched on."],impact:["Check first that the money arrived in the organizer's bank account."],reason:{min:8,placeholder:"e.g. Transfer received on 12 January"}}
      :{title:"Mark this booth as not paid?",tone:"danger",confirmLabel:"Yes, not paid",
      changes:["The booking shows as not paid yet."],impact:["QR passes of the booth staff stop working now. They get new passes when the booth is marked as paid again."],reason:{min:8}});
    if(ok)void run(()=>api("/api/admin/booth-requests/"+id+"/payment","POST",{paid,reason:ok.reason}),paid?"Marked as paid.":"Marked as not paid. Booth staff passes no longer work.");
  };
  const takeBack=async()=>{
    if(!selected)return;
    const id=selected.id,ok=await ask({title:"Take the booths back from this customer?",tone:"danger",confirmLabel:"Yes, take back",
      changes:["The booths become available again.","The booking leaves the customer's page and returns to review."],
      impact:["The customer is told by email that the booking changed.","Passes of booth representatives of this booking stop working.","Documents stay on the booking; invoices are not changed."],reason:{min:8}});
    if(ok)void run(()=>api("/api/admin/booth-requests/"+id+"/assign","DELETE",{reason:ok.reason}),"The booths are available again and the customer no longer sees this booking.");
  };

  return <main className="portal-shell cms-booths">
    <header className="imdx-cms-heading"><div><h1>Booth bookings</h1>
      <p>Record which customer has which booth. The customer sees a booking and its documents only after you confirm it.</p></div>
      {canRecord&&!recording&&<button type="button" onClick={()=>{setRecording(true);setMessage("")}}>Record booth booking</button>}</header>
    {message&&<p className="notice" role="status">{message}</p>}
    {recording&&canRecord&&<RecordBooking canConfirm={canAssign} onCancel={()=>setRecording(false)} onSaved={(saved,note)=>{setRecording(false);void load(saved).then(()=>setMessage(note))}}/>}
    {loading?<section className="cms-panel">Loading booth bookings…</section>:!actor?
      <section className="cms-panel"><p>Sign in to your authorized CMS account first.</p><a className="button-link" href="/admin">CMS sign in</a></section>:
      <div className="booth-admin-layout">
       <section className="cms-panel">
        <h2>Bookings</h2>
        <form className="booth-list-filters" role="search" onSubmit={e=>{e.preventDefault();void relist({...query,page:1,q:search.trim()})}}>
          <label>Search customer, company or request ID<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find request"/></label>
          <label>Status<select value={query.status} onChange={e=>void relist({...query,page:1,status:e.target.value})}><option value="">All statuses</option>{BOOTH_STATUSES.map(s=><option key={s} value={s}>{s.toLowerCase().replaceAll("_"," ")}</option>)}</select></label>
          <label>Sort<select value={query.sort} onChange={e=>void relist({...query,page:1,sort:e.target.value})}><option value="created:desc">Newest first</option><option value="created:asc">Oldest first</option></select></label>
        </form>
        <p className="micro" aria-live="polite">{listBusy?"Loading…":`${total} booking${total===1?"":"s"}${query.q||query.status?" match these filters":""}`}</p>
        <div className="booth-admin-records" aria-busy={listBusy}>
        {filtered.map(record=><button type="button" key={record.id} aria-pressed={id===record.id}
          className={"booth-admin-record"+(id===record.id?" selected":"")} onClick={()=>updateSelection(record)}>
          <span className="booth-admin-record-top"><strong>{record.account.profile?.fullName||record.account.email||"Customer"}</strong><CmsStatus domain="Booth request" value={record.status}/></span>
          {(record.status==="CONFIRMED"||record.paidAt)&&<span><CmsStatus domain="Payment" value={record.paidAt?"PAID":"NOT_PAID"}/></span>}
          <span>{companyOf(record)||record.account.email||"—"}</span>
          <span className="micro">{record.requestedAreaSqm} m² · floorplan v{record.floorplan.versionNo} · {record.id.slice(0,8)}</span>
        </button>)}
        {filtered.length===0&&!listBusy&&<p className="micro">No matching requests. Clear the search or status filter.</p>}
        </div>
        {total>25&&<nav className="cms-dl-pager" aria-label="Pagination"><button type="button" className="ghost cms-small" disabled={query.page<=1||listBusy} onClick={()=>void relist({...query,page:query.page-1})}>‹ Previous</button>
          <span>Page {query.page} of {Math.ceil(total/25)}</span><button type="button" className="ghost cms-small" disabled={query.page>=Math.ceil(total/25)||listBusy} onClick={()=>void relist({...query,page:query.page+1})}>Next ›</button></nav>}
       </section>
       <section className="cms-panel">
        {!selected?<p>No booth bookings recorded yet.</p>:<>
          <p className="eyebrow">BOOTH BOOKING</p>
          <h2>{selected.account.profile?.fullName||selected.account.email||"Customer"}</h2>
          <p className="micro">{companyOf(selected)||"Company not provided"} · Booking {selected.id.slice(0,8)}</p>
          <div className="imdx-cms-booth-status-row" aria-label="Booking state by domain">
            <CmsStatus domain="Booth request" value={selected.status}/>
            <CmsStatus domain="Assignment" value={selected.assignments.length?"ASSIGNED":"NOT_ASSIGNED"}/>
            {(selected.status==="CONFIRMED"||selected.paidAt)&&<CmsStatus domain="Payment" value={selected.paidAt?"PAID":"NOT_PAID"}/>}
          </div>
          <div className="imdx-cms-booth-compare is-two" aria-label="Recorded versus confirmed booth">
            <article><span className="eyebrow">01 / RECORDED</span><h3>{selected.requestedAreaSqm} m²</h3>
              <p>{selected.preferredUnitIds.map(unitId=>
                selected.floorplan.units.find(u=>u.id===unitId)?.code||unitId.slice(0,8)).join(", ")||selected.companySnapshot?.customSize||"No booth chosen yet"}</p>
              <small>{selected.floorplan.title} · v{selected.floorplan.versionNo}</small>
            </article>
            <article><span className="eyebrow">02 / CONFIRMED</span><h3>{selected.assignments.length?selected.assignments.map(a=>a.boothUnit.code).join(", "):"Not confirmed"}</h3>
              <p>{selected.status==="CONFIRMED"?"Shown on the customer's page":"The customer does not see this booking yet"}</p>
              <small>{selected.assignments.length+" booth"+(selected.assignments.length===1?"":"s")}</small>
            </article>
          </div>
          {selected.notes&&<p className="micro">Staff notes: {selected.notes}</p>}
          {!live&&<div className="warning" role="status">This floorplan is no longer live. Record the booking again on the live floorplan.</div>}
          {(latest||invoice)&&<div className="imdx-cms-booth-quote-note"><strong>From the earlier online booking</strong>
            {latest&&<span>Quotation {latest.revision}: {latest.offeredUnits.map(u=>u.code).join(", ")} · {idr(latest.quotedPriceMinor)} · {latest.acceptedAt?"accepted "+wib(latest.acceptedAt):"not accepted"}</span>}
            {invoice&&<span>Invoice {invoice.number}: {invoice.status.toLowerCase().replaceAll("_"," ")}</span>}
          </div>}

          {open&&live&&canAssign&&<form className="booth-admin-actions" onSubmit={event=>{event.preventDefault();void run(async()=>confirmBooking(),"Booking confirmed. The customer now sees the booth.")}}>
            <h3>Confirm the agreement</h3>
            <p className="micro">Do this once the customer bought the booth or agreed with the PIC. The booths become occupied and appear on the customer&apos;s page.</p>
            <UnitPicker units={selected.floorplan.units} chosen={units} onChange={setUnits}/>
            <p className="micro">{units.length} booth{units.length===1?"":"s"} chosen · {Math.round(chosenArea*10)/10} m² (recorded: {selected.requestedAreaSqm} m²)</p>
            {areaDiffers&&<label>Why does the area differ from the recorded {selected.requestedAreaSqm} m²?<input required minLength={10} maxLength={400} value={areaReason} onChange={e=>setAreaReason(e.target.value)}/></label>}
            <label>Reason / audit note<input required minLength={8} maxLength={400} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. Contract signed on 12 January"/></label>
            <label className="consent"><input type="checkbox" checked={publicName} onChange={e=>setPublicName(e.target.checked)}/> Allow the company name on the public floorplan and exhibitor list</label>
            <button disabled={saving||!units.length} type="submit">Confirm booking</button>
          </form>}
          {open&&live&&!canAssign&&<p className="notice">Operations or Super Admin confirms this booking. Only then does the customer see it.</p>}
          {canAssign&&(open||holds.some(h=>h.status==="ACTIVE"))&&<details className="booth-hold-panel" open={holds.some(h=>h.status==="ACTIVE")}><summary>Keep the booths reserved while the deal is being settled</summary>
            {holds.filter(h=>h.status==="ACTIVE").length>0?<div role="status">
              {holds.filter(h=>h.status==="ACTIVE").map(h=><p className="micro" key={h.id}><strong>{h.boothUnit.code}</strong> · Reserved until {wib(h.expiresAt)}</p>)}
            </div>:<p className="micro">No booths are reserved for this booking. Recording a booking does not reserve a booth.</p>}
              <div className="form-grid">
                <label>Hold duration (hours, max 168)<input type="number" min="1" max="168" step="1" value={holdHours} onChange={e=>setHoldHours(e.target.value)}/></label>
                <label>Hold or release reason<input value={holdReason} minLength={8} maxLength={500} onChange={e=>setHoldReason(e.target.value)}/></label>
                <button type="button" disabled={saving||!live||!units.length||holds.some(h=>h.status==="ACTIVE")||holdReason.trim().length<8} onClick={()=>void run(()=>api("/api/admin/booth-requests/"+selected.id+"/holds","POST",{expiresInHours:Number(holdHours),unitIds:units,reason:holdReason.trim()}),"The chosen booths are reserved.")}>Reserve chosen booths</button>
                <button type="button" className="ghost" disabled={saving||!holds.some(h=>h.status==="ACTIVE")||holdReason.trim().length<8} onClick={()=>void run(()=>api("/api/admin/booth-requests/"+selected.id+"/holds","DELETE",{reason:holdReason.trim()}),"The reservation was released.")}>Release reservation</button>
              </div>
          </details>}
          {(selected.status==="CONFIRMED"||selected.paidAt)&&<div className="booth-admin-actions" data-testid="booth-payment"><h3>Payment</h3>
            <p>{selected.paidAt?"Paid. Marked on "+wib(selected.paidAt)+(selected.paymentNote?" · "+selected.paymentNote:""):"Not paid yet"}</p>
            <p className="micro">Booths are paid manually through the PIC. {canMarkPaid?"Mark the booth as paid once the money arrived.":"Finance or Super Admin marks the booth as paid."}</p>
            {canMarkPaid&&<button type="button" className={selected.paidAt?"ghost":undefined} disabled={saving} onClick={()=>void setPaid(!selected.paidAt)}>{selected.paidAt?"Mark as not paid":"Mark as paid"}</button>}</div>}
          {selected.status==="CONFIRMED"&&<BoothStaff key={"staff-"+selected.id+selected.paidAt} bookingId={selected.id}/>}
          {!["CANCELLED","REJECTED"].includes(selected.status)&&<BoothDocuments key={selected.id} bookingId={selected.id} documents={selected.documents} visible={selected.status==="CONFIRMED"} onChanged={note=>load(selected.id).then(()=>setMessage(note))}/>}
          {canAssign&&(selected.assignments.length>0||selected.status==="CONFIRMED")&&<div className="booth-admin-actions"><h3>Wrong customer or booth?</h3>
            <p className="micro">Take the booths back, then confirm the right ones or cancel the booking.</p>
            <button type="button" className="ghost" disabled={saving} onClick={()=>void takeBack()}>Take booths back</button></div>}
          {open&&canRecord&&<div className="booth-admin-actions"><h3>The deal fell through?</h3>
            <button type="button" className="ghost" disabled={saving} onClick={async()=>{const id=selected.id,ok=await ask({title:"Cancel this booking?",tone:"danger",confirmLabel:"Yes, cancel booking",changes:["The booking is closed. The customer is not notified, because they do not see it."],impact:["Release reserved booths first, if there are any."],reason:{min:8}});
              if(ok)void run(()=>api("/api/admin/booth-requests/"+id+"/status","POST",{status:"CANCELLED",reason:ok.reason}),"Booking cancelled.")}}>Cancel booking</button></div>}
          {actor?.role==="SUPER_ADMIN"&&<div className="booth-admin-actions"><h3>Super Admin: set status</h3>
            <p className="micro">Moves the request to any of these statuses, also outside the normal order. You will see what changes before it is saved.</p>
            <div className="cms-row-actions"><label>New status<select value={force} onChange={e=>setForce(e.target.value)}><option value="">Choose…</option>{["UNDER_REVIEW","WAITING_INVOICE","REJECTED","CANCELLED"].filter(x=>x!==selected.status).map(x=><option key={x} value={x}>{x.toLowerCase().replaceAll("_"," ")}</option>)}</select></label>
              <button type="button" className="ghost" disabled={saving||!force} onClick={async()=>{const ok=await ask({title:`Set this request to ${force.toLowerCase().replaceAll("_"," ")}?`,tone:["REJECTED","CANCELLED"].includes(force)?"danger":"warning",confirmLabel:"Yes, set status",
                changes:[`Status: ${selected.status.toLowerCase().replaceAll("_"," ")} → ${force.toLowerCase().replaceAll("_"," ")}.`],
                impact:["A confirmed booking leaves the customer's page and the customer is notified. Other changes are internal.","Booths and invoices are not changed automatically; check them afterwards.","Saved in the audit log (as an override when outside the normal order)."],
                reason:{min:8,initial:reason.trim()}});
                if(ok)void run(()=>api("/api/admin/booth-requests/"+selected.id+"/status","POST",{status:force,reason:ok.reason,override:true}),"Status set to "+force.toLowerCase().replaceAll("_"," ")+".").then(()=>setForce(""))}}>Set status</button></div></div>}
        </>}
       </section>
      </div>}
  </main>;
}

/** Booths of the booking's floorplan: searchable, because a floor can have hundreds. Chosen booths always stay visible. */
function UnitPicker({units,chosen,onChange}:{units:Unit[];chosen:string[];onChange:(ids:string[])=>void}){
  const [q,setQ]=useState("");
  const shown=units.filter(u=>chosen.includes(u.id)||(u.status==="AVAILABLE"&&(!q.trim()||u.code.toLowerCase().includes(q.trim().toLowerCase()))));
  return <><label>Find a booth<input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Booth code"/></label>
    <div className="booth-admin-units" role="group" aria-label="Booths of this booking">{shown.map(u=><label key={u.id} className="booth-admin-option">
      <input type="checkbox" checked={chosen.includes(u.id)} onChange={e=>onChange(e.target.checked?[...chosen,u.id]:chosen.filter(x=>x!==u.id))}/>
      <span><strong>{u.code}</strong><small>{u.hall||"Hall TBA"} · {u.areaSqm} m²{u.status==="AVAILABLE"?"":" · "+u.status.toLowerCase()}</small></span></label>)}
      {!shown.length&&<p className="micro">No available booth matches.</p>}</div></>;
}
