// Giving the QR pass to a customer who paid a conference by bank transfer: status, show/download, issue when missing, and the customer's own page.
import {test, after} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, uploadInvoice, BASE} from "./lib.mjs";
let chromium = null; try { chromium = createRequire(import.meta.url)("playwright").chromium; } catch { /* playwright not installed */ }
const db = new PrismaClient(), run = Date.now().toString(36), S = {start: new Date()};
const ok = (r, want, msg) => assert.equal(r.status, want, `${msg}: ${r.status} ${JSON.stringify(r.body)?.slice(0, 300)}`);
const active = () => db.eventPass.count({where: {enrollmentId: S.id, status: "ACTIVE", entitlement: "CONFERENCE"}});
const verify = (inv, amountMinor, ref) => S.FIN.post(`/api/admin/invoices/${inv}/verify-transfer`, {amountMinor, bankReference: ref + run, transferredAt: new Date().toISOString(), bankVerified: true, reason: "E2E bank statement matched"});
after(async () => { if (S.conf) await db.conference.update({where: {id: S.conf.id}, data: {published: false}}); await db.$disconnect(); });

test("pass actions are refused until the payment is verified in full, and never give a second valid pass", async () => {
  for (const [k, role] of [["OPS", "OPERATIONS"], ["FIN", "FINANCE"], ["SALES", "SALES"], ["VIEW", "VIEWER"]]) S[k] = await adminLogin(role);
  const ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  await db.event.update({where: {id: ev.id}, data: {published: true}});
  S.email = `pass-${run}@example.test`; S.cust = await customerSignup(S.email, "Sample Delegate");
  S.conf = await db.conference.create({data: {eventId: ev.id, title: "Sample conference " + run, slug: "pass-" + run, published: true, feeMinor: 2500000n, capacity: 5, startsAt: new Date("2027-05-27T03:00:00Z")}});
  const reg = await S.cust.post("/api/customer/registrations", {kind: "CONFERENCE", conferenceId: S.conf.id, consent: true}); ok(reg, 201, "registration"); S.id = reg.body.id; S.url = `/api/admin/registrations/${S.id}/pass`;
  const refused = async when => { for (const action of ["SHOW", "ISSUE"]) { const r = await S.OPS.post(S.url, {action}); ok(r, 409, `${action} ${when}`); assert.equal(r.body.error, "PAYMENT_REQUIRED"); } assert.equal(await active(), 0, when); };
  await refused("without invoice");
  const accountId = (await S.cust.get("/api/customer/me")).body.id; S.number = "PASS-" + run;
  const inv = await uploadInvoice(S.FIN, {accountId, enrollmentId: S.id, amountMinor: "2500000", number: S.number}); S.inv = inv.body?.id ?? inv.id;
  ok(await verify(S.inv, "1000000", "DP-"), 200, "partial payment"); await refused("after a partial payment");
  assert.equal((await S.FIN.get(S.url)).body.state, "WAITING_PAYMENT");
  ok(await verify(S.inv, "1500000", "REST-"), 200, "rest");
  assert.equal(await active(), 1, "issued automatically");
  const info = await S.FIN.get(S.url); ok(info, 200, "status"); assert.equal(info.body.state, "ISSUED"); assert.doesNotMatch(JSON.stringify(info.body), /qrDataUrl|manualCode/);
  assert.equal((await S.SALES.get("/api/admin/registrations?q=" + S.id.slice(0, 8))).body.rows[0].pass, "ISSUED");

  ok(await S.VIEW.get(S.url), 403, "viewer"); ok(await S.cust.get(S.url), 401, "customer");
  for (const c of [S.FIN, S.SALES]) { ok(await c.post(S.url, {action: "SHOW"}), 403, "only Operations shows the QR"); ok(await c.post(S.url, {action: "ISSUE"}), 403, "only Operations issues"); }
  const mine = (await S.cust.get("/api/customer/passes")).body.passes, shown = await S.OPS.post(S.url, {action: "SHOW"}); ok(shown, 200, "show");
  assert.deepEqual(shown.body.passes.map(p => p.manualCode).sort(), mine.map(p => p.manualCode).sort(), "the same QR as in My pass");
  assert.equal(await db.auditLog.count({where: {action: "PASS_SHOWN_TO_STAFF", resourceId: S.id}}), 1);

  // Passes are shown on the customer's page and never sent by e-mail.
  const ids = (await S.cust.get("/api/customer/passes?ids=1")).body; assert.deepEqual(ids.ids.sort(), mine.map(p => p.passId).sort()); assert.doesNotMatch(JSON.stringify(ids), /qrDataUrl|manualCode/);
  for (const c of [S.FIN, S.OPS]) ok(await c.post(S.url, {action: "SEND"}), 400, "no e-mail action");
  const noMail = async () => assert.equal(await db.notificationOutbox.count({where: {topic: {in: ["PASS_READY", "CONFERENCE_PASS_READY", "PASS_REISSUED"]}, OR: [{dedupeKey: {contains: S.id}}, {payload: {path: ["enrollmentId"], equals: S.id}}]}}), 0, "no pass e-mail");
  await noMail();

  const dup = await S.OPS.post(S.url, {action: "ISSUE"}); ok(dup, 409, "already issued"); assert.equal(dup.body.error, "PASS_EXISTS");
  const old = await db.eventPass.findFirstOrThrow({where: {enrollmentId: S.id, entitlement: "CONFERENCE"}});
  ok(await S.OPS.post(`/api/admin/passes/${old.id}/revoke`, {reason: "Lost phone, E2E"}), 200, "revoke");
  assert.equal((await S.OPS.get(S.url)).body.state, "MISSING"); ok(await S.OPS.post(S.url, {action: "SHOW"}), 409, "nothing to show");
  const issues = await Promise.all([1, 2, 3].map(() => S.OPS.post(S.url, {action: "ISSUE"})));
  assert.deepEqual(issues.map(r => r.status).sort(), [201, 409, 409], "issued once"); assert.equal(await active(), 1);
  ok(await S.OPS.post(`/api/admin/passes/${old.id}/reissue`, {reason: "Old pass, E2E"}), 409, "the withdrawn pass cannot come back"); assert.equal(await active(), 1);
  S.current = (await db.eventPass.findFirstOrThrow({where: {enrollmentId: S.id, entitlement: "CONFERENCE", status: "ACTIVE"}})).id;
  const twice = await Promise.all([1, 2].map(() => S.OPS.post(`/api/admin/passes/${S.current}/reissue`, {reason: "Two people replace it, E2E"})));
  assert.deepEqual(twice.map(r => r.status).sort(), [201, 409], "replaced once"); assert.equal(await active(), 1);
  await noMail(); assert.equal(await db.notificationOutbox.count({where: {topic: "PASS_REISSUED", createdAt: {gt: S.start}}}), 0, "a replaced pass is not e-mailed either");
});
test("staff open the pass from Payments, show and download the QR; an issued pass appears on the open customer page; it closes when the verification is undone", {skip: chromium ? false : "playwright not installed", timeout: 120000}, async () => {
  const browser = await chromium.launch();
  try {
    const open = async (jar, viewport) => { const x = await browser.newContext({viewport}); await x.addCookies([...jar].map(([name, value]) => ({name, value, url: BASE}))); const p = await x.newPage(); p.setDefaultTimeout(15000); return p; };
    const fin = await open(S.FIN.jar, {width: 1280, height: 900}); await fin.goto(`${BASE}/admin/payments?invoice=${S.number}`);
    await fin.getByRole("link", {name: "Open QR pass"}).click();
    let box = fin.getByRole("dialog", {name: "QR pass"}); await box.getByText("Pass: Issued").waitFor(); assert.equal(await box.getByRole("button", {name: "Show QR"}).count(), 0, "Finance does not see the QR");
    await box.getByText("Sample Delegate, in My pass on the website").waitFor(); assert.equal(await box.getByRole("button", {name: /e-mail/i}).count(), 0, "nothing to send");
    const mine = await open(S.cust.jar, {width: 390, height: 844}); await mine.goto(BASE + "/account"); await mine.getByTestId("pass-ready").getByRole("button", {name: "Open My pass"}).click();
    const seat = mine.getByRole("figure", {name: "Conference pass: Sample conference " + run}); await seat.waitFor();

    const ops = await open(S.OPS.jar, {width: 390, height: 844}); await ops.goto(`${BASE}/admin/registrations?q=${S.id.slice(0, 8)}`);
    await ops.getByRole("button", {name: "QR pass: Issued"}).click(); box = ops.getByRole("dialog", {name: "QR pass"});
    await box.getByRole("button", {name: "Show QR"}).click(); const card = box.getByRole("figure", {name: "Conference pass: Sample conference " + run}); await card.waitFor();
    const [dl] = await Promise.all([ops.waitForEvent("download"), card.getByRole("link", {name: "Download QR"}).click()]); assert.match(dl.suggestedFilename(), /^imdx-pass-sample-conference.*\.png$/);
    assert.ok(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "fits a phone");
    await db.eventPass.updateMany({where: {enrollmentId: S.id, status: "ACTIVE", entitlement: "CONFERENCE"}, data: {status: "REVOKED", revokedAt: new Date(), revokeReason: "E2E"}});
    await seat.waitFor({state: "detached", timeout: 25000}); // the open page follows without a refresh
    await ops.reload(); box = ops.getByRole("dialog", {name: "QR pass"}); await box.getByRole("button", {name: "Issue pass"}).click();
    await ops.getByRole("alertdialog").getByRole("button", {name: "Yes, issue pass"}).click(); await box.getByText(/Pass issued/).waitFor(); assert.equal(await active(), 1);
    await seat.waitFor({timeout: 25000}); await mine.getByText("Your new QR pass is ready in My pass.").waitFor();

    const t = await db.manualTransfer.findFirstOrThrow({where: {invoiceId: S.inv, amountMinor: 1500000n}});
    ok(await S.FIN.post(`/api/admin/invoices/${S.inv}/adjustments`, {type: "REVERSAL", transferId: t.id, amountMinor: "1500000", reason: "Matched to the wrong transfer"}), 201, "undo verification");
    await ops.reload(); await ops.getByRole("dialog", {name: "QR pass"}).getByText("Pass: Waiting for payment").waitFor(); assert.equal(await active(), 0);
    ok(await S.OPS.post(S.url, {action: "ISSUE"}), 409, "no pass after the verification is undone");
  } finally { await browser.close(); }
});
