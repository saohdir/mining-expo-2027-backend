// FR-154: badge PDF printing. CSV pre-registration was removed; invitations sent before that can still be accepted.
import {test} from "node:test";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, oldInvitation, BASE} from "./lib.mjs";

const db = new PrismaClient();
const run = Date.now().toString(36);
const R = {};
const ok = (r, code, label) => assert.equal(r.status, code, label + " → " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
test.after(() => db.$disconnect());

test("CSV pre-registration is gone; an invitation sent before can still be accepted", async () => {
  for (const r of ["SUPER_ADMIN", "OPERATIONS", "VIEWER"]) R[r] = await adminLogin(r);
  const ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  if (!ev.published || !ev.visitorOpen) await db.event.update({where: {id: ev.id}, data: {published: true, visitorOpen: true}});
  assert.equal((await R.SUPER_ADMIN.get("/api/admin/preregistrations")).status, 404); assert.equal((await R.SUPER_ADMIN.post("/api/admin/preregistrations", {csv: "email,full_name", dryRun: true, reason: "removed feature"})).status, 404);
  for (const n of [1, 2]) { const c = await customerSignup(`badge${n}-${run}@test.local`, "Badge Visitor " + n); ok(await c.post("/api/customer/registrations", {kind: "VISITOR", consent: true}), 201, "visitor " + n); }
  const email = `pre-${run}@test.local`, token = await oldInvitation(db, ev.id, email, "Budi Santoso"), c = await customerSignup(email, "Budi Santoso");
  ok(await c.post("/api/customer/invitations/accept", {token}), 200, "accept");
  assert.deepEqual((await c.get("/api/customer/passes")).body.passes.map(p => p.entitlement), ["EXPO_ENTRY"]);
});

test("FR-154: badge counts and A6 PDF (audited, ops only)", async () => {
  const counts = await R.OPERATIONS.get("/api/admin/badges"); ok(counts, 200, "counts");
  assert.ok(counts.body.byCategory.VISITOR >= 2);
  ok(await R.VIEWER.get("/api/admin/badges?format=pdf"), 403, "viewer cannot print");
  ok(await R.OPERATIONS.get("/api/admin/badges?category=NOPE"), 400, "bad category");
  const cookie = [...R.OPERATIONS.jar].map(([k, v]) => k + "=" + v).join("; ");
  const pdf = await fetch(BASE + "/api/admin/badges?format=pdf&category=VISITOR", {headers: {cookie}});
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  assert.ok(await db.auditLog.count({where: {action: "BADGES_PRINTED"}}) >= 1);
});
