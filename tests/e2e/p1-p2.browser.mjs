// Browser smoke for the P1/P2 screens: invitation accept page (sign-in inline → accept), CMS groups & bulk pages render.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, oldInvitation, BASE, TEST_PASSWORD} from "./lib.mjs";
let chromium = null;
try { ({chromium} = createRequire(import.meta.url)("playwright")); } catch { /* skipped */ }
const db = new PrismaClient();
const run = Date.now().toString(36);
test.after(() => db.$disconnect());
const cookiesFor = c => [...c.jar].map(([name, value]) => ({name, value, url: BASE}));

test("invitation page: preview, inline sign-in, accept → pass; CMS pages render", {skip: !chromium && "playwright not installed"}, async () => {
  const ops = await adminLogin("OPERATIONS");
  await db.event.update({where: {code: "IMDX-2027"}, data: {published: true}});
  const ev = await db.event.findUniqueOrThrow({where: {code: "IMDX-2027"}});
  const token = await oldInvitation(db, ev.id, `br-${run}@test.local`, "Browser Invitee");
  await customerSignup(`br-${run}@test.local`, "Browser Invitee");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    await page.goto(BASE + "/account/invitation?token=" + token);
    await page.getByRole("heading", {name: "You are pre-registered"}).waitFor({timeout: 10000}).catch(async e => { console.log("TOKEN", token, "BODY", (await page.locator("main").innerText().catch(() => "")).slice(0, 400)); throw e; });
    assert.equal(new URL(page.url()).search, "", "token removed from the address bar");
    await page.getByRole("button", {name: "Accept invitation"}).click();
    await page.getByLabel("Email").first().waitFor();
    await page.getByLabel("Email").first().fill(`br-${run}@test.local`);
    await page.getByLabel("Password", {exact: true}).fill(TEST_PASSWORD);
    await page.getByRole("button", {name: /^Sign in/}).click();
    await page.getByRole("heading", {name: "Invitation accepted."}).waitFor({timeout: 15000}).catch(async e => { console.log("BODY2", (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600)); throw e; });
    assert.equal(await db.eventPass.count({where: {account: {email: `br-${run}@test.local`}, status: "ACTIVE"}}), 1);
    const admin = await browser.newContext({viewport: {width: 1280, height: 900}}); await admin.addCookies(cookiesFor(ops));
    const a = await admin.newPage();
    await a.goto(BASE + "/admin/groups"); await a.getByRole("heading", {name: "Groups & representatives"}).waitFor();
    await a.goto(BASE + "/admin/bulk"); await a.getByRole("heading", {name: "Badges & e-mails"}).waitFor();
    assert.equal(await a.getByText(/pre-registration/i).count(), 0, "CSV pre-registration is removed");
  } finally { await browser.close(); }
});
