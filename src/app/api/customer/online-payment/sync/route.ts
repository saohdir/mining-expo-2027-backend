import {NextResponse} from "next/server";
import {customer} from "@/lib/auth";
import {db} from "@/lib/db";
import {failure} from "@/lib/errors";
import {midtransConfigured, syncOrder} from "@/lib/midtrans";

/** Called when the customer returns from Midtrans' page: refreshes their own latest payments (the browser is never trusted). */
export async function POST() {
  try {
    const acc = await customer();
    const rows = await db.gatewayPayment.findMany({where: {invoice: {accountId: acc.id}, createdAt: {gte: new Date(Date.now() - 2 * 86400000)}}, orderBy: {createdAt: "desc"}, take: 3});
    const stale = (d: Date | null) => !d || Date.now() - d.getTime() > 3000;
    const payments = [];
    for (const p of rows) payments.push({orderId: p.orderId, invoiceId: p.invoiceId, status: p.status === "PENDING" && midtransConfigured() && stale(p.lastCheckedAt) ? await syncOrder(p.orderId) : p.status});
    return NextResponse.json({payments}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
