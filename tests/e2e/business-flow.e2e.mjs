// Critical commercial flow (API level, real PostgreSQL), as decided on 23 Dec 2026.
// Registration → booth deal agreed with the PIC, recorded by Sales → Operations confirms it → the customer sees the booth and
// downloads the contract and invoice staff added. Invoices of the former booth flow stay readable and payable.
// Requires a running app with a DISPOSABLE database: see docs/S1_S2_TEST_REPORT.md.
import {test} from "node:test";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, recordBooth, legacyInvoice, Client, PDF} from "./lib.mjs";

const db = new PrismaClient();
test.after(() => db.$disconnect());

const run = Date.now().toString(36);
const R = {};          // admin clients by role
const S = {};          // shared state
const ok = (r, code, label) => assert.equal(r.status, code, label + " → " + r.status + " " + JSON.stringify(r.body).slice(0, 300));

test("setup: all seven roles can sign in", async () => {
  for (const role of ["SUPER_ADMIN","SALES","FINANCE","OPERATIONS","CONTENT_EDITOR","CHECKIN_STAFF","VIEWER"]) R[role] = await adminLogin(role);
});

test("event publication is Super Admin only", async () => {
  const body = {published: true, visitorOpen: true, reason: "E2E disposable test event"};
  ok(await R.OPERATIONS.patch("/api/admin/events", body), 403, "ops publish event");
  ok(await R.SUPER_ADMIN.patch("/api/admin/events", body), 200, "sa publish event");
});

test("floorplan: create draft, add units, save, reload, publish", async () => {
  ok(await R.SALES.post("/api/admin/floorplans", {title: "Sales draft " + run}), 403, "sales cannot create floorplan");
  const c = await R.OPERATIONS.post("/api/admin/floorplans", {title: "E2E Hall " + run, canvasWidth: 1200, canvasHeight: 800});
  ok(c, 201, "create draft");
  S.plan = c.body.plan;
  const units = ["A1","A2","A3","A4"].map((code, i) => ({code: code + run.slice(-3), category: "Standard", hall: "A", x: 20 + i * 120, y: 20, w: 100, h: 60, areaSqm: 9}));
  const save = await R.OPERATIONS.put(`/api/admin/floorplans/${S.plan.id}/units`, {rowVersion: S.plan.rowVersion, units});
  ok(save, 200, "save units");
  const stale = await R.OPERATIONS.put(`/api/admin/floorplans/${S.plan.id}/units`, {rowVersion: S.plan.rowVersion, units});
  assert.equal(stale.status, 409, "stale rowVersion must conflict, got " + stale.status);
  const reload = await R.OPERATIONS.get(`/api/admin/floorplans/${S.plan.id}`);
  ok(reload, 200, "reload");
  const plan = reload.body.plan ?? reload.body;
  const loaded = plan.units ?? reload.body.units;
  assert.equal(loaded.length, 4, "4 units persisted");
  S.units = loaded; S.rowVersion = plan.rowVersion;
  const pre = await R.OPERATIONS.get(`/api/admin/floorplans/${S.plan.id}/publish`);
  ok(pre, 200, "publish preflight");
  ok(await R.SALES.post(`/api/admin/floorplans/${S.plan.id}/publish`, {rowVersion: S.rowVersion, reason: "sales attempt", confirmReconciliation: true}), 403, "sales publish");
  const pub = await R.OPERATIONS.post(`/api/admin/floorplans/${S.plan.id}/publish`, {rowVersion: S.rowVersion, reason: "E2E publish approved", confirmReconciliation: true});
  ok(pub, 200, "publish");
  const pubView = await new Client("anon").get("/api/public/floorplan");
  ok(pubView, 200, "public floorplan");
  assert.equal(pubView.body.units.length, 4);
});

test("booth deal recorded by staff for a customer account (not a reservation); customers cannot request booths themselves", async () => {
  S.cust = await customerSignup(`buyer-${run}@test.local`, "E2E Buyer");
  S.other = await customerSignup(`other-${run}@test.local`, "E2E Other");
  ok(await S.cust.patch("/api/customer/me", {fullName: "E2E Buyer", organization: "PT Uji Coba"}), 200, "profile");
  const [u1, u2] = S.units;
  const body = {floorplanId: S.plan.id, preferredUnitIds: [u1.id], requestedAreaSqm: 18, company: "PT Uji Coba", picName: "Test PIC", products: "Mining equipment", notes: "E2E"};
  const self = await S.cust.post("/api/customer/booth-requests", body); ok(self, 403, "customers contact the PIC"); assert.equal(self.body.error, "BOOTH_VIA_PIC");
  ok(await recordBooth(R.FINANCE, S.cust, body), 403, "finance cannot record bookings");
  ok(await recordBooth(R.SALES, S.cust, {...body, accountId: "00000000-0000-4000-8000-000000000000"}), 404, "unknown customer");
  const r = await recordBooth(R.SALES, S.cust, body);
  ok(r, 201, "booth booking"); assert.equal(r.body.status, "UNDER_REVIEW");
  S.requestId = r.body.id ?? r.body.request?.id ?? r.body.boothRequest?.id;
  assert.ok(S.requestId, "request id in response " + JSON.stringify(r.body));
  const retry = await recordBooth(R.SALES, S.cust, body);
  ok(retry, 200, "FR-066 identical retry"); assert.equal(retry.body.id, S.requestId); assert.equal(retry.body.duplicate, true);
  const dup = await recordBooth(R.SALES, S.cust, {...body, preferredUnitIds: [u1.id, u1.id]});
  ok(dup, 400, "duplicate unit in one request");
  const pubView = await new Client("anon").get("/api/public/floorplan");
  const st = pubView.body.units.find(x => x.id === u1.id)?.status;
  assert.equal(st, "AVAILABLE", "preference must not reserve the unit");
  ok(await new Client("anon").post("/api/customer/booth-requests", body), 401, "anonymous booth request");
});

test("the former online quotation is gone; a recorded booking stays internal until it is confirmed", async () => {
  assert.equal((await R.SALES.post(`/api/admin/booth-requests/${S.requestId}/offer`, {offeredUnitIds: [S.units[0].id], quotedPriceMinor: "10000000", reason: "removed endpoint"})).status, 404);
  assert.equal((await S.cust.post(`/api/customer/booth-requests/${S.requestId}/accept`, {offerId: S.requestId})).status, 404);
  assert.equal((await R.FINANCE.get("/api/admin/invoice-charges")).status, 404, "no tax and fee settings");
  const me = await S.cust.get("/api/customer/me"); S.accountId = me.body.id;
  assert.equal(me.body.requests.length, 0, "not on the customer's page yet");
  ok(await S.cust.post("/api/customer/manual-payment-request", {boothRequestId: S.requestId}), 403, "booth invoices are not requested online");
  ok(await R.SALES.post(`/api/admin/booth-requests/${S.requestId}/status`, {status: "CONFIRMED", reason: "skip the booths"}), 400, "confirmation always goes with booths");
});

test("contract and invoice files: staff add them, checked by content, invisible to the customer until confirmation", async () => {
  const path = `/api/admin/booth-requests/${S.requestId}/documents`;
  ok(await R.VIEWER.form(path, {kind: "CONTRACT", title: "Contract"}, {}), 403, "viewer cannot add"); ok(await S.cust.form(path, {kind: "CONTRACT", title: "Contract"}, {}), 401, "customer cannot add");
  ok(await R.SALES.form(path, {kind: "CONTRACT", title: "Contract"}, {bytes: Buffer.from("<script>1</script>")}), 415, "not really a PDF");
  ok(await R.SALES.form(path, {kind: "CONTRACT", title: "Contract"}), 400, "file required"); ok(await R.SALES.form(path, {kind: "SECRET", title: "Contract"}, {}), 400, "unknown kind");
  const d = await R.SALES.form(path, {kind: "CONTRACT", title: "Booth contract"}, {name: "Kontrak PT Uji Coba 合同.pdf"}); ok(d, 201, "add contract"); S.contract = d.body.document;
  assert.ok(!("fileKey" in S.contract), "storage key stays internal");
  assert.equal((await R.FINANCE.get(path)).body.documents.length, 1);
  const f = await R.FINANCE.form(path, {kind: "CONTRACT", title: "Cooperation contract"}, {}); ok(f, 201, "Finance adds a contract too"); S.finContract = f.body.document;
  ok(await S.cust.get("/api/customer/booth-documents/" + S.contract.id), 404, "not before the booking is confirmed");
});

test("temporary holds: Operations only, 1-168h, one active hold per unit, release", async () => {
  const path = `/api/admin/booth-requests/${S.requestId}/holds`;
  ok(await R.SALES.post(path, {expiresInHours: 24, reason: "sales hold attempt"}), 403, "sales hold");
  ok(await R.OPERATIONS.post(path, {expiresInHours: 169, reason: "too long hold"}), 400, "169h refused");
  const h = await R.OPERATIONS.post(path, {expiresInHours: 24, reason: "E2E temporary hold"});
  assert.ok([200, 201].includes(h.status), "create hold → " + h.status + " " + JSON.stringify(h.body).slice(0, 200));
  const again = await R.OPERATIONS.post(path, {expiresInHours: 24, reason: "E2E duplicate hold"});
  assert.equal(again.status, 409, "second active hold → 409, got " + again.status);
  const view = await R.FINANCE.get(path);
  ok(view, 200, "finance can view holds");
  const pub = await new Client("anon").get("/api/public/floorplan");
  assert.equal(pub.body.units.find(x => x.id === S.units[0].id)?.status, "RESERVED", "held unit shows RESERVED");
  ok(await R.OPERATIONS.del(path, {reason: "E2E release hold"}), 200, "release");
  const after = await new Client("anon").get("/api/public/floorplan");
  assert.equal(after.body.units.find(x => x.id === S.units[0].id)?.status, "AVAILABLE", "released unit AVAILABLE");
});

test("confirming the deal: Operations only, chosen booths, no payment needed, no double booking", async () => {
  const path = `/api/admin/booth-requests/${S.requestId}/assign`, unitIds = [S.units[0].id, S.units[1].id];
  ok(await R.FINANCE.post(path, {reason: "finance confirm attempt", unitIds}), 403, "finance"); ok(await R.SALES.post(path, {reason: "sales confirm attempt", unitIds}), 403, "sales");
  const small = await R.OPERATIONS.post(path, {reason: "E2E only one booth"}); ok(small, 409, "9 m² of 18 m²"); assert.equal(small.body.error, "AREA_MISMATCH");
  ok(await R.OPERATIONS.post(path, {reason: "E2E deal agreed", unitIds: [unitIds[0], "00000000-0000-4000-8000-000000000000"]}), 409, "unknown booth");
  ok(await R.OPERATIONS.post(path, {reason: "E2E deal agreed by WhatsApp", unitIds}), 200, "confirm");
  ok(await R.OPERATIONS.post(path, {reason: "E2E repeated confirmation", unitIds}), 409, "second confirmation");
  const pubView = await new Client("anon").get("/api/public/floorplan");
  for (const u of S.units.slice(0, 2)) assert.equal(pubView.body.units.find(x => x.id === u.id)?.status, "OCCUPIED", "unit occupied");
  const r = await recordBooth(R.SALES, S.other, {floorplanId: S.plan.id, preferredUnitIds: [unitIds[0]], requestedAreaSqm: 9, company: "PT Lain"});
  assert.equal(r.status, 409, "occupied unit → 409, got " + r.status);
});

test("the customer sees the confirmed booth and downloads its documents; nobody else can", async () => {
  const mine = (await S.cust.get("/api/customer/me")).body.requests;
  assert.equal(mine.length, 1); assert.equal(mine[0].status, "CONFIRMED"); assert.equal(mine[0].company, "PT Uji Coba");
  assert.deepEqual(mine[0].assignments.map(a => a.boothUnit.id).sort(), [S.units[0].id, S.units[1].id].sort()); assert.deepEqual(mine[0].documents.map(d => d.title).sort(), ["Booth contract", "Cooperation contract"]);
  const doc = "/api/customer/booth-documents/", get = await S.cust.get(doc + S.contract.id); ok(get, 200, "download");
  assert.equal(get.body, PDF.toString()); assert.match(get.headers.get("content-disposition"), /^attachment; filename="Kontrak PT Uji Coba _\.pdf"; filename\*=UTF-8''Kontrak%20PT%20Uji%20Coba%20%E5%90%88%E5%90%8C\.pdf$/);
  ok(await S.cust.get(doc + S.finContract.id), 200, "contract added by Finance"); ok(await S.other.get(doc + S.finContract.id), 404, "only the customer with the booth");
  ok(await S.other.get(doc + S.contract.id), 404, "other customer"); ok(await new Client("anon").get(doc + S.contract.id), 401, "anonymous");
  const path = `/api/admin/booth-requests/${S.requestId}/documents`;
  const inv = await R.FINANCE.form(path, {kind: "INVOICE", title: "Booth invoice"}, {}); ok(inv, 201, "add invoice");
  assert.equal(await db.notificationOutbox.count({where: {topic: "BOOTH_DOCUMENT_ADDED", payload: {path: ["boothRequestId"], equals: S.requestId}}}), 1, "customer is told about files added later");
  ok(await S.cust.get(doc + inv.body.document.id), 200, "download invoice");
  ok(await R.FINANCE.del(`${path}/${inv.body.document.id}`, {reason: "Wrong file uploaded"}), 200, "remove"); ok(await S.cust.get(doc + inv.body.document.id), 404, "removed file");
  assert.equal((await S.cust.get("/api/customer/me")).body.requests[0].documents.length, 2);
  ok(await R.SALES.get(`${path}/${S.contract.id}`), 200, "staff download");
});

test("taking the booths back clears the customer's page; the booking can be confirmed again", async () => {
  const path = `/api/admin/booth-requests/${S.requestId}/assign`, unitIds = [S.units[0].id, S.units[1].id];
  ok(await R.SALES.del(path, {reason: "sales attempt here"}), 403, "sales"); const back = await R.OPERATIONS.del(path, {reason: "Wrong booths recorded"}); ok(back, 200, "take back"); assert.equal(back.body.releasedUnits, 2);
  assert.equal((await S.cust.get("/api/customer/me")).body.requests.length, 0); ok(await S.cust.get("/api/customer/booth-documents/" + S.contract.id), 404, "documents hidden again");
  const pubView = await new Client("anon").get("/api/public/floorplan");
  for (const id of unitIds) assert.equal(pubView.body.units.find(x => x.id === id)?.status, "AVAILABLE");
  ok(await R.OPERATIONS.del(path, {reason: "Nothing left to take back"}), 409, "only confirmed bookings");
  ok(await R.OPERATIONS.post(path, {reason: "E2E confirmed after correction", unitIds}), 200, "confirm again");
});

test("an invoice of the former booth flow stays readable and payable; only Finance verifies", async () => {
  S.invoice = (await legacyInvoice(db, {accountId: S.accountId, boothRequestId: S.requestId, amount: 20000000, minimumDp: 5000000})).id;
  ok(await R.SALES.post(`/api/admin/invoices/${S.invoice}/send`, {channel: "EMAIL", reason: "E2E send invoice"}), 200, "send invoice");
  ok(await S.cust.get(`/api/customer/invoices/${S.invoice}/pdf`), 200, "own invoice pdf");
  const foreignPdf = await S.other.get(`/api/customer/invoices/${S.invoice}/pdf`);
  assert.ok([403, 404].includes(foreignPdf.status), "other customer pdf → 403/404, got " + foreignPdf.status);
  const pay = (amount, ref) => ({amountMinor: amount, bankReference: ref, transferredAt: new Date().toISOString(), bankVerified: true, reason: "E2E bank statement matched"}), url = `/api/admin/invoices/${S.invoice}/verify-transfer`;
  ok(await R.SALES.post(url, pay("5000000", "REF-S-" + run)), 403, "sales verify");
  ok(await R.OPERATIONS.post(url, pay("5000000", "REF-O-" + run)), 403, "ops verify");
  ok(await R.FINANCE.post(url, pay("5000000", "REF-DP-" + run)), 200, "verify DP");
  const dupRef = await R.FINANCE.post(url, pay("5000000", "REF-DP-" + run));
  assert.equal(dupRef.status, 409, "duplicate bank reference → 409, got " + dupRef.status);
  const over = await R.FINANCE.post(url, pay("99000000", "REF-OVER-" + run));
  assert.equal(over.status, 409, "overpayment refused, got " + over.status); assert.equal(over.body.error, "AMOUNT_EXCEEDS_OUTSTANDING");
  ok(await R.FINANCE.post(url, pay("15000000", "REF-FULL-" + run)), 200, "verify remaining");
  assert.equal((await S.cust.get("/api/customer/invoices")).body.invoices.find(x => x.id === S.invoice).status, "PAID", "invoice PAID");
});

test("conference invoice upload: Finance only, one open invoice per seat, download, verification confirms seat and pass", async () => {
  const ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  const conf = await db.conference.create({data: {eventId: ev.id, title: "Paid flow " + run, slug: "flow-" + run, published: true, feeMinor: 2500000n, capacity: 5}});
  const reg = await S.other.post("/api/customer/registrations", {kind: "CONFERENCE", conferenceId: conf.id, consent: true}); ok(reg, 201, "registration");
  ok(await S.other.post("/api/customer/manual-payment-request", {enrollmentId: reg.body.id}), 201, "customer chooses bank transfer");
  const accountId = (await S.other.get("/api/customer/me")).body.id, url = "/api/admin/invoices", number = "INV/" + run, fields = {accountId, enrollmentId: reg.body.id, number, amountMinor: "2500000", dueAt: "2027-01-31T16:59:00.000Z"}, file = {name: "Invoice 001.pdf"};
  for (const role of ["SALES", "OPERATIONS", "VIEWER"]) ok(await R[role].form(url, fields, file), 403, role + " cannot upload");
  ok(await R.FINANCE.form(url, {...fields, number: "IMDX/2027/1"}, file), 400, "reserved number"); ok(await R.FINANCE.form(url, {...fields, amountMinor: "0"}, file), 400, "amount"); ok(await R.FINANCE.form(url, fields), 400, "file required");
  ok(await R.FINANCE.form(url, {...fields, accountId: S.accountId}, file), 404, "booking of another customer");
  const up = await R.FINANCE.form(url, fields, file); ok(up, 201, "upload"); assert.equal(up.body.status, "ISSUED");
  const twice = await R.FINANCE.form(url, {...fields, number: number + "-B"}, file); ok(twice, 409, "one open invoice"); assert.equal(twice.body.error, "INVOICE_EXISTS");
  assert.equal((await db.manualPaymentRequest.findFirst({where: {enrollmentId: reg.body.id}})).status, "INVOICED");
  const seen = (await S.other.get("/api/customer/invoices")).body.invoices.find(i => i.id === up.body.id);
  assert.equal(seen.uploaded, true); assert.equal(seen.totalMinor, "2500000", "no tax or fee is added"); assert.equal(seen.bankDetails, null);
  const pdf = await S.other.get(`/api/customer/invoices/${up.body.id}/pdf`); ok(pdf, 200, "download"); assert.equal(pdf.body, PDF.toString()); assert.match(pdf.headers.get("content-disposition"), /Invoice 001\.pdf/);
  ok(await S.cust.get(`/api/customer/invoices/${up.body.id}/pdf`), 404, "other customer"); ok(await R.SALES.get(`/api/admin/invoices/${up.body.id}/file`), 200, "staff download"); ok(await R.OPERATIONS.get(`/api/admin/invoices/${up.body.id}/file`), 403, "operations");
  // A wrong invoice is replaced by a new file; no separate correction flow.
  const swap = `/api/admin/invoices/${up.body.id}/file`, fixed = {number: number + "-R", amountMinor: "2000000", reason: "Wrong total on the first file"}, bytes = Buffer.concat([PDF, Buffer.from("% fixed\n")]);
  ok(await R.SALES.form(swap, fixed, file, "PUT"), 403, "sales cannot replace"); ok(await R.FINANCE.form(swap, {...fixed, reason: "x"}, file, "PUT"), 400, "reason");
  ok(await R.FINANCE.form(swap, fixed, {name: "Invoice fixed.pdf", bytes}, "PUT"), 200, "replace");
  const now = (await S.other.get("/api/customer/invoices")).body.invoices.find(i => i.id === up.body.id); assert.equal(now.number, number + "-R"); assert.equal(now.outstandingMinor, "2000000");
  assert.equal((await S.other.get(`/api/customer/invoices/${up.body.id}/pdf`)).body, bytes.toString(), "customer gets the new file");
  ok(await R.FINANCE.form(swap, {...fixed, amountMinor: "2500000", reason: "Back to the listed price"}, file, "PUT"), 200, "replace again");
  assert.equal(await db.auditLog.count({where: {action: "INVOICE_REPLACED", resourceId: up.body.id}}), 2);
  ok(await R.FINANCE.form(`/api/admin/invoices/${S.invoice}/file`, fixed, file, "PUT"), 409, "booth invoices are documents");
  assert.equal((await db.enrollment.findUnique({where: {id: reg.body.id}})).status, "SUBMITTED", "an invoice does not confirm the seat");
  ok(await R.FINANCE.post(`/api/admin/invoices/${up.body.id}/verify-transfer`, {amountMinor: "2500000", bankReference: "CONF-" + run, transferredAt: new Date().toISOString(), bankVerified: true, reason: "E2E bank statement matched"}), 200, "verify");
  assert.equal((await db.enrollment.findUnique({where: {id: reg.body.id}})).status, "CONFIRMED");
  assert.ok((await S.other.get("/api/customer/passes")).body.passes.some(p => p.entitlement === "CONFERENCE"), "conference pass issued");
  const paidChange = await R.FINANCE.form(swap, fixed, file, "PUT"); ok(paidChange, 409, "total is fixed once paid"); assert.equal(paidChange.body.error, "HAS_PAYMENTS");
  const late = await R.FINANCE.form(url, {...fields, number: number + "-C"}, file); ok(late, 409, "seat already confirmed");
});

test("AT-068: one bank reference cannot be credited to a second invoice", async () => {
  const u3 = S.units[2];
  ok(await S.other.patch("/api/customer/me", {fullName: "E2E Other", organization: "PT Lain"}), 200, "other profile");
  const br = await recordBooth(R.SALES, S.other, {floorplanId: S.plan.id, preferredUnitIds: [u3.id], requestedAreaSqm: 9, company: "PT Lain", picName: "Test PIC", products: "Mining equipment"});
  ok(br, 201, "other booth request");
  const rid = br.body.id ?? br.body.request?.id ?? br.body.boothRequest?.id;
  // Reserved while the PIC and the customer settle the deal (used by floorplan-editor.e2e.mjs as an open, held booking).
  ok(await R.OPERATIONS.post(`/api/admin/booth-requests/${rid}/holds`, {expiresInHours: 24, reason: "E2E hold for other"}), 201, "hold");
  const d = {body: await legacyInvoice(db, {accountId: (await S.other.get("/api/customer/me")).body.id, boothRequestId: rid, amount: 3000000})};
  const pay = ref => ({amountMinor: "1000000", bankReference: ref, transferredAt: new Date().toISOString(), bankVerified: true, reason: "E2E bank statement matched"});
  const reused = await R.FINANCE.post(`/api/admin/invoices/${d.body.id}/verify-transfer`, pay(" ref-full-" + run + " "));
  assert.equal(reused.status, 409, "reused reference (case/space-insensitive) → 409, got " + reused.status);
  const [a, b] = await Promise.all([
    R.FINANCE.post(`/api/admin/invoices/${d.body.id}/verify-transfer`, pay("REF-RACE-" + run)),
    R.FINANCE.post(`/api/admin/invoices/${d.body.id}/verify-transfer`, pay("REF-RACE-" + run))
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], "concurrent duplicate → exactly one credited, got " + a.status + "/" + b.status);
});

test("customer sees assigned booth; CMS and audit are consistent", async () => {
  const me = (await S.cust.get("/api/customer/me")).body;
  const req = me.requests.find(x => x.id === S.requestId);
  assert.equal(req.status, "CONFIRMED", "request CONFIRMED");
  const adminList = await R.OPERATIONS.get("/api/admin/booth-requests?id=" + S.requestId);
  ok(adminList, 200, "admin booth list");
  const audit = await R.SUPER_ADMIN.get("/api/admin/audit");
  ok(audit, 200, "audit");
  const actions = JSON.stringify(await db.auditLog.findMany({where: {createdAt: {gt: new Date(parseInt(run, 36))}}, select: {action: true}}));
  for (const a of ["INVOICE_ISSUED", "BOOTH_ASSIGNED", "BOOTH_RELEASED", "BOOTH_DOCUMENT_ADDED", "BOOTH_DOCUMENT_REMOVED"]) assert.ok(actions.includes(a), "audit has " + a);
  ok(await R.SALES.get("/api/admin/audit"), 403, "sales cannot read audit");
  const dash = await R.SUPER_ADMIN.get("/api/admin/dashboard");
  ok(dash, 200, "dashboard");
});

test("replacing the published floorplan with open bookings is allowed and announced (remap is automatic)", async () => {
  const d = await R.OPERATIONS.post("/api/admin/floorplans", {title: "Replacement " + run});
  ok(d, 201, "replacement draft");
  const plan = d.body.plan;
  ok(await R.OPERATIONS.put(`/api/admin/floorplans/${plan.id}/units`, {rowVersion: plan.rowVersion, units: [{code: "Z1", category: "Standard", x: 0, y: 0, w: 50, h: 50, areaSqm: 9}]}), 200, "units");
  const fresh = (await R.OPERATIONS.get(`/api/admin/floorplans/${plan.id}`)).body;
  const rv = (fresh.plan ?? fresh).rowVersion;
  // Publishing has no prerequisites: the preflight says it can publish and that bookings will be moved (not published here,
  // so the live plan stays as the other tests expect).
  const pre = await R.OPERATIONS.get(`/api/admin/floorplans/${plan.id}/publish`);
  assert.equal(pre.body.canPublish, true); assert.equal(pre.body.needsRemap, true); assert.equal(pre.body.rowVersion, rv);
  const live = await new Client("anon").get("/api/public/floorplan");
  assert.equal(live.body.units.length, 4, "original published plan untouched");
});
