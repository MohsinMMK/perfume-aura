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
- India Post is dropped for perfume. Ship with Delhivery or one aggregator, by
  surface, after the courier accepts perfume in writing.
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

## Wave 2: two parallel sessions

| Session | Owns |
|---|---|
| **W2-A addresses-checkout** | `app/account/delivery/**`, the addresses API (replacing `app/api/account/delivery-profile/**`), `lib/customer-profile.ts`, the Indian state list and validators, `app/checkout/**`, `components/checkout-form*`, and the address input and snapshot parts of `lib/checkout.ts`. Also: a PIN-first form, the saved-address picker, and `landmark`, `state_code` and `alternate_phone` in the snapshot. Account deletion removes saved addresses. The `/checkout` budget is 233,500 bytes. Update the Commerce docs and drop India Post. |
| **W2-B fulfilment-tracking** | The Ops buttons for packed, booked (AWB and tracking URL), shipped, out for delivery, delivery failed (with a reason), delivered and RTO. Each writes `shipment_events` and the order event. It also adds the new statuses to the transitions and to the Ops select. On the customer side: the order detail page and the `/order/[token]` timeline (`lib/customer-orders.ts`, `app/account/orders/[orderNumber]/**`, `app/order/**`). Shipped and delivered emails wait for SMTP. |

Neither session needs a migration. Each uses its own disposable loopback test
database, runs `pnpm check`, `pnpm test:integration` on a fresh database and
`git diff --check`, and stops at a PR.

## Wave 3: courier integration (after written courier acceptance)

- **Aggregator adapter** (Shiprocket, or Delhivery direct): serviceability,
  create shipment and AWB, label, pickup and tracking poll.
- **Webhook endpoint:** store the raw payload, then re-check status through the
  tracking API.
- **Env names:** set `SHIPPING_PROVIDER`, `SHIPPING_WEBHOOK_TOKEN`, and either
  `SHIPROCKET_API_EMAIL` + `SHIPROCKET_API_PASSWORD` or `DELHIVERY_API_TOKEN`.
  Values go only in the root-owned VPS env.
- **PIN autofill:** suggestions from the India Post All India Pincode Directory
  (data.gov.in, GODL-India), in a lookup table (migration `0022`).
- **Customer emails:** notify customers on status changes once SMTP exists.

## Wave 4: owner activation gates

See [BLOCKERS.md](../../BLOCKERS.md), section 3.
