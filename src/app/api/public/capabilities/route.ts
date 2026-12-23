import {NextResponse} from "next/server";
import {otpChannels} from "@/lib/app-settings";
import {midtransAvailable} from "@/lib/midtrans";
import {policies} from "@/lib/policy";
import {smsAvailable} from "@/lib/sms";
import {whatsappOtpAvailable} from "@/lib/messaging";
export async function GET() {
  const c = await otpChannels().catch(() => ({email: false, sms: false}));
  const onlinePayment = policies.invoices() && await midtransAvailable().catch(() => false);
  return NextResponse.json({emailOtp: c.email && Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM), smsOtp: c.sms && smsAvailable(), whatsappOtp: whatsappOtpAvailable(),
    onlinePayment, manualTransferOnly: !onlinePayment, exhibitorStaff: policies.exhibitorStaff(), groupEnrollment: policies.groupEnrollment() && policies.registration(), feeEstimator: policies.feeEstimator(), environment: "UAT", sampleProviders: process.env.SMS_PROVIDER === "mailpit" || process.env.WHATSAPP_PROVIDER === "mailpit"}, {headers: {"Cache-Control": "no-store"}});
}
