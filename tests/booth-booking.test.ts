import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {bookingUnitIds, CUSTOMER_VISIBLE, isConfirmable} from "../src/lib/booth-booking";
import {documentFileName, documentHeaders} from "../src/lib/uploaded-documents";

const ids=[
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222"
];
const read=(path:string)=>readFileSync(path,"utf8");
const booking=(preferredUnitIds:unknown,offers:{acceptedAt:Date|null;offeredUnitIds:unknown}[]=[])=>({preferredUnitIds,offers});

test("booths of a booking: chosen now, else accepted former quotation, else recorded",()=>{
  const accepted={acceptedAt:new Date(),offeredUnitIds:[ids[1]]};
  assert.deepEqual(bookingUnitIds(ids,booking([ids[0]],[accepted])),ids);
  assert.deepEqual(bookingUnitIds(undefined,booking([ids[0]],[accepted])),[ids[1]]);
  assert.deepEqual(bookingUnitIds(undefined,booking([ids[0]],[{...accepted,acceptedAt:null}])),[ids[0]]);
});
test("booth identifiers must be nonempty, unique, valid and bounded",()=>{
  for(const list of [[],null,"x",[ids[0],ids[0]],["invalid"],Array(7).fill(0).map((_,i)=>ids[0].slice(0,-1)+i)]) {
    assert.throws(()=>bookingUnitIds(undefined,booking(list)),/Choose 1 to 6/);
  }
});
test("open bookings can be confirmed, also from the former online flow; customers see confirmed ones only",()=>{
  for(const s of ["NEW","UNDER_REVIEW","OFFERED","ACCEPTED","WAITING_INVOICE","INVOICED","ALLOCATION_PENDING"])assert.equal(isConfirmable(s),true,s);
  for(const s of ["CONFIRMED","CANCELLED","REJECTED"])assert.equal(isConfirmable(s),false,s);
  assert.deepEqual(CUSTOMER_VISIBLE,{status:"CONFIRMED"});
  for(const f of ["src/app/api/customer/me/route.ts","src/app/api/customer/booth-documents/[id]/route.ts"])assert.match(read(f),/CUSTOMER_VISIBLE/);
});
test("the online quotation, tax settings and CSV pre-registration are removed; their tables stay",()=>{
  for(const f of ["admin/booth-requests/[id]/offer","customer/booth-requests/[id]/accept","admin/invoice-charges","admin/preregistrations"])assert.equal(existsSync("src/app/api/"+f+"/route.ts"),false,f);
  const schema=read("prisma/schema.prisma"), migration=read("prisma/migrations/20261224020000_uploaded_documents/migration.sql");
  for(const m of ["BoothOffer","Invitation","BoothDocument"])assert.match(schema,new RegExp("model "+m+" "));
  assert.doesNotMatch(migration,/^\s*(DROP|DELETE|UPDATE|TRUNCATE)|DROP COLUMN/m);
  assert.match(read("scripts/uat-apply-migrations.sh"),/20261224020000_uploaded_documents/);
});
test("confirming is atomic and serialized, one active booking per booth",()=>{
  const route=read("src/app/api/admin/booth-requests/[id]/assign/route.ts");
  assert.match(route,/Prisma\.TransactionIsolationLevel\.Serializable/);
  assert.match(route,/tx\.boothUnit\.updateMany/);
  assert.match(route,/tx\.boothAssignment\.create/);
  assert.match(route,/ALLOCATION_CONFLICT/);
  const migration=read("prisma/migrations/20261108072000_booth_offers/migration.sql");
  assert.match(migration,/CREATE UNIQUE INDEX "BoothAssignment_one_active_per_unit"/);
  assert.match(migration,/WHERE "active" = TRUE/);
});
test("uploaded file names are safe in the download header and keep the real extension",()=>{
  assert.equal(documentFileName("C:\\docs\\Invoice <1>.exe","application/pdf"),"Invoice 1.pdf");
  assert.equal(documentFileName("../../.pdf","application/pdf"),"document.pdf");
  assert.equal(documentFileName("scan\r\nX: 1.jpeg","image/png"),"scan X 1.png");
  const h=documentHeaders("合同 \"A\".pdf","abc.pdf");
  assert.equal(h["Content-Type"],"application/pdf");assert.match(h["Content-Disposition"],/^attachment; /);assert.doesNotMatch(h["Content-Disposition"],/[\r\n]/);
  assert.match(h["Content-Disposition"],/filename="_ _A_\.pdf"/);
});
test("Super Admin override prompts only appear for endpoints that accept an override",()=>{
  const confirm=read("src/app/admin/components/Confirm.tsx"), shell=read("src/app/admin/components/CmsShell.tsx");
  // Booth assignment also answers 409 PAYMENT_REQUIRED but has no override path: it must not show the conference-seat prompt.
  assert.match(confirm,/PAYMENT_REQUIRED: \/\\\/api\\\/admin\\\/registrations\\\/\[\^\/\]\+\\\/review\//);
  assert.match(shell,/OVERRIDE_SCOPE\[code\]&&!OVERRIDE_SCOPE\[code\]\.test\(url\)/);
  const assign=read("src/app/api/admin/booth-requests/[id]/assign/route.ts");
  assert.doesNotMatch(assign,/input\.override/);
});
test("CMS booth request shows the company named on the request",()=>{
  const page=read("src/app/admin/booths/page.tsx");
  assert.match(page,/companySnapshot\?\.name/);
  assert.match(page,/\{companyOf\(selected\)\|\|"Company not provided"\}/);
});
