import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {customer} from "@/lib/auth";
import {assertSameOrigin} from "@/lib/customer-auth";
import {failure} from "@/lib/errors";
import {bankDetails, requireEnabled} from "@/lib/policy";
import {startOnlinePayment} from "@/lib/midtrans";

const schema = z.object({enrollmentId: z.string().uuid().optional(), invoiceId: z.string().uuid().optional()}).strict()
  .refine(x => Boolean(x.enrollmentId) !== Boolean(x.invoiceId), "Provide exactly one booking or invoice");
/** Paid conference → "Pay online": issues the invoice if needed and returns Midtrans' payment page. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireEnabled("invoices"); bankDetails(); // an issued invoice always shows the approved bank account too
    const acc = await customer();
    const out = await startOnlinePayment(acc.id, schema.parse(await req.json()), (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, ""));
    return NextResponse.json(out, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
