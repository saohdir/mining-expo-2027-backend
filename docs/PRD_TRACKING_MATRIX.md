# IMDX 2027 — PRD v1.4 Requirement Tracking Matrix

**Baseline:** backend `main` 1039279 + PR #9 + PR #10 (branch `feat/prd14-completion`), frontend `main` 337e04c. **Date:** 8 Nov 2026.
**Evidence keys:** `E2E` = `tests/e2e/*.e2e.mjs` on real PostgreSQL (`scripts/e2e-local.sh`, CI job `e2e`); `BR` = Playwright browser test; `UT` = unit/static test; `CODE` = code read only.

| Status | Meaning |
| --- | --- |
| **VERIFIED** | COMPLETED & VERIFIED — implemented end-to-end and proven by an automated test listed |
| **UNVERIFIED** | IMPLEMENTED BUT UNVERIFIED — code exists end-to-end, no automated proof yet |
| **PARTIAL** | PARTIALLY IMPLEMENTED — key acceptance items missing |
| **NOT** | NOT IMPLEMENTED |
| **BROKEN** | BROKEN / REGRESSION |
| **BLOCKED** | BLOCKED by owner decision (D-xx) or access; fail-closed default kept |

UAT verification of all rows is **pending** (S0-01 DB migration state unknown). No row is UAT-accepted.

## Summary (updated per slice — see bottom changelog)

Snapshot 9 Nov 2026 (recounted from the rows below):

| Priority | VERIFIED | UNVERIFIED | PARTIAL | NOT |
| --- | --- | --- | --- | --- |
| P0 (140 rows) | 135 | 0 | 5 | 0 |
| P1/P2 (19 rows) | 17 | 1 | 1 | 0 |

Many PARTIAL P0 rows are blocked only by owner content/legal decisions (D-01/D-02/D-04/D-12) or need device/UAT evidence.

## A. Public website & content (FR-001–018, FR-024/027/030, FR-034–039)

Frontend is static HTML (`mining-expo-2027-demo`), English only, no CMS binding.

| FR | P | Status | Evidence | Gap / missing acceptance | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-001 | P0 | VERIFIED (CR-LANG-01: EN + 中文) | responsive nav, breadcrumb, **EN/ID language switch** (remembered; html lang; CMS serves ID layouts with EN fallback) (BR) | Indonesian copy of designed sections to be authored in Pages & layout (D-12) | D-12 | P0 (content) |
| FR-002 | P0 | VERIFIED | hero CTAs → /floorplan (exhibitor) and /account (visitor/conference); BR (frontend PR #1) | — | — | — |
| FR-003 | P0 | VERIFIED | `assets/platform.js` WIB countdown with ongoing/ended states; BR | — | — | — |
| FR-004 | P0 | PARTIAL | exhibition page lists 8 scope categories in order (checked) | wording vs source PDF must be confirmed by organizer (D-12) | D-12 | P0 (content) |
| FR-005 | P0 | PARTIAL | CMS partners/organizers with role + rights gate rendered on /partners when published (E2E + BR) | logos/approvals content | D-12 | P0 (content) |
| FR-006 | P0 | VERIFIED | `/conferences` + `/conferences/[slug]` (published only; date/fee/seats shown as "to be announced" until approved; description from CMS; JSON-LD; register link preselects programme) (E2E) | approved programme copy (D-12) | — | — |
| FR-007 | P0 | VERIFIED | exhibitor page → published floorplan + account request; no unapproved prices | — | — | — |
| FR-008 | P0 | VERIFIED | venue page names JIEXPO Kemayoran and links to Google Maps (checked in the-venue/index.html) | travel guidance text (D-12) | — | — |
| FR-009 | P0 | PARTIAL | CMS downloads (label, type, size, updated) rendered on /exhibitors (E2E + BR) | approved files | D-12 | P0 (content) |
| FR-010 | P0 | VERIFIED | changed 23 Dec 2026 (owner): "Send us a message" opens the PIC on WhatsApp / WeChat; form and lead inbox removed (E2E) | contact details content | — | — |
| FR-011 | P0 | VERIFIED (/zh URLs, hreflang, sitemap) | titles/descriptions per page **and per locale** via Pages & layout SEO, canonical, OpenGraph, JSON-LD (event + conferences), sitemap/robots | separate /id URLs + hreflang need approved ID copy; canonical domain at go-live (D-14) | D-12 | P0 (content) |
| FR-012 | P0 | PARTIAL | consent checkboxes required; privacy notice + registration/payment terms **v1.0 drafted (EN + 中文)** incl. UU PDP rights, retention, refunds; linked in every footer (noindex) | legal counsel review before public launch | D-12 | BLOCKED |
| FR-013 | P1 | VERIFIED | NEWS content (draft/published, date) rendered with pagination on /news (BR) | — | — | — |
| FR-014 | P1 | VERIFIED | `/api/public/exhibitors` approved names only, search + category, friendly empty state (E2E + BR) | — | — | — |
| FR-015 | P0 | VERIFIED | `/floorplan` public viewer (search, legend, list fallback, request CTA) — BR 360px; E2E public API | — | — | — |
| FR-016 | P1 | VERIFIED | GALLERY content with rights/alt gate rendered on /highlights (BR) | approved photos (D-12) | — | — |
| FR-017 | P1 | PARTIAL | partner/sponsor lead CTA preselects enquiry topic (BR) | package contents/prices (D-02) | — | — |
| FR-018 | P1 | VERIFIED (moved) | dated programmes on `/conferences`; the "Confirmed schedule" section on /programme/ was removed by owner change request CR-PROGRAMME (Nov 2026) | — | — | — |
| FR-024 | P0 | VERIFIED | removed with the contact form, 23 Dec 2026 (owner) | — | — | — |
| FR-027 | P0 | VERIFIED | honeypot + per-IP limits on OTP → 429 (E2E) | optional CAPTCHA | — | — |
| FR-030 | P1 | VERIFIED | removed with the contact form, 23 Dec 2026 (owner) | — | — | — |
| FR-034 | P0 | VERIFIED | event settings + content blocks + **Pages & layout builder** for every public page (order/hide sections, add blocks, SEO, draft/preview/publish/rollback) (E2E + BR) | — | — | — |
| FR-035 | P0 | VERIFIED | conferences + partners/scopes/downloads CRUD with draft/published (E2E) | — | — | — |
| FR-036 | P0 | VERIFIED | inbox removed, 23 Dec 2026 (owner); earlier records stay in the database | — | — | — |
| FR-037 | P0 | VERIFIED | `/api/admin/assets` image upload: magic/MIME check, WebP re-encode, alt + rights required, audited (E2E) | — | — | — |
| FR-038 | P0 | VERIFIED | drafts only via authenticated CMS API (preview); public API published only (E2E) | — | — | — |
| FR-039 | P1 | VERIFIED | news, exhibitor directory, gallery via content CMS | — | — | — |

## B. Accounts, identity & customer (FR-019/020/025/026/043/068–070/114–119/150/152, AT-057–061/086/089)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-019 | P0 | VERIFIED | E2E business-flow (customer sees own requests/invoices/assignment) | — | — | — |
| FR-020 | P0 | VERIFIED | `/api/health` MANUAL_TRANSFER_ONLY; E2E invoice/verify; no PSP code | — | — | — |
| FR-025 | P0 | VERIFIED | Zod `.strict()` everywhere; per-field issues rendered (contact form BR, OTP/booth E2E) | — | — | — |
| FR-026 | P0 | VERIFIED | consent literal(true) on booth/registration; E2E | — | — | — |
| FR-043 | P0 | VERIFIED | E2E anon booth request 401; all customer routes `customer()` | — | — | — |
| FR-068 | P0 | VERIFIED | **Amended by CR-AUTH-01**: email OTP verifies registration; sign-in with email + password; forgot/reset + legacy set-up (E2E + BR customer-password-auth) | SMS not used (D-04) | CR-AUTH-01 | — |
| FR-069 | P0 | VERIFIED | `/api/customer/me` owner-only; E2E foreign PDF/accept 403/404 | — | — | — |
| FR-070 | P0 | VERIFIED | profile name/company/job/country + verified email/phone; snapshots per booking unchanged by edits (E2E) | — | — | — |
| FR-114 | P0 | VERIFIED | E2E: one account → visitor + conference + booth | — | — | — |
| FR-115 | P0 | VERIFIED | **Amended by CR-AUTH-01**: OTP for registration only (hashed, single use, 5 min, 5 attempts, throttled, CMS switch); OTP sign-in endpoints return 410 | — | CR-AUTH-01 | — |
| FR-116 | P0 | VERIFIED | contact change: recent auth ≤15 min, OTP to NEW target, other sessions revoked, old email alerted (E2E AT-086) | trusted recovery when channel lost (manual via organizer) | D-04 | — |
| FR-117 | P0 | VERIFIED | account hub three journeys after OTP sign-in (BR) | — | — | — |
| FR-118 | P0 | VERIFIED | profile edits audited before/after; enrollment snapshots; customer timeline API (E2E) | — | — | — |
| FR-119 | P0 | VERIFIED | tabs + "Action needed" banners from server state (BR) | — | — | — |
| FR-150 | P0 | VERIFIED | consent version/time, export minimisation, access logs, data-request intake + resolution; **retention/purge rules engine** with minimums, dry run, daily worker run, audit (E2E, UT) | actual retention periods to be entered once D-13/D-10 approved (engine is off until then) | D-13 | — |
| FR-152 | P0 | VERIFIED | notification preference EMAIL/WHATSAPP (WhatsApp requires verified phone) (E2E) | automated WhatsApp sending: FR-158 (built, off) | — | — |
| AT-057 | — | VERIFIED | E2E safe return path + account intent restore (selected booth preselected after OTP) | — | — | — |

## C. Visitor & conference registration (FR-022/023/029/042/054/071–073/133/155)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-022 | P0 | VERIFIED | E2E cms-regression visitor → CONFIRMED + pass | — | — | — |
| FR-023 | P0 | VERIFIED | E2E auth-account: paid conference stays SUBMITTED on DP, CONFIRMED + passes on full payment, suspended on reversal (`CONFERENCE_ACCESS_ON_DP` opt-in) | — | D-02 | — |
| FR-029 | P0 | VERIFIED | registration/booth/lead return reference ids; status ≠ paid (BR + E2E) | — | — | — |
| FR-042 | P0 | VERIFIED | admissionMode FREE / MANUAL_INVOICE / TBA in public events; booths QUOTE_REQUIRED by workflow; no checkout (E2E) | prices (D-02) | — | — |
| FR-054 | P0 | VERIFIED | visitor free: no invoice/transfer created (E2E) | — | — | — |
| FR-071 | P0 | VERIFIED | duplicate per user/program 409 (E2E), serializable capacity | — | — | — |
| FR-072 | P0 | VERIFIED | confirmed conference → CONFERENCE pass + EXPO_ENTRY if none (E2E); session-zone pass when the programme has a zone (FR-157) | — | — | — |
| FR-073 | P0 | VERIFIED | no conference pass until full payment by default; DP does not grant (E2E) | — | D-08/D-09 | — |
| FR-133 | P0 | VERIFIED | published programme change alerts each active booking via outbox; snapshots retained (E2E) | — | — | — |
| FR-155 | P1 | VERIFIED | waitlist only when FULL, idempotent, manual release re-checks capacity (E2E) | — | — | — |

## D. Exhibitor booking & booth (FR-021/044/053/055/060–067/099–103/138–145)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-021 | P0 | VERIFIED | E2E booth request; stale plan 409 | — | — | — |
| FR-044 | P0 | VERIFIED | booth request review summary (units, area, no price until quotation, terms link); invoice shows DP/due | — | — | — |
| FR-053 | P0 | VERIFIED | E2E quote/accept/assign separated | — | — | — |
| FR-055 | P0 | VERIFIED | partial unique index + E2E double-assign 409, concurrent scans | — | — | — |
| FR-060 | P0 | VERIFIED | `/account/booth?unit=…` dedicated route keeps selection (E2E) | localized route with D-12 | — | — |
| FR-061 | P0 | VERIFIED | E2E (units, area, consent, notes) | zone preference field | — | P1 |
| FR-062 | P0 | VERIFIED | free-text m² (validateArea); FAQ no longer lists fixed presets | — | — | — |
| FR-063 | P0 | VERIFIED | E2E request stored + outbox BOOTH_REQUEST_RECEIVED | — | — | — |
| FR-064 | P0 | VERIFIED | E2E status/offer/hold/assign independent + audit | — | — | — |
| FR-065 | P0 | VERIFIED | E2E invoice must equal accepted quote | revision/void flow → FR-131 | — | — |
| FR-066 | P0 | VERIFIED | identical booth retry within 10 min returns same request (E2E); duplicate units 400; registrations dedupe | email acknowledgement includes reference (outbox) | — | — |
| FR-067 | P0 | VERIFIED | booths dataset: period (created/assigned), hall, zone, requested/offered/assigned m², payment columns (role-scoped) | — | — | — |
| FR-099 | P0 | VERIFIED | E2E assign requires reason; payment cannot assign | — | — | — |
| FR-100 | P0 | VERIFIED | DB partial unique index (migration #3) + E2E | — | — | — |
| FR-101 | P0 | VERIFIED | assign → 409 AREA_MISMATCH unless override reason; audited (E2E) | — | — | — |
| FR-102 | P0 | VERIFIED | E2E holds 1–168h, release, worker expiry (UT) | — | — | — |
| FR-103 | P0 | VERIFIED | public name only when active assignment approvedForPublic (public API) | logo rights (NFR-12) | D-12 | — |
| FR-138 | P0 | VERIFIED | account selector filters hall/zone/available/code + public viewer (BR) | — | — | — |
| FR-139 | P0 | VERIFIED | free decimal m² E2E (18, 9) | — | — | — |
| FR-140 | P0 | VERIFIED | snapshot + notification (E2E) | — | — | — |
| FR-141 | P0 | VERIFIED | E2E preference never reserves; revised offer accept | — | — | — |
| FR-142 | P0 | VERIFIED | E2E quote/hold/assign | — | — | — |
| FR-143 | P0 | VERIFIED | booth card requested/offered/assigned/invoice + timeline (`/api/customer/timeline`) | — | — | — |
| FR-145 | P0 | VERIFIED | E2E statuses, partial unique, rowVersion 409 | — | — | — |

## E. Floorplan (FR-090–098, 104–113, 144)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-090 | P0 | VERIFIED | E2E draft/publish/clone; one published index | rollback = clone archived (E2E clone) | — | — |
| FR-091 | P0 | VERIFIED | PNG/JPG/WebP + SVG (unsafe content rejected, rasterised server-side), PDF rejected with convert message, alt/rights gate (E2E + UT) | — | — | — |
| FR-092 | P0 | VERIFIED | BoothCategory CRUD (HEX, pattern, order), seeded purple/pink/blue; SVG pattern fills; E2E RBAC | WCAG contrast audit of custom colours | — | — |
| FR-093 | P0 | VERIFIED | draw/drag/resize handle (mouse + keyboard)/rotate/duplicate/snap/undo-redo (BR) | — | — | — |
| FR-094 | P0 | VERIFIED | code, categoryId, dimensionLabel, lengthM, widthM, auto area (editable), hall/zone, status, internal notes (E2E) | — | — | — |
| FR-095 | P0 | VERIFIED | out-of-canvas incl. rotation → 400, overlap warnings, duplicate codes 400 (E2E + UT) | — | — | — |
| FR-096 | P0 | VERIFIED | rowVersion 409 keeps local edits + "Load latest" prompt; opt-in 30 s autosave | — | — | — |
| FR-097 | P0 | VERIFIED | CSV export (formula-safe) / import into Unplaced tray; publish blocked until placed (E2E) | — | — | — |
| FR-098 | P0 | VERIFIED | clone + Align (scale/offset) + remap report by code; approved remap publish (E2E AT-081) | — | — | — |
| FR-104 | P0 | VERIFIED | zoom/pan buttons, drag pan, keyboard +/-, filters, request CTA (BR) | — | — | — |
| FR-105 | P0 | VERIFIED | AVAILABLE hatched + label; RESERVED no name; OCCUPIED approved name; BLOCKED neutral "Unavailable" | RESERVED-name setting toggle | — | P2 |
| FR-106 | P0 | VERIFIED | detail panel + "Request this area" → account (no promise) | prefill in account → Slice B | — | — |
| FR-107 | P0 | VERIFIED | `s-maxage=60`, no PII/internal notes (E2E asserts) | — | — | — |
| FR-108 | P0 | VERIFIED | UAT returns COMING_SOON / units [] | — | — | — |
| FR-109 | P0 | VERIFIED | each unit focusable button with name "A1, 15 by 24 metres, 360 square metres, occupied by …"; list table; keyboard zoom; reduced motion (BR) | screen-reader manual check | — | — |
| FR-110 | P0 | VERIFIED | directory boothNo derived from active approved assignments only (E2E) | — | — | — |
| FR-111 | P0 | VERIFIED | stats per status/category, m² and %, CSV (Viewer read-only) (E2E) | — | — | — |
| FR-112 | P0 | VERIFIED | audit diffs: units added/changed/removed, categories, align, CSV, publish+remap, area override | — | — | — |
| FR-113 | P2 | VERIFIED (flag-free, draft-only) | SVG element-ID unit import with dry run (E2E, UT) | PDF conversion, auto space-splitting not built | — | P2 |
| FR-144 | P0 | VERIFIED | see FR-090–098 | — | — | — |

## F. Invoice & manual payment (FR-045–051, 056, 057, 065, 123–132, 151)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-045 | P0 | VERIFIED | same-origin invoice detail + PDF; bank instructions only for issued invoices (E2E) | — | — | — |
| FR-046 | P0 | VERIFIED | E2E draft/issue unique number (InvoiceSequence) | tax config | D-01 | — |
| FR-047 | P0 | VERIFIED | E2E finance-controls: email share → InvoiceDelivery (masked), WhatsApp compose needs verified phone | WhatsApp compose positive path needs SMS-verified account (D-04) | — | — |
| FR-048 | P0 | VERIFIED | E2E Finance-only, dup reference flagged (AT-068) | evidence attachment → FR-128 | — | — |
| FR-049 | P0 | VERIFIED | E2E DP → PARTIALLY_PAID, full → PAID, overpay blocked | reversals → FR-131 | — | — |
| FR-050 | P0 | VERIFIED | receipt PDF only after Finance verification (409 before) (E2E) | approved template wording (D-01) | — | — |
| FR-051 | P0 | VERIFIED | E2E portal reflects server state | — | — | — |
| FR-056 | P0 | VERIFIED | E2E: cancel after DP → REFUND_PENDING; REFUND adjustment with payout reference → REFUNDED | refund eligibility policy | D-03 | — |
| FR-057 | P0 | VERIFIED | `ENABLE_INVOICES` + bank env gate; no PSP | — | — | — |
| FR-123 | P0 | VERIFIED | manual payment request persisted + CMS notification + outbox, idempotent (E2E AT-062) | — | — | — |
| FR-124 | P0 | VERIFIED | E2E notifications list + bulk read role-scoped | overdue alerts | — | — |
| FR-125 | P0 | VERIFIED | line items, DP, due date, numbering, PDF, revision chain (VOID + linked draft); **fees/taxes if configured** as labelled lines, recomputed on revision (E2E, UT) | rates/semantics to be entered once D-01 approved (none added until then) | D-01 | — |
| FR-126 | P0 | VERIFIED | `send` route + InvoiceDelivery + worker SENT/FAILED; ledger API deliveries | Business API (P2) | — | — |
| FR-127 | P0 | VERIFIED | bank details only on issued/payable invoices; drafts hidden; none after cancellation (E2E finance-controls) | approved bank data | D-01 | — |
| FR-128 | P0 | VERIFIED | `POST /api/customer/invoices/[id]/payment-proof` (magic-byte check, 5MB, AES-GCM private storage); E2E: proof keeps AWAITING_PAYMENT, Finance verifies via proofTransferId; Sales 403 on proof file | size/retention policy | D-10 | — |
| FR-129 | P0 | VERIFIED | E2E 0..N receipts incl. proof-linked receipts; `recomputeInvoice` in tx | — | — | — |
| FR-130 | P0 | VERIFIED | `customerPaymentState` (UT) + E2E states AWAITING/DP/PAID/REFUND_PENDING/REFUNDED; overdue flag | — | — | — |
| FR-131 | P0 | VERIFIED | `POST /api/admin/invoices/[id]/adjustments` REVERSAL/REFUND append-only; E2E AT-087 (original receipts kept, balance recomputed) | — | D-03 | — |
| FR-132 | P0 | VERIFIED | `FINANCE_APPROVAL_THRESHOLD_MINOR` (off by default); E2E: 202 pending, maker 403, Sales 403, second Finance approves | threshold value | D-11 | — |
| FR-151 | P0 | VERIFIED | CHANGED 2026-12-23 by client request: Midtrans for paid conferences (`src/lib/midtrans.ts`, `tests/e2e/online-payment.e2e.mjs`); booths stay manual | — | — | — |
| AT-069 | — | VERIFIED | E2E finance-controls | — | — | — |

## G. QR pass & admission (FR-058, 074–089, 134–137)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-058 | P0 | VERIFIED | E2E pass issued; scan only via admin API | — | — | — |
| FR-074 | P0 | VERIFIED | random token, hash lookup, AES-GCM sealed (code + E2E) | — | — | — |
| FR-075 | P0 | VERIFIED | E2E admission: reissue → old code REVOKED, new pass active; validity/entitlement/revocation fields | — | — | — |
| FR-076 | P0 | VERIFIED | passes API: QR + short code XXXXX-XXXXX (HMAC, hashed); account Download QR + print CSS; E2E scan by short code | browser print visual check | — | — |
| FR-077 | P0 | VERIFIED | invoice cancel revokes registration passes; reversal of full payment suspends conference access + revokes passes (E2E) | booth allocations flagged to Operations for explicit release | — | — |
| FR-078 | P1 | VERIFIED | `/api/customer/attendance` own history in WIB, no staff/gate data (E2E) | — | — | — |
| FR-079 | P1 | VERIFIED | changed 23 Dec 2026 (owner): passes are never e-mailed; they appear in My pass at once (E2E) | — | — | — |
| FR-080 | P0 | VERIFIED | `/admin/check-in/scanner` alias; E2E anon scan 401 | real device camera test (UAT) | — | — |
| FR-081 | P0 | VERIFIED | Gate + StaffGateAssignment; scan enforces gate/zone/assignment; E2E AT-076 (403, no admission, audited) | — | — | — |
| FR-082 | P0 | VERIFIED | E2E NOT_YET_VALID/INVALID/ALREADY | — | — | — |
| FR-083 | P0 | VERIFIED | PassScan per attempt; E2E concurrent → 1 admission | device meta | — | — |
| FR-084 | P0 | VERIFIED | scanner shows server decision text; accepted shows name/organization only (BR) | real-device check | — | — |
| FR-085 | P0 | VERIFIED | AdmissionPolicy per zone, default ONCE_PER_DAY; E2E re-entry counted as entry not unique | default sign-off | D-09 | — |
| FR-086 | P0 | VERIFIED | manual code same API; 15 invalid/10 min per staff → 429 (E2E) | — | — | — |
| FR-087 | P0 | VERIFIED | attendance API: accounts, registrations by type, valid holders, unique arrived, entries, rejected by reason, day/gate/zone filters (E2E) | — | — | — |
| FR-088 | P0 | VERIFIED | offline → "Connection unavailable — no entry decision", no admission (BR AT-088) | — | — | — |
| FR-089 | P0 | PARTIAL | E2E: forged token INVALID, revoked, unauthorized gate/staff, brute force 429, concurrent dual gate | screenshot reuse = same token (dedup by admission) documented; device tests | — | P1 |
| FR-134 | P0 | VERIFIED | see FR-080/081 | — | — | — |
| FR-135 | P0 | VERIFIED | name/accountId match in scan route | — | — | — |
| FR-136 | P0 | VERIFIED | atomic admission + lineage dedupe across reissue + reentry policy (E2E) | — | — | — |
| FR-137 | P0 | VERIFIED | `/api/admin/passes/[id]/revoke/reissue` + `/admin/check-in/settings` UI; E2E; customer notified via outbox | — | — | — |

## H. CMS administration & RBAC (FR-031, 033, 040, 052, 120, 147, 148, 153)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-033 | P0 | VERIFIED | E2E anon 401, scrypt, HttpOnly session | — | — | — |
| FR-040 | P0 | VERIFIED | every privileged write audited (status, invoice, ledger, floorplan publish/remap, pass revoke/reissue, gate denials, settings, staff); no admission-override path exists (fail-closed by design) | — | — | — |
| FR-052 | P0 | VERIFIED | E2E lists per role | — | — | — |
| FR-120 | P0 | VERIFIED | `/admin/customers` search + drill-down (registrations, booths, invoices) role-scoped (E2E) | — | — | — |
| FR-147 | P0 | VERIFIED | per-endpoint RBAC (all E2E suites); `/admin/staff` role/deactivate/reset with session revocation, last-Super-Admin guard; `/admin/settings` status (E2E) | field-level scope beyond role columns | — | — |
| FR-148 | P0 | VERIFIED | InternalNote (staff-only, audited, never in customer APIs — E2E) + before/after audit on transitions | — | — | — |
| FR-153 | P0 | VERIFIED | customer correction with reason (snapshots untouched), SA-only email correction forcing re-verification, duplicate registration cancel + pass revoke (E2E) | — | — | — |

## I. Reports, notifications & ops (FR-028, 031, 121, 122, 146, 149)

| FR | P | Status | Evidence | Gap | Dep | Prio |
| --- | --- | --- | --- | --- | --- | --- |
| FR-028 | P0 | VERIFIED | outbox + worker isolation (UT), save independent of email | — | — | — |
| FR-031 | P0 | VERIFIED | XLSX/PDF exports: inclusive WIB dates, type/status filters, ExportJob + audit, formula-safe (E2E AT-070/071) | async jobs for >2,000 rows (NFR-26) | — | — |
| PO-REQ prospects | — | VERIFIED | `/admin/prospects` + `/api/admin/reports/prospects` (JSON/XLSX): person-level visitor/conference/exhibitor list, attendance, summary charts, export of everyone registered, RBAC SA/Sales/Ops, audit (E2E `prospects.e2e.mjs`). Migration `20261116010000_marketing_consent` | — | — | — |
| FR-121 | P0 | VERIFIED | date basis created/confirmed/checkedIn, assigned, issued/paid; WIB inclusive; type/status/hall/zone filters; ExportJob (E2E) | amount filter | — | — |
| FR-122 | P0 | VERIFIED | role-scoped columns; background jobs ≤100k rows, encrypted private file, requester-only download, 24 h expiry, audited (E2E) | — | — | — |
| FR-146 | P0 | VERIFIED | outbox emails: OTP, request received, quote, invoice, payment verified/corrected, refund, booking cancelled, pass ready/revoked/reissued, programme change, contact change; retry/backoff (E2E outbox rows + worker) | delivery to real provider (UAT) | — | — |
| FR-149 | P0 | VERIFIED | `/api/admin/reports/kpi` presets today/7d/30d/month/custom/all, basis per KPI, unique people (E2E) | — | — | — |

| AT-070 | — | VERIFIED | E2E cms-admin (inclusive WIB day, exact rows) | — | — | — |
| AT-071 | — | VERIFIED | E2E cms-admin (XLSX cell escaped) | — | — | — |
| AT-072 | — | VERIFIED | E2E cms-admin (Viewer/Sales finance export 403) | — | — | — |
| AT-058 | — | VERIFIED | E2E one account visitor + conference (+ booth in business-flow) | — | — | — |
| AT-059 | — | VERIFIED (amended CR-AUTH-01) | registration OTP single-use, never creates a session | — | — | — |
| AT-060 | — | SUPERSEDED by CR-AUTH-01 | SMS OTP login removed | — | — | — |
| AT-CR1-01..12 | — | VERIFIED | `customer-password-auth.e2e.mjs` + browser: register/OTP/resend/expiry, password set/mismatch/weak, duplicate, login generic/throttle/CSRF/expiry/logout, forgot/reset invalid/expired/reused, legacy set-up, login with registration closed | — | — | — |
| AT-061 | — | VERIFIED | E2E brute force, reuse, rate limit, no enumeration | — | — | — |
| AT-062 | — | VERIFIED | E2E auth-account | — | — | — |
| AT-066 | — | VERIFIED | E2E auth-account | — | — | — |
| AT-088 | — | VERIFIED | BR ui-regression (offline fail-closed) | — | — | — |
| AT-084 | — | VERIFIED | BR/E2E server-derived dashboard state | — | — | — |
| AT-086 | — | VERIFIED | E2E auth-account | — | — | — |
| AT-063 | — | VERIFIED | E2E finance-controls (delivery history) | — | — | — |
| AT-064 | — | VERIFIED | E2E finance-controls | — | — | — |
| AT-087 | — | VERIFIED | E2E finance-controls | — | — | — |
| AT-075 | — | VERIFIED | E2E cms-regression concurrent scanners → 1 admission | — | — | — |
| AT-076 | — | VERIFIED | E2E admission | — | — | — |
| AT-081 | — | VERIFIED | E2E floorplan-editor remap | — | — | — |
| AT-082 | — | VERIFIED | E2E + BR (draft save, preview report, publish, clone rollback) | — | — | — |
| AT-091 | — | VERIFIED | BR 360px no horizontal scroll, zoom, list | real-device check | — | — |
| AT-092 | — | VERIFIED | COMING_SOON + "no booth available" notice | — | — | — |
| AT-077 | — | VERIFIED | expired / revoked / cancelled / unpaid conference pass → reason, no admission, no identity, attempt logged (`at077-pass-states.e2e.mjs`) | — | — | — |

## P1/P2 extensions (built behind flags, default off — see `docs/P1_P2_EXTENSIONS.md`)

| FR | Priority | Status | Evidence | Remaining / approval |
| --- | --- | --- | --- | --- |
| FR-157 | P1 | VERIFIED | session zones, zone pass, WRONG_ZONE at other gates, `bySession` report (E2E) | Operations defines session gates |
| FR-156 | P1 | VERIFIED (flag) | booth representative invites after booth payment, limit, own account + pass, pause/revoke, staff hand-over (E2E) | PO approves policy + `EXHIBITOR_STAFF_LIMIT` |
| FR-059 | P1 | REMOVED from portal (owner, 9 Nov 2026; flag off) | group delegate invitations, seat check on accept, group review + passes; configurable group-discount tiers as DISCOUNT invoice lines (E2E, UT) | discount rates set in Invoice Taxes & Fees when approved |
| FR-154 | P1 | VERIFIED (flag); CSV pre-registration REMOVED (owner, 23 Dec 2026) | badge PDF, scheduled mailouts with maker-checker, attendance reconciliation (E2E, UT) | — |
| FR-032 | P2 | VERIFIED (config) | signed CRM webhook via outbox, retry, idempotency (E2E, UT) | choose CRM + endpoint |
| FR-159 | P2 | VERIFIED (flag) | estimator from approved tariffs, read-only (E2E, UT) | D-02 tariffs |
| FR-158 | P2 | UNVERIFIED (flag) | WhatsApp template automation, consent re-check (UT, provider mocked) | D-05 provider account + approved template, live sandbox test; SMS automation waits for D-04 |
| FR-041 | P2 | VERIFIED (config) | `ACTIVE_EVENT_CODE`, edition create with setup clone, four-eyes page approval (E2E) | role approval for non-page content (news/partners) not covered |
| FR-017 | P1 | PARTIAL | see section A | D-02 packages |

## NFR (PRD v1.4 §8) — evidence

| NFR | Status | Evidence | Remaining / owner |
| --- | --- | --- | --- |
| NFR-01 Responsive | VERIFIED | all 13 public pages + /account at 360 px: no horizontal scroll (`public-quality.browser.mjs`); mobile flows in UI/floorplan browser tests | — |
| NFR-02 Accessibility | VERIFIED | axe-core WCAG 2.0/2.1/2.2 A+AA: 0 serious/critical on all 13 pages EN + 中文 and /account (`a11y-axe.browser.mjs`); AA brand orange #C2410C; lang/h1/alt/labels check | manual screen-reader pass recommended |
| NFR-03 Performance | VERIFIED (UAT) | Lighthouse on uat.imdx.tech: mobile perf 89–93, desktop 81–92, CLS ≤ 0.06, TBT 0 ms, SEO 100; static asset caching added | re-measure on the production domain/CDN |
| NFR-04 SEO | VERIFIED | per page/locale title+description, canonical, OG, JSON-LD, hreflang en/zh-Hans/x-default, sitemap with alternates | canonical domain switch at go-live |
| NFR-05 Security | VERIFIED | zod validation, rate limits, RBAC per endpoint, same-origin checks, upload sniffing/encryption, secrets only in env (E2E across suites) | external pentest before go-live |
| NFR-06 Data privacy | PARTIAL | consent version/time, restricted PII, data requests, retention engine (E2E) | privacy text + PDP review (D-12/D-13) |
| NFR-07 Reliability | VERIFIED | versioned additive SQL migrations + UAT runner, backup script, restore drill, ops status (E2E + local drill) | install cron on VPS, off-site copy |
| NFR-08 Availability | OPS | `/api/health?deep=1` for uptime monitoring | choose monitor + alert recipient |
| NFR-09 i18n | VERIFIED (CR-LANG-01) | EN + Simplified Chinese (/zh/), all designed texts/SEO translated, CMS zh layouts with EN fallback | — |
| NFR-10 Analytics | VERIFIED | trigger-maintained daily counters for all listed events, no PII columns (`analytics.e2e.mjs`) | — |
| NFR-11 Maintainability | VERIFIED | TypeScript strict, ESLint (next/core-web-vitals + typescript) 0 errors in CI, typecheck + unit + E2E in CI | — |
| NFR-12 Compliance | OWNER | rights gate on partner logos/assets, media credits | image/logo/legal permissions (D-12) |
| NFR-13 Payment security | VERIFIED | manual transfer verified by finance; Midtrans notifications are signature-checked and the status is read again from Midtrans; key only in the server environment (E2E) | — |
| NFR-14 Payment reliability | VERIFIED | idempotent requests, append-only ledger, outbox retries (E2E) | — |
| NFR-15 Transactional UX | VERIFIED | DP vs paid vs cancelled states in account/invoice UI (E2E + BR) | — |
| NFR-16 QR privacy | VERIFIED | opaque tokens, hash lookup, sealed render token, revoke/reissue, no PII on invalid scan (E2E, AT-077) | — |
| NFR-17 Gate reliability | VERIFIED | CMS-only scanner, atomic once/day, offline fail-closed, manual code fallback (E2E + BR) | device test (FR-089) |
| NFR-18 Account security | VERIFIED | password + OTP-for-registration, throttling, session separation (CR-AUTH-01 E2E) | — |
| NFR-19 Viewer performance | PARTIAL | 500-unit floorplan render in browser test | fps measurement on mid-range device |
| NFR-20 Data integrity | VERIFIED | partial unique indexes (one active assignment/hold, one published plan), atomic publish (E2E) | — |
| NFR-21 Upload security | VERIFIED | SVG sanitiser/rasterise, MIME + magic sniffing, size limits (E2E, UT) | — |
| NFR-22 Public privacy | VERIFIED | public endpoints return no PII/prices/notes (E2E) | — |
| NFR-23 OTP security | VERIFIED | hashed OTP, 5-min expiry, attempt cooldown, per destination/IP throttles, non-enumerating (E2E) | — |
| NFR-24 Admin financial security | VERIFIED | role scopes, maker-checker threshold, immutable ledger, versioned invoices, audited exports (E2E) | D-11 threshold value |
| NFR-25 Report accuracy | VERIFIED | WIB day semantics, unique registrants vs attendees vs entries (E2E) | — |
| NFR-26 Export performance | VERIFIED | 100k-row XLSX export in 8.2 s, peak RSS 397 MB (`scripts/perf/export-load-test.ts`); queued jobs, private expiring downloads, formula-safe cells | — |
| NFR-27 Data consistency | VERIFIED | serializable transactions, idempotency keys on critical writes (E2E) | — |
| NFR-28 Personal data | PARTIAL | consent version, encrypted private files, retention engine | PDP legal review, breach procedure (D-13) |
| NFR-29 Backups & observability | VERIFIED | backup + restore drill scripts, worker heartbeat, outbox/finance alerts (E2E) | schedule on VPS, alert channel |
| NFR-30 Mobile scanner | PARTIAL | camera + manual fallback in CMS scanner (BR desktop) | Android Chrome / iOS Safari device test |
| NFR-31 Customer experience | VERIFIED | login before intent, return URL keeps programme/booth (AT-057 E2E + BR) | — |
| NFR-32 Owner approval gates | VERIFIED | flags default off; bank, prices, tax, retention only via approved config | owner approvals |

## Blocked by owner decisions (fail-closed defaults in code)
D-01 bank/tax (FR-046/125/127), D-02 prices/DP (FR-042/044), D-03 refund (FR-056/131 payout), D-04 SMS provider (FR-068/AT-060), D-05 WhatsApp API (FR-158), D-09 reentry default (FR-085), D-10 proof policy (FR-128 size/retention), D-11 maker-checker threshold (FR-132), D-12 legal/content (FR-012/005/009), D-13 retention (FR-150), D-14 hosting.

## Changelog
- 2026-11-08 initial matrix from code + E2E (PR #9, #10).
- Slice F (finance controls): FR-047/056/126/128/130/131/132, AT-063/064/069/087 → VERIFIED. Migration `20261109010000_finance_controls` (additive).
- Slice G (admission): FR-075/076/080/081/085/086/087/134/136/137, AT-075/076 → VERIFIED. Migration `20261109020000_admission_controls`. **Operational note:** after deploy, Operations must create gates and assign CHECKIN_STAFF before scanning.
- Slice E (floorplan): FR-015/092/094–098/101/103–107/109/111/112/144, AT-081/082/091/092 → VERIFIED; FR-091/093 PARTIAL. Migration `20261109030000_floorplan_editor`. Nginx routes `/floorplan` to the app.
- Slice B/C (account & conference): FR-023/066/072/073/077/116/118/123/143, AT-057/058/059/061/062/066/086 → VERIFIED. Migration `20261109040000_account_security`. New env: `OTP_IP_LIMIT_PER_HOUR` (60), `OTP_DESTINATION_LIMIT_PER_HOUR` (5), `CONFERENCE_ACCESS_ON_DP` (false).
- Slice H/I/A (CMS admin, reports, leads, content): FR-024/027/030/031/035/036/038/067/120/121/147/148/153, AT-070/071/072 → VERIFIED; FR-005/009/010/034/122 PARTIAL. Migration `20261109050000_cms_admin`.
- Frontend PR saohdir/mining-expo-2027-demo#1: FR-002/003/007/010/062 → VERIFIED; FR-005/009/012 PARTIAL (content/legal).
- Technical completion: FR-013/014/016/018/025/029/039/078/079/084/088/091/093/110/117/119/122/149/152/155, AT-084/088 → VERIFIED. Migration `20261109060000_engagement`. Worker now also runs background exports (compose: worker mounts `private_data`).
- Governance batch: FR-034/037/042/044/045/050/060/070/115/133/138/146 → VERIFIED; FR-001/006/011/125/150 PARTIAL (owner content/policy). Migration `20261109070000_governance`.
- CR-AUTH-01 (approved change request): customer sign-in moved from passwordless OTP to email + password; OTP only for registration. See `docs/CR-AUTH-01_CUSTOMER_PASSWORD_AUTH.md`. Migration `20261110010000_customer_password_auth`.
- CMS Pages & layout builder (FR-034/038, NFR-04 SEO per page): `docs/CMS_PAGE_BUILDER.md`. Migration `20261110020000_page_builder`.
- Public conference pages (FR-006) and EN/ID language switch (FR-001/NFR-09 infrastructure).
- CMS field editing (designed-section text/links/images + header/footer), NFR-10 analytics, NFR-07/29 backups/drill/ops status, NFR-01/02 public quality test; NFR table added. Migration `20261112010000_analytics` (additive).
- Remaining technical P0 (branch `feat/prd14-p0-remaining`): AT-077 E2E; FR-125 configured taxes/fees; FR-150 retention engine → VERIFIED (values still owner decisions D-01/D-13, engines off until saved). Migration `20261111010000_p0_remaining` (additive).
- P1/P2 extensions (branch `feat/prd14-p1-p2`): FR-157/156/059/154/113/032/159/158/041 built behind flags (default off). Migration `20261110030000_p1_p2_extensions` (additive). See `docs/P1_P2_EXTENSIONS.md`.
- 2026-11-09 PO request: prospect report (next-edition follow-up) with separate future-contact consent; customer portal journeys redesign + CMS visual refresh. Migration `20261116010000_marketing_consent` (additive).
- 2026-11-09 owner decision: future-contact checkbox removed — the prospect report includes everyone who registered (columns `futureContactOptIn/At` stay unused); FR-059 group delegate registration removed from the customer portal and disabled (`ENABLE_GROUP_ENROLLMENT=false`).
- 2026-11-09 owner request: several live floors with Active/Inactive (customers see active only), "booked by" per booth (portal bookings + manual entries), split/merge booth area on a live floor, new versions replace only their own floor; dashboard cards link to their lists. Migration `20261117010000_floor_activation` (additive + drops `Floorplan_one_published_per_event`). E2E `floors.e2e.mjs`, UT `booth-split.test.ts`.
- 2026-11-09 CR-PROGRAMME (owner change request): programme pages `/programme/<slug>/` (EN + 中文) from CMS → Programme Pages (`ProgrammeItem` + translations + revisions, migration `20261118010000_programme_items`), 3-per-page pagination, three ICEE reference programmes (IDs 4, 3, 2; drafts pending owner approval), "Confirmed schedule" and "See all published programmes" removed, nginx route with real 404. Docs: `PROGRAMME_PAGE_CHANGELOG.md`, `PROGRAMME_CONTENT_SOURCES.md`, `PROGRAMME_QA_REPORT.md`. This does not complete the PRD — open items stay as listed above.
- 2026-11-09 Partners page: "Organizer & Partners" + "Media Partners" logo cards from CMS (Website Content → Organizers / Media partners), sponsorship sections removed.
- 2026-11-10 owner batch: navbar (Exhibition Scope + Networking Reception removed, Programme → Conferences, Event Highlight, Booth Reservation → /floorplan, Visitor Registration → /floorplan when signed out / account visitor tab when signed in — static site and app navbar), sign-in/registration as popup (website popup via `/account?embed=1`, `/account` as dialog, Admin CMS link removed, framing limited to same origin), home conference cards = programme cards with pagination (`?conf=`), news "Read article" + swipe, contact form and "Latest news" removed, **Event Highlight gallery** (years, photo/video upload with compression — sharp / ffmpeg worker, 12 per page, lightbox; migration `20261119010000_event_gallery`; media volume). Docs: `EVENT_GALLERY.md`, `VPS_RUNBOOK_20261115.md`.
- 2026-12-23 client feedback, second round (owner change request, replaces the rows above where they differ): FR-044/065/141 booth offer and quotation acceptance → staff-recorded bookings confirmed by Operations; FR-125 generated invoices, taxes/fees and revisions → uploaded invoices; FR-154 CSV pre-registration removed. Migration `20261224020000_uploaded_documents` (additive). Details in `CLIENT_FEEDBACK_20261223.md`; E2E `business-flow`, `booth-booking.browser`.
- 2026-12-23 QR pass hand-over (owner request): staff view, download, e-mail and issue the pass of a paid conference seat in CMS → Registrations; no migration. E2E `conference-pass.browser`, UT `conference-pass`.
