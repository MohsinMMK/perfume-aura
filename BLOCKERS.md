# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases; [Operations](docs/OPERATIONS.md#delivery-and-payment-providers)
owns the provider checklists.

**Where things stand (2026-12-21):** both sites are live with every commerce
and staff flag off. Customer accounts (sign-up, password reset, settings,
addresses, orders), checkout, Cashfree UPI with payment recovery, order
tracking and Ops order handling from payment through delivery, cancellation,
returns and refund are built. Nobody can buy yet. That waits on owner KYC with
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

- **Account sign-in extras (optional):** one-time email codes would use Better
  Auth's bundled email-OTP plugin and need a mail provider first (§2).
- **Ops refunds need Cashfree keys:** cancelling and refunding are refused until
  the Ops environment has `CASHFREE_ENV`, `CASHFREE_CLIENT_ID` and
  `CASHFREE_CLIENT_SECRET`. Set them with the storefront's once Cashfree
  approves the account (§1.7), then prove one sandbox refund and one
  cancellation; tests use a stand-in for the Cashfree API.
- **Rejected refunds:** when Cashfree refuses a refund request outright, Ops
  treats it like an unanswered one: the amount stays reserved and only "Send
  again" is offered. Learn the real error responses in the sandbox, then mark
  definite refusals as failed so a new refund can be made.
- **Refund left unsent by a crash:** if Ops stops between saving a refund and
  sending it, the refund stays `requested`. The storefront reconciliation only
  picks up `processing` refunds, so it waits until staff press "Send again";
  the comment at the top of `apps/ops/lib/commerce-refunds.ts` says otherwise.
  Let reconciliation pick these up or correct the comment.
- **Sending a returned parcel again:** a parcel that came back to the shop can
  be restocked and refunded, but the same order cannot be shipped a second time.
- **Shiprocket integration (after the written perfume answer):** see
  [Operations](docs/OPERATIONS.md#delivery-and-payment-providers).

Owner decisions that block code:

- **No-GST tax setting cannot open checkout (launch-critical).** Ops,
  storefront checkout and the database function
  (`bind_storefront_cashfree_payment_attempt`, `0023_storefront_make_at_sale.sql:1584`) all require
  `prices_include_approved_tax`. The no-GST value
  `no_tax_collected_owner_approved` would need a migration plus a CA's
  confirmation of no-GST selling. Do not tick "GST-inclusive" to get past it.
- **SMTP is locked to Hostinger:** customer mail and Ops mail accept only
  `smtp.hostinger.com:465` (`customer-mail.ts`, `apps/ops/lib/mail.ts`).
  Once the owner picks a provider, swap that allowlist and merge the
  provider's SPF and DKIM into DNS.
- **Payment time limit:** env and docs say 20 minutes, the code uses 15 and 40
  (`cashfree.ts:6`, `checkout.ts:249-250`). Decide which is right.
- **Repository is public.** CURRENT_STATE publishes the VPS and Tailscale IPs,
  the SSH alias and env paths. Decide whether to make the repository private or
  remove those details.

Defects to fix before accounts or checkout open:

- **Checkout payment (untested):** the browser reaches Cashfree's sandbox page,
  but no real payment session has run; tests use a stand-in for the Cashfree
  API. Run one sandbox payment, abandon one and resume one first, and watch the
  browser console for `form-action` violations.
- **Test isolation:** `packages/db/src/sale-workflows.integration.test.ts`
  reuses fixed invoice numbers, so `pnpm test:integration` passes only on a
  freshly migrated database.
- **Flaky cancellation test:** `packages/db/src/phase27-migrations.integration.test.ts`
  can fail with "terminating connection due to administrator command" after its
  assertions pass (push run `50771052132`; the same code passed on the pull
  request and on dispatch). It can block a deploy; find the cause and fix it.
- **Hardening:** HSTS lacks `includeSubDomains`; both CSPs allow inline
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
until then. Set the GitHub variable `STOREFRONT_COMMERCE_MAINTENANCE_ENABLED`
to `true` in the same release that opens checkout: that job closes unpaid
orders, releases their stock and sends the order emails.
