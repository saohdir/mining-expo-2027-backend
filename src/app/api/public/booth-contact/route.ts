import {NextResponse} from "next/server";
import {failure} from "@/lib/errors";
import {loadBoothContact, publicBoothContact} from "@/lib/booth-contact";
export const dynamic = "force-dynamic";
/** Exhibition PIC for booth enquiries (WhatsApp / WeChat), as set in the CMS. */
export async function GET() {
  try { return NextResponse.json(publicBoothContact(await loadBoothContact()), {headers: {"Cache-Control": "no-store"}}); }
  catch (e) { return failure(e); }
}
