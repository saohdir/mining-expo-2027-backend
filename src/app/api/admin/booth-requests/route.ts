import {NextRequest, NextResponse} from "next/server";
import {db} from "@/lib/db";
import {admin} from "@/lib/auth";
import {failure, HttpError} from "@/lib/errors";
import {z} from "zod";
import {Prisma} from "@prisma/client";
import {assertAvailable, validateArea} from "@/lib/invariants";
import {enqueueCrm} from "@/lib/crm-sync";
import {documentSelect} from "@/lib/booth-booking";

const allowed = ["NEW", "UNDER_REVIEW", "OFFERED", "ACCEPTED", "WAITING_INVOICE",
  "INVOICED", "ALLOCATION_PENDING", "CONFIRMED", "CANCELLED", "REJECTED"] as const;
export async function GET(req: NextRequest) {
  try {
    await admin(["SUPER_ADMIN", "SALES", "OPERATIONS", "FINANCE"]);
    const state = req.nextUrl.searchParams.get("status");
    const targetId = req.nextUrl.searchParams.get("id");
    if (targetId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
      return NextResponse.json({message:"Invalid booth request reference."},
        {status:400,headers:{"Cache-Control":"private,no-store"}});
    }
    // Optional paged mode (additive): ?page=&pageSize=&q=&sort=created:asc|desc. Without ?page the original latest-100 list is returned.
    const sp = req.nextUrl.searchParams, paged = sp.has("page");
    const page = Math.max(1, Math.min(10000, Number(sp.get("page")) || 1));
    const pageSize = [10, 25, 50, 100].includes(Number(sp.get("pageSize"))) ? Number(sp.get("pageSize")) : 25;
    const q = (sp.get("q") || "").trim().slice(0, 100);
    const where = {
      ...(q ? {OR: [{id: {startsWith: q.toLowerCase()}}, {account: {email: {contains: q, mode: "insensitive" as const}}},
        {account: {profile: {fullName: {contains: q, mode: "insensitive" as const}}}}, {account: {profile: {organization: {contains: q, mode: "insensitive" as const}}}}]} : {}),
      ...(state && allowed.includes(state as typeof allowed[number])
        ? {status: state as typeof allowed[number]} : {}),
      ...(targetId ? {id: targetId} : {})
    };
    const total = paged ? await db.boothRequest.count({where}) : undefined;
    const records = await db.boothRequest.findMany({
      where, take: paged ? pageSize : 100, skip: paged ? (page - 1) * pageSize : 0,
      orderBy: {createdAt: sp.get("sort") === "created:asc" ? "asc" : "desc"},
      include: {
        account: {select: {email: true, phone: true, profile: {select: {fullName: true, organization: true}}}},
        floorplan: {
          select: {status: true, versionNo: true, title: true,
            units: {select: {id: true, code: true, hall: true, areaSqm: true, status: true}}}
        },
        invoices: {orderBy: {createdAt: "desc"}, take: 1, select: {id: true, number: true, status: true}},
        documents: {where: {removedAt: null}, orderBy: {createdAt: "desc"}, select: documentSelect},
        offers: {orderBy: {revision: "desc"}, take: 1,
          select: {id: true, revision: true, offeredUnits: true, offeredUnitIds: true,
            offeredAreaSqm: true, quotedPriceMinor: true, acceptedAt: true,
            createdAt: true, expiresAt: true}},
        assignments: {where: {active: true}, include: {boothUnit: {select: {code: true, hall: true}}}}
      }
    });
    return NextResponse.json({
      ...(paged ? {total, page, pageSize} : {}),
      records: records.map(r => ({
        ...r, requestedAreaSqm: String(r.requestedAreaSqm),
        offeredAreaSqm: r.offeredAreaSqm === null ? null : String(r.offeredAreaSqm),
        offers: r.offers.map(o => ({
          ...o,
          offeredAreaSqm: String(o.offeredAreaSqm),
          quotedPriceMinor: String(o.quotedPriceMinor)
        })),
        floorplan: {
          ...r.floorplan,
          units: r.floorplan.units.map(u => ({...u, areaSqm: String(u.areaSqm)}))
        }
      }))
    }, {headers: {"Cache-Control": "private,no-store"}});
  } catch (error) {
    return failure(error);
  }
}

// A booth deal agreed with the PIC (WhatsApp / WeChat) for a customer who has an account. Preferred booths may be empty only
// with a custom size. The booking starts under review and stays internal; the customer sees it once staff confirm it (/assign).
const createSchema = z.object({
  accountId: z.string().uuid(), floorplanId: z.string().uuid(), preferredUnitIds: z.array(z.string().uuid()).max(6), requestedAreaSqm: z.number(),
  company: z.string().trim().min(2).max(180), picName: z.string().trim().min(2).max(120), products: z.string().trim().min(3).max(1000),
  customSize: z.string().trim().max(120).optional(), notes: z.string().trim().max(1000).optional(), reason: z.string().trim().min(8).max(500)
}).strict().refine(x => x.preferredUnitIds.length > 0 || Boolean(x.customSize), {message: "Choose at least one booth on the floorplan, or describe the booth size.", path: ["preferredUnitIds"]});
const isOutdoor = (u: {hall: string | null; zone: string | null}) => /outdoor/i.test(u.hall || "") || /outdoor/i.test(u.zone || "");

export async function POST(req: NextRequest) {
  try {
    const actor = await admin(["SUPER_ADMIN", "SALES", "OPERATIONS"]);
    const x = createSchema.parse(await req.json());
    validateArea(x.requestedAreaSqm);
    const unitIds = [...new Set(x.preferredUnitIds)];
    if (unitIds.length !== x.preferredUnitIds.length) throw new HttpError(400, "DUPLICATE_UNITS", "Choose each booth only once.");
    const saved = await db.$transaction(async tx => {
      const acc = await tx.customerAccount.findUnique({where: {id: x.accountId}, include: {profile: true}});
      if (!acc || acc.status !== "ACTIVE" || !acc.profile) throw new HttpError(404, "ACCOUNT_NOT_FOUND", "Choose a customer with an active account.");
      const plan = await tx.floorplan.findFirst({where: {id: x.floorplanId, status: "PUBLISHED", active: true}, include: {units: {where: {id: {in: unitIds}}}}});
      if (!plan || plan.units.length !== unitIds.length) throw new HttpError(409, "STALE_FLOORPLAN", "The floorplan changed. Refresh and choose the booths again.");
      plan.units.forEach(u => assertAvailable(u.status));
      const dup = await tx.boothRequest.findFirst({where: {accountId: acc.id, floorplanId: plan.id, status: "UNDER_REVIEW", requestedAreaSqm: x.requestedAreaSqm, createdAt: {gte: new Date(Date.now() - 600000)}}, orderBy: {createdAt: "desc"}});
      if (dup && JSON.stringify([...(dup.preferredUnitIds as string[])].sort()) === JSON.stringify([...unitIds].sort()) && (dup.notes ?? "") === (x.notes ?? "")) return {request: dup, duplicate: true};
      await tx.enrollment.create({data: {accountId: acc.id, eventId: plan.eventId, type: "EXHIBITOR", status: "SUBMITTED", consentAt: acc.profile.consentAt,
        profileSnapshot: {fullName: x.picName, company: x.company, organization: x.company, picWhatsapp: acc.phone, requestedAreaSqm: x.requestedAreaSqm}}});
      const request = await tx.boothRequest.create({data: {accountId: acc.id, eventId: plan.eventId, floorplanId: plan.id, preferredUnitIds: unitIds, requestedAreaSqm: x.requestedAreaSqm, status: "UNDER_REVIEW", notes: x.notes,
        companySnapshot: {name: x.company, contactName: x.picName, picWhatsapp: acc.phone, email: acc.email, products: x.products, customSize: x.customSize || null, planVersion: plan.versionNo, recordedBy: "ORGANIZER",
          location: !plan.units.length ? null : plan.units.every(isOutdoor) ? "OUTDOOR" : plan.units.some(isOutdoor) ? "INDOOR_AND_OUTDOOR" : "INDOOR"}}});
      await tx.auditLog.create({data: {adminId: actor.id, accountId: acc.id, action: "BOOTH_REQUEST_RECORDED", resourceType: "BoothRequest", resourceId: request.id,
        afterState: {units: unitIds.length, requestedAreaSqm: x.requestedAreaSqm, planVersion: plan.versionNo, reason: x.reason}}});
      await enqueueCrm(tx, "BOOTH_REQUEST", request.id, "created");
      return {request, duplicate: false};
    }, {isolationLevel: Prisma.TransactionIsolationLevel.Serializable});
    return NextResponse.json({id: saved.request.id, status: saved.request.status, duplicate: saved.duplicate, message: "Booking recorded. The customer sees it once it is confirmed."},
      {status: saved.duplicate ? 200 : 201, headers: {"Cache-Control": "private,no-store"}});
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && (e as {code?: unknown}).code === "P2034") return failure(new HttpError(409, "CONCURRENT_UPDATE", "The floorplan changed while saving. Refresh and try again."));
    return failure(e);
  }
}
