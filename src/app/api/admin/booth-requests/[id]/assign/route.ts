import {NextRequest, NextResponse} from "next/server";
import {Prisma} from "@prisma/client";
import {z} from "zod";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {areaMismatch} from "@/lib/floorplan-geometry";
import {bookingUnitIds, isConfirmable, MAX_UNITS} from "@/lib/booth-booking";
import {holdsMatchBooking} from "@/lib/floorplan-safety";
import {revokeBoothStaff} from "@/lib/invitations";

const schema = z.object({
  reason: z.string().trim().min(8).max(400),
  unitIds: z.array(z.string().uuid()).min(1).max(MAX_UNITS).optional(),
  approvedForPublic: z.boolean().default(false),
  // FR-101: required when the booths' current area differs from the area that was agreed.
  areaOverrideReason: z.string().trim().min(10).max(400).optional()
}).strict();
const releaseSchema = z.object({reason: z.string().trim().min(8).max(400)}).strict();

/** Confirm a booking that the customer bought or agreed with the PIC: the booths become occupied and the booking appears on the
 * customer's page. Contract, invoice and payment are handled outside the system. */
export async function POST(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const actor = await admin(["OPERATIONS", "SUPER_ADMIN"]);
    const {id} = await params;
    z.string().uuid().parse(id);
    const input = schema.parse(await req.json());

    const assigned = await db.$transaction(async tx => {
      const request = await tx.boothRequest.findUnique({
        where: {id},
        include: {
          offers: {orderBy: {revision: "desc"}, take: 1},
          floorplan: {select: {status: true}},
          assignments: {where: {active: true}, select: {id: true}}
        }
      });
      if (!request) throw new HttpError(404, "NOT_FOUND", "Booth booking missing.");
      if (request.assignments.length || request.status === "CONFIRMED") {
        throw new HttpError(409, "ALREADY_ASSIGNED", "This booking is already confirmed. Take the booths back before confirming other ones.");
      }
      if (!isConfirmable(request.status)) {
        throw new HttpError(409, "BOOKING_CLOSED", "This booking is closed. Record a new one.");
      }
      if (request.floorplan.status !== "PUBLISHED") {
        throw new HttpError(409, "STALE_FLOORPLAN", "The floorplan of this booking is no longer live. Record the booking again on the live floorplan.");
      }
      const ids = bookingUnitIds(input.unitIds, request);

      const activeHolds = await tx.boothHold.findMany({
        where: {OR: [{boothUnitId: {in: ids}}, {boothRequestId: id}], status: "ACTIVE"},
        select: {id: true, boothUnitId: true, boothRequestId: true, expiresAt: true}
      });
      const usingHolds = activeHolds.length > 0;
      if (usingHolds && !holdsMatchBooking(activeHolds, ids, id, new Date())) {
        throw new HttpError(409, "HOLD_EXPIRED_OR_MISMATCHED",
          "These booths have an expired hold or a hold for other booths. Release the hold first.");
      }
      const expectedStatus = usingHolds ? "RESERVED" : "AVAILABLE";
      const units = await tx.boothUnit.findMany({
        where: {floorplanId: request.floorplanId, id: {in: ids}},
        select: {id: true, code: true, status: true, areaSqm: true}
      });
      if (units.length !== ids.length || units.some(u => u.status !== expectedStatus)) {
        throw new HttpError(409, "ALREADY_OCCUPIED", "One or more of these booths are not available.");
      }
      const currentArea = units.reduce((a, u) => a + Number(u.areaSqm), 0);
      const mismatch = areaMismatch(currentArea, Number(request.requestedAreaSqm));
      if (mismatch && !input.areaOverrideReason) {
        throw new HttpError(409, "AREA_MISMATCH", "These booths measure " + (Math.round(currentArea * 10) / 10) + " m² but the booking was recorded for " + request.requestedAreaSqm.toString() + " m². Give a reason for the difference to continue.");
      }
      if (mismatch) {
        await tx.auditLog.create({data: {adminId: actor.id, action: "BOOTH_AREA_OVERRIDE", resourceType: "BoothRequest", resourceId: id,
          afterState: {currentAreaSqm: currentArea, bookedAreaSqm: request.requestedAreaSqm.toString(), reason: input.areaOverrideReason}}});
      }
      const existing = await tx.boothAssignment.findFirst({
        where: {boothUnitId: {in: ids}, active: true},
        select: {id: true}
      });
      if (existing) {
        throw new HttpError(409, "ACTIVE_ASSIGNMENT_EXISTS", "One of these booths already belongs to another booking.");
      }

      const assignments = [];
      for (const unitId of ids) {
        const change = await tx.boothUnit.updateMany({
          where: {id: unitId, floorplanId: request.floorplanId, status: expectedStatus},
          data: {
            status: "OCCUPIED",
            approvedPublicName: input.approvedForPublic
              ? String((request.companySnapshot as {name?: string}).name || "")
              : null
          }
        });
        if (change.count !== 1) {
          throw new HttpError(409, "ALREADY_OCCUPIED", "A booth was taken while saving.");
        }
        assignments.push(await tx.boothAssignment.create({
          data: {
            boothUnitId: unitId, boothRequestId: id,
            assignedBy: actor.id, approvedForPublic: input.approvedForPublic
          }
        }));
      }
      if (usingHolds) {
        await tx.boothHold.updateMany({
          where: {boothRequestId: id, status: "ACTIVE", boothUnitId: {in: ids}},
          data: {status: "RELEASED", endedAt: new Date(), endedBy: actor.id, endReason: "ASSIGNED"}
        });
      }
      const changed = await tx.boothRequest.updateMany({
        where: {id, status: request.status},
        data: {status: "CONFIRMED", preferredUnitIds: ids}
      });
      if (changed.count !== 1) throw new HttpError(409, "STATUS_CHANGED", "The booking changed while saving.");

      await tx.auditLog.create({
        data: {
          adminId: actor.id, action: "BOOTH_ASSIGNED",
          resourceType: "BoothRequest", resourceId: id,
          beforeState: {status: request.status, unitIds: request.preferredUnitIds ?? []},
          afterState: {boothUnitIds: ids, assignmentIds: assignments.map(a => a.id), reason: input.reason}
        }
      });
      await tx.notificationOutbox.create({
        data: {topic: "BOOTH_ASSIGNED", dedupeKey: "booth-assigned:" + assignments[0].id, payload: {boothRequestId: id}}
      });
      return assignments;
    }, {isolationLevel: Prisma.TransactionIsolationLevel.Serializable});

    return NextResponse.json({
      status: "CONFIRMED", assignmentIds: assigned.map(a => a.id),
      boothUnitIds: assigned.map(a => a.boothUnitId)
    }, {headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error) {
      const code = (error as {code?: unknown}).code;
      if (code === "P2034" || code === "P2002") {
        return failure(new HttpError(409, "ALLOCATION_CONFLICT",
          "A booth was allocated concurrently. Refresh inventory and review another position."));
      }
    }
    return failure(error);
  }
}

/** Take the booths back (wrong customer or booth, or a deal that fell through): the booths become available, the booking leaves the
 * customer's page and returns to review, and passes of its booth representatives stop working. Invoices are not changed. */
export async function DELETE(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  try {
    const actor = await admin(["OPERATIONS", "SUPER_ADMIN"]);
    const id = z.string().uuid().parse((await params).id);
    const {reason} = releaseSchema.parse(await req.json());
    const released = await db.$transaction(async tx => {
      const request = await tx.boothRequest.findUnique({where: {id}, include: {assignments: {where: {active: true}, select: {id: true, boothUnitId: true}}}});
      if (!request) throw new HttpError(404, "NOT_FOUND", "Booth booking missing.");
      if (!request.assignments.length && request.status !== "CONFIRMED") throw new HttpError(409, "NOT_ASSIGNED", "This booking has no confirmed booths.");
      const unitIds = request.assignments.map(a => a.boothUnitId);
      await tx.boothAssignment.updateMany({where: {id: {in: request.assignments.map(a => a.id)}}, data: {active: false, endedAt: new Date()}});
      await tx.boothUnit.updateMany({where: {id: {in: unitIds}, status: "OCCUPIED"}, data: {status: "AVAILABLE", approvedPublicName: null}});
      const status = request.status === "CONFIRMED" ? "UNDER_REVIEW" as const : request.status;
      await tx.boothRequest.update({where: {id}, data: {status}});
      const revokedPasses = await revokeBoothStaff(tx, id, "Booth booking taken back");
      await tx.auditLog.create({data: {adminId: actor.id, action: "BOOTH_RELEASED", resourceType: "BoothRequest", resourceId: id,
        beforeState: {status: request.status, boothUnitIds: unitIds}, afterState: {status, revokedPasses, reason}}});
      if (request.status === "CONFIRMED") await tx.notificationOutbox.create({data: {topic: "BOOTH_RELEASED", dedupeKey: "booth-released:" + (request.assignments[0]?.id || crypto.randomUUID()), payload: {boothRequestId: id}}});
      return {id, status, releasedUnits: unitIds.length};
    }, {isolationLevel: Prisma.TransactionIsolationLevel.Serializable});
    return NextResponse.json(released, {headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {
    return failure((error as {code?: unknown} | null)?.code === "P2034" ? new HttpError(409, "CONCURRENT_UPDATE", "The booking changed while saving. Refresh and try again.") : error);
  }
}
