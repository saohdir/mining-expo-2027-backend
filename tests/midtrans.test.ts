import {safeNextPage} from "../src/lib/return-page";
import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {outcome, validSignature} from "../src/lib/midtrans";
import {boothContactSchema, publicBoothContact, waDigits} from "../src/lib/booth-contact";

test("Midtrans signature = SHA512(order_id + status_code + gross_amount + server key)", () => {
  const n = {order_id: "IMDX-1", status_code: "200", gross_amount: "2500000.00"};
  const signature_key = createHash("sha512").update("IMDX-1" + "200" + "2500000.00" + "key").digest("hex");
  assert.equal(validSignature({...n, signature_key}, "key"), true);
  assert.equal(validSignature({...n, gross_amount: "1.00", signature_key}, "key"), false, "changed amount");
  assert.equal(validSignature({...n, signature_key}, "other"), false);
  assert.equal(validSignature({...n, signature_key}, ""), false, "no key configured");
  assert.equal(validSignature(n, "key"), false, "missing signature");
});
test("only settled money counts as paid", () => {
  assert.equal(outcome({transaction_status: "settlement"}), "PAID");
  assert.equal(outcome({transaction_status: "capture", fraud_status: "accept"}), "PAID");
  assert.equal(outcome({transaction_status: "capture", fraud_status: "challenge"}), "PENDING");
  for (const s of ["pending", "authorize", "deny", undefined]) assert.equal(outcome({transaction_status: s}), "PENDING");
  assert.equal(outcome({transaction_status: "expire"}), "EXPIRED"); assert.equal(outcome({transaction_status: "cancel"}), "FAILED");
  for (const s of ["refund", "partial_refund", "chargeback"]) assert.equal(outcome({transaction_status: s}), "REFUNDED");
});
test("after sign-in only known pages are allowed", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  for (const ok of ["/floorplan", `/floorplan?floor=${id}`, `/floorplan?floor=${id}&booth=${id}`, "/exhibitors/#booth-contact", "/zh/exhibitors/#booth-contact"]) assert.equal(safeNextPage(ok), ok);
  for (const bad of [null, "", "//evil.example", "https://evil.example", "/floorplan?x=1", "/floorplan/../admin", "/admin", "/\\evil.example", "javascript:alert(1)", "/floorplan\n"]) assert.equal(safeNextPage(bad), null, String(bad));
});
test("PIC contact: numbers become wa.me links, empty channels stay hidden", () => {
  assert.equal(waDigits("0812 3456-7890"), "6281234567890"); assert.equal(waDigits("+86 138 0013 8000"), "8613800138000"); assert.equal(waDigits("abc"), null);
  assert.equal(boothContactSchema.safeParse({name: "", whatsapp: "", wechatId: ""}).success, true);
  assert.equal(boothContactSchema.safeParse({whatsapp: "javascript:1"}).success, false);
  assert.equal(publicBoothContact({name: "A", whatsapp: "", wechatId: ""}).available, false);
});
