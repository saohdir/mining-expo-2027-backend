# Client feedback, 23 December 2026

## What changed
| Area | Behaviour |
| --- | --- |
| Booths | Customers do nothing on the website to book. The floorplan, the exhibitors page and the account Booth tab send them to the booth PIC on WhatsApp or WeChat, after signing in with complete details; the public API never sends the contact to anyone else. |
| Booth availability | CMS → Floorplans → Public floor plan display (Super Admin, Operations): show company names, show only "Not available", or hide availability. When hidden, every booth looks the same and booth numbers are left out of the public exhibitor list. |
| Booth bookings | Staff record which customer has which booth in CMS → Booth bookings. Sales or Operations record it; Operations or Super Admin confirm it, in the same step when the deal is final. Only confirmed bookings appear on the customer's page. "Take booths back" undoes a confirmation. A company without an account is entered as "Booked by" on the floorplan. |
| Booth contract and invoice | Prepared outside the system and uploaded to the booking. The customer downloads them from the account page. |
| Registration | Four steps: full details, email code, WhatsApp code (by WhatsApp or SMS), password. Accounts created earlier complete missing details before their next registration. |
| Paid conferences | The customer chooses Midtrans (seat and QR pass confirmed automatically) or manual bank transfer. For a transfer the customer chats with the PIC on WhatsApp or WeChat; Finance uploads the invoice (CMS → Invoices) and verifies the transfer (CMS → Payments). Without a Midtrans key only the bank transfer is offered. |
| QR pass after a manual payment | When a transfer is verified in full, the seat is confirmed and the QR pass is created and announced by e-mail automatically. CMS → Registrations shows the pass of every conference seat: Waiting for payment, Missing or Issued. Operations and Super Admin can show, download or print the QR and issue a missing pass; they and Finance can send the e-mail again. The e-mail links to My pass and never contains the QR. All of this is refused until the payment is verified, and is recorded in the audit log. |
| PIC contacts | CMS → Exhibition → PIC contacts (Super Admin, Sales): one contact for booths and an optional one for conference payments, which falls back to the booth PIC. An empty field is hidden; with no channel at all visitors are sent to the contact form. |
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
The code needs two new migrations, so apply them before deploying. Each step stops on an error; read the output before the next one.

```
cd /opt/imdx/mining-expo-2027-backend && git fetch origin main
bash scripts/uat-apply-migrations.sh
```

The dry run must list only `20261224010000_gateway_payments` and `20261224020000_uploaded_documents` as pending. Then back up and apply:

```
cd /opt/imdx/mining-expo-2027-backend
B=/root/imdx-backups/before-gateway-$(date +%F-%H%M).dump
docker compose --env-file .env.uat -f deploy/compose.uat.yml exec -T postgres pg_dump -U imdx -d imdx_uat -Fc > "$B" && ls -lh "$B"
bash scripts/uat-apply-migrations.sh --apply --backup "$B"
bash scripts/deploy-uat.sh 2>&1 | tee /root/deploy-$(date +%F-%H%M).log
```

Pages already published from the CMS keep their old text. Old text may still describe quotations and booth requests. Review the affected pages in CMS → Pages & layout (home, exhibitors, visitors, terms, privacy, floorplan), or publish the new text page by page with `apply-site-content.ts --page=<page>`. Do not run it for all pages: it replaces edited content.

## Undo
Switch online payment off in CMS → Settings. To go back to the previous code, deploy the previous commit; the migrations only add two tables and two invoice columns and widen three checks, so the old code runs on the new schema. It does not show uploaded contracts and invoices; the files and records remain.

The Terms and Privacy texts were adjusted to match (version 1.1, draft) and still need the organizer's legal review.
