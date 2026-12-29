# Blockers and next work

Read this at the start of every session, after `AGENTS.md`. It lists only what
is open now. Remove an item in the same change that closes it, and add new
blockers when you find them. Fresh provider, endpoint and repository evidence
outranks this file. [Current state](docs/CURRENT_STATE.md) owns live topology
and releases; [Operations](docs/OPERATIONS.md#delivery-and-payment-providers)
owns the provider checklists.

**Where things stand (2026-12-29):** the project is in production and opening
for real buying and selling. Both sites are
live, the policy pages are public, email sends, and customers can create an
account with Google or email. Checkout, Cashfree UPI with payment recovery, order tracking,
Ops order handling from payment through delivery, cancellation, returns, sending
again and refund, Shiprocket booking and photo upload are all built and
deployed. Customers cannot buy yet: each part is switched on in the
[opening order](#5-opening-order). The first sale waits on owner KYC with
Cashfree, a delivery route (Shiprocket or the shop's own rider), the PIN list,
the catalog and the licence answer (§1.6).

**What a new session can do:**

- **Without the owner:** only new package updates, if `pnpm outdated -r` lists
  any ([Current state](docs/CURRENT_STATE.md#active-release-locks)). Everything
  else waits for the owner or a provider.
- **After one answer from the owner:** the contact form (§5 step 2), and the
  backup copy and server-only files (§4, Backups).
- **Ask before starting anything else:** which provider step, decision or test
  below the owner has finished since this file was last changed. Cashfree and
  Shiprocket in §2 were read again on 2026-12-26.

[AGENTS.md](AGENTS.md#ask-the-owner-first) lists what always needs their yes.

## 1. Owner: do next, in this order

Agents never enter passwords, OTPs, Aadhaar, PAN or bank details, recharge
wallets or submit KYC. These steps are yours.

**Settled on 2026-12-28; the KYC uses both.** Still open from the same questions
to the owners: which papers they hold, and the CA's answers on selling online
without GST (step 7), and on the licence to make and pack perfume and the bottle
label (step 6).

- **One person's business (owner's answer, 2026-12-28).** So the KYC type is
  Individual, with that person's own PAN, Aadhaar and bank account, and the legal
  name on the website must be the same person. The
  owner checks this with the CA before submitting; keep details out of this
  repository.
- **Shop address (owner's answer, 2026-12-28).** The Google Maps one is right:
  "Shop No. 1, 57/10-A, Ground Floor, Masjid Banda Road, Sri Ram Nagar, Kondapur,
  Hyderabad, Telangana 500084". Use it for the pickup address and both KYCs; the
  website shows the same.

No GST number is needed for either KYC (checked 2026-12-26): Cashfree says GSTIN
is not mandatory, and Shiprocket offers "No, I don't have a GST Number". Cashfree
reads the type from the PAN's fourth letter: `P` is one person, who signs up as
Individual. That person needs a mobile number linked to their Aadhaar. Owners must
not send PAN, Aadhaar, bank details or codes in WhatsApp: they type them themselves.
Step 5 (Cashfree) is the only one that every sale needs: start it first.

1. **Shiprocket:** Domestic KYC (no-GST path), company details and bank,
   pickup address (the one above), wallet of at least ₹500. The KYC
   also works in the phone app: More → KYC. Leave the wallet empty until step 2 is
   answered.
2. **Shiprocket, in writing:** asked on 2026-12-22 from the business Gmail
   (ticket 10236495) whether alcohol-based perfume may go by road within
   Telangana, with which partners, packaging, limits and cover. On 2026-12-23
   we sent the contact name, mobile and order estimate they asked for, and
   repeated the questions. Their team may phone the owners' contact within 24
   to 48 hours; a phone answer is not enough. No reply on 2026-12-26: the ticket
   says "Work in progress" and its due date, 25 December, has passed. We sent a
   reminder in the same email thread that day. We asked only about Telangana:
   ask the same about all of India, and which PINs road couriers cannot reach
   (islands and remote places).
   Shiprocket's public list bans flammable liquids "classified as Dangerous
   Goods for transport by Air", while its blog says perfume goes by surface, so
   do not ship perfume with them before the written answer. Keep the contact details out of
   this public repository. Shiprocket's written answer unlocks the connection
   (§3). **Without it, the shop's own rider can deliver** (COM-ADR-035; Ops
   takes "Own rider" today). The owner chooses the PINs a rider can reach, and
   the shipping page, which names Shiprocket, needs new wording first.
3. **PIN list, Telangana first (step 7):** the website and Ops accept any Indian PIN
   (COM-ADR-042), but none is loaded. The Telangana list is ready:
   671 PINs for the owner's review, not loaded (user's file
   `telangana-pins-for-review.csv`, from the 2026-01-07 India Post directory).
   Once Shiprocket confirms the route (step 2), replace the placeholder 1–15 days
   (stay inside it: the shipping page promises 1 to 15 business days), approve the
   list and import it in Ops → Website settings. Until then checkout delivers nowhere. The list for the rest
   of India is not built: once a GST number exists, make it with the converter in
   [Operations](docs/OPERATIONS.md) and drop PINs Shiprocket cannot reach by
   road. When rebuilding either: 17 PINs the tool sets
   aside as shared are Telangana, each with one mistyped office from another district; 531149, 535559 and 825132 are not; 500108 (Hyderabad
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
   - Asked on 2026-12-26 in the same thread, not answered yet: whether KYC can be
     done on a phone, any fee without GST, and how long the review takes.
5. **Cashfree KYC (the owner submits it on the dashboard; Cashfree reviews
   after that and does not call first):** Cashfree does not document KYC in its
   phone app, so use `merchant.cashfree.com` in a browser → Complete Now. PAN, signatory, beneficial owner, place of business, two
   business proofs, then the bank account and submit. The proofs can be Udyam (free on
   `udyamregistration.gov.in`, needs only Aadhaar and PAN below the GST limit)
   and the shop's Shops and Establishments certificate or municipal trade
   licence. Without them Cashfree files the account as Unregistered, which still
   works; moving to Proprietorship later needs a new account.
6. **Permission to make and pack perfume (new, not answered):** the website says
   the shop composes and fills its own perfume. Ask the CA or counsel, or the
   Telangana Drugs Control Administration, whether that needs a cosmetics
   manufacturing licence (Form COS-8), and what Legal Metrology needs on the
   bottles (packer registration, quantity, price, packing date). Get the answer
   before the first online sale. Also confirm that the shop's and the website's
   sales together stay below the GST limit (₹20 lakh a year in Telangana), and
   that selling without a GST number is right for this business.
7. **Other states need a GST number: start with Telangana only.** The CA has not
   confirmed that the shop may sell to other states without one, and as far as
   we know such a sale needs GST from the first order. On 2026-12-28 the owner
   accepted Telangana only for that case, and still wants other states. Until a GST number
   exists, import Telangana PINs only. The live policy pages have said "across
   India" since 2026-12-28 and send people to WhatsApp: change them back to
   Telangana before checkout opens. Ask the CA about registering. A GST number
   also means GST on every sale and GST bills: check what the website and Ops
   need for that first.

## 2. Provider status (Cashfree and Shiprocket read 2026-12-26)

| Provider | State | What is left |
|---|---|---|
| Shiprocket | Account on Lite plan; company name and website set | KYC not started, no pickup address, wallet ₹0, brand name and logo empty; API user not made when last read (2026-12-21); ticket 10236495 unanswered |
| Cashfree | Business details and website done; "Product Activation Pending" | KYC not started: PAN, name and date of birth are empty, and the later sections and the bank account stay locked until PAN is verified |
| Google OAuth | In production since 2026-12-24; origin, redirect, policy links and live credentials checked; no permissions review needed | Real sign-up proven 2026-12-24. Google shows `perfumeaura.com` instead of the name "Perfume Aura" until its branding check passes: the business Google account became an owner of the domain's Search Console property on 2026-12-24, so retry the check from 2026-12-25. It also asked for a home page that states the site's purpose clearly |
| Google Merchant Center (set 2026-12-28) | Account 5754077880 under the business Google account, 5 of 6 setup tasks done: website `perfumeaura.com` verified and claimed, India added, delivery ₹99 and free from ₹2,000 in 1 to 15 working days, 7-day unopened returns (Google may review these for up to 10 days) | Only products are left. They need the published catalog and open checkout (§5), a product feed (not built), and a legal answer on the 79 Inspired names under Google's counterfeit and trademark rules. Its delivery covers all of India, as the website now says. Do not use account 5945040729, which sits under another Google login |
| Mail receive | Cloudflare Email Routing on: only `support@` forwards to the business Gmail, catch-all drops | Nothing: a test from another account reached the business Gmail inbox on 2026-12-24 |
| Mail send | Resend (free plan: 100 emails a day), domain verified; both live apps send as `support@` | One test from each app and a real password email reached the business Gmail inbox on 2026-12-24. The sign-in code email is next (§5), order emails with the first order. Account emails stop at 40 a day (20 per visitor) so order emails always fit; move to a paid plan before either is near |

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
- **Second payment on a paid order:** built: Ops shows it on the order page, and
  Cashfree documents that it refunds such a payment itself. Not proven with a
  real one. In the sandbox run, try to pay one order twice and confirm that both
  the payment webhook and the automatic refund arrive.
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

## 4. Owner, not launch-critical

- **Backups: if the VPS is lost today, all accounts, orders and Ops data are
  lost.** [Rebuild the server](docs/SERVER_REBUILD.md) has the steps. Left:
  - Copy the encrypted backups, the backup passphrase and both app env files off
    the VPS. The owner chooses where they are kept, and whether the hosting
    provider's own backup is on.
  - Copy the files that exist only on the VPS, without secrets, into this
    repository: the Perfume Aura Caddy blocks, the Ops deploy command, the
    owner-seeding helper and the firewall rules. An agent needs the owner's yes
    to read them there.
  - Rehearse the whole guide on a spare server. Only its database part, the Caddy
    example and the storefront deploy user were tried, on a local computer. A
    spare server costs money.
- **Ops owner sign-up:** open on the live site since 2026-12-29, for the one address
  the owner confirmed. The owner signs up at `https://app.perfumeaura.com/sign-up`,
  which moves the live owner account to that email and proves Resend delivery.
  Then close it straight away: remove `OPS_OWNER_SETUP_EMAIL` and recreate the Ops
  container ([Operations](docs/OPERATIONS.md#self-hosted-postgresql)). Do this before
  the sign-in codes in the next item.
- **Ops security:** sign in to Ops and enroll TOTP, then prove staff denial.
- **Try photo upload in Ops:** live, but tried only on a local copy. Sign in,
  upload one real photo and approve it.
- **Database update:** production runs PostgreSQL `18.6` and `18.7` is out. The
  update restarts the live database, so it needs your approval, a full backup and
  the production verifier ([Operations](docs/OPERATIONS.md)).
- **Server Node:** bring `/opt/perfume-aura-node` to the source pin with the
  database update. Only the owner-seeding helper uses it.
- **Automated database release:** install it on the VPS and set
  `VPS_DATABASE_AUTO_RELEASE_ENABLED`. Until then every migration is applied
  by hand.
- **Legal:** India counsel and a CA must review the all-India, no-GST
  policies. The 2026-08-20 counsel packet predates COM-ADR-035 (it still says
  Delhivery, India Post and 3–7 days). DPDP Rules phase in around May 2027.
- **Catalog:** facts, media and stock; review scent tags (44 scents have no
  wearer, 41 no guide tags). Notes: 72 of 79 Inspired pages are filled. Say
  men's or women's for Scandal, Club de Nuit, Burberry Weekend, Escape and Gucci
  Guilty; say which perfume "CR7 Sport" is; Black Afgano's maker publishes none.
  Supply notes for the Signature perfumes.
- **Neon (optional):** delete the unused project.

## 5. Opening order

Each step is switched on separately, on the owner's explicit yes, once the
[Commerce launch gates](docs/COMMERCE.md#launch-gates) that apply to it pass.

1. **Customer accounts: open since 2026-12-24**, ahead of gates B01–B06 on the
   owner's explicit yes. Google sign-up and the password email are proven live.
   Left: sign up once with an email code using our own address that has no
   account yet (the owner types the code), check the account deletion email, and
   while signed out click Google's account card with a real account.
2. **Contact form: next.** It also opens the wholesale form.
   - **Owner approves** the sentence beside the tick box: "I agree that Perfume
     Aura may use these details to respond to this inquiry. See the privacy
     policy." The owner also says how long messages are kept and who deletes them:
     the privacy page does not say yet. Record both in
     [Commerce](docs/COMMERCE.md#versioned-customer-inquiry-consent) and add the
     time to the privacy page.
   - **Root-owned storefront env:** the approved
     `STOREFRONT_INQUIRY_CONSENT_VERSION`. The request limits
     (`STOREFRONT_INQUIRY_RATE_LIMIT_SECRET` and
     `STOREFRONT_INQUIRY_TRUSTED_IP_HEADER`) are set since 2026-12-28.
     Check that `CUSTOMER_INQUIRY_NOTIFICATION_TO` holds the support address.
   - **GitHub:** the secret `STOREFRONT_MAINTENANCE_SECRET`, the same value as the
     storefront env, and the variable `STOREFRONT_INQUIRY_EMAIL_ENABLED`. Neither
     exists yet. A GitHub job sends these emails: without both, messages are saved
     and show in Ops, but nobody is emailed.
   - **Switch:** `STOREFRONT_INQUIRIES_ENABLED` is in
     `deploy/storefront-vps/compose.yaml`, not the env file. Change it as
     [Operations](docs/OPERATIONS.md#launch-check) describes, then send one real
     message and see it in Ops and in the support inbox.
3. **Sellable catalog.** Real stock, bottles and boxes in Ops, then publish.
   Opening the public catalog replaces the 114 listed scents with only the
   products published in Ops, so publish those first.
4. **Payments and delivery.** After KYC: connect Cashfree and Shiprocket (§3),
   approve and load the PIN list, save the delivery fee and the CA's answer.
5. **Checkout.** The [launch check](docs/OPERATIONS.md#launch-check) must say
   `isReadyToOpen` is `true`. On 2026-12-29 it said `false`: Cashfree settings,
   Commerce settings, published products and PINs are missing; email, sign-in,
   request limits and policies are ready. In the same release set the GitHub variable
   `STOREFRONT_COMMERCE_MAINTENANCE_ENABLED` to `true` (it needs the same GitHub
   secret as step 2) and install the
   [VPS maintenance timer](docs/OPERATIONS.md#observability-configuration-and-activation)
   (its script is on the VPS since 2026-12-28 and reads its secret; the service and
   timer are not installed):
   those jobs close unpaid orders, release their stock and send the order
   emails. Finish with one small real purchase and refund.
