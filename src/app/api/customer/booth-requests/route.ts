import {customer} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";

/** Booths are no longer requested online (client feedback, Dec 2026): customers contact the exhibition PIC and staff record
 * the booking (POST /api/admin/booth-requests). The owner sees a booking once it is confirmed (GET /api/customer/me). */
export async function POST() {
  try {
    await customer();
    throw new HttpError(403, "BOOTH_VIA_PIC", "Booths are arranged through the exhibition PIC. Contact the PIC by WhatsApp or WeChat.");
  } catch (e) { return failure(e); }
}
