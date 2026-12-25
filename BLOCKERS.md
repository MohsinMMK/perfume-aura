# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases; [Operations](docs/OPERATIONS.md#delivery-and-payment-providers)
owns the provider checklists.

**Where things stand (2026-12-24):** the project is in production and opening
for real buying and selling. Both sites are
live, the policy pages are public, email sends, and customers can create an
account with Google or email. Checkout, Cashfree UPI with payment recovery, order tracking,
Ops order handling from payment through delivery, cancellation, returns, sending
again and refund, Shiprocket booking and photo upload are all built and
deployed. Customers cannot buy yet: each part is switched on in the
[opening order](#5-opening-order). The first sale waits on owner KYC with
Cashfree and Shiprocket, the Telangana PIN list and the catalog.

## 1. Owner: do next, in this order

Agents never enter passwords, OTPs, Aadhaar, PAN or bank details, recharge
wallets or submit KYC. These steps are yours.

1. **Shiprocket:** Domestic KYC (no-GST path), company details and bank,
   pickup address (Kondapur `500084`), wallet of at least ₹500.
2. **Shiprocket, in writing:** asked on 2026-12-22 from the business Gmail
   (ticket 10236495) whether alcohol-based perfume may go by road within
   Telangana, with which partners, packaging, limits and cover. On 2026-12-23
   we sent the contact name, mobile and order estimate they asked for, and
   repeated the questions. Their team may phone the owners' contact within 24
   to 48 hours; a phone answer is not enough. Keep the contact details out of
   this public repository. Shiprocket's written answer unlocks the connection
   (§3).
3. **Telangana PIN list:** 671 PINs are ready for the owner's review, not
   loaded (user's file `telangana-pins-for-review.csv`, from the 2026-01-07
   India Post directory). Once Shiprocket confirms the route (step 2), replace
   the placeholder 1–15 days (stay inside it: the shipping page promises 1 to
   15 business days), approve the list and import it in Ops → Website
   settings. Until then checkout delivers nowhere. When rebuilding it: 17 PINs
   the tool sets aside as shared are Telangana, each with one mistyped office
   from another district; 531149, 535559 and 825132 are not; 500108 (Hyderabad
   airport) is wrongly marked Andhra Pradesh; "Parkal" is not a district.
4. **Cashfree, in writing:** answered on 2026-12-22 (ticket 9476510). The policy
   pages they review are live, so KYC can start (step 5).
   - `Inspired by <brand>` is "not a concern by itself", but this is not
     approval: they review the listings and the business after KYC and may still
     refuse.
   - Settlements may go to a savings account in the owner's name, once the bank
     check passes. No current account is needed.
   - Not answered: whether a "not affiliated" line is enough. Decide on a
     fallback (rename or hide the 79 inspired listings) in case they refuse.
   - **One combined bank credit, not one per order (asked by the owners):**
     confirmed on 2026-12-24. All orders in a settlement cycle arrive as one
     amount under one bank reference (UTR). The default cycle is two working
     days after payment. Weekly or monthly is possible once the account is
     active: ask the account manager, who approves it and states any charge.
     Confirm in the first live settlement.
5. **Cashfree KYC (the owner submits it on the dashboard; Cashfree reviews
   after that and does not call first):** PAN, signatory, beneficial owner, place of business, two
   business proofs (Udyam is free), then the bank account and submit.

## 2. Provider status (read in Chrome, 2026-12-21)

| Provider | State | What is left |
|---|---|---|
| Shiprocket | Account on Lite plan; company name and website set | KYC not started, no pickup address, wallet ₹0, no API user, brand name and logo empty |
| Cashfree | Business details and website done; "Product Activation Pending" | KYC not started (PAN first), bank account locked until KYC |
| Google OAuth | In production since 2026-12-24; origin, redirect, policy links and live credentials checked; no permissions review needed | Real sign-up proven 2026-12-24. Google shows `perfumeaura.com` instead of the name "Perfume Aura" until its branding check passes: the business Google account became an owner of the domain's Search Console property on 2026-12-24, so retry the check from 2026-12-25. It also asked for a home page that states the site's purpose clearly |
| Mail receive | Cloudflare Email Routing on: only `support@` forwards to the business Gmail, catch-all drops | Nothing: a test from another account reached the business Gmail inbox on 2026-12-24 |
| Mail send | Resend (free plan: 100 emails a day), domain verified; both live apps send as `support@` | One test from each app and a real password email reached the business Gmail inbox on 2026-12-24. The sign-in code email is next (§5), order emails with the first order. Every email sign-in now uses one email, so move to a paid plan before 100 a day is near |

## 3. Engineering: next work

Built, waiting on a provider or an account:

- **Ops refunds need Cashfree keys:** cancelling and refunding are refused until
  the Ops environment has `CASHFREE_ENV`, `CASHFREE_CLIENT_ID` and
  `CASHFREE_CLIENT_SECRET`. Set them with the storefront's once Cashfree
  approves the account (§1.5), then prove one sandbox refund and one
  cancellation; tests use a stand-in for the Cashfree API.
- **Rejected refunds:** when Cashfree refuses a refund request outright, Ops
  treats it like an unanswered one: the amount stays reserved and only "Send
  again" is offered. Learn the real error responses in the sandbox, then mark
  definite refusals as failed so a new refund can be made. Confirm there too
  that looking up a refund Cashfree does not have answers 404: the maintenance
  job sends a refund left unsent by a crash only on that answer.
- **Connect Shiprocket (after KYC, pickup, wallet and the written perfume
  answer):** booking, pickup, label, tracking and cancelling are built in Ops
  and off. Set four env names and the webhook per
  [Operations](docs/OPERATIONS.md#delivery-and-payment-providers), then prove one
  real parcel; tests use a stand-in for the Shiprocket API.

Owner decisions that block code:

- **Record the CA's answer (launch-critical).** The project owner said on
  2026-12-23 that the CA's part is done. Ops → Website settings still needs "No
  tax is charged", the approval, and who confirmed it and when. Do not choose
  "Prices already include tax" to get past it.
- **Save the delivery fee in Ops:** ₹99, free from ₹2,000 (COM-ADR-038), in
  Website settings. Checkout refuses to open with other amounts.
- **New perfumes and lower prices:** on 2026-11-26 the owners asked for newly
  launched perfumes to be added and some prices lowered. No list is on file, and
  the prices set on 2026-12-23 may already cover the second part. Ask them.
- **Real stock details in Ops.** The website shows Ops prices (COM-ADR-037,
  live since 2026-12-23), so a price the owner saves in Ops changes the website.
  The loaded SKUs are provisional, and cost, oil, base, bottle and box counts
  are 0: the owners supply the real ones and link a bottle and box to each
  series size.
- **Repository is public.** CURRENT_STATE publishes the VPS and Tailscale IPs,
  the SSH alias and env paths. Decide whether to make the repository private or
  remove those details.

Prove or fix as each part opens:

- **First payment:** the browser reaches Cashfree's sandbox page,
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
- **Hardening:** deploy secrets are repository secrets, not a `production`
  environment. The website's CSP still allows inline scripts: a nonce would make
  every prerendered page render on each request, so this is accepted for now.
  Ops uses a nonce.
- **Website error to explain:** Sentry reported four `TypeError: Cannot read
  properties of null (reading 'replace')` events (three issues, 0 users) from
  the storefront at 15:36 UTC on 2026-12-24, before accounts opened. All public
  pages answer without errors since. Our own code has no such call; GSAP
  throws this exact error in a browser without CSS `transform`, most likely a
  crawler. Sign in to Sentry: `_getMatrix` in the stack trace confirms it.
- **One Tap notice:** Google's own account card, now offered on every public
  page, cannot show the Terms and Privacy line. Only the sign-in page and our
  own panel can.

Found in the whole-application review of 2026-12-25, not fixed yet:

- **Before checkout opens: refunded orders can still be sent.** After the owner
  sends a full refund, the order stays in "To pack" until Cashfree confirms it,
  so staff can pack, book and ship it (`commerce-shipments.ts`,
  `commerce-booking.ts`, `commerce-order-list.ts`). Refuse all three while
  refunds cover the captured amount.
- **Before Shiprocket connects:** a booked parcel whose order is fully refunded
  before pickup never moves past `booked`, because courier reports are refused
  at `shipped`. Accept courier reports there, as the later steps do.
- **Before the public catalog or checkout opens: the release check.**
  `verify-production-deploy.mjs` expects checkout closed and the eight-URL
  sitemap, so every deploy fails once either opens. Read both switches from the
  Compose file, as it does for customer accounts.
- **Releases can be skipped:** when a merge waits behind a running release and a
  later merge replaces it, only the later merge's files are compared, so the
  replaced one is never deployed and nothing reports it. Until `ops-pack.yml`
  compares with the live SHA, merge one change at a time and check the live SHA.
- **Before the contact form opens:** its hourly and daily limits do not last,
  because Better Auth clears the shared `storefront_rate_limit` rows after about
  10 minutes. Give the form its own table (a migration). Past the limit the form
  says "received" but drops the message: show an error with the phone number.
- **Customer accounts, live now:** tighten the sign-up and email-code limits and
  cap account emails per day, so sign-in and order emails always fit the mail
  plan. Prefer turning off password sign-up; a password can be added later in
  Settings.
- **Before the public catalog opens, cart messages:** a refused "Add to cart" on
  a phone shows its error off screen; low stock gives only a general error; every
  product card says "Adding…" while the cart loads; a line whose stock falls
  short disappears without a word; an old error stays after changing size.
- **Website, live now:** 15 product pages say "A temporary literal catalog name
  with owner-supplied pricing" (`listing-catalog.ts`): write customer wording.
  Choosing a shop filter by keyboard loses focus. "Use a different email" loses
  focus and the typed address. The product breadcrumb is 36px tall on short
  phones and the header FAQ link 35px wide, under 44px. The home page's search
  data says the area served is India; delivery is Telangana only.
- **Smaller:** `placeCheckoutOrder` checks only one of the two release flags; a
  received return cannot be rejected; a refunded order that never shipped does
  not say to cancel it so its bottles return to stock; publishing accepts a
  perfume with no size the website shows; the storefront's deploy check does not
  test its database; a second payment on a paid order is not shown in Ops;
  `public/llms.txt` must change when the catalog opens;
  `scripts/catalog-workbook-artifact.mjs` and several `packages/ui` components
  are unused.

## 4. Owner, not launch-critical

- **Backups:** copy the pgBackRest backups and the cipher passphrase off the
  VPS. No runbook yet covers rebuilding the VPS itself.
- **Ops security:** sign in to Ops and enroll TOTP, then prove staff denial.
- **Try photo upload in Ops:** live, but tried only on a local copy. Sign in,
  upload one real photo and approve it.
- **Database update:** production runs PostgreSQL `18.6` and `18.7` is out. The
  update restarts the live database, so it needs your approval, a full backup and
  the production verifier ([Operations](docs/OPERATIONS.md)).
- **Automated database release:** install it on the VPS and set
  `VPS_DATABASE_AUTO_RELEASE_ENABLED`. Until then every migration is applied
  by hand.
- **Legal:** India counsel and a CA must review the Telangana-only, no-GST
  policies. The 2026-08-20 counsel packet predates COM-ADR-035 (it still says
  Delhivery, India Post and 3–7 days). DPDP Rules phase in around May 2027.
- **Catalog:** facts, media and stock; review scent tags (44 scents have no
  wearer, 43 no guide tags).
- **Neon (optional):** delete the unused project.

## 5. Opening order

Each step is switched on separately, on the owner's explicit yes, once the
[Commerce launch gates](docs/COMMERCE.md#launch-gates) that apply to it pass.

1. **Customer accounts: open since 2026-12-24**, ahead of gates B01–B06 on the
   owner's explicit yes. Google sign-up and the password email are proven live.
   Left: sign up once with an email code using our own address that has no
   account yet (the owner types the code), check the account deletion email, and
   while signed out click Google's account card with a real account.
2. **Contact form: next.** Put `STOREFRONT_INQUIRY_RATE_LIMIT_SECRET` (32+ random
   characters) and `STOREFRONT_INQUIRY_TRUSTED_IP_HEADER` (`x-real-ip`, which
   Caddy sets from Cloudflare's address) in the root-owned storefront env;
   neither is set yet, so the cart has no limit per address. Record the approved
   `STOREFRONT_INQUIRY_CONSENT_VERSION`, then set `STOREFRONT_INQUIRIES_ENABLED`
   and `STOREFRONT_INQUIRY_EMAIL_ENABLED` together.
3. **Sellable catalog.** Real stock, bottles and boxes in Ops, then publish.
   Opening the public catalog replaces the 114 listed scents with only the
   products published in Ops, so publish those first.
4. **Payments and delivery.** After KYC: connect Cashfree and Shiprocket (§3),
   approve and load the PIN list, save the delivery fee and the CA's answer.
5. **Checkout.** The [launch check](docs/OPERATIONS.md#launch-check) must say
   `isReadyToOpen` is `true`. In the same release set the GitHub variable
   `STOREFRONT_COMMERCE_MAINTENANCE_ENABLED` to `true` and install the
   [VPS maintenance timer](docs/OPERATIONS.md#observability-configuration-and-activation):
   those jobs close unpaid orders, release their stock and send the order
   emails. Finish with one small real purchase and refund.
