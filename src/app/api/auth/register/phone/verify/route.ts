import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {requireEnabled} from "@/lib/policy";
import {constantEqual, hashToken, otpHash} from "@/lib/security";
import {clientIpHash} from "@/lib/request-meta";
import {assertSameOrigin, issueAuthToken} from "@/lib/customer-auth";

const schema = z.object({token: z.string().min(20).max(200), challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code")}).strict();
/** Step 3 of 4: confirm the WhatsApp code. Stores the verified number and returns the token that allows creating the password. */
export async function POST(req: NextRequest) {
  try {
    requireEnabled("registration");
    assertSameOrigin(req);
    const x = schema.parse(await req.json());
    const invalid = new HttpError(400, "OTP_INVALID", "The code is incorrect or has expired.");
    const row = await db.authToken.findUnique({where: {tokenHash: hashToken(x.token)}});
    if (!row || row.purpose !== "PHONE" || row.usedAt || row.expiresAt < new Date()) throw new HttpError(400, "TOKEN_INVALID", "This step has expired. Start the registration again.");
    const ch = await db.otpChallenge.findUnique({where: {id: x.challengeId}, include: {account: true}});
    if (!ch || ch.accountId !== row.accountId || ch.purpose !== "REGISTER_PHONE" || !ch.newDestination || ch.consumedAt || ch.account.passwordHash) throw invalid;
    if (ch.attemptCount >= 5) throw new HttpError(400, "OTP_LOCKED", "Too many incorrect attempts. Request a new code.");
    if (ch.expiresAt < new Date()) throw new HttpError(400, "OTP_EXPIRED", "This code has expired. Request a new code.");
    // Counted atomically before comparing, so parallel guesses cannot exceed five attempts.
    const counted = await db.otpChallenge.updateMany({where: {id: ch.id, consumedAt: null, attemptCount: {lt: 5}}, data: {attemptCount: {increment: 1}}});
    if (counted.count !== 1) throw invalid;
    if (!constantEqual(otpHash(ch.id, x.code), ch.codeHash)) throw invalid;
    const phone = ch.newDestination;
    const setupToken = await db.$transaction(async tx => {
      const used = await tx.otpChallenge.updateMany({where: {id: ch.id, consumedAt: null}, data: {consumedAt: new Date()}});
      if (used.count !== 1) throw invalid;
      const owner = await tx.customerAccount.findUnique({where: {phone}, select: {id: true, passwordHash: true, status: true}});
      if (owner && owner.id !== ch.accountId) {
        if (owner.passwordHash || owner.status !== "PENDING_VERIFICATION") throw new HttpError(409, "CONTACT_UNAVAILABLE", "This number cannot be used. Use another number, or sign in if you already have an account.");
        // Left behind by an unfinished registration: the person who just confirmed the code holds the number now.
        await tx.customerAccount.update({where: {id: owner.id}, data: {phone: null, verifiedPhoneAt: null}});
      }
      await tx.customerAccount.update({where: {id: ch.accountId}, data: {phone, verifiedPhoneAt: new Date()}});
      await tx.authToken.updateMany({where: {id: row.id}, data: {usedAt: new Date()}});
      await tx.auditLog.create({data: {accountId: ch.accountId, action: "REGISTRATION_PHONE_VERIFIED", resourceType: "CustomerAccount", resourceId: ch.accountId, afterState: {channel: ch.channel}}});
      return issueAuthToken(tx, ch.accountId, "REGISTER", clientIpHash(req));
    });
    return NextResponse.json({verified: true, setupToken, next: "create-password"}, {headers: {"Cache-Control": "no-store"}});
  } catch (e) { return failure(e); }
}
