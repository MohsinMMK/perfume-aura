# Engineering

## Find the implementation

Start with Current state. Use Graphify's current lessons and a small vocabulary-
expanded query for code relationships, then verify the returned paths with `rg`.
The graph covers apps, packages, scripts, deploy, workflows and owner docs, not
live VPS/provider state; use [Operations](OPERATIONS.md) for that. Build excludes
(`.agents`, images, data, the IndexNow key) live in ignored
`graphify-out/.graphify_build.json`: editing tracked `.graphifyignore` selects
both deployments. Graphify always re-reads `graphify-out/memory/`; prune stale
notes there rather than excluding them. Do not rebuild the graph for routine
questions.

| Need | Source |
|---|---|
| Product routes, flags, launch gates, business policies | [Commerce](COMMERCE.md#product-behavior) |
| Catalog identities, legal/source evidence, visual constraints | [Reference](REFERENCE.md) |
| Storefront deployment | `.github/workflows/ops-pack.yml`, `deploy/storefront-vps/` |
| Deployment scope and CI gates | `scripts/classify-deployment-impact.mjs`, `scripts/verify-ci-workflow.mjs` |
| Exact release acceptance | `scripts/verify-production-deploy.mjs`, app `lib/build-version.ts` and `lib/health.ts`, storefront `lib/readiness.ts` |

Keep generated Graphify output untracked. After source changes, refresh only the
affected graph scope using the skill's update procedure; retain healthy graphs
when extraction is incomplete. Documentation is the fallback for missing edges.

- [Repository and boundaries](#repository-layout-and-boundaries)
- [Runtime and tooling](#locked-runtime-and-tooling)
- [Shared UI](#ui-contracts)
- [Data, database, and auth](#data-database-and-auth-contracts)
- [Local validation and CI](#local-development-and-validation)
- [Performance engineering](#performance-engineering)
- [Observability code and privacy](#observability-code-and-privacy)
- [Pending outcome](#pending-outcome)

Live SHAs, deploy flags, and rollback belong in
[`CURRENT_STATE.md`](CURRENT_STATE.md). Product routes and release locks belong
in [Product behavior](COMMERCE.md#product-behavior).

## Repository layout and boundaries

```text
apps/storefront/  public Next.js application; pack entry apps/storefront/server.js
apps/ops/         internal Next.js application; pack entry apps/ops/server.js
packages/db/      Drizzle schema, SQL migrations, runtime grants, tests
packages/ui/      shadcn/Base UI primitives (storefront only)
packages/validators/  Zod schemas used by ops
scripts/          pack, deploy, verify, commerce, client-JS budgets
deploy/ops-vps/   ops image/compose
deploy/storefront-vps/  isolated storefront image, Compose and forced SSH deployment
deploy/postgres-vps/  production self-hosted PG 18.6 (Compose, PgBouncer, pgBackRest)
```

No static marketing app, generated storefront branch, root `tsconfig.json`, or
`turbo.json` remains.

- Until `STOREFRONT_PUBLIC_RELEASE=true`, `/shop` is the workbook listing in
  `apps/storefront/lib/listing-catalog.ts`, not the database projection. With
  `STOREFRONT_OPS_PRICES=true`, `lib/ops-prices.ts` replaces only its prices with
  active, approved `variant_prices`, joined by the IDs in
  `packages/db/src/catalog-identity.ts` plus size. It has its own two-connection
  pool and a 2 s limit, keeps the last good prices on error, and never falls
  back to the file price.
- Public catalog queries omit cost, raw stock, internal notes, and archives.
- Cart cookie is `pa_storefront_cart`. Customer cookies use prefix `pa_customer`.
- `www` → apex is `apps/storefront/next.config.ts` `redirects()` (`permanent:
  true` → 308). There is no storefront `proxy.ts` or `middleware.ts`.
- Ops `apps/ops/proxy.ts` is a cookie-presence gate for dashboard routes, not
  the security boundary and not canonicalization.
  It also gives every page load its own script nonce, so no inline script runs
  without it. An Ops page must therefore never be prerendered.

## Locked runtime and tooling

Change stack only through an explicit reviewed decision. No Vercel production.
Versions are latest outside pnpm's 24h release-age quarantine; check with
`pnpm -r outdated --config.minimum-release-age=0` so nothing is hidden.

| Area | Choice |
|---|---|
| Workspace | pnpm `12.31.0` (`packageManager`), engines Node `>=26.15.1 <27` |
| Pins | Node `26.15.1`, npm `11.21.3` (`.nvmrc`, CI, both images, packers) |
| Apps | Next.js `16.5.3`, React `19.3.1`, App Router, `output: "standalone"` |
| TypeScript | `tsc` is `7.1.2` via `@typescript/native`. Package named `typescript` is `@typescript/typescript6@6.0.2` for eslint/Next compiler API. `strict: true` |
| UI | Storefront: shadcn `^4.24.1`, `@base-ui/react` `^1.10.0`. Ops: Astryx `@astryxdesign/core` + `theme-neutral` `0.7.36`, `@stylexjs/stylex` `0.19.2`. Tailwind `4.3.5`, Hugeicons. No Radix runtime |
| Fonts | Ops: self-hosted Figtree (Astryx neutral theme). Storefront: self-hosted Londrina Solid/Outline + Inter Tight |
| Auth | Better Auth `1.7.32`, two Drizzle adapters; account identity is unique on (`provider_id`, `account_id`) |
| Database | drizzle-orm `0.45.4`, drizzle-kit `^0.31.11`, `pg` `8.23.1` Pool (`max: 10`) |
| Validation | Zod `4.6.7` |
| Telemetry | `posthog-js` `1.467.13`, `@sentry/nextjs` `11.29.0` |
| Lint | ESLint `10`; `peerDependencyRules` admits it for import/jsx-a11y/react plugins still capped at 9 |
| Payments | Cashfree JS `^1.0.7`; dashboard TTL 20 minutes; provider order expiry 16 minutes (Cashfree refuses exactly 15); stock held 40 minutes, so the hold outlasts both |

`pnpm-workspace.yaml` overrides: `sharp@0.35.6`, `postcss@8.5.35`,
`esbuild@0.18.20 → 0.25.12`, `fast-uri@3.1.9`, `ip-address@10.7.8`,
`source-map-js@1.2.2`, `undici@7.30.5`, `semver@6.3.2` for older 6.x and
`semver@5.7.3` for older 5.x, and `domutils@4.1.2` under
`htmlparser2@10.1.0` only (Astryx CLI; remove when `linkedom` moves on), and
`glob@15.0.21` under `@sentry/bundler-plugins` only (remove when Sentry asks for 15). `scripts/pack-ops-standalone.sh`
also pins the PostCSS version: change both together, then run `pnpm ops:pack`. Change an override only with
dependency-path evidence, then verify audit, lint, shadcn preset resolution,
migrations, both builds, and both packages.

Both production images use `node:26.15.1-trixie-slim` by digest; CI pins Node `26.15.1`
and PostgreSQL `18.6-trixie` by digest for integration jobs (matching production).

## UI contracts

Storefront (shadcn):

- Base UI package: `packages/ui` (`@perfume-aura/ui`), used only by the storefront.
  Import `@perfume-aura/ui/components/*`; never place base UI under
  `apps/*/components/ui`.
- Pages render the product card from `components/server-product-card.tsx`. It sends
  the browser only the fields the interactive card shows; a listing repeats them
  for every product.
- Preset identity `b7W7uXZvG` lives in `packages/ui/src/globals.css`.
  `components.json` uses `style: "base-luma"`.

```bash
pnpm dlx shadcn@latest preset resolve -c apps/storefront
```

Preset resolve must return `b7W7uXZvG`. Only `font` and `fontHeading` may be listed
as fallbacks: the storefront self-hosts Inter Tight and Londrina Solid, which are not
preset fonts, so the resolver prints its defaults for those two.

- Account, cart, order and checkout pages, the cart sheet and the Google panel
  sit in a `dark` element and take every colour from the `.dark` tokens in
  `app/globals.css`. They use only `packages/ui` controls, through `SectionCard`,
  `FormField` and `link-styles.ts`; `lib/header-band-style.test.ts` rejects
  one-off colours and hand-made controls there.
- A product page and the cart share `DeliveryPinCheck`, so it draws in
  `current` colour and works on cream and dark.

Ops (Astryx):

- Ops renders Meta's Astryx design system with per-component imports
  (`@astryxdesign/core/<Component>`) and the prebuilt neutral theme
  (`@astryxdesign/theme-neutral/built`). It does not depend on `packages/ui`.
- `apps/ops/app/globals.css` loads the Astryx reset, CSS, theme and Tailwind
  bridge; coarse pointers raise control tokens to 44px. App-level wrappers live
  in `apps/ops/components/astryx/` and `components/form-field.tsx`.
- Light, dark and system modes; the choice is the `ops-theme-mode` cookie and
  the switch lives in the sidebar account menu.
- Navigation (`components/app-shell.tsx`, `app-sidebar.tsx`, `navigation/`):
  `nav-sections.ts` groups pages into role-filtered Sell, Stock, Website and
  Money sections. Wide screens show a section rail beside a SideNav that
  lists one section and collapses to icons from its top toggle; the
  `ops-nav-collapsed` cookie keeps that state. Narrow screens use AppShell's
  drawer with a segmented section switcher. ⌘K / Ctrl+K opens a page search.
- Detail and create pages pass `PageBreadcrumbs` to `PageHeader`'s `breadcrumbs`
  slot, so other pages do not ship that code; URL filters use
  `navigation/filter-tabs.tsx` (link tabs in a `<nav>`).
- Astryx components are client components: server pages use Table children
  mode and pass icon elements, never functions. Pending submits use
  `isLoading`, never `isDisabled`.
- Page order: `PageHeader`, then `StatGrid` of `StatTile` (two to four numbers,
  each linked to its list), then `SectionCard` regions. Cards never nest. Forms
  open from a button in `FormDialog`; one primary action per region. Tables set
  `isHeaderRow`, right-align numbers with units and show `StatusText`, not a
  coloured chip on every row. Record facts use `MetadataList`. Below 768px a
  wide table becomes a `List` of the same rows. `PaginationNav` hides itself
  when there is one page.
- Stored codes become words only through `lib/status-words.ts`; ml become litres
  and 1 kg bottles only through `lib/volume.ts` (1 kg bottles are always ml
  divided by 1000, never a sum of `kg_bottles`).
- Forms that add or take off stock take their idempotency key from
  `useSaveKeys` (`components/astryx/form-dialog.tsx`), never from their own
  state. The dialog keeps the key after a lost answer, even when it is closed
  and opened again, and drops it only once the save is known to have worked.
- Sorted lists take `?sort=key` or `?sort=-key`, read by `parseSort`
  (`lib/table-sort.ts`) against that list's allowed keys and turned into SQL by
  `sortOrder` (`lib/sort-order.ts`); headings are `navigation/sort-header.tsx`.
  An unknown key, or an amount the person may not see, falls back to the list's
  usual order.
- An `EmptyState` straight under the page title takes `headingLevel={2}`; inside
  a `SectionCard` it takes 3, so heading levels never skip.
- Lists searched by a customer's name, phone or email (online orders, invoices,
  customers) go through `lib/private-search.ts`: the words stay in a 10-minute
  httpOnly cookie and the address carries only `search=1`.
- Log failures with `logError` (`lib/log-error.ts`), never the error itself: a
  database error's message holds the saved values.
- Record pages pass their address id through `requireRouteId` (`lib/route-id.ts`)
  before any read, so a wrong one is a 404. `(dashboard)/not-found.tsx` and
  `(dashboard)/error.tsx` keep the menu; `app/not-found.tsx` covers the rest.
  There is no `loading.tsx`: it would send 200 before a redirect or a 404.
- The printed invoice is in `app/(print)`, outside the shell, black on white in
  every theme. Pages there call `requireCapability` themselves.
- Website settings and customer edits send the saved time they were opened with
  and are refused when somebody saved in between.
- A size with no price cannot be sold or put on an invoice. A ₹0 price typed on
  purpose is allowed on a sale; on an invoice line ₹0 means the normal price.
- Ops words, one per idea: Perfume (not product or fragrance), Bottles (ready to
  sell, not units or SKU), Oil, Packaging, Base, On hand, Held (for a website
  checkout), Free (on hand minus held), Can make, Add (not receive), Correct
  (not adjust), Reorder at, Website (not storefront or commerce), Online order,
  Unpaid (not AR, receivable or outstanding), Paid, Cancelled invoice (not
  void), History (not ledger or movements). Say what a number counts; never
  show environment names, internal codes or database terms.

Skills live under `.agents/skills/` and are locked by `skills-lock.json`.
Never use Vercel deploy skills.

## Data, database, and auth contracts

- Runtime transactional work: pooled `DATABASE_URL` through `pg` Pool.
- Migrations and administrative SQL: `DATABASE_URL_DIRECT`.
- Tests: disposable loopback PostgreSQL only. Names must match
  `perfume_aura_phaseNN_<purpose>`. Never load application env files.
- Storefront integration tests run website code under the reviewed grant script
  (`actAsStorefrontRole` and `asStorefrontRole` in
  `lib/storefront-role-test.ts`); fixtures keep the owner's rights. Use them for
  any website code that writes.
- Drizzle's `.values()` names every column, which PostgreSQL refuses for the
  storefront role where only some columns are granted. Use
  `insertNamedColumns` (`lib/insert-named-columns.ts`) for those tables.
- Storefront routes read bodies through `lib/bounded-body.ts` (8 KB unless a
  route needs more), never `request.json()`.
- Reading a cart never saves one. One customer may hold bottles for at most
  three unpaid checkouts.
- Money persists as integer INR paise. Ops/invoice columns often `*_cents`;
  commerce columns often `amount_minor`. Same unit. No browser float is
  authoritative.
- Sales figures on Home, Reports and Profit come only from `getSalesByChannel`
  (`packages/db/src/sales-channels.ts`). Shop is every issued or paid invoice,
  dated when issued. Website is every order with a succeeded payment and no
  invoice, dated by its first succeeded payment, with delivery on its own line.
  Refunds are dated when the money went back; net is sales plus delivery less
  refunds. An order linked to an invoice counts its money under Shop and its
  bottles under Website. A payment that lands after its order was cancelled
  counts until it is refunded, and refunding a duplicate payment lowers net.
- Days start and end in `BUSINESS_TIMEZONE`, `Asia/Kolkata` unless set
  (`packages/db/src/business-time.ts`).
- `correctOil` records a count, a spill or a test, spread over the purchases
  with one movement each. It is refused when the record moved since the person
  looked, below what is held, or above what was ever added.
- `createCustomer`, and `updateCustomer` when the phone changes, refuse a phone
  another customer already has, however it is spelled, unless the person
  confirms with `allowSharedPhone`.
- `fillBottlesAhead` turns oil, base, empty bottles and boxes into ready bottles
  in one transaction, by the same recipe a sale uses. Bottles bought already
  filled go through `applyMovement` and take nothing off the materials.
- `loadBottleMaterialCosts` works out what one bottle's materials cost, at the
  average paid over purchases with a price, and names what has none. It is shown
  to people who may see cost and never changes the cost typed for a size, which
  is what sales and profit use.
- Website buyers under Customers are read from paid orders
  (`apps/ops/lib/website-buyers.ts`), one row per account or guest email. They
  are not copied into `customers`, and the tab shows no amounts.
- `upsertSeriesSize` with `isNew` refuses a size the series already has. A sale
  or an issued invoice totalling ₹0 is refused.
- Repo migrations: `0000`–`0027` (28 files). What production has applied is in
  [`CURRENT_STATE.md`](CURRENT_STATE.md).
- Checkout tax: `checkoutTaxTreatments` (`packages/db/src/tax-treatment.ts`) is
  the one list Ops, the policy page, cart and checkout use; the payment binding
  routine names the same values. Both need the tax approval and its reference,
  and orders carry no tax amount.
- Cashfree: an expired order may still hold a payment the customer approved late,
  so the expiry job cancels only when `hasUnsettledCashfreePayment` finds none.
  Money captured after the order closed goes through
  `record_late_storefront_cashfree_payment` (`0026`), never the normal
  finalizer: the order stays `cancelled` with payment state `paid`, and stock,
  checkout and cart are untouched. The webhook, the customer's return check and
  `reconcileClosedPayments` (every six hours for seven days after closing) all
  reach it through `finalizeCashfreePayment`. A captured payment whose Cashfree
  order is not `PAID` is only flagged (`late_payment_unconfirmed`), because
  Cashfree may be returning it. A second payment on an order already paid is only
  noted as a `second_payment_received` order event: Cashfree documents that it
  refunds those itself, so nothing here refunds it, counts it or changes the order.
  Signed events without an order are acknowledged and ignored, with or without a
  version header; one signed more than 5 minutes earlier is refused, and the
  maintenance job settles that payment. Cashfree's dashboard test sends its time in
  seconds, payment events in milliseconds: both are read. Orders send no
  `notify_url`, because Cashfree also sends those events as version 2023-08-01,
  which the webhook refuses; the webhook set in the dashboard covers every order.
  Refund statuses
  and references live in `packages/db/src/refund-reference.ts`; an open one
  (`PENDING`, `PENDING_APPROVAL`, `ONHOLD`) keeps its amount reserved.
- The delivery fee and free-delivery limit live only in
  `packages/db/src/delivery-charge.ts`. Ops refuses to open checkout, and the
  website refuses to charge, when the saved settings differ from it.
- `oil_reservations` (`0017`) and the reservation and settlement routines
  (latest bodies in `0023`; payment binding in `0025`; late payments in `0026`) are SQL, not Drizzle TS tables. Finalizer env: `STOREFRONT_PAYMENT_FINALIZER_DATABASE_URL`. That role
  has no table grants.
- Legacy COD enum values stay for historical rows only. Active flows must not
  create or advertise COD.
- Delivery area (COM-ADR-035, COM-ADR-042, `0022`): `shipping_serviceability` keys one row
  per PIN with `state_code` (ISO 3166-2:IN without `IN-`; Telangana is `TS`,
  `TG` accepted as input only), optional `district`, `courier`
  (`shiprocket` | `manual`) and its own `1 ≤ min ≤ max ≤ 15` business days. An
  active row needs a courier and a state. `deliverableStateCodes` is every
  Indian state; the names, codes and accepted spellings have one owner, the
  browser-safe `@perfume-aura/db/indian-states`. Keep the order of
  `indianStateCodes`: the database checks are generated from it. One validator,
  `validateServiceabilityRow` in `packages/db`, serves the Ops form, the Ops
  CSV import and the catalog importer. Storefront checkout and
  `POST /api/delivery/pin-check` share `findServiceablePin`
  (`apps/storefront/lib/delivery-serviceability.ts`); the PIN check returns
  only `{deliverable, minDays, maxDays}`, the same "no" for every
  non-deliverable case, and 404 without a database read until the catalog is
  public and checkout is approved. Checkout also refuses an address whose state
  is not the PIN's state. `POST /api/account/delivery-area` gives a signed-in
  customer the same answer plus the PIN's `district` and `stateCode`, which
  prefill the form. The PIN list decides the state: checkout takes a new
  address's state from it and ignores the posted one. While the list is closed,
  the address book saves the state the customer chose.

The following database contracts remain operational safeguards; they are not
legacy deployment behavior:

```sql
CREATE TRIGGER "stock_movements_append_only"
BEFORE UPDATE OR DELETE ON "stock_movements"
FOR EACH ROW EXECUTE FUNCTION "prevent_stock_movement_mutation"();

CHECK ("status" = 'void' AND "amount_paid_cents" = 0);
CHECK ("variant_id" IS NOT NULL OR "quantity_fulfilled" = 0);
```

Intentional payment-trigger deferral remains in force: payment mutation is not
database-trigger-blocked until a linked reversal/credit-note model can preserve
the authoritative net-sum. Fulfillment is aggregate-only for free-text invoice
lines. Return movements are not netted into invoice fulfillment, and a draft line with a matching sale movement is rejected by preflight and reconciliation.

### Auth isolation

- Ops: `apps/ops/lib/auth.ts`. Public sign-up disabled. Roles exact `owner` /
  `staff` / `user`. Admin + 2FA plugins. Flags default off.
  A role that may not open a page goes to `/dashboard?notice=no-access`. The
  dashboard layout admits someone without sign-in codes so they can set them
  up; only `/settings/security` may use `allowPendingTwoFactor`, and the layout
  reads no counts until then. `next` is kept through `/two-factor`. A staff
  invite waits for its email (`lib/staff-invite-delivery.ts`) and reports a
  failure; a public password reset stays in the background and never says so.
- Ops owner sign-up (`/sign-up`, `lib/owner-setup*.ts`) is the only way to open an
  account there, and only for the address in `OPS_OWNER_SETUP_EMAIL`; unset, the
  page and both endpoints answer 404. The password is sent with the emailed code
  and never stored before it. The code is six digits, kept as a keyed hash, and
  works for 10 minutes, once, for three tries; one email a minute, 20 a day. With
  an owner already there it moves that one account to the new email and password
  and ends every session and reset link. It refuses an owner who has sign-in codes
  on. Answers never say whether an address is the right one.
- Ops blocks every `/admin/*` endpoint Better Auth ships (`disabledPaths`); staff
  changes go through the audited server workflows. The auth integration test
  reads the list from the library, so an upgrade that adds one fails there.
- Customer: `apps/storefront/lib/customer-auth.ts`. Enabled only when
  `STOREFRONT_CUSTOMER_AUTH_ENABLED === "true"`. `createCustomerAuth()`
  builds Better Auth once per process (a failed build is not cached).
- Customer Google: `user.validateUserInfo` (`validateCustomerUserInfo`)
  refuses any Google identity Google has not verified (403
  `google_email_not_verified`) before a user or account row is written, on
  create, link and returning sign-in; this closes the unverified-email
  takeover (integration test `customer-google-takeover`).
  `requireEmailVerification` and `prompt: "select_account"` stay on the
  provider. One Tap may create accounts (owner decision; no `disableSignUp`);
  the sign-in page and One Tap fallback say so and link Terms and Privacy.
  Implicit linking stays off and Google is not a trusted provider, so a
  customer whose email already has an account is sent to sign in with an email
  code or password (keeping the normalized `callbackURL`), then Settings → Connect Google (`linkSocial` with
  `errorCallbackURL` back to Settings; error codes map to fixed copy). Every
  Google button and prompt passes `fetchOptions.onError`, which treats only the
  `EMAIL_NOT_VERIFIED` / `google_email_not_verified` codes as an email problem.
  The One Tap card is offered on every public page except `/account`,
  `/checkout` and `/order` (`lib/google-one-tap-policy.ts`), and `autoSelect`
  stays off. `lib/google-identity.ts` calls Google's `initialize` once per tab
  and passes no listener to `prompt()`, since both raise console warnings.
  Chrome draws the card itself (FedCM). Elsewhere, when Google has drawn
  nothing, our own panel with the Google button shows; closing it rests it for
  7 days in `localStorage`. Google's waiting period after a closed card cannot
  be bypassed.
  The shell's One Tap prompt loads its fallback and error copy on demand
  (client-JS budgets). Sign-out goes through `signOutCustomer()`, which calls
  `preventSilentAccess()` so FedCM cannot silently sign back in.
- Customer email codes: the bundled `emailOTP` plugin is the main email path on
  sign-in and register. Accounts open with Google or a code only (COM-ADR-041):
  `closedCustomerPasswordPaths` turns off password sign-up and email links, and a
  password is added later in Settings. A code has 6 digits, lasts 10
  minutes, allows 3 tries, is stored hashed in the existing verification table
  and works once; a new code replaces the old one. A code creates the account
  if there is none and proves the email. Used on an unverified account, it
  removes any password set before. Only type `sign-in` sends mail, and
  `closedCustomerCodePaths` turns off the plugin's other endpoints; recheck both
  lists on a Better Auth upgrade. Limits per visitor IP: 6 codes in 10 minutes, 5
  tries a minute. A failed send is only logged, so the page points to spam and
  "Send a new code".
- Account emails (codes, reset and deletion links) take from one daily allowance,
  40 in all and 20 per visitor (`customer-email-allowance.ts`), so order emails
  always fit the mail plan, even when two windows meet in one day. Raise both
  numbers with the plan. Over it, a code and an account deletion say so; the
  password reset page answers as usual, so it never tells who has an account.
- `claimInquiryRateLimit` stores the time its window **ends** in
  `storefront_rate_limit.last_request`: Better Auth shares the table and deletes
  rows whose time is older than about 10 minutes. A logged `duplicate key` error
  on `storefront_rate_limit_key_unique` is harmless: two first requests arrived
  together, and Better Auth retries the second.
- `/account/settings` (`resolveCustomerSettingsState`) redirects signed-out
  visitors to sign-in with `callbackURL`; sign-in links keep the requested
  destination. Auth pages ignore repeated query parameters.
- `/account/recover` both requests a reset link and, with the `?token=` that
  link carries, sets the new password (it sends no referrer and removes the
  token from the address bar). A reset signs out every device; a change in
  Settings signs out the others. Change password, name and account deletion have
  their own rate limits. Reading the session is not rate limited: every page
  asks for it, through `lib/customer-session-client.ts` only, which shares one
  request between callers that ask together.
- Account pages say only what to do: short labels, no introductions, and no
  sentence that repeats its heading or button.
- Email layout: every email from both apps is built by `renderEmail` in
  `@perfume-aura/db/email-layout` (HTML and plain text from one content object,
  all values escaped). Its logo is the storefront's public
  `/brand/email-wordmark.png`; keep that path.
- Outgoing mail: both apps resolve SMTP through `@perfume-aura/db/smtp-policy`,
  which holds the approved hosts, the TLS rules and the `@perfumeaura.com`
  sender rule. A new email kind must reach the storefront's outbox drain
  (`order-email-outbox.ts`) before Ops queues it: the drain permanently fails a
  kind it does not know.
- Deletion emails open `/account/delete` (`customerDeletionEmailUrl`), which asks
  for sign-in if needed and deletes only on its button. Orders stay with no
  customer attached. Claiming a guest order writes an `order_claimed` order
  event; never write `customer_order_claims`, whose user reference would block
  deletion.
- `/api/customer-auth/[...all]` returns 404 before importing Better Auth; it
  caches the loaded handlers, but a failed load is cleared so the next request
  retries instead of returning 503 until restart.
- Checkout, reviews, returns, claim-order, addresses, and delivery-area **statically
  import** customer auth (claim-order also imports `@perfume-aura/db`) and then
  404. Do not “fix” that without review.
- Disabled account **pages** render flags-off UX; they do not 404.
- Browser mutations require the exact storefront `Origin`; `sec-fetch-site:
  cross-site` is rejected (`isTrustedStorefrontMutation`).
- The CSP (`apps/storefront/lib/security-headers.ts`) must keep the Cashfree
  hosts in `form-action`: the SDK opens the payment page by posting a form, and
  a blocked form fails silently.
- Password length 12–256. Generic reset responses. Never expose
  `BETTER_AUTH_SECRET`, `CUSTOMER_AUTH_SECRET`, SMTP passwords, or database URLs.

### Database package workflow

`packages/db` owns schema, migrations, the pooled client, and inventory APIs.
`drizzle.config.ts` fails closed without `DATABASE_URL_DIRECT`. Applications
import schema only through `@perfume-aura/db`.

```bash
pnpm db:generate
pnpm db:migrate
pnpm --filter @perfume-aura/db seed
```

Grant SQL: `packages/db/sql/ops-runtime-grants.sql`,
`storefront-runtime-grants.sql`, `storefront-payment-finalizer-grants.sql`.
Reapply restricted grants after every production schema change. Procedure:
[`OPERATIONS.md`](OPERATIONS.md#migrations-and-runtime-grants).

Inventory rules that remain in force:

1. `applyMovement()` owns non-commerce receive, return, sale, damage, and
   adjustment. Commerce checkout uses `reserveCheckoutStock` /
   `releaseCheckoutReservations`. The finalizer role may only bind an authentic
   Cashfree session, cancel a failed/expired bound intent, and settle an
   independently verified payment. `consumeCheckoutReservations` is owner-only
   support/test plumbing.
   "Add bottles" sends one key for both kinds: `fillBottlesAhead` and a plain
   receive each refuse a key the other already recorded, so a retry after a
   lost answer never adds them twice.
2. Stock never goes negative. Sales respect `available = on_hand - qty_reserved`.
   Ops sales (`completeOpsSale`) sell finished bottles first, then make the
   shortfall at sale: oil from FIFO `oil_lots` at the product series' share
   (ceiled ml; Signature 105 ml at 50% uses 53 ml), base mixture for the rest,
   plus the size's linked bottle and optional box, all in one transaction.
   Storefront checkout (`0023`, replacing the `0017` routines) follows the same
   rule in two steps: reserving holds finished bottles
   (`product_variants.qty_reserved`), then oil (`oil_reservations`), base,
   bottles and boxes (`supply_reservations`, `supply_items.reserved_quantity`)
   for the shortfall; settling consumes exactly those holds. What each line
   will make is frozen on `stock_reservations`, so a later recipe change does
   not alter an open checkout. Every other consumer uses unreserved amounts:
   Ops make-at-sale and stock corrections cannot take held material.
   `storefront_available_quantity` (`availableToOrder()`) is the only
   availability check for the catalog, cart, checkout and Ops readiness. It
   answers per variant and is capped at 10, so the storefront role never sees
   raw stock. Lines that fit alone can still compete for the same material;
   the reservation then fails, the cart reopens and checkout returns
   `CART_CHANGED`.
3. Owner-authorized local invoice-line returns restore finished stock, never
   restore consumed oil, and never imply a provider refund.
4. `0013_silly_vanisher` added the Better Auth 1.7.0 issuer column;
   `0018_better_auth_provider_identity` makes it nullable and keys identity by
   provider for 1.7.3+, failing closed on duplicate provider identities.
   `0014_oil_lots` owns the concentrate ledger. `0016_even_silk_fever` adds
   optional oil-lot provenance. `0017_storefront_sale_settlement` owns
   reservations and finalizer routines. `0020_series_supplies` adds
   `product_series` (oil share, reorder level), `series_sizes` (price, linked
   bottle/box), `supply_items` (bottle, box, one active base) and the
   append-only `supply_movements` ledger, and seeds Inspired and Signature at
   50% with their sizes.

Shipment rules: `applyShipmentUpdate` and `clearShipmentTracking`
(`apps/ops/lib/commerce-shipments.ts`) are the only shipment writers; legal
moves and tracking-link validation live in `commerce-fulfilment.ts`. Each call
locks the order row, then the shipment, refuses a stale `expectedUpdatedAt`,
and writes `shipment_events`, `ops_audit_events` and any order event in the
same pooled transaction. Audit metadata keeps only the tracking link's host.
Shiprocket: `lib/shiprocket.ts` is the only API client, `commerce-booking.ts`
owns booking, and `POST /api/webhooks/parcel-updates` receives courier updates.
Remote calls run outside transactions; booking state has no table but is folded
from `shipment_events` metadata (`shiprocket-booking-state.ts`), so each step is
saved before the next call.
Catalog: `lib/commerce-catalog.ts` owns the product photo, the publication
blockers and series-page placement. An uploaded photo is shrunk in the browser
(`lib/photo-upload.ts`, at most 900 KB and 1600 px), recognised as WebP or JPEG
from its own bytes (`lib/photo-size.ts`) and stored once under its SHA-256 in
`product_photo_files`; the storefront serves it at
`/images/uploads/<sha256>.<webp|jpg>`, which never changes. That route ignores
the catalog flag so a photo can be checked before launch.
Sending again: `lib/commerce-order-resend.ts` reopens a returned order whose
parcel was received back. Each round counts `sent_again` events
(`countOrderResends`, `packages/db/src/order-restock.ts`) and adds a suffix to
the shipment, receipt and stock idempotency keys, so a second trip never
collides with the first.
Refusals reach staff through
`runCommerceChangeFor` (`lib/commerce-refusal.ts`); anything else stays generic.
Prices: `writeVariantPriceInTransaction` (`packages/db/src/variant-price.ts`) is
the only writer of a price in Ops. It sets `product_variants.retail_cents` (shop,
invoices, finance) and `variant_prices.amount_minor` (website, checkout; the only
one the storefront role can read) to one amount and audits the change. The
importer refuses to change a saved price, and `pnpm catalog:seed-ops` prints
insert-only SQL.
The storefront's `commercePolicyIssues` (`lib/commerce-policy.ts`) is the one
list of settings that block checkout; the launch check reads it too.
The storefront reads shipments only through `lib/customer-orders.ts`, whose
projection (`lib/customer-order-tracking.ts`) returns status label, courier,
AWB and a re-validated link and an allow-listed event timeline, never notes,
actors, payloads or the failure reason.

Address and shipment schema (`0021`):

- `storefront_customer_addresses` (`storefrontCustomerAddresses`): owned by
  `user_id` (cascade), `address_type` `home|work|other`, `phone` and optional
  different `alternate_phone` matching `^\+91[6-9]\d{9}$`, `address_line_2`
  NOT NULL, `landmark` NULL not empty, `state_code` from `indianStateCodes`
  (no `IN-`), `postal_code` `^[1-9][0-9]{5}$`, `country = 'IN'`. Limits:
  recipient ≤160, lines ≤240, landmark ≤160, city ≤120; mirror them in zod.
  One default per user (partial unique index, 23505: clear the old default
  first in the same transaction); a trigger refuses the 11th address (23514)
  and any `user_id` change (55000). `apps/storefront/lib/customer-addresses.ts`
  is the only reader and writer. On the first read or new address it moves a
  leftover `storefront_customer_profile` row into the book (replacing the
  `0021` copy if the profile is newer) and deletes the row; nothing writes that
  table any more. While the PIN check is open, a new or changed
  PIN must be served; while it is closed, addresses are saved unchecked.
  Checkout re-checks every PIN either way.
- One order has one shipment (`shipments_order_id_unique`, `0024`). Everything
  that changes an order, its shipment, refunds or returns locks the order row
  first, then those rows, then products and variants by id.
- `ops_audit_events` rows for refunds, cancellations, voids and prices are
  written in the transaction that makes the change
  (`recordOpsAuditInTransaction` in `packages/db`).
- `shipments` adds `tracking_url` (https, ≤2048), `packed_at`,
  `out_for_delivery_at`, `last_delivery_failure_at` and a customer-safe
  `delivery_failure_reason` (≤280, requires the failure time).
- `shipment_events` is Ops-only and append-only (55000 on UPDATE/DELETE), with
  a composite FK on `(shipment_id, order_id)`, `source` `manual|webhook|poll`,
  `actor_id` exactly for `manual`, `raw_payload` only for webhook/poll,
  required `occurred_at` and a unique `idempotency_key` (≤200).
- Grants: storefront reads/writes addresses and reads shipments, with no access
  to `shipment_events`; Ops reads addresses and selects/inserts
  `shipment_events`. New order event types that staff should see by name go in
  `STAFF_VISIBLE_ORDER_EVENT_TYPES`.

## Local development and validation

```bash
pnpm check
PERFUME_AURA_TEST_DB_URL='<migrated-disposable-loopback-url>'
TEST_DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL_DIRECT="$PERFUME_AURA_TEST_DB_URL" \
  pnpm db:migrate
TEST_DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL_DIRECT="$PERFUME_AURA_TEST_DB_URL" \
  pnpm test:integration
node deploy/storefront-vps/test-contract.mjs
git diff --check
```

A test that creates its own database drops it in teardown without `WITH (FORCE)`:
`pool.end()` returns before the server has closed the connections, and forcing
them shut fails the file with a late error. Setup may still force the drop.

On macOS, start a local PostgreSQL with `LC_ALL=en_US.UTF-8`; without it the
server can stop with "postmaster became multithreaded during startup".

To see the real cart and `/checkout` locally, start `next dev` with
`NODE_ENV=test`. In `development` the preview cart always reports checkout as
closed, so its button stays off and `/checkout` shows the wrong header. Next.js
may then rewrite `apps/storefront/tsconfig.json`: discard that change. Local
sign-in works only at `http://localhost:3001` (storefront) and
`http://localhost:3000` (Ops).

`pnpm check` runs deployment self-tests, `pnpm commerce:verify`, lint,
typecheck, unit tests, both production builds, both client-JS budget asserts,
and the workspace plus ops-runtime audits. Integration tests are **not** inside
`pnpm check`.

Tests use Node built-in runner via `tsx --test` (not Vitest/Jest). Inventory
guard: `scripts/check-test-inventory.mjs`, which prints the file counts. DB and Ops integration use
`--test-concurrency=1`.

End the database pool in every integration file, or it idles ten seconds before
exiting. Ops tests take the package from `apps/ops/lib/test-database.ts`: tsx
gives a direct `import()` a second copy whose pool is not the app's.

Ops local bootstrap:

```bash
pnpm db:migrate
pnpm --filter @perfume-aura/db seed
pnpm dev:ops
```

Create the owner at `/sign-up`, with `OPS_OWNER_SETUP_EMAIL` set in the ignored
`apps/ops/.env.development.local`. Without `SMTP_*` settings the dev server prints
the code in its terminal; a production server never does. `seed:owner` still works.

Owner seeding is atomic and idempotent. Normal recovery uses
`/forgot-password`. Destructive recovery belongs in
[`OPERATIONS.md`](OPERATIONS.md#owner-recovery-and-break-glass).

## CI, packaging, and impact classification

`.github/workflows/ops-pack.yml` (`ci-and-ops-artifact`):

| Job | Runs |
|---|---|
| `deployment-impact` | Central fail-closed planner for validation and publication. Markdown-only → neither surface; deployment tooling → validate both/publish neither; drizzle/sql → validate/publish both plus `ops_migration_blocked` |
| `storefront-quality` / `ops-quality` | Surface lint, shared dependency typecheck/unit tests, production build, and client-JS budget only for the planned surface |
| `shared-database-integration` | Database integration once when either runtime is affected |
| `storefront-integration` / `ops-integration` | Application integration tests only for the planned surface |
| `verified-storefront-source-build` | Linux standalone build, smoke, container validation and checksummed artifact |
| `verified-ops-artifact` | Ops standalone ZIP, checksum, manifest, and hardened container validation only when ops is affected |
| `quality` | Stable required-check aggregator; succeeds for Markdown-only changes after repository contract tests and rejects missing/extra surface work |
| `publish-and-deploy-vps-ops` / `publish-and-deploy-vps-storefront` | independent, gated releases only after `quality`; migrations block both |
| `block-runtime-deploy-on-database-migration` | fails closed |

On main, `deployment-impact` compares with the commit of the last run that
finished, not with the push before it: GitHub cancels a waiting run when a newer
push replaces it, and its changes must still be released. A failed run counts as
finished, so re-run it; the next push does not release what it held back. A
re-run keeps the workflow file of its own commit: if that file was the fault, fix
it on main, then dispatch `deploy_target` for the surface that was held back.

CodeQL is a separate workflow. Commerce maintenance cron is flags-off unless
`STOREFRONT_COMMERCE_MAINTENANCE_ENABLED=true`.

The manifests under `scripts/ops-runtime-deps/` supply Sharp to both standalone
builders, so changes select both surfaces. Deployment-tooling edits validate both
without publishing. CI never creates a secondary deployment branch.

| Script | Command |
|---|---|
| `build-hostinger-storefront-source.sh` | `pnpm hostinger:build:storefront` (Linux standalone for VPS CI) |
| `pack-ops-standalone.sh` | `pnpm ops:pack` |
| `verify-production-deploy.mjs` | `pnpm ops:verify-production-deploy` |
| `verify-commerce-foundation.mjs` | `pnpm commerce:verify` |

The ops packer pins Node `26.15.1`, npm `11.21.3`, and pnpm `12.31.0`. The
storefront source build uses CI Node `26.15.1` and pins pnpm `12.31.0`.
Both reject secret-shaped output, verify Linux x64/glibc Sharp, and smoke their
materialized servers.

Search/discovery implementation lives in `apps/storefront/lib/seo.ts`,
`editorial-guides.ts`, and `public-business.ts`. Product contract:
[Product behavior](COMMERCE.md#product-behavior). Keep unconfirmed facts such as opening
hours out of the Store schema.

## Performance engineering

Preserve auth, money, database, release-lock, accessibility, and deployment
contracts. Client-JS budgets are asserted by `pnpm check`, not by CI `quality`.
They cover what a page downloads first. The cart drawer is not in that download:
`LazyCartDrawer` loads it once the page is idle, or when the cart is opened, and
falls back to `/cart` if the file is gone. Import it only through that component.
Both `next.config.ts` files point `@hugeicons/core-free-icons` at its per-icon
entry (`dist/esm/index.barrel`): since 4.5.1 the main entry is one module with
every icon, which puts about 10 KB of unused icons on every page.

| App | Route | Budget (bytes) |
|---|---|---:|
| Storefront | `/` | 231_000 |
| Storefront | `/shop` | 224_000 |
| Storefront | `/products/[slug]` | 240_000 |
| Storefront | `/cart` | 218_000 |
| Storefront | `/checkout` | 233_500 |
| Storefront | `/search` | 235_000 |
| Storefront | `/account/sign-in` | 235_000 |
| Ops | login | 591_000 |
| Ops | forgot / reset / 2FA | 579_000 / 589_000 / 602_000 |
| Ops | sign-up | 558_000 |
| Ops | dashboard (includes the nav shell) | 1_040_000 |

iPhone Safari is the slowest target, and `storefront-motion-contract.test.ts`
guards these rules:

- Draw large soft light as a gradient, never a CSS `blur()`: with one
  90px blur behind the hero, Safari did about 13 times the drawing work.
- Product cards use no `backdrop-blur` and no 3D transform, and
  `content-visibility: auto` skips cards far off screen. The stage's aspect
  ratio keeps its size, so nothing shifts.
- Endless loops go through `attachContinuousMotionGuard`, which also pauses them
  off screen.
- The homepage opening gives way to the page if its motion has not started
  within 1.2 seconds, so a slow connection never waits behind it.

Animate only `transform` and `opacity` where behavior remains equivalent;
preserve reduced motion. Generated traces stay untracked. Fresh measurements and `CURRENT_STATE.md` own acceptance; do not reuse old attestations.

## Observability code and privacy

Neither PostHog nor Sentry is a source of truth for commerce, authentication,
inventory, or finance. Provider SDKs remain disabled when their environment
identifier is absent.

Both applications contain the official Next.js instrumentation surfaces:

```text
instrumentation-client.ts
  -> Sentry browser errors + route transitions
  -> deferred PostHog initialization after page load

instrumentation.ts
  -> sentry.server.config.ts for Node
  -> sentry.edge.config.ts for Edge
  -> Next.js onRequestError hook

app/global-error.tsx
  -> captures root React failures and provides an accessible retry surface
```

PostHog initializes after page load, captures page-view/page-leave activity and
the allowlisted `storefront_contact_action` event, and registers an application
discriminator. Contact actions contain only `application`, `surface`, and
`action`. Broad DOM autocapture, surveys, experiments, feature flags, exception
capture, and session replay remain disabled. Storefront persistence is
`sessionStorage`; ops is `localStorage`.

Privacy sanitizers remove direct-identifier property keys, request bodies,
headers, cookies, query strings, fragments, and opaque URL tokens. Authenticated
identification uses only the stable internal user ID. Do not add console
capture, DOM autocapture, session replay, or email identification without a
separate privacy review.

Activation procedure:
[`OPERATIONS.md`](OPERATIONS.md#observability-configuration-and-activation).

## Quality and accessibility

- Storefront: use the official shadcn CLI; shared primitives belong in
  `packages/ui`. Ops: use Astryx components; app wrappers belong in
  `apps/ops/components/astryx/`.
- Keep secrets only in ignored local env files or the owning platform's secret
  store: separate root-owned VPS environment files for storefront and Ops.
- Use persistent labels, semantic buttons, 44px minimum targets, inert closed
  drawers, focus restoration, and reduced-motion-safe animation.
  Shared storefront controls set `outline-none`, so a class that drops their
  ring (`focus-visible:ring-0`) must add `focus-visible:outline-solid`.
- Each public release flag opens only once its owning acceptance evidence is
  recorded.

## Pending outcome

Do not treat CI `quality` as `pnpm check`. Capture privacy-safe Core Web Vitals
only after approved catalog content is live. Next actions live in
[`BLOCKERS.md`](../BLOCKERS.md).
