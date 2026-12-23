"use client";
import {useCallback,useEffect,useState} from "react";
import {BoothContact} from "../components/BoothContact";
import {safeNextPage} from "@/lib/return-page";
import {ConferencePayment} from "./ConferencePayment";
import {InvoicePanel,type CustomerInvoice} from "./InvoicePanel";
import {AccountSecurity,AttendanceHistory} from "./AccountSecurity";
import {ActionNeeded} from "./ActionNeeded";
import {AuthPanel} from "./AuthPanel";
import {BoothBookings,type CustomerBooth} from "./BoothBookings";
import {FeeEstimate} from "./FeeEstimate";
import {Journeys} from "./Journeys";
import {PrepChecklist,RecentUpdates,prepItems} from "./PortalHome";
import {DocumentsPanel} from "./DocumentsPanel";
import {PassCard, type PassView} from "./PassCard";
import {ParticipantSection, participantComplete} from "./ParticipantDetails";
type ApiError={error?:string;message?:string;issues?:{field:string;message:string}[]};
type EventRecord={id:string;code:string;title:string;startsAt:string;venue:string;conferences:{id:string;title:string;startsAt:string|null;feeMinor:string|null;capacity:number|null;remainingSeats:number|null;registrationState:"AVAILABLE"|"FULL"|"NOT_READY"}[]};
type AccountData={phone?:string|null;verifiedPhoneAt?:string|null;id:string;email:string|null;profile:{salutation?:string|null;fullName:string;organization?:string|null;jobTitle?:string|null;country?:string|null}|null;
 enrollments:{id:string;type:string;status:string;conference?:{id:string;title:string;feeMinor:string|null}|null}[];requests:CustomerBooth[];invoices:{id:string;boothRequestId:string|null;number:string;status:string;totalMinor:string}[]};
async function request(path:string,options:RequestInit={}){const res=await fetch(path,{...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...options.headers},cache:"no-store"});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error((data as ApiError).message||(data as ApiError).issues?.map(i=>i.message).join(", ")||"Request failed");return data;}
const send=(path:string,data:unknown)=>request(path,{method:"POST",body:JSON.stringify(data)});
const money=(v:string)=>"Rp "+Number(v).toLocaleString("id-ID",{maximumFractionDigits:0});
/** Portal sections (ids kept stable: /account?tab=visit etc. are linked from e-mails and the website). */
const SECTIONS:[string,string,string][]=[["overview","Home","home"],["visit","My pass","pass"],["conference","Conferences","mic"],["booth","Booth","booth"],["payments","Invoices","invoice"],["documents","Documents","doc"],["profile","Profile","user"]];
const MOBILE=["overview","conference","visit","booth","payments"];
function PIcon({name}:{name:string}){const d:Record<string,string>={home:"M3 11 12 4l9 7v9h-6v-6H9v6H3z",pass:"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2",mic:"M4 5h16v11H8l-4 4zM8 9h8M8 12h5",booth:"M3 5h18v14H3zM3 10h18M10 10v9",invoice:"M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",doc:"M6 2h9l5 5v15H6zM15 2v6h5",user:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",out:"M10 3H4v18h6M14 7l5 5-5 5M8 12h11"};
 return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d[name]}/></svg>}
export default function AccountPage(){
 const [me,setMe]=useState<AccountData|null>(null),[events,setEvents]=useState<EventRecord[]>([]),[invoices,setInvoices]=useState<{invoices:CustomerInvoice[]}|null>(null),[passes,setPasses]=useState<{passes:PassView[]}|null>(null);
 const [loading,setLoading]=useState(true),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[mode,setMode]=useState<"register"|"login">("register"),[email,setEmail]=useState(""),[channel,setChannel]=useState<"EMAIL"|"SMS">("EMAIL"),[phone,setPhone]=useState(""),[smsAvailable,setSmsAvailable]=useState(false),[name,setName]=useState(""),[challenge,setChallenge]=useState(""),[otp,setOtp]=useState(""),[tab,setTab]=useState("overview");
 const [conference,setConference]=useState(""),[online,setOnline]=useState(false);
 const reload=useCallback(async()=>{const results=await Promise.allSettled([request("/api/customer/me"),request("/api/public/events"),request("/api/customer/invoices"),request("/api/customer/passes")]);if(results[0].status==="fulfilled")setMe(results[0].value);else setMe(null);if(results[1].status==="fulfilled")setEvents(results[1].value.events||[]);if(results[2].status==="fulfilled")setInvoices(results[2].value);if(results[3].status==="fulfilled")setPasses(results[3].value);setLoading(false)},[]);
 // AT-057 / NFR-31: keep the selected conference/tab across sign-in and OTP; restore once signed in.
 useEffect(()=>{try{const q=new URLSearchParams(window.location.search);const unit=q.get("request"),conf=q.get("conference"),t=q.get("tab")||(window.location.hash==="#booth"?"booth":"");const next=safeNextPage(q.get("next"));if(unit||t||conf||next)sessionStorage.setItem("imdx-intent",JSON.stringify({next,conf,tab:unit?"booth":conf?"conference":t}))}catch{}},[]);
 useEffect(()=>{if(!me)return;try{const raw=sessionStorage.getItem("imdx-intent");if(!raw)return;sessionStorage.removeItem("imdx-intent");const intent=JSON.parse(raw) as {next?:string|null;conf?:string|null;tab?:string};
   const next=safeNextPage(intent.next);if(next){window.location.replace(next);return}
   if(intent.conf&&/^[0-9a-f-]{36}$/.test(intent.conf))setConference(intent.conf);
   if(intent.tab)setTab(intent.tab as typeof tab);}catch{}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[me]);
 // Back from Midtrans' page: our server asks Midtrans for the result (the address in the browser is never trusted).
 useEffect(()=>{if(!me)return;const q=new URLSearchParams(window.location.search);if(q.get("online")!=="1")return;window.history.replaceState(null,"","/account?tab=payments");setTab("payments");setMessage("Checking your online payment…");
  void request("/api/customer/online-payment/sync",{method:"POST"}).then(async(d:{payments:{status:string}[]})=>{const st=d.payments[0]?.status;await reload();setMessage(st==="PAID"?"Payment received. Your conference seat is confirmed.":st==="REVIEW"?"Payment received. The organizer is checking it and will confirm your booking.":st==="EXPIRED"||st==="FAILED"?"The online payment was not completed. You can try again or pay by bank transfer.":"Your payment is not confirmed yet. If you have already paid, this page updates within a few minutes.")}).catch(e=>setMessage(e instanceof Error?e.message:"The payment status could not be checked."))
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[me?.id]);
 // A pass issued or withdrawn by the organizer shows up here without a refresh (passes are not sent by e-mail). Home has its own
 // "QR pass is ready" line.
 const signedIn=Boolean(me);
 useEffect(()=>{if(!signedIn||!passes)return;const known=new Set(passes.passes.map(p=>p.passId));let live=true;
  const check=async()=>{if(document.visibilityState!=="visible")return;const {ids}=await request("/api/customer/passes?ids=1").catch(()=>({ids:null})) as {ids:string[]|null};
   if(!live||!ids||(ids.length===known.size&&ids.every(id=>known.has(id))))return;await reload();if(tab!=="overview"&&ids.some(id=>!known.has(id)))setMessage("Your new QR pass is ready in My pass.")};
  const timer=setInterval(()=>void check(),15000),onShow=()=>void check();document.addEventListener("visibilitychange",onShow);
  return()=>{live=false;clearInterval(timer);document.removeEventListener("visibilitychange",onShow)}},[signedIn,passes,reload,tab]);
 // Sign-in popup on the public website: /account?embed=1 is shown in an iframe; once signed in, the parent page is told where to go.
 const [embed,setEmbed]=useState(false);
 useEffect(()=>{setEmbed(new URLSearchParams(window.location.search).get("embed")==="1"&&window.parent!==window)},[]);
 useEffect(()=>{if(!embed)return;const post=(m:object)=>window.parent.postMessage({source:"imdx-account",...m},window.location.origin);
   // Report the content height (not documentElement.scrollHeight, which never drops below the iframe height) so the popup also shrinks.
   const box=document.querySelector(".auth-embed")||document.body;const ro=new ResizeObserver(()=>post({type:"size",height:Math.ceil(box.getBoundingClientRect().height)}));ro.observe(box);
   if(me){const t=new URLSearchParams(window.location.search).get("tab");post({type:"signed-in",next:"/account"+(t&&/^[a-z]+$/.test(t)?"?tab="+t:"")})}
   const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")post({type:"close"})};window.addEventListener("keydown",onKey);
   return()=>{ro.disconnect();window.removeEventListener("keydown",onKey)}},[embed,me]);
 const [registrationOpen,setRegistrationOpen]=useState(false);
 const [team,setTeam]=useState({staff:false,estimator:false});
 useEffect(()=>{void request("/api/health").then(h=>setRegistrationOpen(Boolean(h.registrationEnabled))).catch(()=>{})},[]);
 useEffect(()=>{void reload();void request("/api/public/capabilities").then(x=>{setSmsAvailable(Boolean(x.smsOtp));setOnline(Boolean(x.onlinePayment));setTeam({staff:Boolean(x.exhibitorStaff),estimator:Boolean(x.feeEstimator)})}).catch(()=>{})},[reload]);
 async function doAction(task:()=>Promise<unknown>,success:string){setBusy(true);setMessage("");try{await task();setMessage(success);await reload()}catch(e){setMessage(e instanceof Error?e.message:"Request failed")}finally{setBusy(false)}}
 const event=events[0];
 const selectedConference=event?.conferences?.find(c=>c.id===conference);
 return <main className={"portal-shell"+(me&&!embed?" portal-app":"")}>
  {embed ? <div className="auth-embed">{loading ? <p role="status">Loading…</p> : me ? <p role="status">Signed in — opening your account…</p> : <AuthPanel registrationOpen={registrationOpen} onSignedIn={()=>void reload()}/>}</div> : <>
  <nav className="portal-top"><a className="brandmark brandmark-image" href="/"><img src="/assets/imd-logo-orange.webp" alt="IMDX Indonesia Mining and Downstream Industries Exhibition 2027"/></a><span>Customer account / UAT</span><a href="/">Back to website</a></nav>
  {loading?<section>Loading account information…</section>:!me?<div className="auth-modal-backdrop"><div className="auth-modal" role="dialog" aria-modal="true" aria-label="Sign in or create your IMDX account"><a className="auth-modal-close" href="/" aria-label="Close and go back to the website">×</a><AuthPanel registrationOpen={registrationOpen} onSignedIn={()=>void reload()}/></div></div>:<>
    {(()=>{const hasPass=Boolean(passes?.passes.length);const openInvoices=(invoices?.invoices||[]).filter(i=>["AWAITING_PAYMENT","DP_RECEIVED"].includes(i.state)).length;return <>
    <aside className="portal-side" aria-label="My IMDX">
      <p className="portal-side-title">My IMDX 2027</p>
      <div className="portal-nav" role="tablist" aria-label="Account sections" aria-orientation="vertical">{SECTIONS.map(([id,title,icon])=><button key={id} type="button" role="tab" id={"tab-"+id} aria-selected={tab===id} className={tab===id?"chosen":""} onClick={()=>setTab(id)}><PIcon name={icon}/><span>{title}</span>{id==="payments"&&openInvoices>0&&<em aria-label={openInvoices+" open"}>{openInvoices}</em>}</button>)}</div>
      <button type="button" className="portal-plain portal-pass-shortcut" onClick={()=>setTab("visit")}><PIcon name="pass"/><span><strong>{hasPass?"Show my QR pass":"Get my QR pass"}</strong><small>{hasPass?"For the gate at JIEXPO":"Register as a visitor first"}</small></span></button>
      <button type="button" className="ghost portal-signout" onClick={()=>void doAction(()=>request("/api/auth/logout",{method:"POST"}),"Signed out.")}><PIcon name="out"/>Sign out</button>
    </aside>
    <nav className="portal-bottom" aria-label="Quick navigation">{MOBILE.map(id=>{const [,title,icon]=SECTIONS.find(x=>x[0]===id)!;return <button key={id} type="button" className={"portal-plain "+(id==="visit"?"is-pass ":"")+(tab===id?"chosen":"")} aria-current={tab===id?"page":undefined} aria-label={title} onClick={()=>setTab(id)}><PIcon name={icon}/><span aria-hidden="true">{id==="visit"?"Pass":title}</span></button>})}</nav>
    </>})()}
    <div className="portal-main">
    <header className="portal-greet"><div><h1>Welcome, <em>{[me.profile?.salutation==="IBU"?"Ibu":me.profile?.salutation==="BAPAK"?"Bapak":"",me.profile?.fullName||"participant"].filter(Boolean).join(" ")}</em></h1>
      <p><span className="portal-greet-event">{event?.title||"IMDX 2027"} · </span>26–28 May 2027 · {event?.venue||"JIEXPO Kemayoran, Jakarta"}</p></div>
      <div className="portal-greet-tools"><button type="button" className="ghost portal-mobile-only" onClick={()=>setTab("profile")} aria-label="Profile"><PIcon name="user"/></button><button type="button" className="ghost portal-mobile-only" onClick={()=>setTab("documents")} aria-label="Documents"><PIcon name="doc"/></button></div></header>
    {message&&<div className="notice" role="status">{message}</div>}
    {tab==="overview"&&<>
      {Boolean(passes?.passes.length)&&<div className="notice pass-ready" data-testid="pass-ready"><span>{passes!.passes.length>1?`Your ${passes!.passes.length} QR passes are ready.`:"Your QR pass is ready."}</span><button type="button" onClick={()=>setTab("visit")}>Open My pass</button></div>}
      <ActionNeeded me={me} invoices={invoices?.invoices||[]} go={t=>setTab(t as typeof tab)}/>
      <section aria-labelledby="exp-h"><h2 id="exp-h">Event experience</h2><p className="micro">Follow each journey step by step. Paid conferences can be paid online or by bank transfer.</p>
      <Journeys me={me} hasExpoPass={Boolean(passes?.passes.some(p=>p.entitlement==="EXPO_ENTRY"))} invoices={invoices?.invoices||[]} go={t=>setTab(t as typeof tab)}/>
      </section>
      <div className="portal-two"><PrepChecklist items={prepItems(me,Boolean(passes?.passes.some(p=>p.entitlement==="EXPO_ENTRY")),invoices?.invoices||[])} go={t=>setTab(t as typeof tab)}/><RecentUpdates go={t=>setTab(t as typeof tab)}/></div>
      </>}
    {tab==="visit"&&<section><h2>My pass</h2><p>Each visitor has a personal QR pass. It appears here as soon as it is issued. Show it at the entrance gate; staff scan it to admit you.</p>
      {me.enrollments.filter(x=>x.type==="VISITOR").map(r=><div className="record" key={r.id}><strong>Visitor registration</strong><span className="status">{r.status}</span></div>)}
      {me.enrollments.every(x=>x.type!=="VISITOR")&&<ParticipantSection p={me} onSaved={()=>void reload()} intro="Complete these details to receive your personal exhibition visitor pass."/>}
      {me.enrollments.every(x=>x.type!=="VISITOR")&&<button disabled={busy||!event||!participantComplete(me)} onClick={()=>void doAction(()=>send("/api/customer/registrations",{eventCode:event?.code,kind:"VISITOR",consent:true}),"Registration submitted.")}>Register as exhibition visitor</button>}
      {passes?.passes.length?passes.passes.map(p=><PassCard key={p.passId} p={p}/>):<p className="micro">QR will appear after your visitor registration is eligible and confirmed.</p>}
      <AttendanceHistory/>
     </section>}
    {tab==="conference"&&<section><h2>My conferences</h2><p>For a paid conference, register first and then choose how to pay. Your seat is confirmed once the payment is verified.</p>
      {me.enrollments.filter(x=>x.type==="CONFERENCE").map(x=><div key={x.id} className="record"><div><strong>{x.conference?.title||"Conference"}</strong><span className="micro"> · {x.status}</span></div>
       {x.status==="CONFIRMED"?<span className="status">Confirmed</span>
        :x.conference?.feeMinor==="0"?<span className="micro">Free programme · awaiting organizer confirmation</span>
        :x.conference?.feeMinor===null||!x.conference?<span className="micro">Fee not approved</span>
        :["SUBMITTED","PENDING_REVIEW"].includes(x.status)?<><span className="status">Waiting for payment</span><ConferencePayment key={String(online)} enrollmentId={x.id} conference={x.conference.title} online={online} invoice={invoices?.invoices.find(i=>i.enrollmentId===x.id&&["AWAITING_PAYMENT","DP_RECEIVED"].includes(i.state))} onChanged={()=>void reload()} openInvoices={()=>setTab("payments")}/></>
        :<span className="micro">No invoice action available for this status</span>}</div>)}
      {event?.conferences?.length?<ParticipantSection p={me} onSaved={()=>void reload()} intro="Conference seats are personal: the delegate's details appear on the badge and attendance list."/>:null}
      {event?.conferences?.length?<form onSubmit={e=>{e.preventDefault();void doAction(()=>send("/api/customer/registrations",{eventCode:event.code,kind:"CONFERENCE",conferenceId:conference,consent:true}),selectedConference&&Number(selectedConference.feeMinor)>0?"Registration received. Choose how to pay below.":"Conference request submitted for review.")}}>
       <label>Select conference<select required value={conference} onChange={e=>setConference(e.target.value)}><option value="">Choose an available conference</option>{event.conferences.map(c=><option key={c.id} value={c.id} disabled={c.registrationState==="NOT_READY"}>{c.title} · {c.registrationState==="FULL"?"Fully booked":c.registrationState==="NOT_READY"?"Registration not yet available":c.remainingSeats+" seats available"}</option>)}</select></label>
       {selectedConference&&<div className="conference-availability" role="status"><strong>{selectedConference.feeMinor===null?"Fee to be confirmed":selectedConference.feeMinor==="0"?"Free programme":money(selectedConference.feeMinor)}</strong>
        <span>{selectedConference.registrationState==="AVAILABLE"?selectedConference.remainingSeats+" seats currently available":selectedConference.registrationState==="FULL"?"Fully booked":"Registration pending fee and capacity approval"}</span>
        <small>{selectedConference.startsAt?new Date(selectedConference.startsAt).toLocaleString("en-GB",{timeZone:"Asia/Jakarta",dateStyle:"medium",timeStyle:"short"})+" WIB":"Schedule TBA"}</small>
        <small>Seat counts are indicative and checked again when you submit. Your seat is confirmed after payment.</small></div>}
       <button disabled={busy||!selectedConference||selectedConference.registrationState!=="AVAILABLE"||!participantComplete(me)}>Submit conference registration</button>
       {selectedConference?.registrationState==="FULL"&&<button type="button" className="ghost" disabled={busy} onClick={()=>void doAction(()=>send("/api/customer/waitlist",{conferenceId:selectedConference.id}),"You are on the waitlist. This is not a booking; the organizer will contact you if a seat is released.")}>Join waitlist</button>}</form>:<p>Conference registration has not been published by the organizer yet.</p>}
    </section>}
    {tab==="booth"&&<section><h2>Exhibit at IMDX 2027</h2><p>To rent a booth, look at the <a href="/floorplan">floorplan</a> and chat with our exhibition PIC. After you have agreed on a booth, it appears here together with your contract and invoice.</p>
     <BoothBookings bookings={me.requests} staff={team.staff}/>
     {participantComplete(me)?<BoothContact title={me.requests.length?"Questions or another booth? Contact the PIC":undefined}/>:<ParticipantSection p={me} onSaved={()=>void reload()} intro="Complete these details to see the contact of our exhibition PIC."/>}
     {team.estimator&&<FeeEstimate/>}
    </section>}
    {tab==="payments"&&<section><h2>Invoices</h2><p>Conference invoices can be paid online or by bank transfer. After a transfer you can send your proof here, and the organizer confirms the payment after checking it. Booth invoices are in the <button type="button" className="link" onClick={()=>setTab("booth")}>Booth</button> section.</p>
      {invoices?.invoices?.length?invoices.invoices.map(x=><InvoicePanel key={x.id} invoice={x} onChanged={()=>void reload()}/>):<p>No invoices yet. Choose how to pay on your conference card.</p>}
     </section>}
    {tab==="documents"&&<DocumentsPanel invoices={invoices?.invoices||[]} passes={passes?.passes||[]} bookings={me.requests}/>}
    {tab==="profile"&&<section><h2>My profile</h2><p>Verified email: <strong>{me.email||"—"}</strong>{me.phone?<> · Verified phone: <strong>{me.phone}</strong></>:null}</p><p className="micro">Your name is matched at the gate. If you change it after a pass was issued, ask the organizer to reissue your pass.</p><form key={me.id} onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void doAction(()=>request("/api/customer/me",{method:"PATCH",body:JSON.stringify(Object.fromEntries(form))}),"Profile saved.")}}>
      <div className="form-grid"><label>Full name<input name="fullName" required defaultValue={me.profile?.fullName}/></label><label>Company<input name="organization" defaultValue={me.profile?.organization||""}/></label>
      <label>Job title<input name="jobTitle" defaultValue={me.profile?.jobTitle||""}/></label><label>Country<input name="country" defaultValue={me.profile?.country||"Indonesia"}/></label><label>Business updates by<select name="notifyChannel" defaultValue={(me.profile as {notifyChannel?:string}|null)?.notifyChannel||"EMAIL"}><option value="EMAIL">Email (default)</option><option value="WHATSAPP" disabled={!me.phone}>WhatsApp (verified mobile required)</option></select></label></div>
      <button disabled={busy}>Save profile</button></form><AccountSecurity smsAvailable={smsAvailable} onChanged={()=>void reload()}/></section>}
    <button type="button" className="ghost portal-mobile-only portal-signout-mobile" onClick={()=>void doAction(()=>request("/api/auth/logout",{method:"POST"}),"Signed out.")}>Sign out</button>
    </div>
  </>}
 </>}
  </main>;
}
