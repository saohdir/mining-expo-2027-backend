// Paid conference with two payment methods: Midtrans (confirmed automatically, server to server) or manual transfer.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, recordBooth, Client, uploadInvoice, legacyInvoice} from "./lib.mjs";

const FAKE = "http://127.0.0.1:3197", KEY = process.env.MIDTRANS_SERVER_KEY;
const db = new PrismaClient(), run = Date.now().toString(36), S = {}, R = {};
const ok = (r, code, label) => assert.equal(r.status, code, label + " → " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
const control = (path, body) => fetch(FAKE + "/_control/" + path, {method: "POST", body: JSON.stringify(body)});
const pay = (order_id, status = {}) => control("set", {order_id, status: {transaction_status: "settlement", settlement_time: "2027-01-31 14:05:00", ...status}});
const notify = async (orderId, over = {}) => { const amount = String((await (await fetch(FAKE + "/_control/order/" + orderId)).json()).request?.transaction_details.gross_amount ?? 1) + ".00";
  const n = {order_id: orderId, status_code: "200", gross_amount: amount, transaction_status: "settlement", ...over};
  return new Client("midtrans").post("/api/payments/midtrans/notification", {signature_key: createHash("sha512").update(n.order_id + n.status_code + n.gross_amount + KEY).digest("hex"), ...n, ...over}); };
const invoiceOf = async (c, id) => (await c.get("/api/customer/invoices")).body.invoices.find(i => i.id === id);
const book = async tag => { const c = await customerSignup(`op-${tag}-${run}@test.local`, "Payer " + tag); const r = await c.post("/api/customer/registrations", {kind: "CONFERENCE", conferenceId: S.conf.id, consent: true}); ok(r, 201, "booking " + tag); return {c, enrollmentId: r.body.id}; };
test.after(async () => { if (S.ev) await db.event.update({where: {id: S.ev.id}, data: {published: S.ev.published, visitorOpen: S.ev.visitorOpen}}); if (S.conf) await db.conference.update({where: {id: S.conf.id}, data: {published: false}}); await db.$disconnect(); });

test("setup", async () => {
  for (const r of ["SUPER_ADMIN", "FINANCE", "SALES"]) R[r] = await adminLogin(r);
  S.ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  await db.event.update({where: {id: S.ev.id}, data: {published: true, visitorOpen: true}});
  S.conf = await db.conference.create({data: {eventId: S.ev.id, title: "Paid online " + run + " with a long programme title that exceeds fifty characters", slug: "paid-" + run, published: true, feeMinor: 2500000n, capacity: 50}});
  assert.equal((await new Client("x").get("/api/public/capabilities")).body.onlinePayment, true);
});

test("pay online: invoice issued automatically, notification confirms seat and pass once, amounts from the server", async () => {
  const {c, enrollmentId} = await book("a");
  ok(await new Client("anon").post("/api/customer/online-payment", {enrollmentId}), 401, "sign-in required");
  ok(await c.post("/api/customer/online-payment", {enrollmentId, amount: 1}), 400, "client cannot send an amount");
  const p = await c.post("/api/customer/online-payment", {enrollmentId}); ok(p, 200, "start");
  assert.ok(p.body.redirectUrl.startsWith(FAKE + "/snap/")); assert.match(p.body.invoiceNumber, /^IMDX\/\d{4}\/\d{6}$/);
  const sent = (await (await fetch(FAKE + "/_control/order/" + p.body.orderId)).json()).request, inv = await invoiceOf(c, p.body.invoiceId);
  assert.equal(String(sent.transaction_details.gross_amount), inv.totalMinor); assert.match(sent.callbacks.finish, /\/account\?tab=payments&online=1$/); assert.equal(sent.customer_details.email, `op-a-${run}@test.local`);
  assert.equal(inv.state, "AWAITING_PAYMENT"); assert.equal(inv.onlinePayable, true);
  const again = await c.post("/api/customer/online-payment", {enrollmentId}); ok(again, 200, "second click"); assert.equal(again.body.orderId, p.body.orderId, "same payment page, no second order");
  // Customer returned without paying: nothing changes. Forged or unsigned notifications change nothing either.
  assert.equal((await c.post("/api/customer/online-payment/sync")).body.payments[0].status, "PENDING");
  ok(await notify(p.body.orderId, {signature_key: "0".repeat(128)}), 403, "forged signature");
  ok(await notify(p.body.orderId), 200, "signed, but Midtrans says unpaid"); assert.equal((await invoiceOf(c, inv.id)).state, "AWAITING_PAYMENT", "status is read from Midtrans, not from the message");
  await pay(p.body.orderId);
  const all = await Promise.all([notify(p.body.orderId), notify(p.body.orderId), notify(p.body.orderId)]);
  assert.ok(all.some(r => r.status === 200)); ok(await notify(p.body.orderId), 200, "repeat");
  const paid = await invoiceOf(c, inv.id); assert.equal(paid.state, "PAID_IN_FULL"); assert.deepEqual(paid.ledger.map(l => [l.kind, l.method, l.amountMinor]), [["RECEIPT", "ONLINE", inv.totalMinor]], "credited exactly once");
  assert.equal((await db.enrollment.findUnique({where: {id: enrollmentId}})).status, "CONFIRMED");
  assert.equal(await db.eventPass.count({where: {enrollmentId, status: "ACTIVE"}}) >= 1, true, "QR pass issued");
  const t = await db.manualTransfer.findFirstOrThrow({where: {invoiceId: inv.id}}); assert.equal(t.source, "MIDTRANS"); assert.equal(t.transferredAt.toISOString(), "2027-01-31T07:05:00.000Z", "WIB time");
  assert.equal(await db.notificationOutbox.count({where: {topic: "ONLINE_PAYMENT_RECEIVED", dedupeKey: "ONLINE_PAYMENT_RECEIVED:" + t.id}}), 1, "customer email");
  const l = (await R.FINANCE.get(`/api/admin/invoices/${inv.id}/ledger`)).body; assert.equal(l.onlinePayments[0].status, "PAID"); assert.equal(l.receipts[0].source, "MIDTRANS");
  ok(await c.post("/api/customer/online-payment", {invoiceId: inv.id}), 409, "paid invoice"); ok(await c.post("/api/customer/online-payment", {enrollmentId}), 409, "confirmed booking");
  S.stranger = c; S.paid = {orderId: p.body.orderId, invoiceId: inv.id};
});

test("notification lost: returning to the account confirms the payment", async () => {
  const {c, enrollmentId} = await book("b");
  ok(await S.stranger.post("/api/customer/online-payment", {enrollmentId}), 404, "another customer's booking");
  const p = await c.post("/api/customer/online-payment", {enrollmentId}); ok(p, 200, "start");
  await pay(p.body.orderId, {transaction_status: "capture", fraud_status: "challenge"});
  await db.gatewayPayment.updateMany({where: {orderId: p.body.orderId}, data: {lastCheckedAt: null}});
  assert.equal((await c.post("/api/customer/online-payment/sync")).body.payments[0].status, "PENDING", "challenged card is not paid");
  await pay(p.body.orderId, {fraud_status: "accept"});
  await db.gatewayPayment.updateMany({where: {orderId: p.body.orderId}, data: {lastCheckedAt: null}});
  assert.equal((await c.post("/api/customer/online-payment/sync")).body.payments[0].status, "PAID");
  assert.equal((await db.enrollment.findUnique({where: {id: enrollmentId}})).status, "CONFIRMED");
});

test("expired payment: a new attempt gets a new order; gateway outage gives a clear message", async () => {
  const {c, enrollmentId} = await book("c");
  const p = await c.post("/api/customer/online-payment", {enrollmentId}); ok(p, 200, "start");
  await pay(p.body.orderId, {transaction_status: "expire"}); ok(await notify(p.body.orderId), 200, "expiry");
  assert.equal((await db.gatewayPayment.findUnique({where: {orderId: p.body.orderId}})).status, "EXPIRED");
  await control("refuse", {on: true});
  const down = await c.post("/api/customer/online-payment", {enrollmentId}); await control("refuse", {on: false}); ok(down, 502, "outage"); assert.match(down.body.message, /bank transfer/);
  const q = await c.post("/api/customer/online-payment", {enrollmentId}); ok(q, 200, "retry"); assert.notEqual(q.body.orderId, p.body.orderId); assert.equal(q.body.invoiceId, p.body.invoiceId, "same invoice");
  S.c = {c, enrollmentId, ...q.body};
});

test("manual transfer stays available, also after an online attempt; money that no longer fits goes to Finance review", async () => {
  const {c, invoiceId, orderId, enrollmentId} = S.c, inv = await invoiceOf(c, invoiceId);
  assert.ok(inv.bankDetails, "bank details on the same invoice");
  ok(await R.FINANCE.post(`/api/admin/invoices/${invoiceId}/verify-transfer`, {amountMinor: inv.totalMinor, bankReference: "OP-" + run, transferredAt: new Date().toISOString(), bankVerified: true, reason: "Matched on bank statement"}), 200, "manual confirmation");
  assert.equal((await db.enrollment.findUnique({where: {id: enrollmentId}})).status, "CONFIRMED");
  await pay(orderId); ok(await notify(orderId), 200, "late online payment");
  const g = await db.gatewayPayment.findUnique({where: {orderId}}); assert.equal(g.status, "REVIEW"); assert.equal(g.transferId, null);
  assert.equal((await invoiceOf(c, invoiceId)).ledger.length, 1, "not credited twice");
  assert.equal(await db.notification.count({where: {type: "ONLINE_PAYMENT_NEEDS_REVIEW", recordId: invoiceId, audienceRole: "FINANCE"}}), 1);
  // Purely manual route: request → Finance uploads the invoice; a draft from the former editor still blocks an online payment.
  const m = await book("m"); ok(await m.c.post("/api/customer/manual-payment-request", {enrollmentId: m.enrollmentId}), 201, "request invoice");
  const accountId = (await m.c.get("/api/customer/me")).body.id, old = await legacyInvoice(db, {accountId, enrollmentId: m.enrollmentId, amount: 2500000, status: "DRAFT"});
  const early = await m.c.post("/api/customer/online-payment", {enrollmentId: m.enrollmentId}); ok(early, 409, "draft"); assert.equal(early.body.error, "INVOICE_IN_PREPARATION");
  await db.invoice.update({where: {id: old.id}, data: {status: "CANCELLED"}});
  const d = await uploadInvoice(R.FINANCE, {accountId, enrollmentId: m.enrollmentId, amountMinor: 2500000}); ok(d, 201, "upload");
  assert.equal((await invoiceOf(m.c, d.body.id)).bankDetails, null, "the uploaded file states the bank account");
  const o = await m.c.post("/api/customer/online-payment", {invoiceId: d.body.id}); ok(o, 200, "customer may still switch to online"); assert.equal(o.body.invoiceId, d.body.id);
});

test("refund reported by Midtrans is flagged for Finance; unknown orders are acknowledged", async () => {
  await pay(S.paid.orderId, {transaction_status: "refund"}); ok(await notify(S.paid.orderId, {transaction_status: "refund"}), 200, "refund"); ok(await notify(S.paid.orderId, {transaction_status: "refund"}), 200, "repeat");
  assert.equal(await db.notification.count({where: {type: "ONLINE_PAYMENT_REFUND_REPORTED", recordId: S.paid.invoiceId}}), 1);
  const u = await notify("payment_notif_test_" + run); ok(u, 200, "dashboard test"); assert.equal(u.body.known, false);
});

test("booth invoices are manual only; Super Admin can switch online payment off; hidden when not configured", async () => {
  const c = await customerSignup(`op-booth-${run}@test.local`, "Booth Owner"), plan = (await c.get("/api/public/floorplan")).body;
  if (plan.state === "PUBLISHED") {
    const r = await recordBooth(R.SALES, c, {floorplanId: plan.id, preferredUnitIds: [], customSize: "Custom " + run, requestedAreaSqm: 9}); ok(r, 201, "booth");
    const inv = await db.invoice.create({data: {number: "OP-BOOTH-" + run, accountId: (await c.get("/api/customer/me")).body.id, boothRequestId: r.body.id, status: "ISSUED", issuedAt: new Date(), totalMinor: 1000n}});
    const x = await c.post("/api/customer/online-payment", {invoiceId: inv.id}); ok(x, 409, "booth invoice"); assert.equal(x.body.error, "MANUAL_TRANSFER_ONLY"); assert.equal((await invoiceOf(c, inv.id)).onlinePayable, false);
  }
  ok(await R.FINANCE.patch("/api/admin/settings", {channel: "midtrans", enabled: false, reason: "finance attempt"}), 403, "Super Admin only");
  ok(await R.SUPER_ADMIN.patch("/api/admin/settings", {channel: "midtrans", enabled: false, reason: "E2E switch off"}), 200, "off");
  const b = await book("off"), off = await b.c.post("/api/customer/online-payment", {enrollmentId: b.enrollmentId}); ok(off, 503, "switched off");
  assert.equal((await b.c.get("/api/public/capabilities")).body.onlinePayment, false);
  assert.equal(await db.invoice.count({where: {enrollmentId: b.enrollmentId}}), 0, "no invoice left behind");
  ok(await R.SUPER_ADMIN.patch("/api/admin/settings", {channel: "midtrans", enabled: true, reason: "E2E switch on"}), 200, "on");
  const st = (await R.SUPER_ADMIN.get("/api/admin/settings")).body; assert.equal(st.onlinePayment.effective, true); assert.ok(!JSON.stringify(st).includes(KEY), "key never shown");
  if (process.env.E2E_CLOSED_BASE_URL) assert.equal((await (await fetch(process.env.E2E_CLOSED_BASE_URL + "/api/public/capabilities")).json()).onlinePayment, false, "no key → not offered");
});
