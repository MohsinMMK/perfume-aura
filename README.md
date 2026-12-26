# Perfume Aura

Perfume Aura is a pnpm monorepo with two web applications backed by one self-hosted
PostgreSQL database on the same VPS:

- `perfumeaura.com` — public brand and discovery storefront in a hardened
  VPS container, opening for online orders in Telangana.
- `app.perfumeaura.com` — private owner/staff operations in a hardened
  container on a Hostinger VPS behind Caddy.

Storefront customer auth and operations auth are separate. Sellable catalog
publication, checkout, inquiries, and staff 2FA/invites are built
and deployed to production; customer accounts are open, and each other part is switched on in the
[opening order](BLOCKERS.md#5-opening-order). Eight discovery URLs are already
indexable; shop/product pages become indexable with the sellable catalog.

```mermaid
flowchart LR
  customer["Customers"] --> caddy["Caddy TLS proxy"]
  caddy --> storefront["Storefront container<br/>Hostinger VPS · 3031"]
  staff["Owner and staff"] --> caddy["Caddy TLS proxy"]
  caddy --> ops["Ops container<br/>Hostinger VPS"]
  storefront --> postgres["VPS PostgreSQL<br/>per-app poolers"]
  ops --> postgres
```

## Start here

1. Read [the open blockers and next work](BLOCKERS.md).
2. Read [the current state](docs/CURRENT_STATE.md).
3. Open only the owning document for the task.
4. Follow [the repository rules](AGENTS.md) before changing code or production.

| Need | Owner |
|---|---|
| What to do next: owner actions, provider status, engineering work | [BLOCKERS.md](BLOCKERS.md) |
| Live topology, exact releases, locks | [CURRENT_STATE.md](docs/CURRENT_STATE.md) |
| Commerce launch blockers B01–B07 | [Launch gates](docs/COMMERCE.md#launch-gates) |
| Users, routes, live vs locked behavior | [Product behavior](docs/COMMERCE.md#product-behavior) |
| Code, stack, data, tests, CI | [ENGINEERING.md](docs/ENGINEERING.md) |
| Hosting, VPS, DNS, database, deploy, recovery | [OPERATIONS.md](docs/OPERATIONS.md) |
| Rebuild a lost server | [SERVER_REBUILD.md](docs/SERVER_REBUILD.md) |
| Commerce requirements, ADRs, checklist | [COMMERCE.md](docs/COMMERCE.md) |
| Catalog mappings, legal research, design evidence | [REFERENCE.md](docs/REFERENCE.md) |
| Agent invariants and finish gates | [AGENTS.md](AGENTS.md) |

## Local setup

Repository tooling, CI and both production images pin Node `26.15.1`; pnpm is
`12.30.1` via `packageManager`. Use disposable
loopback PostgreSQL for integration tests.

```bash
nvm use
npm install --global pnpm@12.30.1
pnpm install --frozen-lockfile
pnpm check
```

Environment templates live in each application. Never commit credentials or
connection strings.

## Commands

```bash
pnpm dev:storefront
pnpm dev:ops
pnpm check
PERFUME_AURA_TEST_DB_URL='<migrated-disposable-loopback-url>'
TEST_DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL="$PERFUME_AURA_TEST_DB_URL" \
  DATABASE_URL_DIRECT="$PERFUME_AURA_TEST_DB_URL" \
  pnpm test:integration
pnpm hostinger:build:storefront # Linux standalone build used by VPS CI
pnpm ops:pack
node scripts/verify-production-deploy.mjs <40-character-sha> \
  --target ops \
  --public-surface storefront \
  --public-base https://perfumeaura.com \
  --timeout-ms 1200000
```

See [engineering](docs/ENGINEERING.md) for repository structure and tests and
[operations](docs/OPERATIONS.md) for deployment and recovery.
