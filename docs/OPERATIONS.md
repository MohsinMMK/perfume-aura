# Operations

Read [Current state](CURRENT_STATE.md) before provider, DNS, secret, migration
or release work. This file owns procedures, not live SHAs.

## Authority, topology, and safety boundaries

Only Perfume Aura is in scope. Preserve unrelated VPS stacks, Hostinger sites,
email, DNS records, the unused Neon project, recovery artifacts and closed
release flags. GoDaddy owns registration; Cloudflare owns DNS and proxies
apex, www, checkout and app ([Cloudflare edge](#cloudflare-edge)). App auth secrets,
tables and cookies stay separate. Each runtime has its own database role; never
copy Ops auth credentials or database URLs into storefront.

Prefer Hostinger MCP through Docker Gateway, GitHub CLI and private SSH.
Use hPanel only for capabilities absent from the installed MCP tool inventory.
No Cloudflare API token exists here: DNS and zone settings change only in the
owner's Cloudflare dashboard.
Enable only the specific MCP write tool required, verify, then disable it.
Never weaken branch protection, expose SSH publicly or use plan-wide process stops.

## Storefront deployment and recovery

Both applications run on the VPS. [Current state](CURRENT_STATE.md) owns exact
releases and any acceptance still pending. Storefront implementation lives in
[deploy/storefront-vps](../deploy/storefront-vps/).

Storefront production flow:

```text
protected main merge → scoped quality/integration → clean Linux standalone
→ checksummed artifact → immutable GHCR image → Tailscale forced SSH
→ exact-SHA and database container health → exact public acceptance
```

| Setting | Contract |
|---|---|
| Workflow | `.github/workflows/ops-pack.yml`, storefront target |
| Build | `scripts/build-hostinger-storefront-source.sh`; Linux x64/glibc, Node 26.15.1, pnpm 12.31.0 |
| Image | `ghcr.io/mohsinmmk/perfume-aura-storefront@sha256:<digest>` |
| Compose | `/srv/khanect/stacks/perfume-aura-storefront/compose.yaml` |
| Runtime env | `/etc/khanect/perfume-aura-storefront.env`, root:root 0600 |
| Deploy user | `perfume-storefront-deploy`; forced `deploy <40-char-sha> <sha256-digest>` only |
| Deployment state | `/srv/khanect/data/perfume-aura-storefront/{current,previous}.env`, root-only |
| Exposure | `127.0.0.1:3031:3000`; Caddy owns public TLS |
| Isolation | UID/GID 10001, read-only, cap-drop ALL, no-new-privileges, 0.75 CPU, 768 MiB, 256 PIDs, bounded logs |
| CI secret | `VPS_STOREFRONT_SSH_KEY`; never grants Ops or an interactive shell |
| Shared CI transport | `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `VPS_OPS_KNOWN_HOSTS`, `VPS_OPS_TAILSCALE_IP` |
| Enablement | `VPS_STOREFRONT_AUTO_DEPLOY_ENABLED=true`; public acceptance requires `VPS_STOREFRONT_PUBLIC_VERIFICATION_ENABLED=true` |

The source builder materializes pnpm links, copies public/static assets,
verifies Linux Sharp, rejects secrets and checks version/homepage/static output.
The Dockerfile rejects dirty, wrong-app or mismatched artifacts. Build with only
`.hostinger/storefront` as context, never the source checkout or env directory.
`EXPECTED_SOURCE_SHA` is a health assertion, not an embedded-version override.
Public telemetry identifiers must be supplied at build time; runtime secrets
never enter artifacts or GitHub build variables.

CI changes images only. Compose, SSH/sudo policy and deploy-script changes need
a reviewed admin installation, syntax validation and scoped reload; the CI user
must never be able to edit its own root command or authorized key policy.

The storefront container is healthy only when `/api/health/version` returns the
exact SHA and `/api/health/ready` gets an answer from the database. Docker only
marks a running container unhealthy: it does not restart it, and pages that need
no database stay up. A deploy during a database outage is refused, and its
recovery step then also reports failure although the last accepted image is
running again: restore the database, then redeploy. An image built before
`/api/health/ready` existed cannot pass this check. To go back that far, first
install the Compose file from that release.

Provisioning and DNS rules:

1. Preserve current DNS, env and exact accepted recovery artifact. Transfer the
   storefront's own env securely; verify names and flags without printing values.
2. Install the root-owned Compose, forced-command scripts and restricted key.
   Verify probe, invalid-command denial and immutable-image pull permissions.
3. Complete protected CI. Enable only VPS storefront deployment and dispatch
   `deploy_target=storefront`. Do not deploy Ops or apply `0017`.
4. Check candidate version, homepage, static asset, flags and production env.
   Back up Caddy configuration; add only apex/www, validate, then reload Caddy.
5. Change DNS in Cloudflare only. Apex and app are proxied A records to the VPS
   and www and checkout are proxied CNAMEs to apex; there is no origin AAAA. Change only the
   records the task needs; preserve the Email Routing MX/DKIM/SPF records,
   `app`'s null MX and SPF, DMARC, the verification TXT records, other hosts
   and the nameservers. Proxied answers are Cloudflare
   edge IPs, so prove the origin through `/api/health/version`, not `dig`.
   Check `kanye`/`michelle.ns.cloudflare.com` plus public resolvers afterward.
6. Pass [public acceptance](#production-acceptance), enable public CI verification,
   then prove a scoped GitHub release reaches the exact public SHA.
7. Remove obsolete Perfume Aura Web Apps only after backup/acceptance. Preserve
   email, DNS and other sites. Disconnect Hostinger Git triggers and remove
   unused repository variables/token only after confirming no active consumer.
8. Remove the private preview by its exact Compose project. Keep accepted
   recovery images/state; never run global Docker or volume prune.

A failed container startup restores the recorded healthy storefront image.
Public verification failure requires diagnosis; it does not authorize arbitrary
DNS rollback. For an authorized application rollback, read the previous
root-owned SHA/digest and call the same restricted deploy command, then verify.
No Hostinger hosting app is retained, so DNS rollback to shared hosting is not
available; recover on the VPS. Never delete recovery material before accepting
its replacement.

GitHub releases target the VPS only. There is no Hostinger source-promotion job
or deployment branch; retain accepted image/state recovery rather than a provider
Git branch. The Perfume Aura Hostinger Web Apps and their provider Git
connections are deleted.

## Cloudflare edge

Public traffic reaches the VPS only through Cloudflare:

- UFW allows 80/443 only from Cloudflare's published IP ranges (`# Cloudflare`
  rules); SSH stays on Tailscale. When Cloudflare changes its ranges, back up,
  add the new ranges, then remove retired ones. Never open 80/443 to Anywhere.
- Caddy still terminates origin TLS with its own Let's Encrypt certificates and
  sets `X-Forwarded-For`/`X-Real-IP` from `CF-Connecting-IP`. Trust that only
  while the firewall restricts origin traffic to Cloudflare. Better Auth in
  both apps reads that single-value `X-Forwarded-For` by default for per-IP
  rate limits; without it every visitor would share one bucket per path (it
  logs "could not determine a client IP"). Keep the header. Keep the zone's SSL
  mode at Full (strict); check origin renewals in the Caddy journal, since ACME
  now passes through the proxy.
- Both Perfume Aura `reverse_proxy` blocks set `lb_try_duration 10s` and
  `lb_try_interval 250ms`, so Caddy retries refused connections while a deploy
  recreates the container (~1s) instead of returning 502. Keep them when
  editing those blocks.
- The www 308 and the `checkout.` 308 to `/checkout` are answered by Caddy
  behind the proxy; keep them there. `checkout.` must stay a redirect: serving
  the storefront there would need `.perfumeaura.com` cookies, which would also
  reach `app.perfumeaura.com`.
- Cloudflare Web Analytics injects `static.cloudflareinsights.com`, which both
  apps' CSPs allow; it reports to same-origin `/cdn-cgi/rum`. Disable the
  injection in Cloudflare before removing it from either CSP.
- A direct origin request from outside Cloudflare times out by design. Test the
  origin over Tailscale SSH against `127.0.0.1` with the right SNI.
- Email Routing (zone → Email → Email Routing) receives apex mail. One rule
  forwards `support@` to the owner's verified business Gmail; the catch-all
  drops everything else. A new address needs its own rule; a new destination
  must be verified from its inbox. Cloudflare manages the MX and DKIM records
  (locked); disabling Email Routing removes them. Check delivery in the
  Activity log.
- Resend sends all app mail over SMTP (`smtp.resend.com`, port 465, user
  `resend`; the password is an API key). The storefront uses `CUSTOMER_SMTP_*`
  and `CUSTOMER_INQUIRY_NOTIFICATION_TO`, Ops uses `SMTP_*`. Each app has its
  own key with sending access only, so one can be revoked alone. To replace a
  key, the owner creates it and enters it on the VPS through a hidden prompt;
  then recreate that container as in Credential rotation. Keep Resend's
  "Enable receiving" off: it would compete with Email Routing. Delivery results
  are in Resend, Emails.

## Ops deployment and recovery

Ops remains independent: scoped quality/integration/package → verified standalone
ZIP → immutable GHCR image → Tailscale `perfume-deploy` forced command →
hardened container → exact public verification.

Runtime env: root-owned `/etc/khanect/perfume-aura-ops.env`.
Compose: `/srv/khanect/stacks/perfume-aura-ops/compose.yaml`.
Loopback port 3020; 1 CPU, 768 MiB, read-only, UID/GID 10001, no Docker socket.
CI gates: `VPS_OPS_AUTO_DEPLOY_ENABLED` and
`VPS_OPS_PUBLIC_VERIFICATION_ENABLED`. Recovery:
`sudo khanect rollback perfume-aura-ops` only after authorization.
`VPS_OPS_AUTO_DEPLOY_ENABLED=true`. A main change that touches migrations is
refused by `block-runtime-deploy-on-database-migration` until the automated
database release is enabled; apply those migrations manually first. Setting the
variable to `false` stops new Ops deploys, not the running container. Main
publishes run in order: the
[database release](#automated-database-release) (when enabled) → Ops → storefront.
A shared change deploys the storefront only after Ops succeeds, so with Ops
auto-deploy off it stays undeployed. After review, dispatch only
`deploy_target=storefront` when a shared change is safe for the storefront
without updating Ops or applying migrations.

## Production acceptance

```bash
node scripts/verify-production-deploy.mjs <40-character-sha> \
  --target storefront --public-surface storefront \
  --public-base https://perfumeaura.com \
  --www-base https://www.perfumeaura.com --timeout-ms 1200000
node scripts/verify-production-deploy.mjs <ops-40-character-sha> \
  --target ops --public-surface storefront \
  --public-base https://perfumeaura.com --timeout-ms 1200000
```

The release check reads what is open from the repository's Compose file: customer
accounts, the public catalog and checkout. Require exact public version,
release-marked HTML, `/api/health/ready` 200, real static asset, canonical/indexability, genuine 404s and:

- catalog closed: exactly the eight discovery sitemap URLs. Open: every listed
  product and collection page answers and has its own canonical address.
- checkout closed: an empty cart that cannot check out and `/checkout` 404. All
  three switches on: `/checkout` sends a signed-out visitor to sign-in once the
  cart says checkout is enabled, and still 404 while a launch gate holds it.
- customer accounts open or closed as the file says, and www 308 preserving `/shop?probe=1`. Ops also needs live, ready, version,
unauthenticated session and a real static asset; login alone is insufficient.
Check Ops container identity/start time stays unchanged during storefront work.
Use current browser acceptance for desktop/mobile and relevant user journeys.

After an accepted storefront release, `pnpm storefront:indexnow` submits the
deployed sitemap. Receipt does not guarantee indexing. The first public-catalog
release also needs a reviewed list of pages: add
`--seo-mode public-catalog --expected-sitemap-manifest <reviewed-json>`. Without
the list the check follows the live sitemap, so it cannot notice a missing perfume.

## Migrations and runtime grants

### Credential rotation

Obtain authorization for credential changes and coordinated restarts. Inventory
both root-owned env files, matching ignored local URLs and configured CI consumers
without printing values. Generate independent 32+ character secrets; pre-stage
mode-0600 candidates before changing the role password with `ALTER ROLE` as the
VPS owner and updating its `/etc/perfume-aura-postgres/secrets/` file and pooler.
Change only the password, not role identity, grants or schema.

Coordinate promotion of both env files: each rename is atomic, the pair is not.
Before changing the password, validate both candidates as root:root 0600, preserve
all non-rotated settings and confirm the accepted image/SHA state. After the new
password succeeds on a fresh connection, run on the VPS:

```bash
sudo mv -- /etc/khanect/perfume-aura-ops.env.rotation-candidate /etc/khanect/perfume-aura-ops.env
sudo mv -- /etc/khanect/perfume-aura-storefront.env.rotation-candidate /etc/khanect/perfume-aura-storefront.env
sudo docker compose --env-file /etc/khanect/perfume-aura-ops.env \
  -f /srv/khanect/stacks/perfume-aura-ops/compose.yaml \
  up -d --no-build --pull never --force-recreate --wait --wait-timeout 150 app
sudo docker compose --env-file /srv/khanect/data/perfume-aura-storefront/current.env \
  -f /srv/khanect/stacks/perfume-aura-storefront/compose.yaml \
  up -d --no-build --pull never --force-recreate --wait --wait-timeout 150 app
```

A restart alone does not load changed env files. In a values-hidden process, use
each container's actual `DATABASE_URL` for a fresh `SELECT 1`; independently test
the old password on direct/pooled endpoints and require authentication rejection
(`28P01`), not a timeout. Check unchanged image IDs/effective flags, then run both
[public acceptance commands](#production-acceptance). Remove temporary old-secret
copies only after all checks pass.

On an ambiguous password-change response, test the staged credential before any
retry. If promotion or recreation fails after the password changed, keep the new
credential: finish the missing env promotion and retry only the failed service
with its accepted image. Never restore an old env file containing the rejected
password. Keep protected candidate material until both services recover; do not
claim completion while either service still has stale credentials.

Customer auth-secret rotation must account for existing sessions and encrypted
OAuth tokens; do not discard those dependencies silently. Maintenance runtime and
GitHub secrets must match when the worker is explicitly approved for activation.
Never reuse stale credentials from retired Hostinger envs during recovery.

### Schema changes

Production is the [self-hosted VPS PostgreSQL](#self-hosted-postgresql). Runtime
uses pooled `pg` through each app's PgBouncer; migrations use the loopback owner
connection on the VPS. Never run integration tests on production. Until the
[automated database release](#automated-database-release) is enabled, never
migrate as a deployment side effect: confirm the journal, prove the intended
changes on disposable loopback PostgreSQL, take a pgBackRest backup, then obtain
owner apply approval.

Prove a reviewed migration on a disposable loopback database migrated to the
production journal (`pnpm db:migrate`, then the integration suite per
[Engineering](ENGINEERING.md)); the Neon-only isolated-proof script is retired.
After apply, reapply `packages/db/sql/ops-runtime-grants.sql`,
`storefront-runtime-grants.sql` and the finalizer grants where applicable.
Unexpected effective privileges fail acceptance: no runtime DDL, TEMP, role
membership or broad sequence power. Finalizer has function-only access, no table
grants. Preserve append-only stock/audit/invitation records.

Migrations `0000`–`0027` are applied and recorded in the production journal.
`0018` keys Better Auth accounts by provider identity and stops on duplicate
provider identities; `0019` revokes PUBLIC EXECUTE from the `0010` trigger
functions. `0020` adds series, supplies and the append-only supply ledger.

`0021_customer_addresses_shipment_tracking` adds
the customer address book (`storefront_customer_addresses`: ISO 3166-2:IN state
codes without the `IN-` prefix, one default and at most 10 per customer), the
`shipment_status` values `packed`, `out_for_delivery` and `delivery_failed`,
shipment tracking columns (https-only `tracking_url`, `packed_at`,
`out_for_delivery_at`, `last_delivery_failure_at`, customer-safe
`delivery_failure_reason`) and the append-only, Ops-only `shipment_events`.
Storefront gets full DML on addresses and no `shipment_events` access; Ops gets
read on addresses and select/insert on `shipment_events`. Its one-time backfill
from `storefront_customer_profile` found no rows in production, and the
storefront now only moves leftover rows out of that table.

`0022_telangana_serviceability` was applied on 2026-12-20 after full backup
`20261219-210913F`, with all three grant scripts reapplied without drift. It
replaces `delhivery_enabled`/`india_post_enabled` with `courier`
(`shiprocket` | `manual`), adds `state_code` and `district`, drops the 3/7 day
defaults and adds a 1–15 day range check. It is safe on a non-empty table:
every active row without a state is deactivated (courier and state stay NULL)
before the new checks, so nothing is deliverable until staff import or save
PINs. Table-level grants are unchanged; reapply both grant scripts
anyway and expect no drift. Apply window: between the apply and the redeploy,
the running Ops settings page and the (flag-closed) checkout still select the
dropped columns and error, so apply and redeploy together. The PIN
list is built locally with `pnpm --filter @perfume-aura/ops pincodes` from the
India Post directory CSV (not committed; the tool leaves out PINs where no post
office delivers and names those it could not place in one state). It writes
several files of at most 5,000 PINs; review them, then import each in
Ops → Website settings. Never load it into production from a shell.

`0023_storefront_make_at_sale` was applied on 2026-12-21 after full backup
`20261221-083011F`, with all three grant scripts reapplied without drift. It
adds `supply_reservations`, `supply_items.reserved_quantity` and the make
columns on `stock_reservations`; replaces the reserve, release, settle and
Cashfree-binding routines so checkout follows each series' recipe; adds
`storefront_available_quantity`; and lets an order move from
`partially_refunded` to `refunded`. It refuses to run while any checkout holds
active stock or oil. Storefront and Ops have EXECUTE on
`storefront_available_quantity` and nothing on `supply_reservations`. Neither
runtime can roll forward past this commit on a database without `0023`.

`0024_ops_order_cancellation` was applied on 2026-12-21 after full backup
`20261221-093340F`, with all three grant scripts reapplied without drift. It
lets the Ops role move a paid `confirmed` or `processing` order to `cancelled` (setting `cancelled_at`; an unpaid order still closes only through
the finalizer) and makes `shipments.order_id` unique. It changes no table
grants, and the release before it keeps working on the new schema.

`0025_no_gst_checkout` was applied on 2026-12-22 after full backup
`20261222-061637F`, with all three grant scripts reapplied without drift. It
replaces only `bind_storefront_cashfree_payment_attempt`, so a payment can also
start under the approved no-GST tax setting and is refused when none is set. It
changes no tables or grants, and the release before it keeps working on the new
function.

`0026_late_payment_recovery` was applied on 2026-12-23 after full backup
`20261222-205907F`, with all three grant scripts reapplied without drift. It
only adds `record_late_storefront_cashfree_payment`, so the release before it
keeps working. `storefront_payment_finalizer` alone may execute the routine.

`0027_resend_and_photos` was applied on 2026-12-23 after full backup
`20261223-123739F`, with all three grant scripts reapplied without drift. It
adds `product_photo_files` (photos uploaded in Ops: Ops selects and inserts, the storefront only selects,
nobody updates or deletes) and lets the Ops role move a `returned` order back
to `processing` while its money is `paid` or `partially_refunded`. The
storefront grant script also gains column-level INSERT on `commerce_reviews`,
without `status`. The release before it keeps working on the new schema.

CI blocks deploys only for the merge that adds a migration; the next code merge
deploys. Apply a merged migration straight away, before any other code merges.

Manual apply sequence (used for `0020`–`0027`): pgBackRest full backup →
confirm the journal ends at the previous migration → apply the file and its
journal row in one transaction over the loopback owner connection → reapply
`ops-runtime-grants.sql`, `storefront-runtime-grants.sql` and
`storefront-payment-finalizer-grants.sql` (each must return no drift rows) →
verify runtime-role privileges → redeploy from a later main commit (a dispatch
on the migration commit itself is still blocked) → public acceptance.

### Automated database release

Disabled until every prerequisite below passes. Gate:
`VPS_DATABASE_AUTO_RELEASE_ENABLED=true`. GitHub environment `production-database`
(main only) holds secret `VPS_DATABASE_RELEASE_SSH_KEY`; it reuses the Tailscale
secrets, `VPS_OPS_KNOWN_HOSTS` and `VPS_OPS_TAILSCALE_IP`. The owner URL never
leaves the VPS.

Every main publish runs `database-release` before either runtime deploys. It builds
`ghcr.io/mohsinmmk/perfume-aura-database-release:<sha>` and calls the
`perfume-database-release` forced command. That command pulls by digest, checks
provenance and plans. With pending migrations it dumps to
`/srv/khanect/data/perfume-aura-database-release/backups` (newest 10 kept), then
applies them in one transaction. It reapplies every grant script and verifies
runtime privileges before and after; any drift row a grant script returns fails it.
It refuses an image older than the recorded history. While enabled, migration changes no longer
hit `block-runtime-deploy-on-database-migration`. A refusal fails the job, and
neither runtime deploys. See [the runner contract](../deploy/database-release-vps/README.md).

Prerequisites:

1. Distinct login roles for Ops, storefront and the payment finalizer, each with
   no DDL, TEMP or membership, including through PUBLIC. The runner refuses a
   shared role. Met on the VPS PostgreSQL.
2. Complete recorded history. Met: `0000`–`0027` are recorded.
3. Reviewed admin install on the VPS: the `perfume-database-release` user with only
   the CI public key and a forced command, root-owned `release-ssh.sh` and
   `release-root.sh` in `/usr/local/libexec/`, the `sudoers` and `sshd.conf`
   fragments, and `/etc/khanect/perfume-aura-database-release.env` (root:root 0600,
   names in `release.env.example`). The VPS registry login must read the new
   package. Probe it with `ssh perfume-database-release@<tailscale-ip> probe`.
4. The environment, secret and variable created, then `VPS_OPS_AUTO_DEPLOY_ENABLED=true`
   for a full migrate → Ops → storefront chain.

Recovery: a failed migration leaves nothing applied. For a bad applied migration,
disable the variable, keep the runtimes on their accepted images and restore from
the pre-release dump only with owner approval.

### Runtime grant verification

Use the reviewed grant scripts and verify their effective result. Any
unexpected effective privilege fails the handoff. This matrix is a safety
contract, not an instruction to apply grants during web deployment.

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "user", "session", "account", "verification", "rate_limit"
TO :"runtime_role";

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "two_factor"
TO :"runtime_role";

GRANT SELECT, INSERT ON TABLE
  "staff_invitation_events", "ops_audit_events"
TO :"runtime_role";

GRANT SELECT, INSERT, UPDATE ON TABLE
  "products", "product_variants", "customers", "invoices",
  "invoice_lines", "document_number_counters"
TO :"runtime_role";

GRANT SELECT ON TABLE "locations" TO :"runtime_role";

GRANT SELECT, INSERT ON TABLE
  "stock_movements", "payments"
TO :"runtime_role";

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

SELECT has_database_privilege(:"runtime_role", current_database(), 'TEMP')
  AS can_create_temp_objects;
SELECT has_table_privilege(:"runtime_role", 'public.products', 'SELECT');
SELECT has_sequence_privilege(
  :"runtime_role",
  'public.document_number_counters_id_seq',
  'USAGE'
);
SELECT has_function_privilege(
  :"runtime_role",
  'public.prevent_stock_movement_mutation()',
  'EXECUTE'
);
SELECT * FROM pg_auth_members;
```

## Self-hosted PostgreSQL

[PostgreSQL runbook](../deploy/postgres-vps/RUNBOOK.md) owns the production
database: PostgreSQL 18.6 with pgBackRest, and a private per-app PgBouncer
(`postgres-pooler:6432`) on each app's existing Docker network. Encrypted
pgBackRest backups stay on a dedicated VPS volume (no paid storage provider).
Never publish a database or pooler port. If the whole VPS is lost, follow
[Rebuild the server](SERVER_REBUILD.md).

Runtime URLs: Ops `DATABASE_URL` uses `ops_runtime`; storefront `DATABASE_URL`
uses `storefront_runtime` and `STOREFRONT_PAYMENT_FINALIZER_DATABASE_URL` uses
`storefront_payment_finalizer`, each through its app's pooler. Role passwords
live only in `/etc/perfume-aura-postgres/secrets/`.

Ops owner account: the owner runs `sudo /usr/local/libexec/perfume-aura-seed-owner`
on the VPS. It prompts for email and password without echo and runs
`apps/ops/scripts/seed-owner.ts` against the loopback owner connection; it
never takes secrets as arguments.

Owner sign-up by email code: put the owner's address in `OPS_OWNER_SETUP_EMAIL` in
the root-owned Ops env file and recreate the Ops container. The owner opens
`https://app.perfumeaura.com/sign-up`, chooses a password and types the emailed
code. If an owner exists, that account moves to the new email and password and
every old session ends. Whoever reads that mailbox becomes the owner, so remove
the setting and recreate the container straight afterwards. It needs no database
change. An owner with sign-in codes on must use the break-glass steps below.

## Staff operations release procedure

Open both staff flags after acceptance. SMTP delivery is done (2026-12-24).
Owner sequence: TOTP enrollment → authorized recovery-code login → mandatory 2FA and direct
disable/session denial checks → invitations → one real staff journey.
Prove direct-action denials for staff management, costs, finance, refunds,
promotions, publication, owner-only stock/invoice mutations and payment changes.
Staff may perform approved shipment updates only. Unknown/stale roles fail closed.
Re-smoke both applications; staff acceptance never opens commerce.

### Owner recovery and break glass

Normal recovery uses `/forgot-password`; seeding never overwrites a password.
Only explicitly authorized break glass may run:

```bash
CONFIRM_OWNER_RECOVERY=REVOKE_ALL_OWNER_SESSIONS pnpm --filter @perfume-aura/ops recover:owner
CONFIRM_OWNER_TWO_FACTOR_RESET=RESET_OWNER_TWO_FACTOR_AND_REVOKE_SESSIONS pnpm --filter @perfume-aura/ops reset:owner-two-factor
```

Run them on the VPS with `DATABASE_URL` set to the loopback owner connection, as
seeding does: the runtime role cannot lock `user` rows and is refused.
Both revoke every owner session. Never print passwords, setup links, TOTP
secrets, recovery codes or sensitive audit metadata.

## Observability configuration and activation

Build identifiers: `POSTHOG_PROJECT_TOKEN`, `POSTHOG_HOST`,
`STOREFRONT_SENTRY_DSN`, `OPS_SENTRY_DSN` repository variables.
Use app-specific `NEXT_PUBLIC_*` names from each app's env example.
Server identifiers belong in the owning runtime secret store.
`SENTRY_AUTH_TOKEN` is trusted-main build-only, never runtime or public.
Sentry organization is khanect; projects are perfume-aura-storefront and
perfume-aura-ops. PostHog is the shared Perfume Aura Web project (541869),
distinguished by mandatory application property. Host is us.i.posthog.com.

Acceptance needs controlled privacy-safe events in each correct project,
release/readable stack, no query strings/email/name/IP retention/autocapture/
session replay, and a fresh production check. SDK presence alone is not acceptance.

Commerce maintenance is switched on in the release that opens checkout.
`.github/workflows/storefront-commerce-maintenance.yml` uses the same 32+
character `STOREFRONT_MAINTENANCE_SECRET` as storefront runtime. Four POST
workers, switched on by the GitHub variable
`STOREFRONT_COMMERCE_MAINTENANCE_ENABLED`, reconcile payments, expire checkouts,
reconcile refunds and send order email. A fifth sends contact-form mail on its
own switch, `STOREFRONT_INQUIRY_EMAIL_ENABLED`, because the form can open before
checkout. Ambiguous provider states retain work and stock. Each job stops
starting new work after 45 seconds and leaves the rest for the next run; it
answers 503 `degraded` when a provider or mail call failed, so the run shows red.
The mail steps never retry in the same run: a failed message is already put off.
The expiry job also deletes expired carts no checkout used and day-old rate-limit
counters.

GitHub can start a scheduled run many minutes late, and unpaid orders hold
bottles until the expiry job runs. So at launch install the VPS timer as the main
schedule and keep GitHub as the second one; running both at once is safe. Install
from a fresh copy of `main`: `/srv/perfume-aura` is an older checkout that the
database backups run from, so leave it as it is.

```bash
cd "$(mktemp -d)" && git clone --depth 1 https://github.com/MohsinMMK/perfume-aura.git .
sudo install -o root -g root -m 0755 deploy/storefront-vps/maintenance.sh /usr/local/sbin/perfume-aura-storefront-maintenance
sudo install -o root -g root -m 0644 deploy/storefront-vps/perfume-aura-storefront-maintenance.service deploy/storefront-vps/perfume-aura-storefront-maintenance.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start perfume-aura-storefront-maintenance.service
sudo systemctl enable --now perfume-aura-storefront-maintenance.timer
```

Enable the timer only after the one manual run succeeds
(`journalctl -u perfume-aura-storefront-maintenance`). Contact-form mail stays on
GitHub. Do not enable jobs, Cashfree credentials or inquiries before their gates.
Cashfree TTL must remain 20 minutes; Ops refunds use the same reviewed merchant.
[Commerce launch gates](COMMERCE.md#launch-gates) own provider/business approval.

### Launch check

`GET https://perfumeaura.com/api/internal/launch-readiness` with
`Authorization: Bearer <STOREFRONT_MAINTENANCE_SECRET>` lists what still blocks
checkout: missing or wrong settings by name (the request limits on the cart and
contact form included), Commerce settings, published
products and delivery PINs. It returns names and counts, never values, changes
nothing and works while the store is closed. `isReadyToOpen` ignores the release
switches; `isOpen` includes them. It cannot see a real payment, the webhook,
email delivery, Shiprocket or the maintenance schedule: prove those by hand.
Read the secret from the root-owned env on the VPS; never paste it in chat or
logs.

The storefront release switches in the env file have no effect:
`deploy/storefront-vps/compose.yaml` sets each of them, all `"false"` except
`STOREFRONT_POLICIES_PUBLISHED` and `STOREFRONT_CUSTOMER_AUTH_ENABLED`, and a CI deploy does not install a new Compose
file. Changing one needs a reviewed change to that file (and `test-contract.mjs`), the
file installed on the VPS, then a deploy. `STOREFRONT_OPS_PRICES` is not a release
switch; it is `"true"` there and is changed the same way.

### Launch perfumes and prices in Ops

Two steps, each with its own owner approval. Neither opens checkout.

1. **Load the 114 perfumes** (done on live, 2026-12-23; never run it there
   again). Take a pgBackRest backup and prove the Inspired
   and Signature series are active. Run `pnpm -s catalog:seed-ops` (it never
   connects to a database), review the SQL and record its SHA-256. Pipe that
   exact file as the owner role to `psql -X -At --set=ON_ERROR_STOP=1`. It is one
   transaction, only inserts and stops on any clash. Expect 114 products, 322
   sizes with equal shop and website prices, zero cost and stock, provisional
   SKUs and nothing published.
2. **Switch the website to Ops prices** (done on live, 2026-12-23). Compare all 322 Ops prices with the live
   site first, and prove the running storefront can read `variant_prices` through
   its own pooler and role. Then change the Compose switch as above. Compare the
   live prices again. To go back, set the switch to `"false"` and deploy; the
   website then shows the file prices, so update the file first if Ops prices
   have changed.

## Delivery and payment providers

All of India, by PIN code (COM-ADR-042), with no GST registration. As far as we
know an inter-state sale of goods needs GST from the first sale, while within
Telangana the threshold is ₹20 lakh a year: get the CA's answer in writing
before checkout opens, or import Telangana PINs only. Deliveries go
by road through Shiprocket's partners; payments are Cashfree UPI into the
owner's own bank account. Build the PIN list from the India Post directory
by its state column, not by the PIN prefix. Live provider status is in
[BLOCKERS.md](../BLOCKERS.md).

The owner fills every provider form. Agents never enter passwords, OTPs,
Aadhaar, PAN or bank numbers, never recharge wallets and never submit KYC.
Cashfree keys go in the root-owned VPS storefront env, and in the Ops env for
refunds. Shiprocket keys go only in the Ops env
(`/etc/khanect/perfume-aura-ops.env`); the storefront never needs them.

**Shiprocket** (Lite plan; Individual KYC without GST):

1. KYC (phone app: More → KYC): Settings → Domestic KYC → "No, I don't have a GST Number", selfie,
   then Aadhaar OTP (Express) or two ID documents (Manual, 2–3 business days).
2. Company details: name `Perfume Aura`, billing address, bank account (checked
   with a ₹1 transfer; the holder's name must match the KYC document).
3. Pickup address: the Kondapur store (PIN `500084`), contact person and phone
   (OTP).
4. Wallet: at least ₹500, in multiples of ₹100. Never enable COD.
5. Until the keys below are set, create orders with "Add Order" and record the
   courier and AWB in Ops. Do not use "Connect My Store".
6. Ask support in writing which partners carry alcohol-based perfume by road
   across India, with packaging, declaration and per-parcel limits. Keep
   the reply; it unlocks the connection.
7. To connect: Settings → API Users, with an email that is not
   the login email, stored as `SHIPROCKET_API_EMAIL` and
   `SHIPROCKET_API_PASSWORD`.

**Cashfree** (Individual/unregistered: one person owns the business, owner's
answer 2026-12-28; steps 1–3 and the website whitelisting are done since
2026-12-30; Cashfree reviews the live site, so keep the policy pages public):

1. Business details and solution (website `https://perfumeaura.com`).
2. KYC: PAN, signatory (Aadhaar via DigiLocker), beneficial owner, principal
   place of business, two business proofs (Udyam is free; without proofs the
   account is filed as Unregistered). The Aadhaar must be linked to the owner's
   mobile number. Video KYC may be required; a one-time ₹199 fee may apply
   without GST.
3. Bank account in the owner's name (penny test); a savings account is
   accepted.
4. The site must show the legal name with "Perfume Aura" as trade name, terms,
   privacy, about, contact (email and phone), refund, shipping and pricing.
   Choose the real perfume category; ask in writing whether "Inspired by"
   listings are acceptable.
5. Live account connected on 2027-01-02: `CASHFREE_ENV=production` and the keys
   are in both env files, the VPS's outgoing IPv4 address is under Developers → IP
   Whitelisting, and Developers → Webhooks sends "success payment", version
   2025-01-01, to `https://perfumeaura.com/api/payments/cashfree/webhook`. The
   built-in `NOTIFY_URL` rows there cannot be removed and stay unused.
   Without the address Cashfree refuses every refund with 403
   `ip_not_whitelisted` (seen in test mode, 2026-12-31), while payments still
   work; a new address took about a minute to count: if the VPS address changes,
   change it there too. Cashfree turns a webhook off after more than five failures
   in a row, so press Test on it after changing the keys or the webhook code.
   For new keys, the owner makes them and types them on the VPS; then recreate
   both apps as in [Credential rotation](#credential-rotation). Left: one small
   live payment and refund once checkout opens.

**Connecting Shiprocket (after the written perfume answer).** The code is in
Ops and off: with any of these four names missing, Ops shows no Shiprocket
controls and the webhook answers 404.

1. Finish steps 1–4 above. The pickup address must be verified and be the main
   one; Ops reads its name and PIN from Shiprocket.
2. Set in the Ops env and redeploy Ops: `SHIPPING_PROVIDER=shiprocket`,
   `SHIPROCKET_API_EMAIL`, `SHIPROCKET_API_PASSWORD` and
   `SHIPPING_WEBHOOK_TOKEN` (32 or more random characters, ours).
3. In Shiprocket → Settings → API → Webhooks, set the address
   `https://app.perfumeaura.com/api/webhooks/parcel-updates` and the same token
   as `x-api-key`. Its test message must answer 200.
4. Prove it with one real parcel: find couriers, book, pickup, label, a
   tracking update, then cancel a second booking. The client follows
   Shiprocket's published API; it has not run against a real account.

To stop using it, cancel or finish open bookings first, then clear
`SHIPPING_PROVIDER`: a booked parcel's cancel button needs the keys. Manual
entry always works. [Commerce](COMMERCE.md#product-behavior) owns the rules.

## Official references

- [Hostinger website deletion](https://www.hostinger.com/support/3624731-how-to-delete-a-website-from-a-hosting-plan-in-hostinger/)
- [Cloudflare IP ranges](https://www.cloudflare.com/ips/)
- [Cloudflare Full (strict) SSL](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)
- [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/)
- [Docker Compose health wait](https://docs.docker.com/reference/cli/docker/compose/up/)
- [Private GitHub runners with Tailscale](https://tailscale.com/kb/1586/secure-github-runners)
- [PostgreSQL ALTER ROLE](https://www.postgresql.org/docs/18/sql-alterrole.html)
