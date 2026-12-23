// Booths are sold through the exhibition PIC: contact edited in the CMS, empty channels hidden, audited. Only signed-in customers with complete details receive it.
import {test} from "node:test";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {adminLogin, customerSignup, legacyCustomer, Client} from "./lib.mjs";
const db = new PrismaClient();
const ok = (r, code, label) => assert.equal(r.status, code, label + " → " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
let before = null, beforeConf = null;
test.after(async () => { if (before) await db.appSetting.update({where: {key: "booth.pic.contact"}, data: {value: before}}); else await db.appSetting.deleteMany({where: {key: "booth.pic.contact"}}); if (beforeConf) await db.appSetting.update({where: {key: "conference.payment.contact"}, data: {value: beforeConf}}); else await db.appSetting.deleteMany({where: {key: "conference.payment.contact"}}); await db.$disconnect(); });

test("PIC contact lifecycle", async () => {
  before = (await db.appSetting.findUnique({where: {key: "booth.pic.contact"}}))?.value ?? null;
  beforeConf = (await db.appSetting.findUnique({where: {key: "conference.payment.contact"}}))?.value ?? null;
  await db.appSetting.deleteMany({where: {key: {in: ["booth.pic.contact", "conference.payment.contact"]}}});
  const SALES = await adminLogin("SALES"), OPS = await adminLogin("OPERATIONS"), VIEW = await adminLogin("VIEWER"), anon = new Client("anon"), reason = "E2E contact change";
  const tag = Date.now().toString(36), cust = await customerSignup(`pic-${tag}@example.test`, "PIC Reader"), legacy = await legacyCustomer(db, `pic-old-${tag}@example.test`, "Old Account");
  const get = async c => (await c.get("/api/public/booth-contact")).body, pub = () => get(cust);
  const none = {name: null, whatsapp: null, whatsappUrl: null, wechatId: null};
  assert.deepEqual(await pub(), {access: "OK", available: false, ...none}, "nothing is hardcoded");
  const contact = {name: "E2E PIC", whatsapp: "0812-3456-7890", wechatId: "e2e_pic-01"};
  ok(await anon.put("/api/admin/booth-contact", {contact, reason}), 401, "anonymous"); ok(await VIEW.get("/api/admin/booth-contact"), 403, "viewer");
  ok(await OPS.get("/api/admin/booth-contact"), 200, "ops reads"); ok(await OPS.put("/api/admin/booth-contact", {contact, reason}), 403, "ops cannot change");
  ok(await SALES.put("/api/admin/booth-contact", {contact: {...contact, whatsapp: "12"}, reason}), 400, "bad number"); ok(await SALES.put("/api/admin/booth-contact", {contact: {...contact, wechatId: "a b"}, reason}), 400, "bad WeChat ID");
  ok(await SALES.put("/api/admin/booth-contact", {contact, reason: "x"}), 400, "reason");
  ok(await SALES.put("/api/admin/booth-contact", {contact, reason}), 200, "saved");
  assert.deepEqual(await pub(), {access: "OK", available: true, name: "E2E PIC", whatsapp: "+6281234567890", whatsappUrl: "https://wa.me/6281234567890", wechatId: "e2e_pic-01"});
  assert.deepEqual(await get(anon), {access: "LOGIN", available: true, ...none}, "visitors never receive the contact");
  const open = (await anon.get("/api/public/booth-contact?for=message")).body; assert.equal(open.access, "OK"); assert.equal(open.wechatId, "e2e_pic-01"); // Contact page: no sign-in
  assert.deepEqual(await get(legacy), {access: "DETAILS", available: true, ...none}, "company and WhatsApp number come first");
  assert.deepEqual(await get(SALES), {access: "LOGIN", available: true, ...none}, "a staff session is not a customer");
  ok(await SALES.put("/api/admin/booth-contact", {contact: {name: "", whatsapp: "", wechatId: "only_wechat"}, reason}), 200, "WeChat only");
  const w = await pub(); assert.equal(w.available, true); assert.equal(w.whatsappUrl, null); assert.equal(w.wechatId, "only_wechat");
  // Bank transfers for conferences: the booth PIC until a separate contact is set; same access rules.
  const conf = async c => (await c.get("/api/public/booth-contact?for=conference")).body;
  assert.equal((await conf(cust)).wechatId, "only_wechat", "falls back to the booth PIC");
  ok(await SALES.put("/api/admin/booth-contact", {for: "conference", contact: {name: "Finance desk", whatsapp: "+86 138 0013 8000", wechatId: ""}, reason}), 200, "conference contact");
  assert.equal((await conf(cust)).whatsappUrl, "https://wa.me/8613800138000"); assert.equal((await conf(cust)).name, "Finance desk"); assert.equal((await pub()).wechatId, "only_wechat", "booth PIC unchanged");
  assert.deepEqual(await conf(anon), {access: "LOGIN", available: true, ...none});
  ok(await SALES.put("/api/admin/booth-contact", {for: "conference", contact: {name: "", whatsapp: "", wechatId: ""}, reason}), 200, "cleared"); assert.equal((await conf(cust)).wechatId, "only_wechat");
  assert.ok(await db.auditLog.count({where: {action: "BOOTH_CONTACT_CHANGED"}}) >= 4);
});
