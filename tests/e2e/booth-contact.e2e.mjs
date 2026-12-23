// Booths are sold through the exhibition PIC: contact edited in the CMS, empty channels hidden, audited.
import {test} from "node:test";
import assert from "node:assert/strict";
import {PrismaClient} from "@prisma/client";
import {adminLogin, Client} from "./lib.mjs";
const db = new PrismaClient();
const ok = (r, code, label) => assert.equal(r.status, code, label + " → " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
let before = null;
test.after(async () => { if (before) await db.appSetting.update({where: {key: "booth.pic.contact"}, data: {value: before}}); else await db.appSetting.deleteMany({where: {key: "booth.pic.contact"}}); await db.$disconnect(); });

test("PIC contact lifecycle", async () => {
  before = (await db.appSetting.findUnique({where: {key: "booth.pic.contact"}}))?.value ?? null;
  await db.appSetting.deleteMany({where: {key: "booth.pic.contact"}});
  const SALES = await adminLogin("SALES"), OPS = await adminLogin("OPERATIONS"), VIEW = await adminLogin("VIEWER"), anon = new Client("anon"), reason = "E2E contact change";
  const pub = async () => (await anon.get("/api/public/booth-contact")).body;
  assert.deepEqual(await pub(), {available: false, name: null, whatsapp: null, whatsappUrl: null, wechatId: null}, "nothing is hardcoded");
  const contact = {name: "E2E PIC", whatsapp: "0812-3456-7890", wechatId: "e2e_pic-01"};
  ok(await anon.put("/api/admin/booth-contact", {contact, reason}), 401, "anonymous"); ok(await VIEW.get("/api/admin/booth-contact"), 403, "viewer");
  ok(await OPS.get("/api/admin/booth-contact"), 200, "ops reads"); ok(await OPS.put("/api/admin/booth-contact", {contact, reason}), 403, "ops cannot change");
  ok(await SALES.put("/api/admin/booth-contact", {contact: {...contact, whatsapp: "12"}, reason}), 400, "bad number"); ok(await SALES.put("/api/admin/booth-contact", {contact: {...contact, wechatId: "a b"}, reason}), 400, "bad WeChat ID");
  ok(await SALES.put("/api/admin/booth-contact", {contact, reason: "x"}), 400, "reason");
  ok(await SALES.put("/api/admin/booth-contact", {contact, reason}), 200, "saved");
  assert.deepEqual(await pub(), {available: true, name: "E2E PIC", whatsapp: "+6281234567890", whatsappUrl: "https://wa.me/6281234567890", wechatId: "e2e_pic-01"});
  ok(await SALES.put("/api/admin/booth-contact", {contact: {name: "", whatsapp: "", wechatId: "only_wechat"}, reason}), 200, "WeChat only");
  const w = await pub(); assert.equal(w.available, true); assert.equal(w.whatsappUrl, null); assert.equal(w.wechatId, "only_wechat");
  assert.ok(await db.auditLog.count({where: {action: "BOOTH_CONTACT_CHANGED"}}) >= 2);
});
