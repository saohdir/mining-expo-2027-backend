import {expireBoothHolds} from "../src/lib/booth-hold-expiry";
import {runWorkerCycle} from "../src/lib/worker-cycle";
import {processExportJobs} from "../src/lib/export-jobs";
import {deliverCrm} from "../src/lib/crm-sync";
import {scheduledRetention} from "../src/lib/retention";
import {writeHeartbeat} from "../src/lib/ops-health";
import {dispatchMailouts, MAILOUT_FOOTER} from "../src/lib/mailouts";
import {deliverWhatsApp, queueWhatsAppCopy} from "../src/lib/messaging";
import {processPendingVideos} from "../src/lib/gallery";
import {syncPendingPayments} from "../src/lib/midtrans";
import {PrismaClient} from "@prisma/client";
import nodemailer from "nodemailer";
const db=new PrismaClient();
const portal=process.env.PUBLIC_BASE_URL||"https://localhost";
const toAdmin=process.env.ADMIN_NOTIFICATION_EMAIL||"";
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const deliver=async(to:string,subject:string,body:string)=>{
 if(!to||process.env.EMAIL_PROVIDER!=="smtp"||!process.env.SMTP_HOST||!process.env.SMTP_FROM)throw Error("Email transport not configured.");
 const port=Number(process.env.SMTP_PORT||587);
 const credentials=process.env.SMTP_USER&&process.env.SMTP_PASS?{auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}:{};
 const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port,secure:port===465,...credentials});
 await transport.sendMail({from:process.env.SMTP_FROM,to,subject,text:body});
 // FR-158: opted-in customers also get a WhatsApp template copy (separate outbox job, independent retries).
 if(to!==toAdmin)await queueWhatsAppCopy(db,to,subject,portal+"/account",currentKey).catch(()=>console.error("WhatsApp queueing failed"));
};
let currentKey="";
type Payload={id?:string;invoiceId?:string;boothRequestId?:string};
const BOOTH_MAIL:Record<string,[string,string]>={
 BOOTH_ASSIGNED:["IMDX — your booth is confirmed","The organizer confirmed your IMDX 2027 booth. Sign in to see your booth and its documents: "],
 BOOTH_DOCUMENT_ADDED:["IMDX — new booth document","The organizer added a document to your IMDX 2027 booth booking. Sign in to download it: "],
 BOOTH_RELEASED:["IMDX — your booth booking changed","The organizer changed your IMDX 2027 booth booking, and the booth is no longer shown on your account. Contact the exhibition PIC if you have questions: "]};
async function processJob(topic:string,p:Payload,dedupeKey=""){
 if(topic==="CRM_SYNC")return deliverCrm(db,p as never,dedupeKey);
 if(topic==="WHATSAPP_SEND"){await deliverWhatsApp(db,p as never);return;}
 if(topic==="MAILOUT_SEND"){const q=p as Payload&{mailoutId?:string;accountId?:string};const m=q.mailoutId?await db.mailout.findUnique({where:{id:q.mailoutId}}):null;const acc=q.accountId?await db.customerAccount.findUnique({where:{id:q.accountId}}):null;
  if(!m||m.status==="CANCELLED"||!acc?.email||acc.status!=="ACTIVE")return;currentKey=dedupeKey;return deliver(acc.email,m.subject,m.body+MAILOUT_FOOTER+portal+"/account");}
 currentKey=dedupeKey;
 if(["BOOTH_REQUEST_RECEIVED","BOOTH_STATUS_UPDATED"].includes(topic)){const id=p.boothRequestId||p.id;if(!id)throw Error("Missing booth request id");
 const b=await db.boothRequest.findUnique({where:{id},include:{account:true}});
 if(!b)throw Error("Booth request missing");
 if(topic==="BOOTH_REQUEST_RECEIVED")return deliver(toAdmin,"IMDX 2027 — new exhibitor booth request","A new exhibitor booth request requires review in the secure CMS. Reference: "+id+"\nOpen: "+portal+"/admin");
 if(b.account.email)return deliver(b.account.email,"IMDX booth request status","Your IMDX 2027 booth request status changed to "+b.status+". Sign in to view details: "+portal+"/account");return;
 }
 if(topic==="BOOTH_OFFER_READY")return; // Quotations are no longer approved online: nothing to announce for jobs left from before.
 if(BOOTH_MAIL[topic]){
  const requestId=p.boothRequestId;
  if(!requestId)throw Error("Missing booth request reference");
  const booking=await db.boothRequest.findUnique({where:{id:requestId},include:{account:true}});
  if(!booking)throw Error("Booth request missing");
  if(!booking.account.email)return;
  return deliver(booking.account.email,BOOTH_MAIL[topic][0],BOOTH_MAIL[topic][1]+portal+"/account?tab=booth");
 }
 if(topic==="ENROLLMENT_REVIEWED"){const id=(p as Payload & {enrollmentId?:string}).enrollmentId;if(!id)throw Error("Registration id missing");const r=await db.enrollment.findUnique({where:{id},include:{account:true}});if(!r||!r.account.email)throw Error("Missing registration email");return deliver(r.account.email,"IMDX registration decision","Your "+r.type+" registration is now "+r.status+". Sign in to your dashboard: "+portal+"/account");}
 if(topic==="MANUAL_PAYMENT_REQUEST"){if(!p.id)throw Error("Missing payment request id");return deliver(toAdmin,"IMDX 2027 — manual invoice requested","A customer wants to pay for a conference by bank transfer and was sent to the PIC on WhatsApp or WeChat. Prepare the invoice and upload it in the CMS. Reference: "+p.id+"\n"+portal+"/admin");}
 if(topic==="PAYMENT_PROOF_UPLOADED"){if(!p.invoiceId)throw Error("Missing invoice id");return deliver(toAdmin,"IMDX 2027 — payment proof uploaded","A customer uploaded a transfer proof. It is NOT a payment confirmation. Verify against the bank statement in the CMS: "+portal+"/admin/payments");}
 if(["INVOICE_ISSUED","INVOICE_EMAIL_SEND","PAYMENT_VERIFIED","ONLINE_PAYMENT_RECEIVED","PAYMENT_CORRECTED","REFUND_RECORDED","BOOKING_CANCELLED","PAYMENT_PROOF_REJECTED"].includes(topic)){if(!p.invoiceId)throw Error("Missing invoice id");
 const inv=await db.invoice.findUnique({where:{id:p.invoiceId},include:{account:true}});if(!inv||!inv.account.email)throw Error("Invoice/customer email unavailable");
 const notice:Record<string,[string,string]>={PAYMENT_CORRECTED:["IMDX — payment status changed","Finance undid the verification of a payment on invoice "],REFUND_RECORDED:["IMDX — refund recorded","Finance recorded a refund on invoice "],BOOKING_CANCELLED:["IMDX — booking cancelled","Invoice "+""],PAYMENT_PROOF_REJECTED:["IMDX — transfer proof needs attention","Finance could not match a transfer proof for invoice "]};
 if(notice[topic])return deliver(inv.account.email,notice[topic][0],notice[topic][1]+inv.number+(topic==="BOOKING_CANCELLED"?" was cancelled.":"")+" Sign in to view the current status: "+portal+"/account");
 if(topic==="PAYMENT_VERIFIED")return deliver(inv.account.email,"IMDX — payment status updated","Finance has reviewed a manual transfer on your invoice "+inv.number+". Sign in to view your current confirmed balance: "+portal+"/account");
 if(topic==="ONLINE_PAYMENT_RECEIVED")return deliver(inv.account.email,"IMDX — online payment received","We received your online payment for invoice "+inv.number+". Sign in to see your booking, receipt and pass: "+portal+"/account");
 return deliver(inv.account.email,"IMDX — invoice ready","Your IMDX 2027 invoice "+inv.number+" is ready in the secure customer portal. Sign in: "+portal+"/account\nNever transfer based on an unverified message alone.");
 }
 if(["PASS_REVOKED","PASS_REISSUED"].includes(topic)){const id=(p as Payload&{passId?:string}).passId;if(!id)throw Error("Missing pass id");const pass=await db.eventPass.findUnique({where:{id},include:{account:true}});if(!pass||!pass.account.email)throw Error("Pass/customer email unavailable");
  return deliver(pass.account.email,topic==="PASS_REVOKED"?"IMDX — event pass revoked":"IMDX — new event pass issued",(topic==="PASS_REVOKED"?"Your IMDX 2027 event pass was revoked by the organizer. Previously saved QR codes no longer work.":"A replacement IMDX 2027 event pass is ready. Earlier QR codes no longer work.")+" Sign in to view details: "+portal+"/account");}
 if(topic==="CONTACT_CHANGED"){const to=(p as Payload&{to?:string}).to;if(!to)throw Error("Missing recipient");return deliver(to,"IMDX — your account email was changed","The sign-in email for your IMDX 2027 account was changed and other devices were signed out. If this was not you, contact the organizer immediately.");}
 if(topic==="LEAD_RECEIVED"){if(!p.id)throw Error("Missing lead id");return deliver(toAdmin,"IMDX 2027 — new website enquiry","A new contact/partnership enquiry is waiting in the CMS lead inbox: "+portal+"/admin/leads");}
 if(topic==="PASS_READY"){const id=(p as Payload&{enrollmentId?:string}).enrollmentId;const r=id?await db.enrollment.findUnique({where:{id},include:{account:true}}):null;if(!r?.account.email)throw Error("Missing registration email");
  if(r.status==="CANCELLED"||r.status==="REJECTED")return; // Withdrawn since the job was queued.
  return deliver(r.account.email,"IMDX 2027 — your event pass is ready","Your personal entry pass is ready. For your security the QR code is only shown after you sign in: "+portal+"/account");}
 if(topic==="CONFERENCE_PASS_READY"){const id=(p as Payload&{enrollmentId?:string}).enrollmentId;const r=id?await db.enrollment.findUnique({where:{id},include:{account:true,conference:true}}):null;if(!r?.account.email)throw Error("Missing registration email");
  if(r.status!=="CONFIRMED")return; // Payment undone or seat cancelled since the job was queued.
  return deliver(r.account.email,"IMDX 2027 — your conference pass is ready","Your seat for "+(r.conference?.title||"the conference")+" is confirmed and your QR pass is ready. For your security the QR code is only shown after you sign in. Open My pass: "+portal+"/account?tab=visit");}
 if(topic==="CONFERENCE_CHANGED"){const id=(p as Payload&{enrollmentId?:string}).enrollmentId;const r=id?await db.enrollment.findUnique({where:{id},include:{account:true,conference:true}}):null;if(!r?.account.email)throw Error("Missing registration email");
  return deliver(r.account.email,"IMDX 2027 — programme update","The organizer updated the details of "+(r.conference?.title||"your conference")+". Please sign in to see the current date and time: "+portal+"/account");}
 throw Error("Unhandled topic: "+topic);
}
async function drain(){
 const jobs=await db.notificationOutbox.findMany({where:{state:{in:["QUEUED","FAILED"]},nextRunAt:{lte:new Date()},attempts:{lt:5}},orderBy:{createdAt:"asc"},take:20});
 for(const job of jobs){const claim=await db.notificationOutbox.updateMany({where:{id:job.id,state:{in:["QUEUED","FAILED"]}},data:{state:"PROCESSING",attempts:{increment:1}}});
 if(claim.count!==1)continue;
 try{await processJob(job.topic,job.payload as Payload,job.dedupeKey);await db.notificationOutbox.update({where:{id:job.id},data:{state:"SENT"}});await db.invoiceDelivery.updateMany({where:{outboxKey:job.dedupeKey},data:{status:"SENT",sentAt:new Date()}});}
 catch(e){const waitingMs=Math.min(30*60*1000,30000*2**job.attempts);await db.notificationOutbox.update({where:{id:job.id},data:{state:"FAILED",nextRunAt:new Date(Date.now()+waitingMs)}});await db.invoiceDelivery.updateMany({where:{outboxKey:job.dedupeKey,status:{not:"SENT"}},data:{status:"FAILED"}});console.error("Outbox delivery failed for topic",job.topic,"record",job.id);}
 }
}
// Steps run independently: hold expiry failing (e.g. BoothHold not yet migrated)
// must not stop outbox email delivery, and vice versa.
async function main(){console.info("IMDX outbox worker launched");while(true){const results=await runWorkerCycle([
 {name:"booth-hold-expiry",run:()=>expireBoothHolds(db)},
 {name:"outbox-drain",run:()=>drain()},
 {name:"export-jobs",run:()=>processExportJobs(db)},
 {name:"retention",run:()=>scheduledRetention(db)},
 {name:"mailouts",run:()=>dispatchMailouts(db)},
 {name:"online-payments",run:()=>syncPendingPayments()},
 {name:"gallery-videos",run:()=>processPendingVideos(db)}
]);await writeHeartbeat(db,results).catch(()=>console.error("Heartbeat write failed"));await delay(Number(process.env.WORKER_INTERVAL_MS||20000))}}
main().catch(e=>{console.error(e);process.exit(1)}).finally(()=>db.$disconnect());
