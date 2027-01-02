# Current state

Fresh provider, DNS, endpoint and repository evidence outranks this file.
Never infer a live release from Git HEAD. Never record secrets or customer data.

## Live system

| Surface | Owner | Live source |
|---|---|---|
| `perfumeaura.com` | VPS Caddy → loopback 3031 → storefront | `f769bab396192711295890d74f4ea33827fda5f5` |
| `www.perfumeaura.com` | Caddy HTTPS 308 to apex, preserving path/query | Same storefront |
| `checkout.perfumeaura.com` | Caddy HTTPS 308 to `https://perfumeaura.com/checkout`, dropping path/query | Same storefront |
| `app.perfumeaura.com` | VPS Caddy → loopback 3020 → Ops | `f769bab396192711295890d74f4ea33827fda5f5` |

VPS: Hostinger KVM2, public `194.164.149.3`, Tailscale `100.119.191.103`.
Admin: `ssh khanect-vps`. The server's Tailscale key does not expire; the owner's
Mac must sign in to Tailscale again before 2027-06-27. SSH is private; HTTP/HTTPS are public only through
Cloudflare. GoDaddy owns registration. Cloudflare nameservers
(`kanye`/`michelle.ns.cloudflare.com`) own DNS and proxy apex, www, checkout and app to
the VPS; UFW admits web traffic only from Cloudflare ranges. www and checkout
are CNAMEs to apex; there is no origin AAAA. Cloudflare Web Analytics injects its beacon,
which both apps' CSPs allow. See Operations, Cloudflare edge.
Mail is received through Cloudflare Email Routing: the apex has
Cloudflare's MX, DKIM (`cf2024-1._domainkey`) and SPF records, and
`support@perfumeaura.com` forwards to the owner's business Gmail; every other
address is dropped. `app` keeps its null MX and `v=spf1 -all`. DMARC is
`p=reject` with strict alignment. Both apps send through Resend (Tokyo) as
`support@perfumeaura.com`; its DKIM (`resend._domainkey`) on the apex is what
passes DMARC, and its bounce hosts are the DNS-only CNAMEs `send` and `rsend`,
so the apex SPF record stays Cloudflare-only. Preserve these records and the
verification TXT.
Do not create `shop` or `www.app`.

Both apps use the self-hosted VPS PostgreSQL; Neon is no longer used by any
runtime. The Neon project still exists unused; production started from a
fresh schema, so it holds no Neon data. The journal records `0000`–`0027`;
`0020`–`0027` were applied manually per Operations, each after a full
pgBackRest backup and with all three grant scripts reapplied without drift
(latest backup before a migration: `20261223-123739F`). No delivery PINs are
loaded yet, so nothing is deliverable.

PostgreSQL 18.6 from `deploy/postgres-vps/` listens on loopback
`127.0.0.1:55442` (55432 belongs to another project); there is no pgAdmin. Each app reaches it only through its own PgBouncer
(`postgres-pooler:6432`, no host port) on its existing Docker network, with
distinct roles `ops_runtime`, `storefront_runtime` and
`storefront_payment_finalizer`; the bootstrap verified their grants. Its
root-owned checkout is `/srv/perfume-aura`, settings and secrets are in
`/etc/perfume-aura-postgres/`, and the trusted Node is
`/opt/perfume-aura-node/bin/node` (`26.12.1`, behind the source pin; only
the owner-seeding helper uses it). pgBackRest keeps encrypted backups in the
`perfume-aura-pgbackrest-repo` volume; a full backup after cutover, WAL
archiving with `failed_count = 0`, an isolated restore drill and the backup
timers pass. The container healthcheck runs `pg_isready` as the `postgres` OS
user, so probes no longer log peer-auth failures. These backups do not survive loss of the VPS; a free second copy
outside it is still open ([how](SERVER_REBUILD.md#keep-these-off-the-server)).

## Deployment status

- Storefront: protected main → scoped checks → checksummed Linux standalone →
  immutable GHCR image → Tailscale forced SSH → hardened container.
  `VPS_STOREFRONT_AUTO_DEPLOY_ENABLED=true`. Each main merge that touches the
  storefront deploys it; full public acceptance passes; `VPS_STOREFRONT_PUBLIC_VERIFICATION_ENABLED=true` checks
  future releases.
- Ops uses an independent image and deploy identity.
  `VPS_OPS_AUTO_DEPLOY_ENABLED=true`. Ops acceptance (live, ready, version,
  unauthenticated session) and storefront checks pass. Ops sends
  `X-Robots-Tag: noindex, nofollow` on every page.
- Live SHAs come from each surface's `/api/health/version`; the image digest
  changes on every deploy, so read it from the deploy run. The runtime settings are root-owned mode 0600 in
  `/etc/khanect/perfume-aura-storefront.env`; app auth secrets remain separate.
  Forced SSH probe succeeds and arbitrary commands are denied.
- Private and public acceptance pass: eight discovery URLs, exact source, real
  static asset, locked commerce and www redirect. Browser checks confirm all
  114 discovery scents and disabled purchasing. Ops acceptance also passes.
- The storefront and Ops both run `f769bab`. The storefront container check
  also asks the database. Its iPhone Safari speed was measured on a simulator,
  not yet on a real iPhone. Ops: screens rebuilt around oil,
  bottles, packaging and base, what to buy, online orders and money; sales by
  channel; stock never recorded twice after a lost answer; business days in
  India time (`BUSINESS_TIMEZONE=Asia/Kolkata` in the runtime env). Live oil,
  base, bottle and box counts are still 0. One price per bottle, confirmed
  and saved by the owner, which the website shows, the
  approved no-GST tax setting, the orders-to-pack count and alert, order filters, cancelling a paid order, refunds, returns with restocking, shipment
  steps, the PIN code import, customer order tracking, and materials held
  by open checkouts shown in Packaging and base and kept out of sales. Ops has
  the live Cashfree keys since 2027-01-02, for cancelling and refunding; no live
  refund has been made yet. Shiprocket booking,
  label, tracking and cancelling are hidden until its settings exist. Staff can
  upload or set product photos, and a refused publish names what is missing. A
  returned order can be sent again while all of its money is still here. A payment that
  lands after its order closed is recorded and listed under Refund due; staff
  refund it by hand. Customers will get
  an email for each parcel and return step once the maintenance job that sends
  them is on. Storefront: the
  launch check (closed to anyone without the maintenance secret), wording that
  follows whether checkout is open, returns of chosen bottles; checkout that
  follows each series' recipe and refunds in parts; sending a refund Ops left
  unsent (the maintenance job that does it is still off);
  customer accounts, open (Google or email-code sign-in, paged orders, name,
  optional password, confirmed deletion); scent notes on 72 of the 79 Inspired
  product pages (COM-ADR-043); dark account, cart, order and
  checkout pages, with Google's account card offered on every public page
  (COM-ADR-040); payment resume and the CSP rule that lets the
  browser reach Cashfree, both closed; the PIN-first checkout, the address book
  of up to 10 addresses,
  all-India per-PIN delivery with no PINs loaded yet (COM-ADR-042; the public PIN check stays 404 while flags
  are closed), the cart drawer loading after the page, the public policy pages (`STOREFRONT_POLICIES_PUBLISHED`
  true) worded for 1 to 15 business days by PIN, order times in IST, and
  `/checkout` 404 while checkout is closed. Storefront and Ops acceptance
  pass.
- Markdown-only changes must not deploy. Storefront-only releases must not
  deploy Ops or apply migrations. Database changes fail closed at the owner gate.
- Source pin is Node `26.15.1` / npm `11.21.3` / pnpm `12.31.0` on
  `node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e`.
  Both live apps run Node `26.15.1`.

## Active release locks

Source runs Next.js `16.5.3`, React `19.3.1`, Better Auth `1.7.32`, ESLint `10.17`,
Sentry `11.29.0`, Sharp `0.35.6`, Nodemailer `11.4.1`, PostHog `1.467.13`, Astryx
`0.7.36` and pnpm `12.31.0`. `semver` is overridden to 6.3.2/5.7.3
(GHSA-rfgr-cjwv-66j6), and Sentry's build-time `glob` to 15.0.21
(GHSA-ph72-6qx5-m2gq, GHSA-w4g8-mp59-hhc3). The production and full audits pass. CI integration runs the production `postgres:18.6-trixie` base digest;
the protected context keeps its `postgresql-16-integration` name. Docker Hub has
since republished that tag under a new digest: review the image lock deliberately.

Next dependency pass: run `pnpm outdated -r`, which applies the 24h quarantine,
and keep `pnpm check` and both audits green. Nothing was waiting on
2026-12-29. Nodemailer sends every email: after changing it, compare both apps'
mail with the old version against a local TLS server. Held: the `deploy/postgres-vps`
production database images (`18.6` runs, `18.7` is out), which change only with a
production verifier run (see Operations).

The project is in production and opening for real sales (owner decision,
2026-12-24). [BLOCKERS](../BLOCKERS.md#5-opening-order) owns the opening order.
Not switched on yet: `STOREFRONT_PUBLIC_RELEASE`,
`STOREFRONT_CHECKOUT_RELEASE_APPROVED`,
`STOREFRONT_INQUIRIES_ENABLED`,
`STOREFRONT_COMMERCE_MAINTENANCE_ENABLED`,
`STOREFRONT_INQUIRY_EMAIL_ENABLED`,
`OPS_TWO_FACTOR_REQUIRED`, and
`OPS_STAFF_INVITES_ENABLED`.
Database checkout is also off and opens with checkout.
`STOREFRONT_CUSTOMER_AUTH_ENABLED` is true since 2026-12-24: customers can create
accounts, on the owner's explicit yes ahead of the other launch gates.
`STOREFRONT_POLICIES_PUBLISHED` is
true: the policy pages are public, with the operator's legal name from the
root-owned env.

Production Compose explicitly keeps `STOREFRONT_PREVIEW_CATALOG=false` along
with the other storefront release locks; discovery catalog acceptance passes.
The Compose file on the VPS matches the repository and sets
`STOREFRONT_OPS_PRICES` to `"true"`: the website shows Ops prices. It is not a
release lock. All 322 prices matched before and after the switch.

Visitors see 114 discovery products (79 Inspired, 15 Unknown, 20 Signature),
322 owner-priced variants. Until checkout opens, WhatsApp is the order/contact
path, shop/products are noindex and `/checkout` is 404, signed in or not. The sellable catalog is published from Ops.

Future migrations stay manual until the automated database release is installed
and enabled; `block-runtime-deploy-on-database-migration` stops runtime deploys
of migration changes meanwhile.

## Credential state

Both root-owned application env files point only at their VPS poolers with
their own roles; no pre-cutover `*.pre-vps-postgres-*` copies remain. Storefront
auth and maintenance secrets are independently generated; the storefront
database now holds real customer accounts and sessions. Ignored local env files may still
reference Neon; local work must use disposable loopback PostgreSQL. The single Ops
owner account moved to the owner's new email on 2026-12-29 through the emailed-code
sign-up, which is closed again; it uses a password only, without sign-in codes.
GitHub has no maintenance secret configured and its maintenance enablement is
unset, so scheduled workers remain inactive. Do not reuse retired hosting envs
for recovery: their credentials are stale; current VPS envs own recovery.

Google OAuth project `perfume-aura-signin` has the `Perfume Aura Storefront`
web client for apex origin and `/api/customer-auth/callback/google`. Google
published it to production on 2026-12-24 with the home, privacy and terms links;
it asks for no sensitive permissions, so no permissions review applies. Its
branding check failed that day because the business Google account, which owns
the project, had not proven the domain. It is now an owner of the existing
`perfumeaura.com` Search Console property, beside the verified owner; until the
check is retried and passes, the sign-in page shows `perfumeaura.com` as the
name. DNS holds two `google-site-verification` TXT records: the older one proves
the verified owner and must stay. The
client ID/secret are in the ignored local storefront
env and the root-owned VPS storefront env, and the running container has them
loaded; Google accepts them. Both VPS envs hold Resend SMTP settings
with one sending-only key per app, loaded by the running containers. Customer
accounts are open. Proven live on 2026-12-24: a real Google sign-up, the signed-in
account pages, and a password email that reached the inbox; `/checkout` stays 404
when signed in. Email-code sign-up and account deletion are still to be proven.

## Cleanup boundaries

Repository working policy: one primary checkout on `main`, no retained feature
or deployment branches and no extra worktrees. No third-party review bots
(CodeRabbit and the ChatGPT Codex connector were uninstalled); GitHub Actions
and CodeQL own PR checks. Integrate useful changes through
protected PRs, then remove their branches. GitHub deploys accepted images to the
VPS; no workflow creates or advances a Hostinger source branch.

No Perfume Aura Web App remains on Hostinger: the `perfumeaura.com` and
`app.perfumeaura.com` Web Apps, their provider Git connections and the
`HOSTINGER_*` repository variables are removed. The expired Hostinger
Business plan serves nothing: checked on 2026-12-24, `khanect.com` and
`alarifgeneralhospital.com` run on Cloudflare Workers and `mobitron.in` on the
VPS. Hostinger deletes the plan's old data on 2027-01-01 unless it is renewed;
no renewal is needed. Keep the Hostinger account: it holds the VPS and those
three domain registrations.
The owner holds an offline files-only plan backup (2026-12-11 snapshot, no
databases or mail). It includes the retired Perfume Aura Web App env files,
so keep it private and never reuse its credentials.

VPS runs Ops (1), storefront (1), Perfume Aura PostgreSQL (3), Omni Realty
(6), Kalendr (3), Mobitron (1), Khanect Kawave PostgreSQL (1) and
infrastructure (2). Preserve unrelated
projects, volumes and images. No capacity need justifies deleting them.
No private preview container/network remains. Its image and Compose template
are retained as recoverable, inactive build evidence.

Container logs rotate only through Docker's `json-file` driver (daemon default
10 MB × 3, compressed). Do not add a host logrotate rule for
`/var/lib/docker/containers`: `copytruncate` desynchronises Docker's file
offset and makes `docker logs --tail` hang. The former rule is disabled and kept
as `/root/logrotate.d-docker-containers.disabled-20261218`.

Keep `dist/`, credentials, catalog source evidence, migrations and accepted
recovery artifacts.

## Next actions

Owner actions in order, provider status, the next engineering work and
owner-only gates live in [BLOCKERS.md](../BLOCKERS.md).

## Find the owner

- [Operations](OPERATIONS.md): deployment, provider changes, recovery and acceptance.
- [Engineering](ENGINEERING.md): code navigation, Graphify, tests and invariants.
- [Commerce](COMMERCE.md): product behavior, business requirements and launch gates.
- [Reference](REFERENCE.md): catalog evidence and design constraints.
