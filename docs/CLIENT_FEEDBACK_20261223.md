# Client feedback, 23 December 2026

## What changed
| Area | Behaviour |
| --- | --- |
| Booths | No online booth request. The exhibitors page, the floorplan and the account Booth tab show the exhibition PIC with WhatsApp and WeChat, only to customers who are signed in with complete details. Other visitors are asked to sign in or register first and return to the booth they chose; the public API never sends them the contact. Name, number and ID are edited in CMS → Exhibition → Booth PIC contact (Super Admin, Sales); an empty field is hidden, and with both channels empty visitors are sent to the contact form. |
| Booth bookings | Staff record a booking for a customer account in CMS → Booth bookings, then continue with quotation, invoice, payment and assignment as before. A company without an account can be entered as "Booked by" on the floorplan. |
| Registration | Four steps: full details, email code, WhatsApp code (by WhatsApp or SMS), password. Accounts created earlier complete missing details before their next registration. |
| Paid conferences | The customer chooses Midtrans (seat and QR pass confirmed automatically) or manual bank transfer (confirmed by Finance). Without a Midtrans key only the bank transfer is offered. |

## Needed before use
- A Midtrans merchant account. Put the key in `.env.uat` on the server only, never in Git or chat: `MIDTRANS_SERVER_KEY`, and `MIDTRANS_IS_PRODUCTION=false` for sandbox.
- In the Midtrans dashboard, set the payment notification URL to `https://<domain>/api/payments/midtrans/notification`.
- The PIC name, WhatsApp number and WeChat ID in the CMS.
- A real email provider and a WhatsApp or SMS provider before public registration opens; new accounts cannot be completed without the second code.

Online payment can be switched off at any time in CMS → Settings. Payments already started are still recorded.

## Deploy to UAT
The code needs the new migration, so apply it before deploying. Each step stops on an error; read the output before the next one.

```
cd /opt/imdx/mining-expo-2027-backend && git fetch origin main
bash scripts/uat-apply-migrations.sh
```

The dry run must list only `20261224010000_gateway_payments` as pending. Then back up and apply:

```
cd /opt/imdx/mining-expo-2027-backend
B=/root/imdx-backups/before-gateway-$(date +%F-%H%M).dump
docker compose --env-file .env.uat -f deploy/compose.uat.yml exec -T postgres pg_dump -U imdx -d imdx_uat -Fc > "$B" && ls -lh "$B"
bash scripts/uat-apply-migrations.sh --apply --backup "$B"
bash scripts/deploy-uat.sh 2>&1 | tee /root/deploy-$(date +%F-%H%M).log
```

Pages already published from the CMS keep their old text. Review the affected pages in CMS → Pages & layout (home, exhibitors, visitors, terms, privacy, floorplan), or publish the new text page by page with `apply-site-content.ts --page=<page>`. Do not run it for all pages: it replaces edited content.

## Undo
Switch online payment off in CMS → Settings. To go back to the previous code, deploy the previous commit; the migration only adds a table and widens three checks, so the old code runs on the new schema.

The Terms and Privacy texts were adjusted to match (version 1.1, draft) and still need the organizer's legal review.
