// The flows of 23 Dec 2026 through the screens: Operations confirms a booth and adds the contract, the customer sees both; a paid
// conference by bank transfer goes to WhatsApp/WeChat, Finance uploads the invoice and the customer downloads it.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, recordBooth, BASE, PDF} from "./lib.mjs";
let chromium = null;
try { ({chromium} = createRequire(import.meta.url)("playwright")); } catch { /* skipped */ }
const skip = !chromium ? "playwright not installed" : false;
const db = new PrismaClient(), run = Date.now().toString(36), S = {};
const cookiesFor = c => [...c.jar].map(([name, value]) => ({name, value, url: BASE}));
const file = name => ({name, mimeType: "application/pdf", buffer: PDF});
const KEY = "booth.pic.contact";
test.after(async () => {
  if (S.contact) await db.appSetting.update({where: {key: KEY}, data: {value: S.contact}}); else if (S.contact === null) await db.appSetting.deleteMany({where: {key: KEY}});
  if (S.conf) await db.conference.update({where: {id: S.conf.id}, data: {published: false}});
  if (S.planId) {
    await db.boothAssignment.deleteMany({where: {boothUnit: {floorplanId: S.planId}}}); await db.boothDocument.deleteMany({where: {boothRequest: {floorplanId: S.planId}}});
    await db.boothRequest.deleteMany({where: {floorplanId: S.planId}}); await db.boothUnit.deleteMany({where: {floorplanId: S.planId}}); await db.floorplan.delete({where: {id: S.planId}});
  }
  await db.$disconnect();
});

test("booth confirmed and documents added in the CMS appear on the customer's page", {skip, timeout: 120000}, async () => {
  const [SA, OPS, SALES] = await Promise.all(["SUPER_ADMIN", "OPERATIONS", "SALES"].map(r => adminLogin(r)));
  assert.equal((await SA.patch("/api/admin/events", {published: true, visitorOpen: true, reason: "E2E booth booking"})).status, 200);
  S.contact = (await db.appSetting.findUnique({where: {key: KEY}}))?.value ?? null;
  assert.equal((await SA.put("/api/admin/booth-contact", {contact: {name: "E2E PIC", whatsapp: "0812-0000-0001", wechatId: "e2e_flow_pic"}, reason: "E2E booth booking"})).status, 200);
  const d = await OPS.post("/api/admin/floorplans", {title: "Booking floor " + run, newFloor: true}); assert.equal(d.status, 201); S.planId = d.body.plan.id;
  const load = async () => (await OPS.get("/api/admin/floorplans/" + S.planId)).body.plan, unit = (code, x) => ({code, category: "Standard", hall: "B", x, y: 40, w: 120, h: 90, areaSqm: 9});
  assert.equal((await OPS.put(`/api/admin/floorplans/${S.planId}/units`, {rowVersion: (await load()).rowVersion, units: [unit("BK1", 20), unit("BK2", 160), unit("BK3", 300)]})).status, 200);
  assert.equal((await OPS.post(`/api/admin/floorplans/${S.planId}/publish`, {rowVersion: (await load()).rowVersion})).status, 200);
  const units = (await load()).units, id = code => units.find(u => u.code === code).id;
  S.cust = await customerSignup(`flow-${run}@example.test`, "Flow Buyer");
  const b = await recordBooth(SALES, S.cust, {floorplanId: S.planId, preferredUnitIds: [id("BK1")], requestedAreaSqm: 18, company: "PT Alur Booth"}); assert.equal(b.status, 201);
  // Whatever the public display is, the owner still finds the own booth on the map.
  S.browser = await chromium.launch();
  try {
    const cust = await S.browser.newContext({viewport: {width: 390, height: 844}}); await cust.addCookies(cookiesFor(S.cust)); const mine = await cust.newPage();
    await mine.goto(BASE + "/account?tab=booth"); await mine.getByRole("heading", {name: "Exhibit at IMDX 2027"}).waitFor();
    assert.equal(await mine.getByTestId("booth-booking").count(), 0, "recorded only: not shown");

    const staff = await S.browser.newContext({viewport: {width: 1280, height: 900}}); await staff.addCookies(cookiesFor(OPS)); const cms = await staff.newPage();
    await cms.goto(`${BASE}/admin/booths?request=${b.body.id}`); await cms.getByRole("heading", {name: "Confirm the agreement"}).waitFor();
    await cms.locator(".booth-admin-option", {hasText: "BK2"}).getByRole("checkbox").check();
    await cms.getByText("2 booths chosen · 18 m²").waitFor();
    await cms.getByLabel("Reason / audit note").fill("Contract signed with the PIC"); await cms.getByRole("button", {name: "Confirm booking"}).click();
    await cms.getByText("Booking confirmed. The customer now sees the booth.").waitFor(); await cms.getByText("Shown on the customer's page").waitFor();
    const docs = cms.getByTestId("booth-documents");
    await docs.getByLabel("Title shown to the customer").fill("Booth contract BK1"); await docs.getByLabel(/^File/).setInputFiles(file("contract.pdf")); await docs.getByRole("button", {name: "Upload document"}).click();
    await cms.getByText("Document added.").waitFor(); await docs.getByText("Booth contract BK1").waitFor();

    await mine.reload(); const card = mine.getByTestId("booth-booking"); await card.getByRole("heading", {name: "Booth BK1, BK2"}).waitFor();
    assert.match(await card.innerText(), /PT Alur Booth/); await card.getByRole("img", {name: /your booth BK1, BK2 highlighted/}).waitFor();
    assert.equal(await card.getByRole("button", {name: /accept|request|invoice/i}).count(), 0, "nothing to do online");
    const [dl] = await Promise.all([mine.waitForEvent("download"), card.getByRole("link", {name: "Download Booth contract BK1"}).click()]); assert.equal(dl.suggestedFilename(), "contract.pdf");
    assert.ok(await mine.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll on a phone");
    await mine.goto(BASE + "/account?tab=documents"); await mine.getByText("Booth contract BK1").waitFor();
  } finally { await S.browser.close(); }
});

test("bank transfer for a conference: WhatsApp/WeChat, uploaded invoice, download", {skip, timeout: 120000}, async () => {
  const FIN = await adminLogin("FINANCE"), ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  S.conf = await db.conference.create({data: {eventId: ev.id, title: "Transfer conference " + run, slug: "transfer-" + run, published: true, feeMinor: 2500000n, capacity: 5}});
  const reg = await S.cust.post("/api/customer/registrations", {kind: "CONFERENCE", conferenceId: S.conf.id, consent: true}); assert.equal(reg.status, 201);
  const browser = await chromium.launch();
  try {
    const cust = await browser.newContext({viewport: {width: 390, height: 844}}); await cust.addCookies(cookiesFor(S.cust)); const mine = await cust.newPage();
    await mine.goto(BASE + "/account?tab=conference"); const choice = mine.getByTestId("payment-choice");
    await choice.getByRole("radio", {name: /Manual bank transfer/}).check(); await choice.getByRole("button", {name: "Continue on WhatsApp or WeChat"}).click();
    const wa = await choice.getByRole("link", {name: /Chat on WhatsApp/}).getAttribute("href");
    assert.match(wa, /^https:\/\/wa\.me\/6281200000001\?text=/); assert.match(decodeURIComponent(wa), new RegExp(`Transfer conference ${run}.*bank transfer.*${reg.body.id.slice(0, 8)}`));
    await choice.getByRole("button", {name: /Copy WeChat ID/}).waitFor();
    assert.equal(await db.manualPaymentRequest.count({where: {enrollmentId: reg.body.id}}), 1, "the choice is recorded for Finance");

    const staff = await browser.newContext({viewport: {width: 1280, height: 900}}); await staff.addCookies(cookiesFor(FIN)); const cms = await staff.newPage();
    const accountId = (await S.cust.get("/api/customer/me")).body.id;
    await cms.goto(`${BASE}/admin/workspace?section=finance&kind=enrollmentId&bookingId=${reg.body.id}&accountId=${accountId}`);
    const form = cms.getByTestId("invoice-upload"); await cms.waitForFunction(() => document.querySelector('[name="amountMinor"]')?.value === "2500000");
    assert.equal(await cms.getByText(/taxes|VAT|PPN/i).count(), 0, "no taxes and fees");
    await form.getByLabel("Invoice number").fill("INV-UI-" + run); await form.getByLabel(/^Invoice file/).setInputFiles(file("invoice-ui.pdf")); await form.getByRole("button", {name: "Upload invoice"}).click();
    await cms.getByText(new RegExp(`Invoice INV-UI-${run} uploaded`)).waitFor();

    await mine.goto(BASE + "/account?tab=payments"); const card = mine.locator(`[data-invoice="INV-UI-${run}"]`); await card.getByText(/bank account stated on the invoice/).waitFor();
    assert.equal(await card.getByRole("link", {name: "Download invoice"}).getAttribute("href"), `/api/customer/invoices/${(await db.invoice.findFirst({where: {number: "INV-UI-" + run}})).id}/pdf`);
    // Verified by mistake: undone in Payment records, without a separate correction form.
    const inv = await db.invoice.findFirst({where: {number: "INV-UI-" + run}});
    assert.equal((await FIN.post(`/api/admin/invoices/${inv.id}/verify-transfer`, {amountMinor: "2500000", bankReference: "UI-" + run, transferredAt: new Date().toISOString(), bankVerified: true, reason: "E2E bank statement matched"})).status, 200);
    await cms.goto(`${BASE}/admin/payments?invoice=${inv.number}`); const rec = cms.getByLabel("Payment ledger");
    await rec.getByTestId("replace-invoice").waitFor(); assert.equal(await rec.getByText(/correction|reversal|revise/i).count(), 0);
    await rec.getByRole("button", {name: "Undo verification"}).click(); const dlg = cms.getByRole("alertdialog"); await dlg.getByRole("textbox").fill("Matched to the wrong transfer"); await dlg.getByRole("button", {name: "Yes, undo verification"}).click();
    await rec.getByText("Verification undone.").waitFor();
    assert.equal((await db.enrollment.findUnique({where: {id: reg.body.id}})).status, "PENDING_REVIEW");
  } finally { await browser.close(); }
});
