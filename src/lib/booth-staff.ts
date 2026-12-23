/** Booth staff (exhibitor representatives) get an expo QR pass only once the booth is paid, like a paid conference seat.
 * To hand passes out right after the booking is confirmed instead, set this to false. Nothing else needs to change. */
export const STAFF_PASS_REQUIRES_PAYMENT = true;

export type StaffPassBlock = "BOOTH_NOT_CONFIRMED" | "BOOTH_NOT_PAID" | null;
/** Why this booking cannot have booth staff passes now; null when it can. */
export function staffPassBlock(booth: {status: string; paidAt: Date | null}): StaffPassBlock {
  if (booth.status !== "CONFIRMED") return "BOOTH_NOT_CONFIRMED";
  return STAFF_PASS_REQUIRES_PAYMENT && !booth.paidAt ? "BOOTH_NOT_PAID" : null;
}

export type StaffSnapshot = {role?: string; boothRequestId?: string; invitationId?: string; pausedForPayment?: boolean};
export const staffSnapshot = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as StaffSnapshot;

/** Pass status of one accepted booth staff member, with the same names as for conference seats.
 * A pass counts from any registration of the person: someone who is also a visitor keeps one expo pass, not two. */
export function staffPassState(x: {enrollmentStatus: string; paused: boolean; block: StaffPassBlock; hasExpoPass: boolean}) {
  if (x.block === "BOOTH_NOT_CONFIRMED" || (x.enrollmentStatus !== "CONFIRMED" && !x.paused)) return "CLOSED" as const;
  if (x.block) return "WAITING_PAYMENT" as const;
  return x.enrollmentStatus === "CONFIRMED" && x.hasExpoPass ? "ISSUED" as const : "MISSING" as const;
}
