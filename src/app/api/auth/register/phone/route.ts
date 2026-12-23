import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {db} from "@/lib/db";
import {failure, HttpError} from "@/lib/errors";
import {requireEnabled} from "@/lib/policy";
import {hashToken} from "@/lib/security";
import {clientIpHash} from "@/lib/request-meta";
import {assertSameOrigin} from "@/lib/customer-auth";
import {normalizePhone} from "@/lib/participant";
import {assertOtpBudget, phoneOtpChannels, sendRegistrationPhoneOtp, OTP_TTL_MS, RESEND_AFTER_MS} from "@/lib/customer-auth-flows";

const schema = z.object({token: z.string().min(20).max(200), whatsapp: z.string().trim().min(5).max(30), channel: z.enum(["WHATSAPP", "SMS"])}).strict();
/** Step 3 of 4: send a code to the WhatsApp number (also used for "resend" and after correcting the number). Needs the token
 * from the verified email, so nobody can make us message a number without first proving an email address. */
export async function POST(req: NextRequest) {
  try {
    requireEnabled("registration");
    assertSameOrigin(req);
    const x = schema.parse(await req.json()), ipHash = clientIpHash(req);
    const row = await db.authToken.findUnique({where: {tokenHash: hashToken(x.token)}});
    const acc = row && row.purpose === "PHONE" && !row.usedAt && row.expiresAt > new Date() ? await db.customerAccount.findUnique({where: {id: row.accountId}}) : null;
    if (!acc || acc.passwordHash || !acc.verifiedEmailAt || acc.status !== "PENDING_VERIFICATION") throw new HttpError(400, "TOKEN_INVALID", "This step has expired. Start the registration again.");
    const phone = normalizePhone(x.whatsapp);
    if (!phone) throw new HttpError(400, "INVALID_PHONE", "Enter a valid mobile number, e.g. 0812 3456 7890 or +86 138 0013 8000.");
    const ch = await phoneOtpChannels();
    if (!(x.channel === "SMS" ? ch.sms : ch.whatsapp)) throw new HttpError(503, "CHANNEL_UNAVAILABLE", "This way of receiving the code is not available. Choose the other option.");
    const owner = await db.customerAccount.findUnique({where: {phone}, select: {id: true, passwordHash: true, status: true}});
    if (owner && owner.id !== acc.id && (owner.passwordHash || owner.status !== "PENDING_VERIFICATION"))
      throw new HttpError(409, "CONTACT_UNAVAILABLE", "This number cannot be used. Use another number, or sign in if you already have an account.");
    const sent = await db.otpChallenge.findMany({where: {accountId: acc.id, purpose: "REGISTER_PHONE", createdAt: {gte: new Date(Date.now() - 3600000)}}, orderBy: {createdAt: "desc"}, select: {createdAt: true, destinationHash: true}});
    if (sent[0] && sent[0].destinationHash === hashToken(phone) && Date.now() - sent[0].createdAt.getTime() < RESEND_AFTER_MS) throw new HttpError(429, "RESEND_TOO_SOON", "Please wait a minute before requesting another code.");
    if (sent.length >= 5) throw new HttpError(429, "OTP_RATE_LIMIT", "Too many verification attempts. Try again later.");
    await assertOtpBudget(phone, ipHash);
    await db.otpChallenge.updateMany({where: {accountId: acc.id, purpose: "REGISTER_PHONE", consumedAt: null}, data: {expiresAt: new Date()}});
    const challengeId = await sendRegistrationPhoneOtp(acc.id, phone, x.channel, ipHash);
    return NextResponse.json({challengeId, whatsapp: phone, expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: RESEND_AFTER_MS / 1000}, {headers: {"Cache-Control": "no-store"}});
  } catch (e) { return failure(e); }
}
