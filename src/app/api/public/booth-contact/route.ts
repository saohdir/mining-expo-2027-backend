import {NextRequest, NextResponse} from "next/server";
import {db} from "@/lib/db";
import {customer} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {participantProblems} from "@/lib/participant";
import {gatedBoothContact, effectiveContact, type BoothContactAccess} from "@/lib/booth-contact";
export const dynamic = "force-dynamic";
/** Exhibition PIC for booth enquiries, or with ?for=conference for bank transfers (WhatsApp / WeChat), as set in the CMS. The contact itself is only sent to signed-in
 * customers with complete details, so the organizer always has the enquirer's data (owner request, Dec 2026).
 * Exception: ?for=message is "Send us a message" on the Contact page, which shows the booth PIC to everyone (owner request, 23 Dec 2026). */
export async function GET(req: NextRequest) {
  try {
    const use = req.nextUrl.searchParams.get("for"), headers = {"Cache-Control": "private,no-store"};
    if (use === "message") return NextResponse.json(gatedBoothContact(await effectiveContact("booth"), "OK"), {headers});
    let access: BoothContactAccess = "OK";
    try {
      const acc = await customer();
      const full = await db.customerAccount.findUniqueOrThrow({where: {id: acc.id}, include: {profile: true}});
      if (participantProblems(full).length) access = "DETAILS";
    } catch (e) { if (!(e instanceof HttpError) || e.status !== 401) throw e; access = "LOGIN"; }
    return NextResponse.json(gatedBoothContact(await effectiveContact(use === "conference" ? "conference" : "booth"), access), {headers});
  } catch (e) { return failure(e); }
}
