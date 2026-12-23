// FR-032 (P2): booth booking → outbox → signed CRM webhook (local receiver), retried until the CRM answers 2xx.
import {test} from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {createHmac} from "node:crypto";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup} from "./lib.mjs";

const db = new PrismaClient();
const run = Date.now().toString(36);
const SECRET = "local-test-only-crm-secret-0123456789abcdef";
const got = [];
let failFirst = true;
const server = http.createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => {
  // Fail only the first delivery of THIS test's booking (other suites' queued CRM jobs may arrive too).
  if (failFirst && b.includes(`crm-${run}@test.local`)) { failFirst = false; res.writeHead(503).end(); return; }
  got.push({headers: req.headers, body: b}); res.writeHead(200, {"content-type": "application/json"}).end("{}"); }); });
test.before(() => new Promise(r => server.listen(3198, "127.0.0.1", r)));
test.after(async () => { server.close(); await db.$disconnect(); });

test("FR-032: a booth booking is delivered once, signed, after a retry", {timeout: 90000}, async () => {
  if (!process.env.CRM_WEBHOOK_URL) return;
  const plan = await db.floorplan.findFirst({where: {status: "PUBLISHED", active: true}}); let own = null; // a floorplan of its own only when none is live; removed at the end
  const ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  if (!plan) own = await db.floorplan.create({data: {eventId: ev.id, versionNo: 800 + Date.now() % 99, title: "CRM plan", status: "PUBLISHED", active: true}});
  const customer = await customerSignup(`crm-${run}@test.local`, "CRM Customer"), sales = await adminLogin("SALES");
  const r = await sales.post("/api/admin/booth-requests", {accountId: (await customer.get("/api/customer/me")).body.id, floorplanId: (plan ?? own).id, preferredUnitIds: [], customSize: "3 x 3 m", requestedAreaSqm: 9,
    company: "PT CRM", picName: "CRM Customer", products: "Pumps", notes: "internal note " + run, reason: "E2E CRM booking"});
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const booking = r.body;
  const job = await db.notificationOutbox.findUniqueOrThrow({where: {dedupeKey: "crm:BOOTH_REQUEST:" + booking.id + ":created"}});
  // First attempt gets 503 → FAILED with backoff; pull the retry forward instead of waiting 30–60 s.
  // Wait until the first attempt has FINISHED (attempts is incremented when a job is claimed, before delivery runs).
  for (let i = 0; i < 60 && (await db.notificationOutbox.findUnique({where: {id: job.id}})).state !== "FAILED"; i++) await new Promise(s => setTimeout(s, 500));
  await db.notificationOutbox.update({where: {id: job.id}, data: {nextRunAt: new Date()}});
  for (let i = 0; i < 60 && !got.some(g => g.body.includes(booking.id)); i++) await new Promise(s => setTimeout(s, 500));
  const hit = got.find(g => g.body.includes(booking.id));
  assert.ok(hit, "delivered after retry");
  const body = JSON.parse(hit.body);
  assert.equal(body.entity, "BOOTH_REQUEST"); assert.equal(body.record.email, `crm-${run}@test.local`); assert.ok(!hit.body.includes("internal note"), "purpose-limited fields only");
  assert.equal(hit.headers["idempotency-key"], job.dedupeKey);
  assert.equal(hit.headers["x-imdx-signature"], "sha256=" + createHmac("sha256", SECRET).update(hit.headers["x-imdx-timestamp"] + "." + hit.body).digest("hex"));
  const done = await db.notificationOutbox.findUnique({where: {id: job.id}});
  assert.equal(done.state, "SENT"); assert.equal(done.attempts, 2);
  if (own) { await db.boothRequest.deleteMany({where: {floorplanId: own.id}}); await db.floorplan.delete({where: {id: own.id}}); }
});
