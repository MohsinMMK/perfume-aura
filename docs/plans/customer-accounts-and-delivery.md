# Plan: customer accounts, delivery addresses and order tracking

[BLOCKERS.md](../../BLOCKERS.md) lists what is open. This file holds the
contracts that Waves 2–4 build on. Delete it once the waves land and the owning
docs (Engineering, Commerce, Operations, Current state) carry these contracts.

## Owner decisions (2026-12-19)

- Google One Tap may create accounts (sign-up allowed). Do not set
  `oneTap({ disableSignUp: true })`. Google identities that Google has not
  verified are refused before any row is written
  (`user.validateUserInfo`).
- The address book replaces the single delivery profile: up to 10 addresses
  per customer, one of them the default.
- **Telangana first.** Deliver only to Telangana PIN codes until the owner
  registers for GST and approves a wider area. Ship through Shiprocket (its
  courier partners, by road) after it confirms alcohol-based perfume in
  writing. India Post is dropped.
- No GST registration for now. Payments go through Cashfree as an individual
  (or sole proprietor) into the owner's own bank account.
- Manual fulfilment comes first and an aggregator later. Courier webhooks are
  only hints: confirm each one through the tracking API before changing state.
- Every commerce and staff flag stays false. Sessions open PRs; the owner
  approves merges and any production migration.

## Status model

Order status and shipment status are separate tracks. Customers see these
labels only, never courier codes:

- Normal path: Order placed → Packed → Shipped → Out for delivery → Delivered.
- Exceptions: Delivery attempt failed, Returning to us, Cancelled, Return in
  progress.

| `shipment_status` | Set by | Customer sees |
|---|---|---|
| `pending` | System | Order placed |
| `packed` | Staff | Packed |
| `booked` (AWB assigned) | Staff | Packed |
| `shipped` (picked up) | Staff now, courier later | Shipped |
| `out_for_delivery` | Staff now, courier later | Out for delivery |
| `delivery_failed` | Staff now, courier later | Delivery attempt failed |
| `delivered` | Staff now, courier later | Delivered |
| `rto` | Staff or courier | Returning to us |
| `cancelled` | Staff, before dispatch | Cancelled |

Rules for the Ops capability under the `0017` trigger:
- Allowed order moves: confirmed→processing (packed),
  confirmed/processing→shipped, shipped→delivered, and
  shipped/delivered→returned.
- `out_for_delivery` and `delivery_failed` keep the order at `shipped`.
- An order must be marked shipped before delivered.
- Cancellation is allowed only before dispatch. Returns follow the existing
  7-day unopened rule.

## Schema contracts (`0021`)

### `storefront_customer_addresses` (Drizzle `storefrontCustomerAddresses`)

- **Owner:** `user_id` → `storefront_user`, on delete cascade.
- **Type:** `address_type` is `home`, `work` or `other`.
- **Phones:** `phone` must match `^\+91[6-9]\d{9}$`. The optional
  `alternate_phone` uses the same format and must differ from `phone`.
- **Address lines:** `address_line_1` (house/flat/building) and
  `address_line_2` (area/street/locality, NOT NULL).
- **Landmark:** optional. Store NULL, not an empty string.
- **Place:** `city`, `state_code` (two letters without `IN-`; codes from
  `indianStateCodes`, names in app code), `postal_code`
  (`^[1-9][0-9]{5}$`), and `country = 'IN'`.
- **Text limits:** recipient ≤160, address lines ≤240, landmark ≤160,
  city ≤120. Mirror them in zod.
- **One default per user:** a partial unique index enforces it (error 23505).
  To switch the default, clear the old one first, in the same transaction.
- **10-address limit:** a trigger raises 23514 on the 11th address.
  `user_id` cannot change (55000).
- **Backfill:** `0021` copied each profile once (production had none). The
  storefront still writes `storefront_customer_profile`, so W2-A must re-sync
  when reads switch.

### `shipments`

New columns:
- `tracking_url`: https only, ≤2048 characters.
- `packed_at`, `out_for_delivery_at` and `last_delivery_failure_at`.
- `delivery_failure_reason`: customer-safe text, ≤280 characters, and requires
  `last_delivery_failure_at`.

### `shipment_events` (Ops only)

- **Append-only:** UPDATE and DELETE raise 55000.
- **Link to the shipment:** a composite FK on `(shipment_id, order_id)`.
- **Source:** `source` is `manual`, `webhook` or `poll`.
- **Actor:** `actor_id` is required exactly when the source is `manual`.
- **Payload:** `raw_payload` only for webhook and poll events.
- **Timestamps:** `occurred_at` is required.
- **Deduplication:** a unique `idempotency_key`, ≤200 characters.

### Grants

- **Storefront:** read and write on addresses, read on shipments, and no access
  to `shipment_events`.
- **Ops:** read on addresses, and select and insert on `shipment_events`.

## Ops write path (from Wave 1)

- **Where the logic lives:**
  - `apps/ops/lib/commerce-fulfilment.ts`: pure rules (statuses, transitions,
    clearable and tracked sets, and `STAFF_VISIBLE_ORDER_EVENT_TYPES`).
  - `apps/ops/lib/commerce-shipments.ts`: writes (`applyShipmentUpdate`,
    `clearShipmentTracking`).
  - `apps/ops/lib/commerce-order-detail.ts`: reads.
  - The `commerce.ts` actions stay thin.
- **Stale saves:** every caller passes `expectedUpdatedAt`; stale saves are
  refused.
- **Blank fields:** a blank courier or AWB keeps the saved value. Clearing is a
  separate audited action, allowed only before shipping.
- **Audit:** every change writes `ops_audit_events` inside its transaction.
- **Event types:** new event types that staff should see by name must be added
  to the allow-list.

## Wave 2: three sessions

| Session | Owns |
|---|---|
| **W2-C telangana-delivery** (first) | Migration `0022` on `shipping_serviceability`: replace the `delhivery_enabled`/`india_post_enabled` booleans with one courier/provider value, and replace the fixed 3–7 day check with per-PIN minimum and maximum days. Ops bulk import of approved PINs from a CSV, which refuses any PIN whose state is not Telangana. The checkout serviceability query in `lib/checkout.ts`, a "We deliver within Telangana" notice, and a PIN check on the product and cart pages. Record the decision as `COM-ADR-035` and update the decision count in `scripts/verify-commerce-foundation.mjs`. Apply `0022` by hand on its own, like `0021`. **Status: implemented, PR open for owner review; `0022` not applied.** |
| **W2-B fulfilment-tracking** (parallel with W2-C) | The Ops buttons for packed, booked (AWB and tracking URL), shipped, out for delivery, delivery failed (with a reason), delivered and RTO. Each writes `shipment_events` and the order event. It also adds the new statuses to the transitions and to the Ops select. On the customer side: the order detail page and the `/order/[token]` timeline (`lib/customer-orders.ts`, `app/account/orders/[orderNumber]/**`, `app/order/**`). Shipped and delivered emails wait for SMTP. Built and in review: steps, own rider, link validation and the customer timeline; no migration. |
| **W2-A addresses-checkout** (after W2-C merges; both edit `lib/checkout.ts`) | `app/account/delivery/**`, the addresses API (replacing `app/api/account/delivery-profile/**`), `lib/customer-profile.ts`, the Indian state list and validators, `app/checkout/**`, `components/checkout-form*`, and the address input and snapshot parts of `lib/checkout.ts`. Also: a PIN-first form, the saved-address picker, and `landmark`, `state_code` and `alternate_phone` in the snapshot. Addresses outside Telangana may be saved but show "not deliverable yet" at checkout. Account deletion removes saved addresses. The `/checkout` budget is 233,500 bytes. |

Only W2-C needs a migration. Each session uses its own disposable loopback test
database, runs `pnpm check`, `pnpm test:integration` on a fresh database and
`git diff --check`, and stops at a PR.

## Telangana first: why and the rules

- **GST:** selling goods to another state requires GST registration from the
  first sale. Within Telangana the goods threshold is ₹20 lakh a year. So no
  order may ship outside Telangana until GST registration exists. A CA must
  confirm this for sales from our own website.
- **Transport:** deliveries within the state go by road, so the airline
  dangerous-goods limits on alcohol-based perfume do not apply. Couriers still
  set their own rules, so written acceptance is still required.
- **Serviceability source:** build the PIN list from the India Post All India
  Pincode Directory filtered by state = Telangana, not by the `50` prefix. Some
  border PINs changed state in 2014.
- **Widening later:** add PINs for the new area once GST is registered. No code
  change is needed after W2-C.

## Owner setup: Shiprocket

The owner fills every form. Agents never enter passwords, Aadhaar, PAN or bank
numbers. The account already exists (signed up 2026-12-19), with 0 of 3 setup
tasks done.

1. **KYC as Individual (no GST):** a webcam or app selfie, then Express KYC
   (Aadhaar OTP, linked to your phone) or Manual KYC (any two of Aadhaar, PAN,
   passport, voter ID, driving licence; 2–3 business days). GST is not asked
   for Individual KYC.
2. **Company details:** company name `Perfume Aura`, billing address, and bank
   account. Shiprocket lists the bank account in its basic checklist even
   though it is used for COD remittance. Verification takes 24–48 business
   hours. Use the owner's account.
3. **Pickup address:** the Kondapur store (PIN `500084`) unless parcels leave
   from elsewhere, with a contact person and phone.
4. **Wallet:** minimum recharge ₹500, in multiples of ₹100, by card, UPI or
   net banking. Shipping charges come out of the wallet. Do not turn on COD
   ("Unlock Future COD").
5. **Orders:** use "Add Order" by hand until Wave 3. Do not use "Connect My
   Store": our site is not a supported channel.
6. **Perfume confirmation:** Shiprocket's domestic list restricts flammable
   liquids "classified as Dangerous Goods for transport by Air" and calls itself
   indicative. Perfume is not named for domestic shipping. Ask support (Need
   Help → chat or ticket) in writing:
   - which partners carry alcohol-based perfume by surface within Telangana;
   - what packaging and declaration they need;
   - the per-parcel limits.
   Keep the reply as evidence.
7. **Hyperlocal (optional):** ask whether Shiprocket Quick serves `500084` for
   same-day Hyderabad delivery.
8. **API user (Wave 3):** Settings → API → Configure → Create an API user, with
   an email that is not the login email. Up to 4 are allowed. The token lasts
   240 hours. Its email and password go only in the root-owned VPS env as
   `SHIPROCKET_API_EMAIL` and `SHIPROCKET_API_PASSWORD`.

## Owner setup: Cashfree (receiving payments)

Do the website work below **before** submitting KYC: Cashfree reviews the live
site.

1. **Business type:** Individual (unregistered). If automated checks cannot
   confirm the business, Cashfree asks for two business proofs (Udyam, Shop &
   Establishment, municipal registration…) or marks it Unregistered. A free
   Udyam registration helps. GSTIN is optional. A one-time ₹199 KYC fee may
   apply without GST, refunded after ₹25,000 of volume within 180 days.
2. **KYC:** your PAN, Aadhaar (DigiLocker; must be linked to your phone), and
   the settlement bank account number and IFSC. The account must be in the
   owner's name. The docs neither confirm nor exclude a savings account, so ask.
   A penny test verifies it. Video KYC may be required, and it cannot be
   skipped. Activation takes 24–48 working hours.
3. **Website must show:**
   - the legal or registered business name (the owner's name for an
     Individual, with "Perfume Aura" as the trade name);
   - terms, privacy, about, and contact with an email and phone;
   - refund/returns, shipping and pricing pages.
   The terms and shipping pages are placeholders today (see BLOCKERS §3).
4. **Category:** pick the real category (perfume / fragrance retail). Cashfree
   prohibits "replicas or imitations of designer goods" (see BLOCKERS §3).
5. **After approval:**
   - Sandbox keys exist at once; production keys come after KYC.
   - Whitelist `perfumeaura.com`.
   - Enable UPI in Payment Gateway → Settings → Payment Methods. COD stays off.
   - Configure webhooks in Payment Gateway → Developers → Webhook
     Configuration.
   - Store keys and the webhook secret only in the root-owned VPS storefront
     env.
   - Verify every payment server-side, and run one small live payment.

## Wave 3: Shiprocket integration (after written perfume acceptance)

- **Adapter:** log in with the API user (`POST /v1/external/auth/login` on
  `apiv2.shiprocket.in`; Bearer token, cached and renewed before it expires),
  check serviceability (`GET /v1/external/courier/serviceability/` with pickup
  PIN, delivery PIN, weight and `cod=0`), create the order
  (`POST /v1/external/orders/create/adhoc`), assign the AWB, generate the
  label, request pickup and poll tracking. The help sheet gives a 240-hour token.
  Confirm every endpoint against apidocs.shiprocket.in before building.
- **Webhook endpoint:** store the raw payload, then re-check status through the
  tracking API.
- **Env names:** set `SHIPPING_PROVIDER`, `SHIPPING_WEBHOOK_TOKEN`, and either
  `SHIPROCKET_API_EMAIL` + `SHIPROCKET_API_PASSWORD`.
  Values go only in the root-owned VPS env.
- **Webhook setup:** Shiprocket Settings → API → Webhooks, pointing at our
  endpoint with `SHIPPING_WEBHOOK_TOKEN`.
- **PIN autofill:** suggestions from the India Post All India Pincode Directory
  (data.gov.in, GODL-India), in a lookup table (migration `0023`, applied on
  its own).
- **Customer emails:** notify customers on status changes once SMTP exists.

## Wave 4: owner activation gates

See [BLOCKERS.md](../../BLOCKERS.md), section 3.
