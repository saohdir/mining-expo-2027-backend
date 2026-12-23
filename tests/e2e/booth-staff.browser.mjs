// Booth staff passes through the screens: Finance marks the booth as paid, the exhibitor invites a colleague, Operations hands the QR over.
import {test, after} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, recordBooth, qp, BASE, MAIL} from "./lib.mjs";
let chromium = null; try { ({chromium} = createRequire(import.meta.url)("playwright")); } catch { /* skipped */ }
const db = new PrismaClient(), run = Date.now().toString(36), S = {};
after(async () => {
  if (S.planId) {
    await db.boothAssignment.deleteMany({where: {boothUnit: {floorplanId: S.planId}}}); await db.boothRequest.deleteMany({where: {floorplanId: S.planId}});
    await db.boothUnit.deleteMany({where: {floorplanId: S.planId}}); await db.floorplan.delete({where: {id: S.planId}});
  }
  await db.$disconnect();
});
const inviteToken = async email => {
  for (let i = 0; i < 20; i++) {
    const hit = readFileSync(MAIL, "utf8").trim().split("\n").map(l => JSON.parse(l)).reverse().find(m => m.to.includes(email) && qp(m.body).includes("invitation?token="));
    if (hit) return decodeURIComponent(qp(hit.body).match(/invitation\?token=([\w%-]+)/)[1]); await new Promise(r => setTimeout(r, 250));
  }
  throw new Error("no invitation for " + email);
};

test("paid booth: invite booth staff, show the QR, and passes stop when the booth is no longer paid", {skip: chromium ? false : "playwright not installed", timeout: 120000}, async () => {
  const [SA, OPS, SALES, FIN] = await Promise.all(["SUPER_ADMIN", "OPERATIONS", "SALES", "FINANCE"].map(r => adminLogin(r)));
  assert.equal((await SA.patch("/api/admin/events", {published: true, visitorOpen: true, reason: "E2E booth staff"})).status, 200);
  const d = await OPS.post("/api/admin/floorplans", {title: "Staff floor " + run, newFloor: true}); assert.equal(d.status, 201); S.planId = d.body.plan.id;
  const load = async () => (await OPS.get("/api/admin/floorplans/" + S.planId)).body.plan;
  assert.equal((await OPS.put(`/api/admin/floorplans/${S.planId}/units`, {rowVersion: (await load()).rowVersion, units: ["ST1", "ST2", "ST3"].map((code, i) => ({code, category: "Standard", hall: "B", x: 20 + i * 140, y: 40, w: 120, h: 90, areaSqm: 9}))})).status, 200);
  assert.equal((await OPS.post(`/api/admin/floorplans/${S.planId}/publish`, {rowVersion: (await load()).rowVersion})).status, 200);
  const owner = await customerSignup(`owner-${run}@example.test`, "Sample Exhibitor");
  const b = await recordBooth(SALES, owner, {floorplanId: S.planId, preferredUnitIds: [(await load()).units.find(u => u.code === "ST1").id], requestedAreaSqm: 9, company: "PT Sample Exhibitor"}); assert.equal(b.status, 201);
  assert.equal((await OPS.post(`/api/admin/booth-requests/${b.body.id}/assign`, {reason: "Agreed with the PIC"})).status, 200);

  const browser = await chromium.launch();
  try {
    const open = async (jar, viewport, path) => { const x = await browser.newContext({viewport}); await x.addCookies([...jar].map(([name, value]) => ({name, value, url: BASE}))); const p = await x.newPage(); p.setDefaultTimeout(15000); await p.goto(BASE + path); return p; };
    const desk = {width: 1280, height: 900}, phone = {width: 390, height: 844}, booking = "/admin/booths?request=" + b.body.id;
    const mine = await open(owner.jar, phone, "/account?tab=booth"), team = mine.getByTestId("booth-staff");
    await team.getByText(/once the organizer has confirmed the booth payment/).waitFor(); assert.equal(await team.getByRole("button").count(), 0);
    const ops = await open(OPS.jar, desk, booking); await ops.getByTestId("booth-payment").getByText("Not paid yet").waitFor();
    assert.equal(await ops.getByRole("button", {name: "Mark as paid"}).count(), 0, "Operations does not verify payments");

    const fin = await open(FIN.jar, desk, booking); await fin.getByRole("button", {name: "Mark as paid"}).click();
    const dialog = fin.getByRole("alertdialog"); await dialog.getByRole("textbox").fill("Transfer received, E2E"); await dialog.getByRole("button", {name: "Yes, mark as paid"}).click();
    await fin.getByText("Marked as paid.", {exact: true}).waitFor(); await fin.getByTestId("booth-payment").getByText(/Paid\. Marked on/).waitFor();

    await mine.reload(); const email = `crew-${run}@example.test`;
    await team.getByLabel("Full name").fill("Sample Booth Staff"); await team.getByLabel("Email").fill(email); await team.getByRole("button", {name: "Invite representative"}).click();
    await team.getByText(/Invitation sent$/).waitFor(); assert.ok(await mine.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll on a phone");
    const crew = await customerSignup(email, "Sample Booth Staff"); assert.equal((await crew.post("/api/customer/invitations/accept", {token: await inviteToken(email)})).status, 200);

    await ops.reload(); const list = ops.getByTestId("booth-staff-admin"); await list.getByText("Pass: Issued").waitFor();
    await list.getByRole("button", {name: "QR pass of Sample Booth Staff"}).click(); const box = ops.getByRole("dialog", {name: "QR pass"});
    await box.getByText("Booth staff of PT Sample Exhibitor").waitFor(); await box.getByRole("button", {name: "Show QR"}).click(); await box.getByRole("img").first().waitFor();
    assert.equal(await db.auditLog.count({where: {action: "PASS_SHOWN_TO_STAFF", resourceId: (await db.invitation.findFirst({where: {email}})).enrollmentId}}), 1);
    const small = await open(OPS.jar, phone, booking); await small.getByTestId("booth-staff-admin").getByText("Pass: Issued").waitFor();
    assert.ok(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll on a phone");

    await fin.getByRole("button", {name: "Mark as not paid"}).click(); await dialog.getByRole("textbox").fill("Transfer was returned, E2E"); await dialog.getByRole("button", {name: "Yes, not paid"}).click();
    await fin.getByTestId("booth-staff-admin").getByText("Pass: Waiting for payment").waitFor();
    assert.equal((await crew.get("/api/customer/passes")).body.passes.length, 0, "the pass stopped working");
  } finally { await browser.close(); }
});
