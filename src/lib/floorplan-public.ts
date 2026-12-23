import {db} from "@/lib/db";

/** Public floor plan display (owner setting, CMS › Floorplans):
 *  "names"  — booked booths show the company: the exhibitor's consented public name, or the company an admin entered;
 *  "status" — every booked or blocked booth shows only "Not available" (no company names, no reserved/occupied split);
 *  "hidden" — availability is not shown at all: every booth looks the same and the public API sends no booking status. */
export const PUBLIC_DISPLAY_KEY = "floorplan.publicDisplay";
export type PublicDisplay = "names" | "status" | "hidden";
export const PUBLIC_DISPLAYS = ["names", "status", "hidden"] as const satisfies readonly PublicDisplay[];
export async function publicDisplay(): Promise<PublicDisplay> {
  const s = await db.appSetting.findUnique({where: {key: PUBLIC_DISPLAY_KEY}});
  return PUBLIC_DISPLAYS.find(d => d === s?.value) ?? "names";
}
