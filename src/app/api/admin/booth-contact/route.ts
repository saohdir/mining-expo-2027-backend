import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure} from "@/lib/errors";
import {BOOTH_CONTACT_KEY, boothContactSchema, loadBoothContact, publicBoothContact} from "@/lib/booth-contact";

const headers = {"Cache-Control": "private,no-store"};
export async function GET() {
  try {
    await admin(["SUPER_ADMIN", "SALES", "OPERATIONS"]);
    const contact = await loadBoothContact();
    return NextResponse.json({contact, preview: publicBoothContact(contact)}, {headers});
  } catch (e) { return failure(e); }
}
/** Replaces the PIC contact shown to visitors (audited). Leaving a channel empty hides it. */
export async function PUT(req: NextRequest) {
  try {
    const actor = await admin(["SUPER_ADMIN", "SALES"]);
    const x = z.object({contact: boothContactSchema, reason: z.string().trim().min(8).max(300)}).strict().parse(await req.json());
    const before = await loadBoothContact(), value = JSON.stringify(x.contact);
    await db.$transaction([
      db.appSetting.upsert({where: {key: BOOTH_CONTACT_KEY}, update: {value, updatedBy: actor.id}, create: {key: BOOTH_CONTACT_KEY, value, updatedBy: actor.id}}),
      db.auditLog.create({data: {adminId: actor.id, action: "BOOTH_CONTACT_CHANGED", resourceType: "AppSetting", resourceId: BOOTH_CONTACT_KEY, beforeState: before, afterState: {...x.contact, reason: x.reason}}})
    ]);
    return NextResponse.json({contact: x.contact, preview: publicBoothContact(x.contact)}, {headers});
  } catch (e) { return failure(e); }
}
