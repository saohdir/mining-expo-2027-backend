// Booths are rented through the exhibition PIC: visitors sign in or register first, then the floorplan, exhibitors page and account
// Booth tab show the contact set in the CMS (WhatsApp, WeChat). None offers a booth request form.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, BASE, TEST_PASSWORD} from "./lib.mjs";
let chromium = null;
try { ({chromium} = createRequire(import.meta.url)("playwright")); } catch { /* skipped */ }
const skip = !chromium ? "playwright not installed" : false;
const db = new PrismaClient();
const run = Date.now().toString(36);
let planId = null, OPS = null, contactBefore;
test.after(async () => {
  const key = "booth.pic.contact";
  if (contactBefore) await db.appSetting.update({where: {key}, data: {value: contactBefore}}); else if (contactBefore === null) await db.appSetting.deleteMany({where: {key}});
  if (planId && OPS) {
    await OPS.post(`/api/admin/floorplans/${planId}/activation`, {active: false, reason: "E2E cleanup customer map"}).catch(() => {});
    const del = await OPS.del(`/api/admin/floorplans/${planId}`, {reason: "E2E cleanup customer map"}).catch(() => null);
    if (!del || del.status !== 200) await db.floorplan.delete({where: {id: planId}}).catch(() => {});
  }
  await db.$disconnect();
});

test("public map and account show the PIC contact, not a booth request form", {skip}, async () => {
  const SA = await adminLogin("SUPER_ADMIN"); OPS = await adminLogin("OPERATIONS");
  assert.equal((await SA.patch("/api/admin/events", {published: true, visitorOpen: true, reason: "E2E customer map"})).status, 200);
  const d = await OPS.post("/api/admin/floorplans", {title: "Customer map " + run, newFloor: true}); assert.equal(d.status, 201); planId = d.body.plan.id;
  let plan = (await OPS.get("/api/admin/floorplans/" + planId)).body.plan;
  const unit = (code, x) => ({code, category: "Standard", x, y: 20, w: 60, h: 60, areaSqm: 9});
  assert.equal((await OPS.put(`/api/admin/floorplans/${planId}/units`, {rowVersion: plan.rowVersion, units: [unit("CM1", 20), unit("CM2", 100), unit("CM3", 180)]})).status, 200);
  plan = (await OPS.get("/api/admin/floorplans/" + planId)).body.plan;
  assert.equal((await OPS.post(`/api/admin/floorplans/${planId}/publish`, {rowVersion: plan.rowVersion})).status, 200);
  plan = (await OPS.get("/api/admin/floorplans/" + planId)).body.plan;
  const occ = plan.units.find(u => u.code === "CM2").id;
  assert.equal((await OPS.put(`/api/admin/floorplans/${planId}/units/${occ}/occupant`, {company: "PT Map Test", status: "OCCUPIED", reason: "E2E occupant entry"})).status, 200);

  contactBefore = (await db.appSetting.findUnique({where: {key: "booth.pic.contact"}}))?.value ?? null;
  assert.equal((await SA.put("/api/admin/booth-contact", {contact: {name: "E2E PIC", whatsapp: "0812-0000-0000", wechatId: "e2e_map_pic"}, reason: "E2E customer map contact"})).status, 200);

  const C = await customerSignup(`cmap-${run}@example.test`, "Map Tester");
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 900}});
    const pubPlan = await (await fetch(`${BASE}/api/public/floorplan?floor=${planId}`)).json();
    const cm1 = pubPlan.units.find(u => u.code === "CM1");
    // Public floorplan: colours from the CMS, and the PIC contact instead of a request form.
    const page = await ctx.newPage(); await page.goto(`${BASE}/floorplan?floor=${planId}`);
    const booth = code => page.locator(`g[role="button"][aria-label^="${code},"]`);
    const floor = page.locator(".floor-switch button", {hasText: "Customer map " + run}); await page.locator('g[role="button"]').first().waitFor();
    if (await floor.count()) await floor.click();
    await booth("CM1").waitFor();
    assert.equal((await booth("CM1").locator("rect").first().getAttribute("fill")).toLowerCase(), (cm1.categoryColor ? "#" + cm1.categoryColor.replace("#", "") : "#A9D4F5").toLowerCase(), "available booth uses its CMS category colour");
    assert.equal(await booth("CM2").locator("rect").first().getAttribute("fill"), "#5B6472", "occupied booth uses the public status colour");
    // Visitors sign in or register first: no contact on the page, then back to the same booth.
    await booth("CM1").click();
    const pic = page.getByTestId("booth-contact"); await pic.getByRole("heading", {name: "Sign in to continue"}).waitFor();
    assert.equal(await pic.count(), 1, "one panel"); assert.match(await pic.innerText(), /CM1/);
    assert.equal(await page.locator('a[href*="wa.me"]').count(), 0); assert.doesNotMatch(await page.content(), /e2e_map_pic|81200000000/, "contact is not in the page");
    assert.match(await pic.getByRole("link", {name: "Create an account"}).getAttribute("href"), /^\/account\?signup=1&next=/);
    await pic.getByRole("link", {name: "Sign in"}).click();
    await page.getByLabel("Email address").fill(`cmap-${run}@example.test`); await page.getByLabel("Password", {exact: true}).fill(TEST_PASSWORD);
    await page.getByRole("button", {name: "Sign in"}).click();
    await page.waitForURL(u => u.pathname === "/floorplan" && u.searchParams.get("booth") === cm1.id); await pic.getByText("Interested in booth").waitFor();
    const href = await pic.getByRole("link", {name: /Chat on WhatsApp/}).getAttribute("href");
    assert.match(href, /^https:\/\/wa\.me\/6281200000000\?text=/); assert.match(decodeURIComponent(href), /booth CM1/);
    await pic.getByRole("button", {name: /Copy WeChat ID/}).waitFor(); assert.match(await pic.innerText(), /e2e_map_pic/);
    await booth("CM2").click(); await page.getByText("This booth is no longer available.").waitFor();

    // Exhibitors page (static site): same rule, and back to the contact block after signing in.
    if (process.env.E2E_SITE_URL) {
      const v = await (await browser.newContext({viewport: {width: 390, height: 844}})).newPage(); await v.goto(process.env.E2E_SITE_URL + "/exhibitors/");
      const box = v.locator("[data-booth-pic]"); await box.getByRole("link", {name: "Create an account"}).waitFor();
      assert.doesNotMatch(await v.content(), /e2e_map_pic|wa\.me/, "contact is not in the page");
      await box.getByRole("link", {name: "Sign in"}).click();
      await v.getByLabel("Email address").fill(`cmap-${run}@example.test`); await v.getByLabel("Password", {exact: true}).fill(TEST_PASSWORD); await v.getByRole("button", {name: "Sign in"}).click();
      await v.waitForURL(u => u.pathname === "/exhibitors/"); await box.getByRole("link", {name: /Chat on WhatsApp/}).waitFor();
      // Contact page: "Send us a message" shows the PIC to everyone, without signing in.
      const c = await (await browser.newContext({viewport: {width: 390, height: 844}})).newPage(); await c.goto(process.env.E2E_SITE_URL + "/contact/");
      const msg = c.locator("#contact-message"); await msg.getByRole("heading", {name: "Send us a message"}).waitFor();
      const wa = await msg.getByRole("link", {name: /Chat on WhatsApp/}).getAttribute("href"); assert.match(decodeURIComponent(wa), /^https:\/\/wa\.me\/6281200000000\?text=Hello, I have a question/); await msg.getByRole("button", {name: /Copy WeChat ID/}).waitFor();
      assert.equal(await c.locator("form").count(), 0, "no message form"); assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll");
    }

    // Account: contact and recorded bookings only, no way to send a booth request.
    await ctx.addCookies([...C.jar].map(([name, value]) => ({name, value, url: BASE})));
    await page.goto(BASE + "/account?tab=booth#booth");
    await page.getByRole("heading", {name: "Exhibit at IMDX 2027"}).waitFor();
    await page.getByTestId("booth-contact").getByRole("link", {name: /Chat on WhatsApp/}).waitFor();
    assert.equal(await page.locator('svg[aria-label="Available booth preferences"], .booth-choice').count(), 0, "no booth picker");
    assert.equal(await page.getByRole("button", {name: /request/i}).count(), 0, "no booth request button");
  } finally { await browser.close(); }
});
