import {test} from "node:test";
import assert from "node:assert/strict";
import {staffPassBlock, staffPassState} from "../src/lib/booth-staff";

const paidAt = new Date();
test("booth staff passes need a confirmed and paid booking", () => {
  assert.equal(staffPassBlock({status: "UNDER_REVIEW", paidAt}), "BOOTH_NOT_CONFIRMED");
  assert.equal(staffPassBlock({status: "CONFIRMED", paidAt: null}), "BOOTH_NOT_PAID");
  assert.equal(staffPassBlock({status: "CONFIRMED", paidAt}), null);
});
test("booth staff pass status", () => {
  const base = {enrollmentStatus: "CONFIRMED", paused: false, block: null, hasExpoPass: true} as const;
  assert.equal(staffPassState(base), "ISSUED");
  assert.equal(staffPassState({...base, hasExpoPass: false}), "MISSING");
  assert.equal(staffPassState({...base, enrollmentStatus: "CANCELLED", paused: true, block: "BOOTH_NOT_PAID"}), "WAITING_PAYMENT");
  assert.equal(staffPassState({...base, enrollmentStatus: "CANCELLED"}), "CLOSED", "removed, even when the person has another pass");
  assert.equal(staffPassState({...base, block: "BOOTH_NOT_CONFIRMED"}), "CLOSED");
});
