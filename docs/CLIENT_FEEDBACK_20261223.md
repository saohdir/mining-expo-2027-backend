# Client feedback, 23 December 2026

## What changed
| Area | Behaviour |
| --- | --- |
| Booths | Customers do nothing on the website to book. The floorplan, the exhibitors page and the account Booth tab send them to the booth PIC on WhatsApp or WeChat, after signing in with complete details; the public API sends the contact without sign-in only for the Contact page. |
| Booth availability | CMS → Floorplans → Public floor plan display (Super Admin, Operations): show company names, show only "Not available", or hide availability. When hidden, every booth looks the same and booth numbers are left out of the public exhibitor list. |
| Booth bookings | Staff record which customer has which booth in CMS → Booth bookings. Sales or Operations record it; Operations or Super Admin confirm it, in the same step when the deal is final. Only confirmed bookings appear on the customer's page. "Take booths back" undoes a confirmation. A company without an account is entered as "Booked by" on the floorplan. |
| Booth contract and invoice | Prepared outside the system and uploaded to the booking by Finance, Sales, Operations or Super Admin. Only the customer who has the booth can download them from the account page. |
| Send us a message | The Contact page shows the booth PIC's WhatsApp and WeChat to everyone, without signing in. The floorplan and the exhibitors page still ask visitors to sign in or register first. The message form and the Lead inbox were removed; earlier messages stay in the database. The CRM connection, when used, now sends booth bookings (`CRM_SYNC_ENTITIES`). |
| Booth payment | Paid manually through the PIC. Finance or Super Admin marks a confirmed booking as paid, or as not paid again, with a reason (CMS → Booth bookings). The list shows Not paid yet or Paid; every change is in the audit log. |
| Booth staff passes | Optional, `ENABLE_EXHIBITOR_STAFF=true`. Once the booth is marked as paid, the exhibitor (account → Booth) or Operations / Super Admin (Booth bookings) invites each person by e-mail. The person accepts with an own account and gets an own exhibition QR pass. Booth bookings lists everyone with the pass status; Operations and Super Admin can show, download, print or issue the QR, send an open invitation again and remove a person. Marking the booth as not paid stops the passes at once; marking it as paid again gives the same people new passes. Taking the booths back or moving the booking to another status removes the staff for good. The rule "only after payment" is one constant: `STAFF_PASS_REQUIRES_PAYMENT` in `src/lib/booth-staff.ts`. |
| Registration | Four steps: full details, email code, WhatsApp code (by WhatsApp or SMS), password. Accounts created earlier complete missing details before their next registration. |
| Paid conferences | The customer chooses Midtrans (seat and QR pass confirmed automatically) or manual bank transfer. For a transfer the customer chats with the PIC on WhatsApp or WeChat; Finance uploads the invoice (CMS → Invoices) and verifies the transfer (CMS → Payments). Without a Midtrans key only the bank transfer is offered. |
| QR pass after a manual payment | When a transfer is verified in full, the seat is confirmed and the QR pass is created automatically and appears in My pass on the customer's page at once; an open page updates by itself. Passes are never sent by e-mail. CMS → Registrations shows the pass of every conference seat: Waiting for payment, Missing or Issued. Operations and Super Admin can show, download or print the QR and issue a missing pass. All of this is refused until the payment is verified, and is recorded in the audit log. |
| PIC contacts | CMS → Exhibition → PIC contacts (Super Admin, Sales): one contact for booths and an optional one for conference payments, which falls back to the booth PIC. An empty field is hidden; with no channel at all visitors are sent to the details on the Contact page. |
| Taxes and fees | Removed from the CMS. The invoice total is the amount on the uploaded file. Group discounts went with this screen. |
| Corrections | Removed from the CMS. A wrong invoice is replaced by uploading a new file (its number and total are locked once a payment is recorded); a wrongly verified transfer can be undone. Refund records stay. Midtrans refunds are made in the Midtrans dashboard. |
| CSV pre-registration | Removed: screen, endpoints and invitations. Badges, scheduled e-mails and reconciliation stay. |

Existing invoices, tax lines, corrections, invitations and audit records are kept.

## Needed before use
- A Midtrans merchant account. Put the key in `.env.uat` on the server only, never in Git or chat: `MIDTRANS_SERVER_KEY`, and `MIDTRANS_IS_PRODUCTION=false` for sandbox.
- In the Midtrans dashboard, set the payment notification URL to `https://<domain>/api/payments/midtrans/notification`.
- The PIC name, WhatsApp number and WeChat ID in the CMS (PIC contacts).
- A real email provider and a WhatsApp or SMS provider before public registration opens; new accounts cannot be completed without the second code.

Online payment can be switched off at any time in CMS → Settings. Payments already started are still recorded.

## Deploy to UAT
The code needs three new migrations, so apply them before deploying. Each step stops on an error; read the output before the next one.

```
cd /opt/imdx/mining-expo-2027-backend && git fetch origin main
bash scripts/uat-apply-migrations.sh
```

The dry run must list only `20261224010000_gateway_payments`, `20261224020000_uploaded_documents` and `20261224030000_booth_payment` as pending. Then back up and apply:

```
cd /opt/imdx/mining-expo-2027-backend
B=/root/imdx-backups/before-gateway-$(date +%F-%H%M).dump
docker compose --env-file .env.uat -f deploy/compose.uat.yml exec -T postgres pg_dump -U imdx -d imdx_uat -Fc > "$B" && ls -lh "$B"
bash scripts/uat-apply-migrations.sh --apply --backup "$B"
bash scripts/deploy-uat.sh 2>&1 | tee /root/deploy-$(date +%F-%H%M).log
```

After the deploy every existing booking starts as "Not paid yet". Finance marks the paid ones in CMS → Booth bookings. Booth staff who already accepted an invitation keep their pass until then: open the bookings that are not paid and remove their staff, or mark the booking as paid.

Booth staff passes need `ENABLE_EXHIBITOR_STAFF=true` in `.env.uat` (`EXHIBITOR_STAFF_LIMIT` sets how many people per booth, 5 if left out). Check the current value first; restart with the deploy script after a change:

```
grep -E "^(ENABLE_EXHIBITOR_STAFF|EXHIBITOR_STAFF_LIMIT)=" /opt/imdx/mining-expo-2027-backend/.env.uat
```

Pages already published from the CMS keep their old text. Old text may still describe quotations and booth requests. Review the affected pages in CMS → Pages & layout (home, exhibitors, visitors, terms, privacy, floorplan), or publish the new text page by page with `apply-site-content.ts --page=<page>`. Do not run it for all pages: it replaces edited content.

## Undo
Switch online payment off in CMS → Settings. To go back to the previous code, deploy the previous commit; the migrations only add two tables, two invoice columns and three booth booking columns and widen three checks, so the old code runs on the new schema. It does not show uploaded contracts and invoices; the files and records remain.

The Terms and Privacy texts were adjusted to match (version 1.1, draft) and still need the organizer's legal review.
