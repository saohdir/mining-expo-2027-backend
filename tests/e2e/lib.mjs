// Shared helpers for API-level E2E tests against a running IMDX app.
// Run only against a LOCAL or disposable test environment — never UAT/production data.
import fs from "node:fs";
import {createHash,randomBytes} from "node:crypto";
export const BASE = process.env.E2E_BASE_URL || "http://localhost:3100";
export const MAIL = process.env.E2E_MAIL_FILE || "/var/tmp/imdx-s1/mail.jsonl";
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
export class Client {
  constructor(name){this.name=name;this.jar=new Map();}
  async req(method,path,body){
    const headers={"content-type":"application/json",origin:BASE};
    if(this.jar.size)headers.cookie=[...this.jar].map(([k,v])=>k+"="+v).join("; ");
    const res=await fetch(BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});
    for(const c of res.headers.getSetCookie?.()||[]){const [kv]=c.split(";");const i=kv.indexOf("=");const k=kv.slice(0,i),v=kv.slice(i+1);if(!v||/Max-Age=0/i.test(c))this.jar.delete(k);else this.jar.set(k,v);}
    const text=await res.text();let json;try{json=JSON.parse(text)}catch{json=text}
    return {status:res.status,body:json,headers:res.headers};
  }
  /** Multipart upload, as the CMS and the portal send files. */
  async form(path,fields,file,method="POST"){
    const fd=new FormData();for(const [k,v] of Object.entries(fields))fd.set(k,v);
    if(file)fd.set("file",new Blob([file.bytes??PDF],{type:file.type??"application/pdf"}),file.name??"document.pdf");
    const res=await fetch(BASE+path,{method,headers:{origin:BASE,cookie:[...this.jar].map(([k,v])=>k+"="+v).join("; ")},body:fd});
    const text=await res.text();let json;try{json=JSON.parse(text)}catch{json=text}
    return {status:res.status,body:json,headers:res.headers};
  }
  get(p){return this.req("GET",p)} post(p,b){return this.req("POST",p,b??{})} patch(p,b){return this.req("PATCH",p,b)} put(p,b){return this.req("PUT",p,b)} del(p,b){return this.req("DELETE",p,b)}
}
export async function adminLogin(role,name){
  const c=new Client(name||role);
  const r=await c.post("/api/admin/auth/login",{email:(name||role.toLowerCase())+"@test.local",password:process.env.E2E_ADMIN_PASSWORD_PREFIX?process.env.E2E_ADMIN_PASSWORD_PREFIX+role:"local-test-password-"+role});
  if(r.status!==200)throw new Error("login failed "+role+" "+r.status);
  return c;
}
export function lastOtp(email){
  const lines=fs.existsSync(MAIL)?fs.readFileSync(MAIL,"utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l)):[];
  for(let i=lines.length-1;i>=0;i--){if(lines[i].to.includes(email)){const m=lines[i].body.match(/code is (\d{6})/);if(m)return m[1];}}
  throw new Error("no OTP for "+email);
}
export const TEST_PASSWORD = "Tambang2027x";
/** Decode quoted-printable bodies captured by the SMTP sink (soft breaks, =3D etc.). */
export const qp = body => body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
export function lastLink(email){
  const lines=fs.existsSync(MAIL)?fs.readFileSync(MAIL,"utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l)):[];
  for(let i=lines.length-1;i>=0;i--){if(lines[i].to.includes(email)){const m=qp(lines[i].body).match(/reset-password\?token=([A-Za-z0-9_%-]+)/);if(m)return decodeURIComponent(m[1]);}}
  throw new Error("no reset link for "+email);
}
/** Registration step 1 body: every participant detail is required when the account is created. */
export const signupBody=(email,name,extra={})=>({salutation:"BAPAK",fullName:name,jobTitle:"Engineer",organization:"Test Co",email,whatsapp:testPhone(email),acceptTerms:true,acceptPrivacy:true,...extra});
/** Registration: details → email OTP → WhatsApp OTP → create password (signs in). */
export async function customerSignup(email,name,password=TEST_PASSWORD){
  const c=new Client(email);
  const r=await c.post("/api/auth/register/start",signupBody(email,name));
  if(r.status!==200)throw new Error("register "+r.status+" "+JSON.stringify(r.body));
  await new Promise(s=>setTimeout(s,300));
  const v=await c.post("/api/auth/register/verify",{challengeId:r.body.challengeId,code:lastOtp(email)});
  if(v.status!==200)throw new Error("verify "+v.status+" "+JSON.stringify(v.body));
  const setupToken=await verifyPhone(c,v.body.phoneToken,v.body.whatsapp);
  const p=await c.post("/api/auth/password/set",{token:setupToken,password,confirmPassword:password});
  if(p.status!==200)throw new Error("password "+p.status+" "+JSON.stringify(p.body));
  return c;
}
/** Registration step 3 by SMS or WhatsApp (both go to the SMTP sink in the harness). */
export async function verifyPhone(c,token,whatsapp,channel="SMS"){
  const s=await c.post("/api/auth/register/phone",{token,whatsapp,channel});
  if(s.status!==200)throw new Error("phone "+s.status+" "+JSON.stringify(s.body));
  await new Promise(r=>setTimeout(r,200));
  const inbox=s.body.whatsapp.slice(1)+(channel==="SMS"?"@sms.uat.invalid":"@whatsapp.uat.invalid");
  const v=await c.post("/api/auth/register/phone/verify",{token,challengeId:s.body.challengeId,code:lastOtp(inbox)});
  if(v.status!==200)throw new Error("phone verify "+v.status+" "+JSON.stringify(v.body));
  return v.body.setupToken;
}
/** An account from before full details were asked at sign-up (name and email only), signed in through the real password-setup link. */
export async function legacyCustomer(db,email,name,password=TEST_PASSWORD){
  await db.customerAccount.create({data:{email,status:"ACTIVE",verifiedEmailAt:new Date(),profile:{create:{fullName:name,consentAt:new Date(),consentVersion:"v1.3"}}}});
  const c=new Client(email);
  const f=await c.post("/api/auth/password/forgot",{email});
  if(f.status!==200)throw new Error("setup link "+f.status+" "+JSON.stringify(f.body));
  await new Promise(s=>setTimeout(s,300));
  const p=await c.post("/api/auth/password/set",{token:lastLink(email),password,confirmPassword:password});
  if(p.status!==200)throw new Error("password "+p.status+" "+JSON.stringify(p.body));
  return customerLogin(email,password);
}
/** A booth deal agreed with the PIC, recorded by staff for a customer's account (starts UNDER_REVIEW). */
export async function recordBooth(staff,customer,body){
  const me=(await customer.get("/api/customer/me")).body;
  return staff.post("/api/admin/booth-requests",{accountId:me.id,company:"Test Co",picName:"Test PIC",products:"Mining equipment",reason:"Agreed with the PIC by WhatsApp",...body});
}
/** Finance uploads the invoice of a conference booking that is paid by bank transfer (issued at once). */
let invoiceNo=0;
export async function uploadInvoice(staff,{accountId,enrollmentId,amountMinor,number}){
  return staff.form("/api/admin/invoices",{accountId,enrollmentId,amountMinor:String(amountMinor),number:number??`E2E-${Date.now().toString(36)}-${++invoiceNo}`},{name:"invoice.pdf"});
}
/** An invoice created by the system before invoices were uploaded (still payable, revisable and readable). */
export async function legacyInvoice(db,{accountId,enrollmentId,boothRequestId,amount,status="ISSUED",minimumDp=0}){
  const total=BigInt(amount);
  return db.invoice.create({data:{number:(status==="DRAFT"?"DRAFT-":"OLD-")+Date.now().toString(36)+"-"+(++invoiceNo),accountId,enrollmentId,boothRequestId,status,issuedAt:status==="DRAFT"?null:new Date(),totalMinor:total,minimumDpMinor:BigInt(minimumDp),
    items:{create:[{description:"Earlier invoice",quantity:1,unitPriceMinor:total,amountMinor:total,kind:"ITEM"}]}}});
}
/** A pre-registration invitation sent before CSV pre-registration was removed; returns the token of its link. */
export async function oldInvitation(db,eventId,email,fullName){
  const token=randomBytes(32).toString("base64url");
  await db.invitation.create({data:{kind:"PREREGISTERED_VISITOR",inviterAccountId:"system:e2e",eventId,email,fullName,tokenHash:createHash("sha256").update(token).digest("hex"),expiresAt:new Date(Date.now()+86400000)}});
  return token;
}
/** Completes the details of a legacy account: salutation, job, company and a WhatsApp number verified by OTP
 * (SMS_PROVIDER=mailpit in the harness → code arrives in the SMTP sink). */
export const testPhone=email=>"+62812"+String([...email].reduce((h,ch)=>(h*31+ch.charCodeAt(0))>>>0,7)%10000000).padStart(7,"0");
export async function completeParticipant(c,email,name){
  const r=await c.req("PATCH","/api/customer/me",{salutation:"BAPAK",fullName:name,jobTitle:"Engineer",organization:"Test Co"});
  if(r.status!==200)throw new Error("profile "+r.status+" "+JSON.stringify(r.body));
  const phone=testPhone(email),inbox=phone.slice(1)+"@sms.uat.invalid";
  const ch=await c.post("/api/customer/contact-change",{channel:"SMS",value:phone});
  if(ch.status!==200)throw new Error("phone otp "+ch.status+" "+JSON.stringify(ch.body));
  await new Promise(s=>setTimeout(s,200));
  const v=await c.post("/api/customer/contact-change/verify",{challengeId:ch.body.challengeId,code:lastOtp(inbox)});
  if(v.status!==200)throw new Error("phone verify "+v.status+" "+JSON.stringify(v.body));
}
export async function customerLogin(email,password=TEST_PASSWORD){
  const c=new Client(email);
  const r=await c.post("/api/auth/login",{email,password});
  if(r.status!==200)throw new Error("login "+r.status+" "+JSON.stringify(r.body));
  return c;
}
