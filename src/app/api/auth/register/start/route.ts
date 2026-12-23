import {NextRequest, NextResponse} from "next/server";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {db} from "@/lib/db";
import {failure} from "@/lib/errors";
import {requireEnabled} from "@/lib/policy";
import {clientIpHash} from "@/lib/request-meta";
import {otpChannels} from "@/lib/app-settings";
import {HttpError} from "@/lib/errors";
import {assertSameOrigin} from "@/lib/customer-auth";
import {normalizePhone, SALUTATIONS} from "@/lib/participant";
import {assertOtpBudget, normalizeEmail, phoneOtpChannels, REGISTER_GENERIC, sendAlreadyRegisteredNotice, sendPasswordLink, sendRegistrationOtp, OTP_TTL_MS, RESEND_AFTER_MS} from "@/lib/customer-auth-flows";

const schema = z.object({
  salutation: z.enum(SALUTATIONS, {errorMap: () => ({message: "Choose Mr. or Ms./Mrs."})}),
  fullName: z.string().trim().min(2, "Enter your full name").max(120), jobTitle: z.string().trim().min(2, "Enter your job title").max(120),
  organization: z.string().trim().min(2, "Enter your company name").max(180),
  whatsapp: z.string().trim().max(30).transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) ctx.addIssue({code: "custom", message: "Enter a valid number, e.g. 0812 3456 7890 or +86 138 0013 8000"});
    return n ?? z.NEVER;
  }),
  email: z.string().trim().email("Enter a valid email address"),
  acceptTerms: z.literal(true, {errorMap: () => ({message: "Accept the Terms & Conditions"})}),
  acceptPrivacy: z.literal(true, {errorMap: () => ({message: "Accept the Privacy Policy"})}),
  termsVersion: z.string().max(40).default("v1.4-UAT"), website: z.string().max(0).optional()
}).strict();

/** Step 1 of 4: complete participant details → email OTP (registration only). Everything needed later for conferences and
 * booths is asked here (client feedback, Dec 2026). The response never reveals
 * whether the email is already registered: existing accounts receive an explanatory email instead of a code. */
export async function POST(req: NextRequest) {
  try {
    requireEnabled("registration");
    assertSameOrigin(req);
    const x = schema.parse(await req.json());
    if (!(await otpChannels()).email) throw new HttpError(503, "EMAIL_UNAVAILABLE", "Email verification is temporarily unavailable. Try again later.");
    const phoneCh = await phoneOtpChannels();
    if (!phoneCh.whatsapp && !phoneCh.sms) throw new HttpError(503, "PHONE_VERIFICATION_UNAVAILABLE", "WhatsApp number verification is temporarily unavailable. Try again later.");
    const details = {salutation: x.salutation, fullName: x.fullName, jobTitle: x.jobTitle, organization: x.organization};
    const email = normalizeEmail(x.email), ipHash = clientIpHash(req);
    await assertOtpBudget(email, ipHash);
    const generic = (challengeId: string) => NextResponse.json({message: REGISTER_GENERIC, challengeId, email, expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: RESEND_AFTER_MS / 1000}, {headers: {"Cache-Control": "no-store"}});
    let acc = await db.customerAccount.findFirst({where: {email}});
    if (acc?.passwordHash) { await sendAlreadyRegisteredNotice(email).catch(() => {}); return generic(randomUUID()); }
    if (acc && acc.status === "ACTIVE") { await sendPasswordLink(acc.id, email, ipHash).catch(() => {}); return generic(randomUUID()); } // legacy OTP-only account
    if (acc && ["SUSPENDED", "CLOSED"].includes(acc.status)) return generic(randomUUID());
    if (!acc) acc = await db.customerAccount.create({data: {email, termsVersion: x.termsVersion, termsAcceptedAt: new Date(),
      profile: {create: {...details, consentAt: new Date(), consentVersion: x.termsVersion}}}});
    else await db.customerAccount.update({where: {id: acc.id}, data: {termsVersion: x.termsVersion, termsAcceptedAt: new Date(), profile: {upsert: {update: details, create: {...details, consentAt: new Date(), consentVersion: x.termsVersion}}}}});
    const challengeId = await sendRegistrationOtp(acc.id, email, ipHash, x.whatsapp);
    await db.auditLog.create({data: {accountId: acc.id, action: "REGISTRATION_OTP_SENT", resourceType: "CustomerAccount", resourceId: acc.id}});
    return generic(challengeId);
  } catch (e) { return failure(e); }
}
