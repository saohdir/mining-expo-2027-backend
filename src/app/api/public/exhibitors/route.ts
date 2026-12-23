import {NextRequest, NextResponse} from "next/server";
import {activeEventCode} from "@/lib/active-event";
import {db} from "@/lib/db";
import {failure} from "@/lib/errors";
import {publicDisplay} from "@/lib/floorplan-public";

/** FR-014 / FR-110 exhibitor directory: only assignments approved for public display on the PUBLISHED
 * floorplan; booth numbers come from active assignments (single source of truth). No contact/PII.
 * Booth numbers are left out while the organizer hides booth availability. */
export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase().slice(0, 80), category = req.nextUrl.searchParams.get("category") || "";
    const plans = await db.floorplan.findMany({where: {status: "PUBLISHED", active: true, event: {code: req.nextUrl.searchParams.get("event") || activeEventCode(), published: true}}, select: {id: true}});
    if (!plans.length) return NextResponse.json({exhibitors: [], categories: []}, {headers: {"Cache-Control": "public, max-age=30, s-maxage=60"}});
    const rows = await db.boothAssignment.findMany({where: {active: true, approvedForPublic: true, boothUnit: {floorplanId: {in: plans.map(p => p.id)}}},
      select: {boothRequestId: true, boothUnit: {select: {code: true, hall: true, category: true, approvedPublicName: true}}}});
    const byRequest = new Map<string, {name: string; booths: string[]; halls: Set<string>; categories: Set<string>}>();
    for (const r of rows) {
      const name = r.boothUnit.approvedPublicName?.trim(); if (!name) continue;
      const e = byRequest.get(r.boothRequestId) ?? {name, booths: [], halls: new Set<string>(), categories: new Set<string>()};
      e.booths.push(r.boothUnit.code); if (r.boothUnit.hall) e.halls.add(r.boothUnit.hall); e.categories.add(r.boothUnit.category);
      byRequest.set(r.boothRequestId, e);
    }
    const showBooths = await publicDisplay() !== "hidden";
    const all = [...byRequest.values()].map(e => ({name: e.name, boothNo: showBooths ? e.booths.sort().join(", ") : "", halls: showBooths ? [...e.halls] : [], categories: [...e.categories]}));
    const exhibitors = all.filter(e => (!q || e.name.toLowerCase().includes(q) || e.boothNo.toLowerCase().includes(q)) && (!category || e.categories.includes(category)))
      .sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({exhibitors, categories: [...new Set(all.flatMap(e => e.categories))].sort()}, {headers: {"Cache-Control": "public, max-age=30, s-maxage=60"}});
  } catch (e) { return failure(e); }
}
