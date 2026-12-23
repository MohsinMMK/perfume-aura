# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases; [Operations](docs/OPERATIONS.md#delivery-and-payment-providers)
owns the provider checklists.

**Where things stand (2026-12-23):** both sites are live with every commerce
and staff flag off. Customer accounts (sign-up, password reset, settings,
addresses, orders), checkout, Cashfree UPI with payment recovery, order
tracking and Ops order handling from payment through delivery, cancellation,
returns and refund are built, as are Shiprocket booking, product photos and a
launch check that lists what is still missing. Nobody can buy yet. That waits on owner KYC with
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
3. **Shiprocket, in writing:** asked on 2026-12-22 from the business Gmail
   (ticket 10236495) whether alcohol-based perfume may go by road within
   Telangana, with which partners, packaging, limits and cover. On 2026-12-23
   we sent the contact name, mobile and order estimate they asked for, and
   repeated the questions. Their team may phone the owners' contact within 24
   to 48 hours; a phone answer is not enough. Keep the contact details out of
   this public repository. Shiprocket's written answer unlocks the connection
   (§3).
4. **Telangana PIN list:** run `pnpm --filter @perfume-aura/ops
   pincodes:telangana` on the India Post directory CSV, set each PIN's courier
   and 1–15 day range, approve it, then import it in Ops → Commerce →
   Settings. Until then checkout delivers nowhere.
5. **Policy pages** (Cashfree reviews the live site, so do this before Cashfree
   KYC): put `STOREFRONT_OPERATOR_LEGAL_NAME` (as on PAN) in the root-owned
   storefront env. Then an engineer opens `STOREFRONT_POLICIES_PUBLISHED` in
   Compose; the env file alone changes nothing
   ([Operations](docs/OPERATIONS.md#launch-check)).
   The shipping page says 1 to 15 business days by PIN code; keep every PIN's
   range inside that.
6. **Cashfree, in writing:** answered on 2026-12-22 (ticket 9476510). KYC can
   start once the policy pages are live (step 5).
   - `Inspired by <brand>` is "not a concern by itself", but this is not
     approval: they review the listings and the business after KYC and may still
     refuse.
   - Settlements may go to a savings account in the owner's name, once the bank
     check passes. No current account is needed.
   - Not answered: whether a "not affiliated" line is enough. Decide on a
     fallback (rename or hide the 79 inspired listings) in case they refuse.
   - **To check, asked by the owners on 2026-12-23: one combined bank credit,
     not one per order.** Cashfree's documents say it adds up the payments,
     takes off charges and refunds, and sends each settlement under one bank
     reference (UTR). The default is two working days after payment; one day or
     the same day needs approval. They list no weekly or monthly schedule. Both
     points were asked on the same ticket on 2026-12-23; waiting for the reply.
     Confirm in the first live settlement.
7. **Cashfree KYC:** PAN, signatory, beneficial owner, place of business, two
   business proofs (Udyam is free), then the bank account and submit.
8. **Google sign-in:** add `https://perfumeaura.com` to Authorized JavaScript
   origins for project `perfume-aura-signin` and publish the consent screen.
   No real Google sign-in has been tested.
9. **Outgoing email:** pick Resend, Brevo or Hostinger mail (all three are
   accepted by the code), add its SPF and DKIM to DNS, then set
   `CUSTOMER_SMTP_*`, `CUSTOMER_INQUIRY_NOTIFICATION_TO` and the Ops `SMTP_*`.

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

- **Ops overhaul** (no database change; one pull request per wave, each merge
  approved by the owner):
  1. *Foundation:* shared page parts, status words, litre display, menu, and a
     low-oil alert that ignores perfumes that never had oil.
  2. *Screens:* Oil in litres and 1 kg bottles with part-bottle receipts and
     count correction; a Bottles page showing ready and can-make counts;
     packaging, what to buy, home, sales, invoices, perfumes and online orders.
  3. *Website and Ops together:* sales, money and refunds split by shop and
     website. Website sales are orders with a succeeded payment and no linked
     invoice, dated by payment verification, with delivery on its own line.
     Returned bottles give back their cost, and stock history links to its
     order. Finish this before checkout opens: today a website order would count
     as cost without revenue.
  4. *Later:* filling bottles ahead of sale, sortable tables, real cost per
     bottle, photo upload, website buyers in Customers.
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
  definite refusals as failed so a new refund can be made. Confirm there too
  that looking up a refund Cashfree does not have answers 404: the maintenance
  job sends a refund left unsent by a crash only on that answer.
- **Sending a returned parcel again:** a parcel that came back to the shop can
  be restocked and refunded, but the same order cannot be shipped a second time.
- **Connect Shiprocket (after KYC, pickup, wallet and the written perfume
  answer):** booking, pickup, label, tracking and cancelling are built in Ops
  and off. Set four env names and the webhook per
  [Operations](docs/OPERATIONS.md#delivery-and-payment-providers), then prove one
  real parcel; tests use a stand-in for the Shiprocket API.

Owner decisions that block code:

- **CA confirmation of no-GST selling (launch-critical).** Checkout can
  open with "No tax collected" (`0025` is live), but Ops still needs the
  approval ticked with the CA's reference. Do not tick it without the CA's
  answer, and do not choose "included in listed prices" to get past it.
- **One price in Ops and on the website** (COM-ADR-037): built, and off. The
  114 perfumes are in live Ops with today's prices (2026-12-23, nothing
  published). One step is left and needs the owner's approval: switch the
  website to Ops prices
  ([Operations](docs/OPERATIONS.md#launch-perfumes-and-prices-in-ops)). Until
  then, a price changed in Ops does not change the website. The loaded SKUs are
  provisional, and cost, oil, base, bottle and box counts are 0: the owners
  supply the real ones and link a bottle and box to each series size.
- **Business day in Ops** runs on Pakistan time (`Asia/Karachi`), 30 minutes
  behind India, so a sale just after midnight lands on the previous day. No sale
  exists yet. Changing `BUSINESS_TIMEZONE` on the live server needs approval.
- **Repository is public.** CURRENT_STATE publishes the VPS and Tailscale IPs,
  the SSH alias and env paths. Decide whether to make the repository private or
  remove those details.

Defects to fix before accounts or checkout open:

- **Checkout payment (untested):** the browser reaches Cashfree's sandbox page,
  but no real payment session has run; tests use a stand-in for the Cashfree
  API. Run one sandbox payment, abandon one and resume one first, and watch the
  browser console for `form-action` violations. Confirm in the same run the
  webhook version and idempotency headers, and how late a retried webhook
  arrives: one signed more than 5 minutes earlier is refused, and the payment
  then settles through the maintenance job.
- **Payment after cancellation:** built and live, with migration `0026`
  applied. Not proven with a real late payment. To learn in the sandbox run:
  whether Cashfree marks an expired order `PAID` when a payment lands late, or
  returns the money itself. Ops records and refunds only the first kind, and
  flags the second for a manual check.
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
orders, releases their stock and sends the order emails. Set
`STOREFRONT_INQUIRY_EMAIL_ENABLED` when the contact form opens.

Before asking for approval, run the
[launch check](docs/OPERATIONS.md#launch-check); `isReadyToOpen` must be `true`.
Opening the public catalog replaces the 114 listed scents with only the products
published in Ops, so publish those first.
