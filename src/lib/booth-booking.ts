import {HttpError} from "./errors";

/** Booths are agreed with the exhibition PIC outside the website (client feedback, 23 Dec 2026). Staff record the booking, confirm
 * it once it is bought or agreed, and only then does the customer see it. Bookings from the former online flow (quotation,
 * acceptance, invoice) keep their statuses and can be confirmed the same way. */
export const CONFIRMABLE = ["NEW", "UNDER_REVIEW", "OFFERED", "ACCEPTED", "WAITING_INVOICE", "INVOICED", "ALLOCATION_PENDING"] as const;
export const isConfirmable = (status: string) => (CONFIRMABLE as readonly string[]).includes(status);
/** The only bookings a customer can see. */
export const CUSTOMER_VISIBLE = {status: "CONFIRMED"} as const;

export const MAX_UNITS = 6;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUnitList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= MAX_UNITS && v.every(x => typeof x === "string" && uuid.test(x)) && new Set(v).size === v.length;

/** Booths meant by a booking: the ones staff choose now, else those of an accepted former quotation, else the recorded ones. */
export function bookingUnitIds(chosen: string[] | undefined, booking: {preferredUnitIds: unknown; offers: {acceptedAt: Date | null; offeredUnitIds: unknown}[]}): string[] {
  const offer = booking.offers[0];
  const ids = chosen ?? (offer?.acceptedAt ? offer.offeredUnitIds : booking.preferredUnitIds);
  if (!isUnitList(ids)) throw new HttpError(409, "CHOOSE_BOOTHS", `Choose 1 to ${MAX_UNITS} different booths on the floorplan first.`);
  return ids;
}

/** Contract and invoice files prepared outside the system and shared with the owner of the booking. */
export const DOCUMENT_KINDS = ["CONTRACT", "INVOICE", "OTHER"] as const;
export const DOCUMENTS_PER_BOOKING = 20;
export const documentSelect = {id: true, kind: true, title: true, fileName: true, sizeBytes: true, createdAt: true} as const;
