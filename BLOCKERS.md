# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases.

## 0. Owner decision: Telangana first (2026-12-19)

Deliver only within Telangana for now, through Shiprocket, with no GST
registration and Cashfree UPI settling to the owner's own bank account. No
order may ship outside Telangana until GST registration exists: a sale to
another state needs GST from the first sale. The rules and the owner setup
checklists for Shiprocket and Cashfree are in
[the plan](docs/plans/customer-accounts-and-delivery.md).

## 1. Next engineering work: Wave 2 (accounts and delivery)

Wave 1 has shipped: migration `0021` (applied to production on 2026-12-19),
Google sign-in hardening, the Ops order page, the courier/AWB fix and the
shipment audit. Wave 2 builds on it. The plan
and the schema contracts are in
[docs/plans/customer-accounts-and-delivery.md](docs/plans/customer-accounts-and-delivery.md).
Start W2-C and W2-B in parallel; start W2-A after W2-C merges (both edit
`lib/checkout.ts`):

- **W2-C telangana-delivery (first): in review, PR open.** Migration `0022`
  (courier `shiprocket`/`manual`, `state_code`, `district`, per-PIN 1–15
  days; India Post and Delhivery removed), the Ops CSV import and single-PIN
  form (Telangana only), the storefront PIN check and Telangana checkout gate,
  and `COM-ADR-035`. After merge the owner applies `0022` by hand and
  redeploys together (Operations). Production has no serviceable PINs, so
  checkout delivers nowhere until the Telangana list is imported.
- **W2-A addresses-checkout:** the address book on `/account/delivery`, a
  saved-address picker at checkout, landmark, state code and alternate phone in
  the order snapshot.
  - **Must re-sync addresses:** the storefront still writes
    `storefront_customer_profile`, and the `0021` backfill copied it only once.
    Re-sync, or move the backfill, in the same change that switches reads to
    `storefront_customer_addresses`.
- **W2-B fulfilment-tracking (built, in review; no migration):** Ops step
  buttons for packed, booked (AWB and https tracking link), shipped, out for
  delivery, delivery failed (with a reason), delivered and RTO, plus "Own
  rider". Each step writes `shipment_events`, the audit row and the order event
  in one transaction and refuses stale `expectedUpdatedAt`. Customers see a
  timeline and courier link on their order page and on `/order/[token]`.
  - **Emails wait for SMTP:** shipped and delivered emails are only queued in
    `notification_outbox` until customer SMTP exists.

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
- **Shiprocket:** sign up, finish individual KYC, add the pickup address and
  fund the wallet (checklist in the plan). Get written confirmation of which
  courier partners carry alcohol-based perfume by road within Telangana. That
  confirmation unlocks Wave 3: the Shiprocket API, webhooks, PIN autofill
  (migration `0023`) and status emails.
- **Cashfree:** sign up as an individual without GST, with PAN, Aadhaar and
  the settlement bank account (checklist in the plan). Confirm that a personal
  savings account is accepted.
- **Policy pages before Cashfree KYC:** drafts of terms, shipping, returns and
  privacy (Telangana-only) await the owner's review in the policy-pages PR.
  To publish them:
  - approve the text, and the open choices listed in that PR;
  - put `STOREFRONT_OPERATOR_LEGAL_NAME` (as on PAN) in the root-owned
    storefront env;
  - flip `STOREFRONT_POLICIES_PUBLISHED` to `true` in the compose file and
    deploy.
  Counsel and CA review are still advised.
- **Support mailbox:** `perfumeaura.com` has no MX record, so
  `support@perfumeaura.com` cannot receive mail. The policies, Cashfree and
  Google all use it. Set up receiving, for example Cloudflare Email Routing
  forwarding to the owner's inbox, before publishing the policies. This is a
  DNS change, so the owner must approve it.
- **"Inspired by" listings vs Cashfree:** Cashfree's prohibited list includes
  "replicas or imitations of designer goods". The live catalog lists
  `Inspired by <brand> <reference>` products (COM-ADR-031/033). Ask Cashfree in
  writing whether these are acceptable before submitting KYC, and decide on a
  fallback: rename them, or hide them during review. Rejection or settlement
  holds are the risk.
- **Delivery-area list:** build the Telangana PIN list with
  `pnpm --filter @perfume-aura/ops pincodes:telangana` from the India Post
  directory CSV, set each PIN's courier and day range, approve it and the
  pickup PIN, then import it in Ops → Commerce → Settings after `0022`.
- **Payments, legal and catalog:** Cashfree approval, India counsel, a CA's
  confirmation of Telangana-only selling without GST, delivery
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
perfume policies are unpublished. From 2026-12-19 web searches (snippets, not
full pages): Shiprocket individual KYC by Aadhaar OTP, its API endpoints and
token lifetime (sources disagree), Cashfree onboarding without GST and its
savings-account rule, Telangana's ₹20 lakh goods threshold, and Shiprocket
Quick and TGSRTC coverage in Hyderabad. On 2026-12-20 the Shiprocket and
Cashfree help pages were read in full. They leave open:
- whether a savings account is accepted;
- perfume on domestic routes;
- Cashfree's rule for "Inspired by" products.
Confirm these with the providers.
