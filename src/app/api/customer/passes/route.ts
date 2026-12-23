import {NextRequest, NextResponse} from "next/server";
import {customer} from "@/lib/auth";
import {db} from "@/lib/db";
import {failure} from "@/lib/errors";
import {passViews, passViewSelect} from "@/lib/pass-view";

/** Owner-only active passes: QR (opaque token, no PII) + short manual code (FR-074/076). ?ids=1 returns only the pass ids, for the account
 * page to notice a new or withdrawn pass without drawing every QR again. */
export async function GET(req: NextRequest) {
  try {
    const acc = await customer();
    if (req.nextUrl.searchParams.get("ids") === "1") {
      const rows = await db.eventPass.findMany({where: {accountId: acc.id, status: "ACTIVE", encryptedToken: {not: null}, enrollment: {status: "CONFIRMED"}}, select: {id: true}});
      return NextResponse.json({ids: rows.map(r => r.id)}, {headers: {"Cache-Control": "private,no-store"}});
    }
    const passes = await db.eventPass.findMany({where: {accountId: acc.id, status: "ACTIVE"}, include: passViewSelect});
    return NextResponse.json({passes: await passViews(passes)}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (e) { return failure(e); }
}
