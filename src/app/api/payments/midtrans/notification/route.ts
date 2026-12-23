import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {failure, HttpError} from "@/lib/errors";
import {midtransConfigured, syncOrder, validSignature} from "@/lib/midtrans";

const schema = z.object({order_id: z.string().max(100), status_code: z.string().max(10), gross_amount: z.string().max(30), signature_key: z.string().max(200)}).passthrough();
/** Midtrans HTTP notification (Settings › Payment › Notification URL). Public, but useless without a valid signature; the body
 * only tells us which order to look up. Errors return 5xx so Midtrans sends the notification again. */
export async function POST(req: NextRequest) {
  try {
    if (!midtransConfigured()) throw new HttpError(503, "NOT_ENABLED", "Online payment is not configured.");
    const n = schema.parse(await req.json().catch(() => ({})));
    if (!validSignature(n)) throw new HttpError(403, "INVALID_SIGNATURE", "Invalid signature.");
    // Unknown orders (e.g. the dashboard's test notification) are acknowledged and ignored.
    return NextResponse.json({ok: true, known: await syncOrder(n.order_id) !== null}, {headers: {"Cache-Control": "no-store"}});
  } catch (e) { return failure(e); }
}
