# Current state

Fresh provider, DNS, endpoint and repository evidence outranks this file.
Never infer a live release from Git HEAD. Never record secrets or customer data.

## Live system

| Surface | Owner | Live source |
|---|---|---|
| `perfumeaura.com` | VPS Caddy → loopback 3031 → storefront | `2bcd3f1d821b8f05ff6ae7b3df176a8c17ca217e` |
| `www.perfumeaura.com` | Caddy HTTPS 308 to apex, preserving path/query | Same storefront |
| `app.perfumeaura.com` | VPS Caddy → loopback 3020 → Ops | `fa64b1fb328038dfecf61b18e77d78025822251e` |

VPS: Hostinger KVM2, public `194.164.149.3`, Tailscale `100.119.191.103`.
Admin: `ssh khanect-vps`. SSH is private; HTTP/HTTPS are public only through
Cloudflare. GoDaddy owns registration. Cloudflare nameservers
(`kanye`/`michelle.ns.cloudflare.com`) own DNS and proxy apex, www and app to
the VPS; UFW admits web traffic only from Cloudflare ranges. www CNAME points to
apex; there is no origin AAAA. Cloudflare Web Analytics injects its beacon,
which both apps' CSPs allow. See Operations, Cloudflare edge. Preserve the
null MX, SPF and verification TXT records.
Do not create `shop` or `www.app`.

Both apps use the self-hosted VPS PostgreSQL; Neon is no longer used by any
runtime. The Neon project still exists unused; it was not copied (quota-locked),
so production started from a fresh schema: migrations `0000`–`0019` applied and
recorded, the `MAIN` location seeded and one Ops owner seeded; no products or
customers yet. `0020_series_supplies` was applied manually on 2026-10-25 after
full pgBackRest backup `20261025-181006F`, with all three grant scripts
reapplied without drift; the journal records `0000`–`0020`.

PostgreSQL 18.6 from `deploy/postgres-vps/` listens on loopback
`127.0.0.1:55442` (55432 belongs to another project); there is no pgAdmin. Each app reaches it only through its own PgBouncer
(`postgres-pooler:6432`, no host port) on its existing Docker network, with
distinct roles `ops_runtime`, `storefront_runtime` and
`storefront_payment_finalizer`; the bootstrap verified their grants. Its
root-owned checkout is `/srv/perfume-aura`, settings and secrets are in
`/etc/perfume-aura-postgres/`, and the trusted Node is
`/opt/perfume-aura-node/bin/node`. pgBackRest keeps encrypted backups in the
`perfume-aura-pgbackrest-repo` volume; a full backup after cutover, WAL
archiving with `failed_count = 0`, an isolated restore drill and the backup
timers pass. The container healthcheck runs `pg_isready` as the `postgres` OS
user, so probes no longer log peer-auth failures. These backups do not survive loss of the VPS; a free second copy
outside it is still open.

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
- Storefront `2bcd3f1d` adds homepage Men/Women/Unisex rails, the Shop Wearer
  filter and the product-led Scent guide; storefront and Ops acceptance pass
  and IndexNow accepted the 8 sitemap URLs.
- The homepage hero cycles only through Inspired Series and Signature Series.
  The cream guide section is removed; the two featured cards are centered on
  desktop. Desktop/tablet/mobile browser checks pass.
- Markdown-only changes must not deploy. Storefront-only releases must not
  deploy Ops or apply migrations. Database changes fail closed at the owner gate.
- Source pin is Node `26.15.0` / npm `11.21.3` / pnpm `12.30.1` on
  `node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818`.
  Both live apps run Node `26.15.0`.

## Active release locks

Source runs Next.js `16.5.3`, React `19.3.1`, Better Auth `1.7.30`, ESLint `10.17`,
Sentry `11.28.0`, Sharp `0.35.6`, Nodemailer `10.6.7`, PostHog `1.466.1`, Astryx
`0.7.27` and pnpm `12.30.1`. `semver` is overridden to 6.3.2/5.7.3
(GHSA-rfgr-cjwv-66j6) and both audits pass. CI integration runs the production `postgres:18.6-trixie` base digest;
the protected context keeps its `postgresql-16-integration` name. Docker Hub has
since republished that tag under a new digest: review the image lock deliberately.

Next dependency pass: run `pnpm outdated -r`, which applies the 24h quarantine,
and keep `pnpm check` and both audits green. Held: the `deploy/postgres-vps`
production database images, which change only with a production verifier run
(see Operations).

All remain false: `STOREFRONT_PUBLIC_RELEASE`,
`STOREFRONT_CUSTOMER_AUTH_ENABLED`, `STOREFRONT_CHECKOUT_RELEASE_APPROVED`,
`STOREFRONT_INQUIRIES_ENABLED`, `STOREFRONT_COMMERCE_MAINTENANCE_ENABLED`,
`OPS_TWO_FACTOR_REQUIRED`, and `OPS_STAFF_INVITES_ENABLED`.
Database checkout must also remain disabled.

Production Compose explicitly keeps `STOREFRONT_PREVIEW_CATALOG=false` along
with the other storefront release locks; discovery catalog acceptance passes.

Visitors see 114 discovery products (79 Inspired, 15 Unknown, 20 Signature),
322 owner-priced variants. WhatsApp is the order/contact path. This is not
approved sellable catalog publication. Shop/products stay noindex; checkout
is unavailable. Customer auth returns 404 before initializing auth/database.

Future migrations stay manual until the automated database release is installed
and enabled; `block-runtime-deploy-on-database-migration` stops runtime deploys
of migration changes meanwhile.

## Credential state

Both root-owned application env files point only at their VPS poolers with
their own roles; no pre-cutover `*.pre-vps-postgres-*` copies remain. Storefront
auth and maintenance secrets are independently generated; customer accounts and
sessions are empty and auth remains disabled. Ignored local env files may still
reference Neon; local work must use disposable loopback PostgreSQL. The owner
created the single Ops owner account with the VPS seed helper (see Operations).
GitHub has no maintenance secret configured and its maintenance enablement is
unset, so scheduled workers remain inactive. Do not reuse retired hosting envs
for recovery: their credentials are stale; current VPS envs own recovery.

Google OAuth project `perfume-aura-signin` has the `Perfume Aura Storefront`
web client for apex origin and `/api/customer-auth/callback/google`. Google
remains in testing mode. Its client ID/secret are in the ignored local storefront
env and the root-owned VPS storefront env, and the running container has them
loaded; customer auth stays off by flag. SMTP host/user/password/from are absent
from that VPS env. Customer auth stays disabled pending provider testing, email
delivery, privacy/deletion acceptance and the existing activation gates.

## Cleanup boundaries

Repository working policy: one primary checkout on `main`, no retained feature
or deployment branches and no extra worktrees. No third-party review bots
(CodeRabbit and the ChatGPT Codex connector were uninstalled); GitHub Actions
and CodeQL own PR checks. Integrate useful changes through
protected PRs, then remove their branches. GitHub deploys accepted images to the
VPS; no workflow creates or advances a Hostinger source branch.

No Perfume Aura Web App remains on Hostinger: the `perfumeaura.com` and
`app.perfumeaura.com` Web Apps, their provider Git connections and the
`HOSTINGER_*` repository variables are removed. The Hostinger Business plan
still holds `mobitron.in`, `khanect.com` and `alarifgeneralhospital.com`; keep
them, email and DNS. That plan has expired and its sites are offline; Hostinger
deletes them and their data unless it is renewed by 2027-01-01.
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

1. Owner: sign in to Ops and enroll TOTP. Optionally delete the unused Neon
   project. Make a free backup copy and the pgBackRest cipher passphrase
   available outside the VPS.
2. Owner: renew or retire the expired Hostinger Business plan (unrelated
   sites) before 2027-01-01; Perfume Aura no longer depends on it.
3. Autonomous main releases: `database-release` (migrate → Ops → storefront) is
   built but disabled. Roles and history are ready; it still needs the VPS admin
   install and `VPS_DATABASE_AUTO_RELEASE_ENABLED`; see Operations.
4. Keep commerce/security gates closed. Owner gates: India counsel, catalog
   facts/media, CA/tax/delivery policies, Google/SMTP/Cashfree, owner TOTP/staff
   denial, telemetry/maintenance, and explicit launch approval.
5. Storefront checkout still assumes 50% oil and finished stock; align it with
   series shares and make-at-sale before any checkout release (see Engineering).
6. Owner: review the live scent tags. Wearer (`lib/scent-audience.ts`) and
   guide family/weather/time-of-day tags (`lib/scent-profile.ts`) describe each
   Inspired reference perfume from public sources; 44 scents have no wearer
   and 43 have no guide tags (all Signature and Unknown, plus held Inspired
   rows). Owner-curated occasions (office, party, wedding) are not modelled.

## Find the owner

- [Operations](OPERATIONS.md): deployment, provider changes, recovery and acceptance.
- [Engineering](ENGINEERING.md): code navigation, Graphify, tests and invariants.
- [Commerce](COMMERCE.md): product behavior, business requirements and launch gates.
- [Reference](REFERENCE.md): catalog evidence and design constraints.
