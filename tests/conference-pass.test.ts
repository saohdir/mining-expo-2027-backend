import assert from "node:assert/strict";
import test from "node:test";
import {conferencePaid, conferencePassState} from "../src/lib/conference-pass";

const paid = {status: "PAID", totalMinor: 100n, transfers: [{status: "VERIFIED", amountMinor: 100n}], adjustments: [] as {type: string; amountMinor: bigint}[]};
const seat = (over = {}) => ({status: "CONFIRMED", conference: {feeMinor: 100n as bigint | null}, passes: [{status: "ACTIVE", entitlement: "CONFERENCE"}], invoices: [paid], ...over});

test("a conference pass needs a payment that is verified in full", () => {
  assert.equal(conferencePassState(seat()), "ISSUED");
  assert.equal(conferencePassState(seat({invoices: []})), "WAITING_PAYMENT", "confirmed by hand, no invoice");
  assert.equal(conferencePassState(seat({invoices: [{...paid, status: "PARTIALLY_PAID", transfers: [{status: "VERIFIED", amountMinor: 40n}]}]})), "WAITING_PAYMENT");
  assert.equal(conferencePaid(seat({invoices: [{...paid, transfers: [{status: "PENDING_VERIFICATION", amountMinor: 100n}]}]})), false, "a proof is not a payment");
  assert.equal(conferencePaid(seat({invoices: [{...paid, adjustments: [{type: "REVERSAL", amountMinor: 100n}]}]})), false, "undone verification");
  assert.equal(conferencePaid(seat({invoices: [{...paid, status: "CANCELLED"}]})), false);
  assert.equal(conferencePaid(seat({conference: {feeMinor: null}, invoices: []})), false, "no approved fee");
});

test("missing, free and closed seats", () => {
  assert.equal(conferencePassState(seat({passes: [{status: "REVOKED", entitlement: "CONFERENCE"}]})), "MISSING");
  assert.equal(conferencePassState(seat({passes: [{status: "ACTIVE", entitlement: "EXPO_ENTRY"}]})), "MISSING", "the exhibition pass is not a conference pass");
  assert.equal(conferencePassState(seat({conference: {feeMinor: 0n}, invoices: []})), "ISSUED");
  assert.equal(conferencePassState(seat({status: "CANCELLED"})), "CLOSED");
});
