import QRCode from "qrcode";
import {db} from "./db";
import {openToken} from "./security";
import {formatShortCode, shortCodeFor, shortCodeHash} from "./pass-code";
import {comparePasses, passFileName, passNaming} from "./pass-label";

export const passViewSelect = {enrollment: {select: {id: true, type: true, status: true, conference: {select: {title: true, startsAt: true}}}},
  event: {select: {title: true, startsAt: true, endsAt: true, venue: true}}, account: {select: {profile: {select: {fullName: true}}}}} as const;
type PassRow = {id: string; encryptedToken: string | null; shortCodeHash: string | null; entitlement: string; issuedAt: Date; expiresAt: Date;
  enrollment: {status: string; conference: {title: string; startsAt: Date | null} | null}; event: {title: string; startsAt: Date; endsAt: Date; venue: string | null}; account: {profile: {fullName: string} | null}};

/** Passes with their QR image and manual code, as shown to the holder and to staff who hand a pass over. Only usable passes are included. */
export async function passViews(passes: PassRow[]) {
  const output = await Promise.all(passes.filter(p => p.encryptedToken && p.enrollment.status === "CONFIRMED").map(async p => {
    const token = openToken(p.encryptedToken!);
    const code = shortCodeFor(token);
    if (!p.shortCodeHash) await db.eventPass.updateMany({where: {id: p.id, shortCodeHash: null}, data: {shortCodeHash: shortCodeHash(code)}});
    const naming = passNaming(p.entitlement, p.enrollment.conference);
    return {passId: p.id, entitlement: p.entitlement, kind: naming.kind, label: naming.label, programmeStartsAt: naming.startsAt, fileName: passFileName(naming.label),
      createdAt: p.issuedAt, validUntil: p.expiresAt, event: p.event, holder: p.account.profile?.fullName, manualCode: formatShortCode(code),
      qrDataUrl: await QRCode.toDataURL(token, {width: 360, margin: 2, errorCorrectionLevel: "M", color: {dark: "#000000", light: "#ffffff"}})};
  }));
  return output.sort((x, y) => comparePasses({kind: x.kind, label: x.label, startsAt: x.programmeStartsAt}, {kind: y.kind, label: y.label, startsAt: y.programmeStartsAt}));
}
