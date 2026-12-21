# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases; [Operations](docs/OPERATIONS.md#delivery-and-payment-providers)
owns the provider checklists.

**Where things stand (2026-12-21):** both sites are live with every commerce
and staff flag off. Checkout, Cashfree UPI, order tracking and the Ops
fulfilment steps are built. Nobody can buy yet. That waits on owner KYC with
the providers, the Telangana PIN list, the catalog and SMTP, then on launch
approval.

## 1. Owner: do next, in this order

Agents never enter passwords, OTPs, Aadhaar, PAN or bank details, recharge
wallets or submit KYC. These steps are yours.

1. **Test the support inbox.** From any account except the business Gmail,
   email `support@perfumeaura.com`. The message should arrive in the business
   Gmail and show in Cloudflare → Email Routing → Activity log.
2. **Shiprocket:** Domestic KYC (no-GST path), company details and bank,
   pickup address (Kondapur `500084`), wallet of at least ₹500.
3. **Shiprocket, in writing:** ask which partners carry alcohol-based perfume
   by road within Telangana, with packaging and limits. The reply unlocks the
   integration (§3).
4. **Telangana PIN list:** run `pnpm --filter @perfume-aura/ops
   pincodes:telangana` on the India Post directory CSV, set each PIN's courier
   and 1–15 day range, approve it, then import it in Ops → Commerce →
   Settings. Until then checkout delivers nowhere.
5. **Policy pages** (Cashfree reviews the live site, so do this before Cashfree
   KYC): put `STOREFRONT_OPERATOR_LEGAL_NAME` (as on PAN) in the root-owned
   storefront env, then set `STOREFRONT_POLICIES_PUBLISHED=true` and deploy.
   The shipping page says 1 to 15 business days by PIN code; keep every PIN's
   range inside that.
6. **Cashfree, in writing:** ask whether `Inspired by <brand>` listings are
   acceptable (its prohibited list names "replicas or imitations of designer
   goods") and whether a savings account can receive settlements. Decide on a
   fallback (rename or hide those listings during review).
7. **Cashfree KYC:** PAN, signatory, beneficial owner, place of business, two
   business proofs (Udyam is free), then the bank account and submit.
8. **Google sign-in:** add `https://perfumeaura.com` to Authorized JavaScript
   origins for project `perfume-aura-signin` and publish the consent screen.
   No real Google sign-in has been tested.
9. **Outgoing email:** pick an SMTP provider (§2 "SMTP is locked to
   Hostinger"), then set `CUSTOMER_SMTP_*` and the Ops `SMTP_*`.

## 2. Provider status (read in Chrome, 2026-12-21)

| Provider | State | What is left |
|---|---|---|
| Shiprocket | Account on Lite plan; company name and website set | KYC not started, no pickup address, wallet ₹0, no API user, brand name and logo empty |
| Cashfree | Business details and website done; "Product Activation Pending" | KYC not started (PAN first), bank account locked until KYC |
| Google OAuth | Project exists; consent screen in testing | Origin and publishing (§1.8) |
| Mail receive | Cloudflare Email Routing on: only `support@` forwards to the business Gmail, catch-all drops | Configured, **not yet tested** (§1.1) |
| Mail send | None. DMARC is `p=reject`, SPF covers only Cloudflare routing | Provider choice, SPF merge and DKIM |

## 3. Engineering: next work

Fixes that need no owner input, in order:

- **Checkout totals:** checkout shows only the subtotal. The policy pages
  promise the delivery charge and total before payment, and the PIN's
  estimate is shown only by the product and cart PIN check.
- **W2-A checkout and account rebuild:** follow the
  [cart, checkout and account reference](docs/REFERENCE.md#cart-checkout-and-account-reference).
  - **Checkout:** a focused `/checkout` layout with a summary column, and the
    PIN filling district and state from `shipping_serviceability`.
  - **Addresses:** the address book on `/account/delivery`, a saved-address
    picker at checkout, and landmark, state code and alternate phone in the
    order snapshot.
  - **Orders:** the shipment timeline on account orders.
  - **Dependencies:** none needed: zod 4, `packages/ui` (field, native-select,
    sheet, accordion), Better Auth's bundled email-OTP plugin if code sign-in
    is wanted, and the Cashfree SDK. Free, MIT and React 19-ready if wanted:
    `react-hook-form` with `@hookform/resolvers` (supports zod 4),
    `libphonenumber-js` and `input-otp`. Address suggestions need a paid
    Places key, so skip them.
  - **Profile sync:** the storefront still writes
    `storefront_customer_profile`, and the `0021` backfill copied it once:
    re-sync, or move the backfill, in the same change that switches reads to
    `storefront_customer_addresses`.
- **Ops order handling:** an alert for new paid orders; paid/unpaid filters and
  paging on the order list (it stops at 100); cancelling a paid order (needs a
  migration: the database blocks Ops from cancelling); restock when a return is
  received or a parcel returns to origin; allow packing and shipping after a
  partial refund.
- **Audit trail gaps:** refunds, invoice voids and cost/retail price changes
  record no actor.
- **Notification outbox:** invalid messages retry every 24 hours forever.
  Close them out instead.
- **Shiprocket integration (after the written perfume answer):** see
  [Operations](docs/OPERATIONS.md#delivery-and-payment-providers).

Owner decisions that block code:

- **No-GST tax setting cannot open checkout (launch-critical).** Ops,
  storefront checkout and the database function
  (`0017_storefront_sale_settlement.sql:1314`) all require
  `prices_include_approved_tax`. The no-GST value
  `no_tax_collected_owner_approved` would need a migration plus a CA's
  confirmation of no-GST selling. Do not tick "GST-inclusive" to get past it.
- **SMTP is locked to Hostinger:** customer mail and Ops mail accept only
  `smtp.hostinger.com:465` (`customer-mail.ts`, `apps/ops/lib/mail.ts`).
  Once the owner picks a provider, swap that allowlist and merge the
  provider's SPF and DKIM into DNS.
- **Checkout subdomain (asked for, not built):**
  - **The conflict:** a `checkout.perfumeaura.com` that runs checkout would
    need the session and cart cookies on `.perfumeaura.com`. They would then
    also reach `app.perfumeaura.com`, which breaks the storefront/Ops cookie
    separation in AGENTS.md. It would also need DNS, Caddy, CSP, the Google
    origin, the Cashfree domain and the deploy verifier changed, for no speed
    gain.
  - **The cheap option:** `checkout.` as a permanent redirect to `/checkout`.
  - **Decision:** owner, before any DNS change.
- **Payment time limit:** env and docs say 20 minutes, the code uses 15 and 40
  (`cashfree.ts:6`, `checkout.ts:200-201`). Decide which is right.
- **Repository is public.** CURRENT_STATE publishes the VPS and Tailscale IPs,
  the SSH alias and env paths. Decide whether to make the repository private or
  remove those details.

Defects to fix before accounts or checkout open:

- **Checkout stock:** checkout still assumes 50% oil and finished stock
  (`0017`). Align it with series shares and make-at-sale (see
  [Engineering](docs/ENGINEERING.md)).
- **Refunds (unverified):** a second partial refund that completes the total
  probably cannot move the order to `refunded`. Add an integration test first.
- **Test isolation:** `packages/db/src/sale-workflows.integration.test.ts`
  reuses fixed invoice numbers, so `pnpm test:integration` passes only on a
  freshly migrated database.
- **Hardening:** `shipments.order_id` has no unique constraint (writers lock
  the order row first). HSTS lacks `includeSubDomains`; both CSPs allow inline
  scripts; deploy secrets are repository secrets, not a `production`
  environment.
- **One Tap notice:** Google's One Tap pop-up cannot show the Terms and Privacy
  line. Only the sign-in page and the fallback panel can.

## 4. Owner, not launch-critical

- **Hostinger:** renew or retire the Business plan before **2027-01-01**. It
  holds unrelated sites (including khanect.com, which may frame the storefront
  homepage); Perfume Aura no longer depends on it.
- **Backups:** copy the pgBackRest backups and the cipher passphrase off the
  VPS. No runbook yet covers rebuilding the VPS itself.
- **Ops security:** sign in to Ops and enroll TOTP, then prove staff denial.
- **Automated database release:** install it on the VPS and set
  `VPS_DATABASE_AUTO_RELEASE_ENABLED`. Until then every migration is applied
  by hand.
- **Legal:** India counsel and a CA must review the Telangana-only, no-GST
  policies. The 2026-08-20 counsel packet predates COM-ADR-035 (it still says
  Delhivery, India Post and 3–7 days). DPDP Rules phase in around May 2027.
- **Catalog:** facts, media and stock; review scent tags (44 scents have no
  wearer, 43 no guide tags).
- **Neon (optional):** delete the unused project.

## 5. Launch

Release flags open one at a time, only after explicit launch approval and the
[Commerce launch gates](docs/COMMERCE.md#launch-gates). All of them stay false
until then.
