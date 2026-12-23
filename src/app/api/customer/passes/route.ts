import {NextResponse} from "next/server";
import {customer} from "@/lib/auth";
import {db} from "@/lib/db";
import {failure} from "@/lib/errors";
import {passViews, passViewSelect} from "@/lib/pass-view";

/** Owner-only active passes: QR (opaque token, no PII) + short manual code (FR-074/076). */
export async function GET() {
  try {
    const acc = await customer();
    const passes = await db.eventPass.findMany({where: {accountId: acc.id, status: "ACTIVE"}, include: passViewSelect});
    return NextResponse.json({passes: await passViews(passes)}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
