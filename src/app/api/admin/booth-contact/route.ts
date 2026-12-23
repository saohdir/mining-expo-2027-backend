import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure} from "@/lib/errors";
import {boothContactSchema, CONTACT_KEYS, effectiveContact, loadContact, publicBoothContact} from "@/lib/booth-contact";

const headers = {"Cache-Control": "private,no-store"};
const kindSchema = z.enum(["booth", "conference"]).default("booth");
export async function GET(req: NextRequest) {
  try {
    await admin(["SUPER_ADMIN", "SALES", "OPERATIONS"]);
    const kind = kindSchema.parse(req.nextUrl.searchParams.get("for") ?? undefined);
    return NextResponse.json({contact: await loadContact(kind), preview: publicBoothContact(await effectiveContact(kind))}, {headers});
  } catch (e) { return failure(e); }
}
/** Replaces the PIC contact shown to visitors (audited). Leaving a channel empty hides it. */
export async function PUT(req: NextRequest) {
  try {
    const actor = await admin(["SUPER_ADMIN", "SALES"]);
    const x = z.object({for: kindSchema, contact: boothContactSchema, reason: z.string().trim().min(8).max(300)}).strict().parse(await req.json());
    const key = CONTACT_KEYS[x.for], before = await loadContact(x.for), value = JSON.stringify(x.contact);
    await db.$transaction([
      db.appSetting.upsert({where: {key}, update: {value, updatedBy: actor.id}, create: {key, value, updatedBy: actor.id}}),
      db.auditLog.create({data: {adminId: actor.id, action: "BOOTH_CONTACT_CHANGED", resourceType: "AppSetting", resourceId: key, beforeState: before, afterState: {...x.contact, reason: x.reason}}})
    ]);
    return NextResponse.json({contact: x.contact, preview: publicBoothContact(await effectiveContact(x.for))}, {headers});
  } catch (e) { return failure(e); }
}
