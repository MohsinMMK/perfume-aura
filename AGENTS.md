# Perfume Aura agent instructions

## Read only the owner you need

Every session starts with [BLOCKERS.md](BLOCKERS.md): open blockers, the next
engineering wave and owner-only gates. Pick work from it, and update it in the
same change that closes or adds a blocker.

Then read `docs/CURRENT_STATE.md`: actual topology, releases, locks and live SHAs.
Fresh source/provider/DNS/endpoint evidence outranks documentation.

| Task | Owner |
|---|---|
| Code, tests, architecture, UI/data/auth invariants | `docs/ENGINEERING.md` |
| Hosting, deployment, DNS, secrets, migrations, recovery | `docs/OPERATIONS.md` |
| Rebuild a lost VPS; what to keep off it | `docs/SERVER_REBUILD.md` |
| Dependency upgrades: what is waiting or held | `docs/CURRENT_STATE.md`, Active release locks |

Engineering routes product/commerce questions to `docs/COMMERCE.md` and exact
catalog/legal/design evidence to `docs/REFERENCE.md`. Do not load all docs.

Use the Graphify skill for code relationships. Read its current lessons, expand
against actual graph vocabulary, then query with a small budget. Confirm the
returned source paths in this checkout. Missing graph coverage is not proof of
absence: use the owning doc and targeted `rg`. Live infrastructure is not graph
truth. Do not rebuild the whole graph for a routine question.

## Scope and invariants

- Public storefront: `perfumeaura.com`; www permanently redirects preserving
  path/query; `checkout.` permanently redirects to `/checkout` and serves
  nothing itself (storefront cookies stay host-only). Private Ops:
  `app.perfumeaura.com`. No shop or www.app domain.
- Storefront and Ops share the self-hosted VPS PostgreSQL, each through its own
  pooler and runtime role. Keep app auth tables, cookies, auth secrets and
  database roles separate; never copy Ops credentials into storefront or delete
  its data volumes. Neon is no longer used; leave the unused project alone.
- Preserve unrelated sites, mail, DNS, databases, VPS stacks and processes.
  GoDaddy owns registration; Cloudflare nameservers own DNS (see Current state).
- Inspect existing signatures; keep changes minimal and strictly typed.
- Money is server-authoritative integer INR paise. Public data excludes cost,
  raw stock, internal notes and archives.
- Disabled `/api/customer-auth/*` returns 404 before initializing auth/database.
  Other gated routes may statically import auth before 404; do not change casually.
- Preserve persistent labels, visible focus, inert closed drawers, focus
  restoration, 44px targets and reduced motion. Storefront UI is `packages/ui`;
  official shadcn preset `b7W7uXZvG` must resolve. Ops UI is Astryx.
- Runtime writes use pooled pg/Drizzle transactions; manual direct-owner
  migrations require isolated proof and restricted grants. Tests use only
  disposable loopback PostgreSQL, never production.
- Secrets stay in ignored local env or owning platform/root-owned runtime stores.
  No secret values, connection strings or customer data in docs/artifacts/logs.
- Prove cleanup targets retired/duplicated/generated first. Preserve `dist/`,
  credentials, source evidence, migrations, recovery artifacts and session state.
  Never globally prune Docker or stop a shared hosting plan.

## Ask the owner first

Get an explicit yes in the current conversation before any of these; an earlier
yes covers only what it named:

- a live database change or migration, or a live environment or secret change;
- opening checkout, the catalog, the contact form or any other release flag;
- anything that costs money, and any message to another person or company;
- making the repository private, or deleting something you did not create.

Never do these, even when asked: enter passwords, one-time codes, identity,
bank or personal details on a live site; submit KYC; recharge a wallet. The owner
does them. Try checkout only on a local copy with a throwaway loopback database.
Decision rows in `docs/COMMERCE.md` are frozen: add a new one, never edit an old
one. Write to the owner in short, plain words.

## Release and verification

Read Current state + Operations before any provider action. Prefer Hostinger MCP,
GitHub CLI and private SSH; use hPanel only for missing API capabilities.
Do not infer authority for unrelated writes, production migrations, secrets,
DNS, recovery or release flags. The project is in production and opening for
real sales (owner, 2026-12-24): build, document and verify for real customers.
Each release flag opens separately, on the owner's explicit yes, once its launch
gate passes.

Live SHAs come from each surface's `/api/health/version`, never Git HEAD.
Verify exact SHA, real static asset, www redirect, storefront locks, and Ops
live/ready/unauthenticated session. Follow Operations for full acceptance.

Migration changes stay blocked from runtime deploys until the automated database
release is installed and enabled; apply them manually per Operations.
Markdown-only changes must not publish or deploy.

For publication use conventional commits, scoped staging, protected PR checks,
conversation resolution and merge, then owning deployment and public acceptance.
Preserve strict checks, linear history, admin enforcement and force-push denial.

## Finish: every change

Do all of these before reporting work as done; say which ran and why any was
skipped.

1. Checks: run the relevant ones; the full gate is `pnpm check`,
   `pnpm test:integration` with all three database URL variables set to the
   same disposable loopback database, and `git diff --check`.
2. Documentation: update the owning doc in the same change whenever its
   contract changes (Engineering, Operations, Commerce, Reference), Current
   state when topology, risk or releases change, and `BLOCKERS.md` when a
   blocker or the next work changes. Keep docs concise
   and current-only: no session narratives or completed incident/release
   ledgers. Preserve active requirements and approval evidence; do not confuse
   them with logs.
3. Graphify: after source or doc changes land, refresh the local graph with the
   Graphify skill's update (`/graphify . --update`) and check its health
   report. Output in `graphify-out/` stays untracked; keep a healthy graph if
   extraction is incomplete.
4. Release: after a deploy, record the live SHAs read from
   `/api/health/version` in Current state through a markdown-only PR, which
   does not deploy.
5. Report: exact commands, release status, new env names, and the docs and
   Graphify updates made.
