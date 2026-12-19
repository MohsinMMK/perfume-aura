# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases.

## 1. Next engineering work: Wave 2 (accounts and delivery)

Wave 1 has shipped: migration `0021` (applied to production on 2026-12-19),
Google sign-in hardening, the Ops order page, the courier/AWB fix and the
shipment audit. Wave 2 builds on it. The plan
and the schema contracts are in
[docs/plans/customer-accounts-and-delivery.md](docs/plans/customer-accounts-and-delivery.md).
Run Wave 2 as two parallel sessions that touch no shared files:

- **W2-A addresses-checkout:** the address book on `/account/delivery`, a
  saved-address picker at checkout, landmark, state code and alternate phone in
  the order snapshot, and India Post removed from checkout serviceability.
  - **Must re-sync addresses:** the storefront still writes
    `storefront_customer_profile`, and the `0021` backfill copied it only once.
    Re-sync, or move the backfill, in the same change that switches reads to
    `storefront_customer_addresses`.
- **W2-B fulfilment-tracking:** Ops actions for packed, booked (with AWB and
  tracking link), shipped, out for delivery, delivery failed, delivered and RTO.
  Each one writes `shipment_events`. Customers get a timeline and a courier link
  on their order page and on `/order/[token]`.
  - **New statuses:** `packed`, `out_for_delivery` and `delivery_failed` exist,
    but only as self-only transitions, and Ops does not offer them yet.
  - **Stale saves:** every caller of the write path must pass
    `expectedUpdatedAt`.

## 2. Engineering defects to fix before accounts or checkout open

- **Rate limiting:** customer auth has no trusted client IP
  (`advanced.ipAddress`), so Better Auth puts every visitor in one shared
  rate-limit bucket per path. Password sign-in is limited to 5 a minute across
  the whole site.
- **Checkout stock:** storefront checkout still assumes 50% oil and finished
  stock. Align it with series shares and make-at-sale (see
  [Engineering](docs/ENGINEERING.md)).
- **Test isolation:** `packages/db/src/sale-workflows.integration.test.ts`
  reuses fixed invoice numbers, so `pnpm test:integration` passes only on a
  freshly migrated database.
- **Hardening:** `shipments.order_id` has no unique constraint. Writers lock the
  order row first, so a schema-level guarantee is optional.
- **One Tap notice:** Google's One Tap pop-up cannot show the Terms and Privacy
  line. Only the sign-in page and the fallback panel can.

## 3. Owner-only gates (an agent cannot do these)

- **Google Cloud:** add `https://perfumeaura.com` to Authorized JavaScript
  origins for project `perfume-aura-signin`, then publish the consent screen.
  It is still in testing mode. No real Google sign-in has been tested yet.
- **SMTP:** provide `CUSTOMER_SMTP_*` in the root-owned VPS storefront env.
  It is needed for verification, reset and order emails.
- **Courier:** get written confirmation from Delhivery or one aggregator
  (Shiprocket) that it carries alcohol-based perfume by surface. India Post is
  dropped. That confirmation unlocks Wave 3: webhooks, PIN autofill
  (migration `0022`) and status emails.
- **Payments, legal and catalog:** Cashfree, India counsel, CA/tax/delivery
  policies, catalog facts and media, telemetry and maintenance settings, and
  acceptance of privacy and account deletion. DPDP Rules phase in around
  May 2027.
- **Ops security:** sign in to Ops and enroll TOTP, then prove staff denial.
- **Backups:** make a copy of the pgBackRest backups and the cipher passphrase
  outside the VPS.
- **Neon (optional):** delete the unused Neon project. Nothing uses it.
- **Hostinger:** renew or retire the expired Business plan before
  **2027-01-01**. It holds unrelated sites, and Perfume Aura no longer depends
  on it.
- **Automated database release:** install it on the VPS and set
  `VPS_DATABASE_AUTO_RELEASE_ENABLED` (see [Operations](docs/OPERATIONS.md)).
  Until then, every migration is applied by hand.
- **Scent tags:** review the live tags. 44 scents have no wearer and 43 have no
  guide tags.
- **Launch:** release flags open one at a time, only after explicit launch
  approval. All of them stay false until then.

## 4. Unverified research

DPDP breach-report timing, India Post's handling of flammables and the exact
marketplace address fields came from memory, not fetched sources. Courier
perfume policies are unpublished. Confirm them before relying on them.
