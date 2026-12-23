import {NextRequest, NextResponse} from "next/server";
import {Prisma} from "@prisma/client";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {bookingUnitIds, isConfirmable, MAX_UNITS} from "@/lib/booth-booking";
import {holdExpiryFromHours} from "@/lib/floorplan-safety";

const createSchema = z.object({
  expiresInHours: z.number().int().min(1).max(168),
  unitIds: z.array(z.string().uuid()).min(1).max(MAX_UNITS).optional(),
  reason: z.string().trim().min(8).max(500)
}).strict();
const releaseSchema = z.object({
  reason: z.string().trim().min(8).max(500)
}).strict();

const conflicts = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error &&
  ["P2034", "P2002"].includes(String((error as {code?: unknown}).code));

export async function GET(_req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    await admin(["SUPER_ADMIN", "OPERATIONS", "SALES", "FINANCE"]);
    const {id} = await params;
    z.string().uuid().parse(id);
    const request = await db.boothRequest.findUnique({where: {id}, select: {id: true}});
    if (!request) throw new HttpError(404, "NOT_FOUND", "Booth request not found.");
    const holds = await db.boothHold.findMany({
      where: {boothRequestId: id},
      orderBy: {createdAt: "desc"}, take: 100,
      select: {
        id: true, status: true, createdAt: true, expiresAt: true,
        endedAt: true, endReason: true,
        boothUnit: {select: {code: true, hall: true}}
      }
    });
    return NextResponse.json({holds}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {return failure(error);}
}

/** Operations may keep the booths of an open booking reserved while the customer and the PIC settle the deal.
 * Recording a booking never reserves a booth by itself.
 */
export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const actor = await admin(["SUPER_ADMIN", "OPERATIONS"]);
    const {id} = await params;
    z.string().uuid().parse(id);
    const input = createSchema.parse(await req.json());
    const result = await db.$transaction(async tx => {
      const request = await tx.boothRequest.findUnique({
        where: {id},
        include: {
          floorplan: {select: {status: true}},
          offers: {orderBy: {revision: "desc"}, take: 1},
          assignments: {where: {active: true}, select: {id: true}}
        }
      });
      if (!request) throw new HttpError(404, "NOT_FOUND", "Booth request missing.");
      if (!isConfirmable(request.status)) {
        throw new HttpError(409, "HOLD_NOT_ALLOWED", "Only open bookings can be held.");
      }
      if (request.assignments.length) throw new HttpError(409, "ALREADY_ASSIGNED", "Booking already allocated.");
      if (request.floorplan.status !== "PUBLISHED") {
        throw new HttpError(409, "FLOORPLAN_CHANGED", "Published plan has changed; reconcile before holding.");
      }
      const unitIds = bookingUnitIds(input.unitIds, request);
      const units = await tx.boothUnit.findMany({
        where: {id: {in: unitIds}, floorplanId: request.floorplanId},
        select: {id: true, status: true}
      });
      if (units.length !== unitIds.length || units.some(unit => unit.status !== "AVAILABLE")) {
        throw new HttpError(409, "UNAVAILABLE", "At least one unit is not available.");
      }
      if (await tx.boothHold.count({where: {boothUnitId: {in: unitIds}, status: "ACTIVE"}}) ||
          await tx.boothAssignment.count({where: {boothUnitId: {in: unitIds}, active: true}})) {
        throw new HttpError(409, "HELD_OR_ASSIGNED", "A unit has another active hold or assignment.");
      }
      const now = new Date();
      const expiresAt = holdExpiryFromHours(now, input.expiresInHours);
      const created: string[] = [];
      for (const unitId of unitIds) {
        const changed = await tx.boothUnit.updateMany({
          where: {id: unitId, status: "AVAILABLE"}, data: {status: "RESERVED"}
        });
        if (changed.count !== 1) throw new HttpError(409, "CONCURRENT_HOLD", "Unit was reserved by another operation.");
        const hold = await tx.boothHold.create({
          data: {boothUnitId: unitId, boothRequestId: id, createdBy: actor.id, expiresAt}
        });
        created.push(hold.id);
      }
      await tx.auditLog.create({
        data: {adminId: actor.id, action: "BOOTH_HOLD_CREATED", resourceType: "BoothRequest",
          resourceId: id, afterState: {holdIds: created, unitIds,
            expiresAt: expiresAt.toISOString(), reason: input.reason}}
      });
      return {holdIds: created, expiresAt};
    }, {isolationLevel: Prisma.TransactionIsolationLevel.Serializable});
    return NextResponse.json({...result, status: "ACTIVE"},
      {status: 201, headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {
    return failure(conflicts(error) ? new HttpError(409, "HOLD_CONFLICT", "Availability changed, refresh and retry.") : error);
  }
}

/** Controlled release of every active hold for one request. Never remove an assignment. */
export async function DELETE(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const actor = await admin(["SUPER_ADMIN", "OPERATIONS"]);
    const {id} = await params;
    z.string().uuid().parse(id);
    const {reason} = releaseSchema.parse(await req.json());
    const count = await db.$transaction(async tx => {
      const request = await tx.boothRequest.findUnique({where: {id}, select: {id: true}});
      if (!request) throw new HttpError(404, "NOT_FOUND", "Booth request missing.");
      const active = await tx.boothHold.findMany({
        where: {boothRequestId: id, status: "ACTIVE"}, select: {id: true, boothUnitId: true}
      });
      if (!active.length) throw new HttpError(409, "NO_ACTIVE_HOLDS", "No active hold remains.");
      const now = new Date();
      for (const hold of active) {
        await tx.boothHold.updateMany({
          where: {id: hold.id, status: "ACTIVE"},
          data: {status: "RELEASED", endedAt: now, endedBy: actor.id, endReason: reason}
        });
        const assigned = await tx.boothAssignment.count({
          where: {boothUnitId: hold.boothUnitId, active: true}
        });
        const other = await tx.boothHold.count({
          where: {boothUnitId: hold.boothUnitId, status: "ACTIVE"}
        });
        if (!assigned && !other) await tx.boothUnit.updateMany({
          where: {id: hold.boothUnitId, status: "RESERVED"},
          data: {status: "AVAILABLE"}
        });
      }
      await tx.auditLog.create({
        data: {adminId: actor.id, action: "BOOTH_HOLD_RELEASED",
          resourceType: "BoothRequest", resourceId: id,
          afterState: {holdIds: active.map(h => h.id), reason}}
      });
      return active.length;
    }, {isolationLevel: Prisma.TransactionIsolationLevel.Serializable});
    return NextResponse.json({released: count}, {headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {
    return failure(conflicts(error) ? new HttpError(409, "HOLD_CONFLICT", "Inventory changed, refresh and retry.") : error);
  }
}
