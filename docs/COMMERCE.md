# Commerce

Executable storefront and catalog contract. Live production state belongs in
[`CURRENT_STATE.md`](CURRENT_STATE.md). Catalog identity, legal research, and
design/evidence records belong in [`REFERENCE.md`](REFERENCE.md).

- [Contract](#contract)
- [Architecture](#architecture)
- [Requirements](#requirements): catalog, journeys, payments, trust, and quality
- [Decisions](#decisions): accepted, superseded, and unresolved ADRs
- [Verification](#verification): evidence schema and executable checks
- [Release checklist](#release-checklist): approval, journey, deployment, and live-smoke gates

<!-- commerce:contract:start -->
## Contract

The storefront and commerce schema are implemented, deployed to production and
opening for real sales. Sellable catalog rows, checkout, payment, customer
accounts, inquiries, and reviews each open once their release evidence passes,
in the order [BLOCKERS](../BLOCKERS.md#5-opening-order) owns. Brand/guide discovery
indexing of the eight sitemap URLs is already public and does not open those
gates. The 114-product `/shop` listing is workbook discovery, not the database
publication.

These sections plus [`REFERENCE.md`](REFERENCE.md) are executable specification inputs to `pnpm commerce:verify`:

| Section | Owns |
|---|---|
| [Requirements](#requirements) | Stable requirement IDs and acceptance criteria |
| [Decisions](#decisions) | Accepted and superseded owner decisions |
| [Architecture](#architecture) | Current storefront/data boundary |
| [Release checklist](#release-checklist) | Commerce production gate |
| [Verification](#verification) | Requirement-to-evidence protocol |
| [Mapping register](REFERENCE.md#main-list-mapping-register) | Reviewed main-list identity register |
| [Research](REFERENCE.md#research) | Source and legal research record |
| [Storefront design](REFERENCE.md#storefront-design) | Repeatable Bucks Sauce visual and interaction reference |

Structured catalog inputs live in `data/catalog/`. Selection never means
publication approval.

Evidence precedence is runtime/provider proof, structured data, accepted
decisions, requirements, architecture/research, then conversation memory.
Generated Graphify output is not source material and is not tracked.

General product state belongs in [Product behavior](COMMERCE.md#product-behavior); deployment
state belongs in [`CURRENT_STATE.md`](CURRENT_STATE.md).
<!-- commerce:contract:end -->

<!-- commerce:architecture:start -->
## Architecture

```text
perfumeaura.com                 app.perfumeaura.com
Next.js storefront              Next.js owner/staff operations
        │                                  │
        ├── controlled catalog projection ─┤
        ├── HttpOnly cart token             ├── private owner/staff actions
        ├── separate customer-auth boundary ├── independent Better Auth boundary
        └────────────── VPS PostgreSQL ─────┘
```

This document owns commerce data, authentication, and release boundaries only.
Live topology belongs in [`CURRENT_STATE.md`](CURRENT_STATE.md); provider,
deployment, migration, and recovery procedures belong in
[`OPERATIONS.md`](OPERATIONS.md).

### Data boundaries

- There are three catalog paths: (1) live workbook discovery listing,
  `publicationState: "listed"`; (2) in-memory preview carts when
  `STOREFRONT_PREVIEW_CATALOG=true` or local development; (3) gated database
  projection when `STOREFRONT_PUBLIC_RELEASE=true`.
- The database public projection exposes only approved product identity, approved
  media, approved retail price, and calculated availability.
- Costs, raw stock, internal notes, archived records, audit records, finance,
  and operations auth records never cross the storefront projection.
- Storefront carts, checkout sessions, reservations, orders, payment events,
  shipments, reviews, returns, and inquiries are server-authoritative.
- Customer auth and owner/staff auth have separate tables, secrets, cookies,
  origins, and recovery paths.

### Release behavior

Customer accounts are open; every other public commerce flag is closed. With
accounts off, `/api/customer-auth/*` returns 404 without initializing Better Auth
or the database. Other gated APIs may 404 after a
static import; account HTML shells still render. Catalog publication,
checkout, payments, inquiries, and product/collection indexing
open only through their separate owner-approved gates. Checkout requires both
`commerce_settings.checkout_enabled` and
`STOREFRONT_CHECKOUT_RELEASE_APPROVED`. Either plane false keeps checkout
locked.
<!-- commerce:architecture:end -->

<!-- commerce:requirements:start -->
## Requirements

Status legend:

- **Accepted** — owner explicitly approved requirement or process
- **Proposed** — recommended design awaiting implementation approval
- **Blocked** — cannot proceed until listed decision or dependency resolves
- **Verified** — implemented and supported by evidence recorded through the
  [Verification](#verification) protocol and linked from the owning release
  record or [`CURRENT_STATE.md`](CURRENT_STATE.md)

No requirement marked Proposed represents live behavior.

### Catalog

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| CAT-001 | Accepted | Preserve supplied source list exactly during normalization. | All three 2026-08-29 replacement-source checksums match the reviewed artifacts; the structured catalog contains sequential main-list rows 1–94 and Signature Series rows 1–20; source names remain unchanged unless a fresh manual source comparison authorizes verifier updates. |
| CAT-002 | Blocked | Approve public product identity before publication. | Staged fields record public title, unique slug, identity approval, source-name review, reference mapping status, public-reference status, and legal-review state without treating partial approval as publishable. Signature products use their exact owner-approved in-house names. Inspired products may use `Inspired by <owner-confirmed reference>` only after exact mapping resolution and later official/legal review of wording, disclaimer, and each surface. Designer logos, copied assets, and misleading affiliation remain forbidden. |
| CAT-003 | Blocked | Approve sale data before publication. | Every selected collection-specific product × size row has SKU, integer-paise INR retail price and cost, numeric opening stock, reorder level, and approved launch status; its parent product has approved media. All 322 retail prices are set (COM-ADR-032, COM-ADR-036) and edited in Ops (COM-ADR-037). Parallel size/price list encoding is forbidden. |
| CAT-004 | Accepted | Model each fragrance as one product and each purchasable size as a variant. | All 114 selected products have explicit collection-specific intake rows: main products use 30/50/100 ml and Signature products use 50/105 ml. No 10 ml variant is public commerce. Only fully approved variants may become purchasable. |
| CAT-005 | Proposed | Support controlled merchandising. | Signature, inspired/reference if legally approved, audience, family, occasion, featured, new, and best-seller properties come from structured data. |
| CAT-006 | Proposed | Never publish empty promotional collections. | Collection route is hidden or unavailable when it has no launch-approved product. |
| CAT-007 | Blocked | Define discovery sets only after a new sample format is approved. | The public catalog contains no 10 ml sale row. A future discovery set requires an explicitly approved sample size, packaging, component variants, SKU, INR price/cost, stock allocation, availability, images, and fulfillment rules. No empty discovery-set route may ship. |
| CAT-008 | Blocked | Define bundles before publication. | Each bundle has exact component variants and quantities, SKU, INR price/cost, stock-allocation behavior, substitution policy, images, and return treatment. |

#### Catalog naming state rules

Current workbook (COM-ADR-033): 79 Inspired `owner_approved_title_reference`
rows, 15 temporary `not_applicable_unknown` rows, 20 Signature rows. Zero
blank public names, zero `family_approved_exact_pending`, zero `unresolved`.

- Signature rows use `name_approval_status=owner_approved` only after an explicit owner decision. Inspired rows with an `owner_approved_title_reference` mapping use `listing_title_recorded` and a generated `Inspired by <brand> <reference>` storefront listing title (COM-ADR-029 / 033). Temporary Unknown rows keep their exact supplied names. Discarded separate-name proposals are not persisted. A listing title is not legal clearance or publication approval.
- `source_name_review_status` is `not_flagged`, `ambiguity_unresolved`, or `owner_confirmed_as_public_name`. Source transcription never changes in the launch workbook.
- `reference_mapping_status` may remain `needs_owner_input` or `unresolved`; a broad owner-approved family uses `family_approved_exact_pending`; an owner-approved exact title reference uses `owner_approved_title_reference`; confirmed in-house Signature entries use `not_applicable`; temporary Unknown rows use `not_applicable_unknown`. Exact mapping approval needs an explicit owner decision. Those incomplete statuses are historical rules; the current workbook has none of them.
- Inspired rows use `reference_display_status=planned_public_pending_review` and `legal_review_status=india_counsel_pending`. These values record commercial intent, not permission or publication readiness. Exact disclaimer text, placement, and allowed surfaces require later review before any public status can be enabled. Signature public names stay `trademark_clearance_pending` until collision review completes.
- Partial identity or mapping approval never changes overall `approval_status=needs_owner_input`; product and variant publication remains fail-closed until every CAT-002 and CAT-003 gate passes.

### Experience and discovery

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| UX-001 | Accepted | Preserve current black, graphite, brass, ivory, and cinematic Perfume Aura identity. | Storefront reuses approved tokens and bottle direction without foreign branding or assets. |
| UX-002 | Proposed | Separate cinematic storytelling from conversion-critical surfaces. | Home can use restrained motion; catalog, PDP, cart, and checkout stay legible, fast, and task-focused. |
| UX-003 | Proposed | Provide catalog navigation suitable for approved launch volume. | Shop and collection routes expose only approved product groups; mobile navigation remains keyboard and screen-reader usable. |
| FIND-001 | Blocked | Add predictive search only after searchable product data is approved. | Search returns relevant approved products, prices, images, availability, and a full-results path. |
| FIND-002 | Blocked | Add rule-based scent finder only after scent metadata is complete. | The implemented finder reads published structured profiles only, explains which answer axes and product properties matched, and returns no recommendation below two matching axes. Completion remains blocked until approved scent metadata and live browser evidence exist. |
| FIND-003 | Proposed | Filter broad catalogs by useful fragrance attributes. | Available filters include real family, notes, occasion, intensity, size, price, audience, and availability values. |

### Product detail

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| PDP-001 | Proposed | Make size selection explicit. | Size choices are visible buttons with selected, unavailable, keyboard-focus, and error states. |
| PDP-002 | Blocked | Show real purchase facts near primary action. | Selected price, price per ml, availability, quantity, delivery summary, payment methods, and return summary use approved data. |
| PDP-003 | Blocked | Explain fragrance without copied claims. | Approved family, top/heart/base notes, concentration, intensity, longevity guidance, occasion, usage, and ingredients appear where available. |
| PDP-004 | Proposed | Keep purchase action available on small screens. | Sticky mobile action reflects current product, size, price, stock state, and cart status without covering content. |
| PDP-005 | Blocked | Show only verified reviews. | The implemented submission path permits one pending review for a customer-owned delivered, fully fulfilled order item; staff moderation is audited and only approved reviews enter PDP queries. Completion remains blocked until approved catalog publication and the live customer/staff journey are verified. |

### Cart, checkout, orders, and inventory

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| CART-001 | Proposed | Persist server-authoritative guest carts. | Quantity and current price/availability are revalidated before checkout; client values are never trusted as financial truth. |
| CART-002 | Proposed | Make empty-cart recovery useful. | Empty cart links to approved products or collections without fabricated recommendations. |
| CHECK-001 | Accepted | Require a verified customer account when checkout opens. | Visitors may browse and build a cart anonymously, but `/checkout` redirects signed-out visitors to customer sign-in and every new order is linked from the server-verified session. |
| CHECK-002 | Blocked | Use one authoritative shipping and return policy for the launch delivery area (all of India by PIN code, COM-ADR-042). | The implemented public projection remains absent unless both release planes, checkout, every policy approval, ₹99/₹2,000 values, and the support mailbox match the locked decision. Return creation requires a fully fulfilled delivered order inside seven calendar days. Checkout and the public PIN check serve only active PIN codes with a courier and their own business-day range, and refuse any other PIN and an address whose state is not its PIN's. Completion remains blocked until the CA's written answer on sales to other states, the PIN list, Shiprocket/own-rider courier, policy, tax, support, and every customer surface are approved and verified. |
| INV-001 | Proposed | Reserve stock atomically. | Reservation cannot exceed available quantity and is created in a transaction with deterministic lock order. |
| INV-002 | Proposed | Release abandoned reservations. | Expired, cancelled, and failed checkout reservations release exactly once and produce auditable stock events. |
| ORD-001 | Proposed | Keep customer order lifecycle separate from invoices. | Order records immutable purchase facts; controlled workflow creates or links financial invoice records. |
| ORD-002 | Proposed | Preserve order-item snapshots. | Product name, SKU, size, unit price, discount, tax, and quantity remain historically accurate after catalog edits. |

### Payments, auth, and trust

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| PAY-001 | Blocked | Prove approved India payment methods before production enablement. | Cashfree prepaid UPI is selected, including provider-supported intent/QR flows such as Google Pay where eligible; COD is excluded. Production remains blocked until merchant eligibility, account-specific fees, approved UPI methods, refund operations, signed webhook behavior, sandbox evidence, live credentials, and VPS runtime compatibility pass. |
| PAY-002 | Proposed | Process payment callbacks idempotently. | Authentic duplicate or reordered callbacks cannot create duplicate payment, order, invoice, or stock effects. |
| PAY-003 | Proposed | Never trust browser payment success alone. | Server verifies provider state before marking order paid. |
| AUTH-001 | Accepted | Keep owner authentication separate from public customer identity. | Customer routes cannot use or weaken owner-only Better Auth configuration. |
| AUTH-002 | Blocked | Support launch-scope customer accounts without weakening anonymous browsing and cart creation. | Implemented customer mutations require the exact storefront origin and verified session where applicable; disabled `/api/customer-auth/*` returns `404` before auth/database initialization. Completion remains blocked until Google primary sign-in, email-code sign-in, password recovery, privacy, deletion, authorization, and checkout journeys are provider-approved and verified. |
| TRUST-001 | Blocked | Obtain Indian legal approval for trademark/reference naming before publication. | Exact public reference wording and disclaimer receive counsel approval for every intended surface; designer and inspired-reference names remain disabled on bottle labels and packaging until separate owner approval and India-counsel approval for that surface (COM-ADR-022); no product implies designer affiliation; no designer logo, copied image, copied description, or misleading packaging claim is used. A disclaimer is disclosure only and is not a statutory safe harbor. |
| TRUST-002 | Accepted | Do not fabricate commerce facts. | No unverified pricing, availability, review, delivery, return, payment, or checkout claim is public. |

### Quality, deployment, and verification

| ID | Status | Requirement | Acceptance criteria |
|---|---|---|---|
| A11Y-001 | Proposed | Meet WCAG 2.2 AA for core purchase journeys. | Keyboard, focus, names, errors, contrast, reduced motion, and screen-reader checks pass for home through confirmation. |
| PERF-001 | Proposed | Protect mobile performance. | Performance budgets are recorded before launch; third-party scripts require owner, purpose, and measured cost. |
| SEO-001 | Proposed | Publish accurate machine-readable catalog data. | Canonical, sitemap, Product structured data, availability, price, and images match public server truth. |
| OPS-001 | Verified | Deploy the storefront through a separately verified artifact. | GitHub builds a checksummed Linux standalone and immutable GHCR image; the VPS verifies its source and health. Exact live status is in [Current state](CURRENT_STATE.md#live-system). |
| OPS-002 | Accepted | Verify every deployment beyond `/login` or homepage. | Readiness, version, session, static asset, storefront locks, cart, canonical redirect, and authenticated owner operations are checked as applicable. |
| VER-001 | Accepted | Maintain requirement-to-evidence traceability. | Every completed requirement links implementation, automated check, manual check where needed, commit/artifact, date, and result. |
| VER-002 | Accepted | Use Markdown, structured data, and executable checks together. | `pnpm commerce:verify` passes and code review protects deliberate changes to locked evidence. |
<!-- commerce:requirements:end -->

<!-- commerce:decisions:start -->
## Decisions

Only **Accepted** decisions authorize implementation assumptions. Proposed and Pending entries remain unresolved.

Read **COM-ADR-033** as the current catalog identity (114 products, 79 Inspired /
15 Unknown / 20 Signature, all 322 prices supplied). Earlier Accepted rows keep
their original decision text because `pnpm commerce:verify` freezes those
sentences; field-level supersession notes below the table are the current
reading. Do not silently rewrite a frozen decision cell.

### Current decisions

| ID | Date | Status | Decision | Reason / consequence |
|---|---|---|---|---|
| COM-ADR-001 | 2026-07-29 | Accepted | Use Markdown, structured catalog data, and executable checks as the commerce verification system. | Requirements, source records, and rerunnable checks cover different evidence classes. Generated relationship maps are optional local analysis and are not tracked source. |
| COM-ADR-002 | 2026-07-29 | Accepted | Preserve source PDF names exactly during transcription and flag ambiguity rather than silently correcting it. | Source fidelity enables later review and audit. |
| COM-ADR-003 | 2026-07-29 | Accepted | Keep current public marketing honest until real commerce is operationally proven. | Prevents fabricated price, stock, review, shipping, payment, or checkout claims. |
| COM-ADR-004 | 2026-07-29 | Superseded | Build public commerce as a separate `apps/storefront` Next.js application sharing controlled packages and data. | COM-ADR-023 accepted the separate storefront application and replaced this proposal with the deployed monorepo boundary. |
| COM-ADR-005 | 2026-07-29 | Superseded | Follow COM-ADR-027 for the canonical storefront domain. | The apex is the storefront; separate shop/staging hostnames must remain absent. |
| COM-ADR-006 | 2026-07-29 | Superseded | Launch guest checkout before customer accounts. | COM-ADR-030 requires a verified customer account at checkout while preserving anonymous browsing and cart creation. |
| COM-ADR-007 | 2026-07-30 | Superseded | Model each approved fragrance as one product and each purchasable 10/30/50/100 ml size as a separate variant row. | COM-ADR-024 replaces the universal size rule; the one-row-per-variant invariant remains authoritative. |
| COM-ADR-008 | 2026-07-30 | Superseded | Use a unique Perfume Aura public name as each inspired product's primary identity and keep designer/reference names off bottle labels. Public “Inspired by …” references remain disabled until every reference is corrected and Indian trademark counsel approves exact presentation and disclaimer language. | Owner selected Perfume Aura-led naming and confirmed the first 82 rows are inspired fragrances. COM-ADR-017 later replaced the unique-name strategy; its source-fidelity and no-silent-approval safeguards remain historical context. |
| COM-ADR-009 | 2026-07-30 | Superseded | Plan all 103 source fragrances for launch with purchasable 10, 30, 50, and 100 ml variants. | COM-ADR-024 retains all 103 fragrances but replaces the universal size set and removes 10 ml from public commerce. |
| COM-ADR-010 | 2026-07-30 | Accepted | Plan India-wide delivery in INR and record every selected product as supply-capable while numeric opening stock remains pending. | Owner confirmed market, currency, delivery reach, and current availability intent. Accepted facts authorize planning only; prices, costs, SKUs, barcodes, stock counts, reorder levels, product content, courier, fees, delivery estimates, returns, cancellations, tax, and support remain unresolved and block publication. |
| COM-ADR-011 | 2026-07-30 | Superseded | Select India payment methods and provider architecture; UPI is a researched candidate, not yet an approved requirement. | COM-ADR-025 first selected Cashfree plus COD; COM-ADR-030 now selects Cashfree prepaid UPI only, while merchant onboarding, account-specific fees, and live approval remain release gates. |
| COM-ADR-012 | 2026-07-30 | Accepted | Include purchasable testers/discovery sets, bundles, customer accounts, and verified reviews in launch scope rather than deferring them. | Owner explicitly selected all optional capabilities for immediate launch. Each remains blocked on its own product, inventory, privacy/auth, moderation, policy, and verification requirements; this acceptance does not represent implementation or release readiness. |
| COM-ADR-013 | 2026-07-30 | Accepted | Use all 21 supplied Signature Series source names as their owner-approved Perfume Aura public names. | Owner approved the complete Signature Series list without replacements. Approval records naming intent only; trademark collision clearance, content, images, sale data, and publication approval remain pending. |
| COM-ADR-014 | 2026-07-30 | Superseded | Treat each selected fragrance's purchasable 10 ml variant as a tester and its 30/50/100 ml variants as bottles. | COM-ADR-024 removes 10 ml from public commerce and introduces collection-specific bottle sizes. |
| COM-ADR-015 | 2026-07-30 | Superseded | Use AI-generated batches as proposals for the 82 inspired public names, with explicit owner approval required for every name before recording it as approved. | Owner selected the batch-proposal workflow. COM-ADR-017 later removed the need for separate inspired-product names; proposals made before that change were not applied. |
| COM-ADR-016 | 2026-07-30 | Accepted | Keep `Green Creed` unresolved; record `Cycus Flora` as the Gucci Flora family, `YSL-Y` as the Yves Saint Laurent Y family, and `CH 212 Men` as the Carolina Herrera 212 Men family for internal review. | Owner approved three family-level mappings and explicitly declined a guess for Green Creed. Exact Cycus product, Y concentration/flanker, and 212 label/flanker remain pending; mapping approval remains separate from public-use clearance. |
| COM-ADR-017 | 2026-07-30 | Accepted | Use exact in-house Signature Series names without an “Inspired by” prefix, and plan future inspired-product titles as “Inspired by <owner-confirmed reference>” instead of separate Perfume Aura names. | Owner replaced the public-name strategy in COM-ADR-008 and the proposal workflow in COM-ADR-015 after reviewing ScentGPT's live pattern. Signature names remain standalone in backend/frontend. Inspired titles stay unpopulated until exact mappings are resolved; a planned disclaimer is disclosure, not recorded legal clearance, and no storefront or publication is authorized in this phase. |
| COM-ADR-018 | 2026-07-30 | Accepted | Record `VIP 212 Men` as Carolina Herrera — `212 VIP Men`, `1 Million` as Rabanne — `1 Million`, and `Baccarat` as Maison Francis Kurkdjian — `Baccarat Rouge 540` family; keep `F Fabulous` unresolved. | Owner approved three internal reference strings for future inspired-title planning and explicitly retained the abbreviated F Fabulous source without an inferred mapping. Baccarat concentration remains pending; no public title, slug, or legal clearance follows from this mapping decision. |
| COM-ADR-019 | 2026-07-30 | Accepted | Confirm `Oud of Duraj`, `Royal Stablor`, and `Mbgamare` as exact in-house Signature Series names with no external inspiration or reference mapping. | Owner explicitly clarified that every Signature Series entry is an in-house name used unchanged in backend/frontend. The three previously flagged spellings remain preserved as supplied, their reference mapping is not applicable, and trademark-clearance state remains separate from inspiration classification. |
| COM-ADR-020 | 2026-07-30 | Accepted | Keep `Gucci Guilty EX` and `Pawake` as unresolved inspired references; do not reclassify Pawake as in-house and do not choose a Gucci Guilty flanker without evidence. | Owner confirmed both rows stay in the inspired collection but declined unsupported mapping guesses. Their source text remains unchanged, future inspired titles remain blank, and supplier/owner evidence is required before exact mapping approval. |
| COM-ADR-021 | 2026-07-30 | Accepted | Approve the 46 clear brand/reference strings listed in [`REFERENCE.md`](REFERENCE.md) as `owner_approved_title_reference` mappings for inspired-title planning. | Four read-only research passes checked rows 1–82 against official or strongest available sources, then excluded generic, conflicting, gender/flanker-choice, conditional, and unresolved rows from bulk approval. This decision raises the approved-title-reference total to 48; source transcription, public titles/slugs, legal review, and publication status remain unchanged. |
| COM-ADR-022 | 2026-07-30 | Accepted | Keep designer and inspired-reference names disabled on bottle labels and packaging until separate explicit owner approval and India-counsel approval for that surface. | Owner-selected fail-closed product policy after REQUIREMENTS and RESEARCH conflicted on bottle-label readiness. This is packaging/surface control only. It is not trademark clearance, disclaimer approval, title clearance, or permission to use references on any other surface. |
| COM-ADR-023 | 2026-08-02 | Accepted | Keep the public storefront as a separate Next.js application sharing Neon, with `app.perfumeaura.com` as the owner-only operations surface. Canonical routing follows COM-ADR-027. | This preserves one inventory source of truth and avoids Shopify or Vercel production dependencies. |
| COM-ADR-024 | 2026-08-02 | Accepted | Keep all 103 fragrances in intended launch scope; sell inspired/standard fragrances only in 30 ml at ₹600, 50 ml at ₹800, and 100 ml at ₹1,400; sell Signature fragrances only in 50 ml and 105 ml with owner-approved per-product prices in the ranges ₹1,200–₹1,800 and ₹2,200–₹3,000; do not sell 10 ml or publish discovery sets without a newly approved sample format. | The owner replaced the earlier universal size model. Standard prices are fixed; Signature prices, SKU, cost, stock, media, and legal approvals remain fail-closed inputs. |
| COM-ADR-025 | 2026-08-02 | Superseded | Launch India/INR commerce with guest checkout, optional separate customer accounts using verified email/password plus Google and Apple, Cashfree prepaid payments, COD, configurable flat shipping, and manual courier fulfillment. | COM-ADR-030 replaces guest checkout, Apple launch sign-in, and COD with required customer authentication and Cashfree UPI-only checkout while preserving separate customer identity, configurable shipping, and manual courier fulfillment. |
| COM-ADR-026 | 2026-08-02 | Accepted | Recreate the Bucks Sauce storefront structure and interaction rhythm with Perfume Aura branding, real Perfume Aura bottle photography, and original fragrance copy while correcting the audited accessibility and mobile-purchase defects. The current reference system is recorded in [`REFERENCE.md`](REFERENCE.md#storefront-design). | The owner confirmed permission/terms responsibility. Foreign branding, copy, media, unlicensed fonts, hidden focusable clones, inaccessible controls, and long blocking intros remain forbidden. |
| COM-ADR-027 | 2026-08-02 | Accepted | Supersede the temporary staging-domain portion of COM-ADR-023: deploy the verified animated storefront at `perfumeaura.com`, permanently redirect `www` to the apex, retain `app.perfumeaura.com` for internal operations, and delete `shop.perfumeaura.com` after apex acceptance. | The static apex backup and Git history provide rollback material without retaining duplicate public sites. Neon remains shared and is never part of the website deletion scope. |
| COM-ADR-028 | 2026-08-13 | Accepted | Adapt the reference site's expanded-to-compact header motion using the supplied `perfume-aura-icon.svg` and `perfume-aura-wordmark.svg` assets: the bottle icon lifts and fades on scroll while the wordmark remains as the compact identity. | The owner selected the inverse of the source site's retained-icon treatment. Use the existing GSAP/ScrollTrigger boundary, preserve native scrolling and reduced motion, and do not copy foreign marks or animation code. |
| COM-ADR-029 | 2026-08-16 | Accepted | Use `Inspired by <brand> <reference>` as the storefront listing title for every `owner_approved_title_reference` inspired row; omit the word `family` from the customer title; if the cleaned reference already begins with the brand, do not repeat the brand; keep the 34 incomplete inspired rows unlistable; keep Signature names unchanged. This records listing identity only and is not India-counsel clearance, disclaimer approval, publication approval, or permission to use references on bottle labels or packaging. | Owner selected this title pattern for the live shop listing after rejecting `Perfume Aura` plus source-name titles. Mapping identities are unchanged. Legal review, sale data, media, and checkout remain fail-closed. |
| COM-ADR-030 | 2026-08-20 | Accepted | Launch India/INR commerce with anonymous browsing and cart creation, required verified customer authentication at checkout, Google as the primary sign-in path with verified email/password fallback, Cashfree prepaid UPI intent/QR (including Google Pay where Cashfree and the customer's device support it), no COD, configurable flat shipping, and manual courier fulfillment. | The owner selected an account-linked prepaid-only journey. Cashfree remains the sole approved payment provider; Google Pay is a UPI app within the Cashfree flow, not a direct integration. OAuth, SMTP, shipping values, policies, merchant approval, approved UPI methods, refunds, provider credentials, sandbox proof, and live activation remain independent release gates. |
| COM-ADR-031 | 2026-08-27 | Accepted | Stage the 48 Inspired products as the first fixed-price cart-preview batch at 30 ml ₹600, 50 ml ₹800, and 100 ml ₹1,400. Keep all 21 Signature products visible but price-pending and non-purchasable until one exact owner-approved price is supplied for each 50 ml and 105 ml variant. | The split lets the owner test every approved standard price, size selector, cart quantity, and subtotal without inventing Signature prices. Preview cart access remains limited to development or the existing explicit preview flag; checkout, Cashfree payment, production catalog import, publication, legal approval, SKU/cost/stock/media approval, and every release flag remain separate fail-closed gates. |
| COM-ADR-032 | 2026-08-29 | Accepted | Replace the active catalog with the exact owner-supplied 2026-08-29 sources: 94 main products and 20 Signature products; price main rows 1–16 at ₹600/₹800/₹1,400 for 30/50/100 ml, main rows 17–94 at ₹450/₹650/₹1,200, and Signature rows at their supplied 50/105 ml prices. Carry forward only previously approved inspired mappings that still identify a replacement row, keep all other inspired titles blank, and keep every legal, import, publication, checkout, and release gate closed. | This supersedes only the source count, source sequence, names, and retail-price fields recorded by COM-ADR-013, COM-ADR-019, COM-ADR-024, COM-ADR-029, and COM-ADR-031. It preserves their still-valid title-pattern, legal, packaging, and fail-closed release boundaries. The replacement mapping digest is `c90c911274322b411783f2bbfadd29c8bd62582b573571923df66a86ad2980b3`; SKU, cost, stock, content, media, legal clearance, production import, publication, checkout, and all release flags remain pending. |
| COM-ADR-033 | 2026-08-29 | Accepted | Research the 49 replacement main-list rows without storefront titles; map 34 rows with a defensible or owner-directed potential brand/reference to Inspired, place the remaining 15 generic, brand-only, conflicting, multi-brand, or non-exact names in a temporary `Unknown` collection using their supplied literal names, and expose all 114 products without changing any supplied price. | The owner explicitly requested the research-led split and temporary Unknown label. The resulting catalog is 79 Inspired, 15 Unknown, and 20 Signature. Exact row evidence and reasons are recorded in the B03 reconciliation packet and `REFERENCE.md`. The approved Inspired mapping digest is `e248eed86501021ef5b2719aa1db335173c08c531473f1d9a047a02bbc03e864`; legal clearance, permanent naming for Unknown, bottle/packaging references, production Neon import, publication, checkout, and every release flag remain separate fail-closed gates. |
| COM-ADR-034 | 2026-10-25 | Accepted | Recreate the reference site's opening, stacking claim cards and arc narrative with Perfume Aura assets, and smooth wheel scrolling with Lenis wired to ScrollTrigger. The opening stays short, skippable and once per session; smoothing is wheel-only and off for reduced motion. | The owner asked for the reference motion after reviewing it. This supersedes the REFERENCE motion contract's "no Lenis" choice; COM-ADR-026's ban on long blocking intros and every accessibility boundary remain. |
| COM-ADR-035 | 2026-12-19 | Accepted | Launch delivery within Telangana only, by road through Shiprocket courier partners or the owner's own rider (`manual`). Checkout and the public PIN check serve a PIN only when it is active, in Telangana (`TS`) and has a courier; each PIN carries its own 1–15 business-day range, and the delivery address must be in Telangana. Delhivery and India Post are no longer launch couriers. | No GST registration yet, so no inter-state supply; Cashfree prepaid UPI only, no COD. The PIN list is built from the India Post All India Pincode Directory (data.gov.in, GODL-India) filtered by state, never by the `50` prefix, then reviewed and imported in Ops. The database admits every state code, so widening the area is one constant change plus a new decision, with no migration. |
| COM-ADR-036 | 2026-12-23 | Accepted | Change main-list retail prices only: rows 1–16 (premium) to ₹700/₹1,000/₹1,500 for 30/50/100 ml, and rows 17–94 to ₹480/₹680 for 30/50 ml with 100 ml unchanged at ₹1,200. Signature prices do not change. | The owners sent the premium prices in the owners' group and the project owner set the other two on 2026-12-23. This replaces only the main-list retail prices in COM-ADR-032; names, sizes, legal, import, publication, checkout and release gates are unchanged. |
| COM-ADR-037 | 2026-12-23 | Accepted | Make Ops the one place to change a bottle's price. An owner's confirmed save sets one amount for the website, shop sales and new invoices, and counts as the price approval; staff cannot change prices. `launch-variants.csv` gives only the starting prices, and no import or load may overwrite a price already in Ops. | The project owner asked for the client to change prices without an engineer and for Ops and the website always to match. The website follows Ops only once `STOREFRONT_OPS_PRICES` is on, which needs its own approval; legal, media, content, publication, checkout and release gates are unchanged. |
| COM-ADR-038 | 2026-12-23 | Accepted | Keep delivery at ₹99 and make it free from ₹2,000 of products (was ₹999). An order of exactly ₹2,000 is free. The cart shows how much more to add for free delivery once checkout is open. | The project owner accepted the ₹99 charge and set the new limit after the owners saw the cost per order. Both amounts live in one shared file, `packages/db/src/delivery-charge.ts`, read by Ops and the website; changing them needs a release. Policy, checkout and release gates are unchanged. |
| COM-ADR-039 | 2026-12-24 | Accepted | Let customers sign in or sign up with a one-time 6-digit code sent to their email, next to Google. A password stays optional. The code proves the email address, so an account opened with a code is verified. | The project owner asked for codes because they are more reliable for customers. This replaces only COM-ADR-030's email/password fallback; the verified account at checkout, Google first, payment, delivery and release gates are unchanged. Each code uses one email of the provider's daily limit. |
| COM-ADR-040 | 2026-12-25 | Accepted | Make the account, cart, order and checkout pages and the cart panel one dark brown surface with cream text, and offer Google's account card to signed-out visitors on every public page. The visitor always chooses the account. | The project owner found the cream account and cart pages hard on the eyes and asked for one look across them, and for a one-click Google sign-in on opening the website. Colours and where the card appears change; Google's own waiting period, takeover protections, the verified account at checkout, payment, delivery and release gates are unchanged. The card stays off account, checkout and order pages. |
| COM-ADR-041 | 2026-12-25 | Accepted | Open customer accounts with Google or an emailed code only. A password can be added later in Settings. | The project owner asked for the findings of the 2026-12-25 review to be fixed, and this was the recommended fix. An email address is always proven before its account opens, and account emails stay inside a daily allowance so order emails always go out. Existing passwords, password reset, the verified account at checkout and every release gate are unchanged. |
| COM-ADR-042 | 2026-12-28 | Accepted | Deliver to every Indian state and union territory, by road, to each PIN code that is active in Ops with a courier. The PIN list decides an address's state; the customer chooses it only while the PIN list is closed. | The project owner asked for all-India delivery and told us to proceed on 2026-12-28. There is still no GST registration, and no written answer from the CA about sales to other states is on file, so that answer is required before checkout opens. Couriers, the per-PIN 1–15 business-day range, the ₹99 fee and ₹2,000 limit, prepaid UPI only and every release gate are unchanged. No migration was needed. |
| COM-ADR-043 | 2026-12-29 | Accepted | Product pages of Inspired perfumes show the published notes of the original fragrance, with its version, and say that Perfume Aura is independent of that brand. Signature pages show no notes until the owner supplies them. | The project owner asked on 2026-12-29 for complete Inspired pages and named Fragrantica as the source. Its terms forbid business use without a written licence, so the notes come from the makers' own pages or established retailers. They are reference facts about the original, never our formula, ingredients, longevity or a published catalog fact. Counsel review of the 79 names, noindex, publication and every release gate are unchanged. |

Field-level supersession rules: COM-ADR-027 replaces only COM-ADR-023's
temporary `shop.perfumeaura.com` staging-domain field. COM-ADR-023's separate
storefront application, shared PostgreSQL source of truth, and private ops boundary
remain accepted. COM-ADR-030 fully replaces COM-ADR-025. Anonymous browsing and
cart creation, separate customer identity, configurable shipping, and manual
courier remain; guest checkout, COD, and Apple launch sign-in are no longer
selected launch requirements.

COM-ADR-032 replaces only the catalog source count, sequence, exact names, and
retail-price fields in COM-ADR-013, COM-ADR-019, COM-ADR-024, COM-ADR-029, and
COM-ADR-031. Their title-pattern, legal, packaging, preview-control, and
fail-closed publication boundaries remain accepted.

COM-ADR-033 completes the discovery-listing identity split for all 94 main
rows. It does not supersede COM-ADR-022's bottle/packaging restriction or any
legal, import, publication, checkout, or release gate.

COM-ADR-036 replaces only the main-list retail prices in COM-ADR-032.
COM-ADR-037 changes where prices are edited, not any amount in COM-ADR-032 or
COM-ADR-036.
COM-ADR-038 replaces only COM-ADR-030's ₹999 free-delivery limit.
COM-ADR-039 replaces only COM-ADR-030's email/password fallback.
COM-ADR-040 replaces no earlier decision field.
COM-ADR-041 replaces only password sign-up in COM-ADR-030 and COM-ADR-039.
COM-ADR-042 replaces only the Telangana-only area in COM-ADR-035.
COM-ADR-043 replaces no earlier decision field.
COM-ADR-035 replaces only COM-ADR-010's India-wide delivery reach for launch,
and COM-ADR-030's Delhivery/India Post couriers and fixed 3–7 business-day
estimate. COM-ADR-010's INR market and planning facts, and COM-ADR-030's
₹99 delivery fee, returns, cancellation, and support values, remain accepted.

### Outstanding owner/legal inputs

Accepted scope does not make catalog rows sale-ready. These facts remain required:

- **COM-ADR-033 / 017 / 029:** all 20 replacement Signature Series names use their exact owner-supplied standalone backend/frontend names. All 79 `owner_approved_title_reference` rows have storefront listing titles in the `Inspired by <brand> <reference>` form. The 15 temporary Unknown rows preserve their exact supplied names and carry no invented brand/reference. This is listing identity only. India-counsel wording, disclaimer, slug/SEO/ads review, permanent Unknown naming, and publication approval remain open.
- **COM-ADR-016 / 018–021 / 032 / 033 mappings:** 79 main-list rows now have owner-approved title-reference strings and 15 are explicitly `not_applicable_unknown`. Exact rows, evidence metadata, and reasons are recorded in [`REFERENCE.md`](REFERENCE.md#main-list-mapping-register) and the [B03 reconciliation packet](review-packets/2026-08-29-b03-49-name-reconciliation.md). `main_list:37`, `main_list:74`, and `main_list:87` retain explicit evidence gaps; `main_list:35` retains Ulta only as labeled strongest-available retailer evidence. All 20 Signature names have mapping not applicable. No unsupported brand may silently replace an Unknown name.
- **COM-ADR-022 bottle/packaging surface:** designer and inspired-reference names stay disabled on bottle labels and packaging until separate owner approval and India-counsel approval for that surface. This product policy is not legal clearance.
- **COM-ADR-032 variant prices:** all 322 source variants have owner-supplied retail prices. SKU, cost, opening stock, reorder level, media, content, legal approval, import, and publication remain unresolved. No 10 ml row is sellable or publishable.
- **COM-ADR-030 provider and policy inputs:** Cashfree merchant approval and dated professional/owner evidence remain required; Google sign-in is published and SMTP is connected (2026-12-24). The operating values are locked at ₹99 shipping below ₹2,000, free shipping from ₹2,000 (COM-ADR-038), active PIN codes anywhere in India (COM-ADR-042) with a Shiprocket or own-rider courier and a per-PIN 1–15 business-day range (COM-ADR-035), seven-day unopened returns, damaged/wrong-item support, cancellation only before dispatch, and `support@perfumeaura.com`; locking these values is not professional approval.
- **COM-ADR-010 product/variant data:** INR retail price and cost, SKU, optional barcode, opening stock count, reorder level, audience, family, notes, occasion, season, intensity, concentration, longevity guidance, sillage, ingredients, usage, and approved images.
- **COM-ADR-010 policy data:** courier, PIN-code/serviceability rules, delivery fee, free-shipping threshold, delivery estimate, returns, cancellations, tax treatment, and support channel.
- **COM-ADR-030 provider gate:** Cashfree prepaid UPI is selected and COD is excluded. Cashfree approved the merchant KYC and activated UPI on 2026-12-30. Sandbox access, account-specific fees, proven UPI intent/QR methods, webhook credentials, refund operations, and production activation still require owner/provider evidence. Google Pay is presented only when supported inside the Cashfree UPI flow. Razorpay, direct Google Pay integration, manual bank transfer, and COD are not approved substitutes.
- **COM-ADR-012 operating data:** tester/discovery-set composition and packaging, bundle composition/pricing/stock allocation, customer-account privacy/auth rules, and completed-order review eligibility/moderation.

### Decision template

Append decisions; do not rewrite history silently.

```markdown
| COM-ADR-NNN | YYYY-MM-DD | Accepted/Proposed/Pending/Superseded | Decision | Reason and consequences |
```

When superseding a decision, add a new row and identify the replaced ID. Update affected requirements, architecture, catalog, tests, and verification evidence in the same change.

#### Approved mapping identity digest protocol

`pnpm commerce:verify` freezes approved inspired mapping identities as canonical tuples:

`(key, source_name, brand, reference, status, decision)`

for every `owner_approved_title_reference` and `family_approved_exact_pending` row.

Approved mapping identity digest `e248eed86501021ef5b2719aa1db335173c08c531473f1d9a047a02bbc03e864` authorized by COM-ADR-033; any replacement digest requires a new COM-ADR row citing that digest before the verifier constant may change.

Coordinated edits that change those identity fields in both `REFERENCE.md` and `launch-products.csv` still fail unless the verifier digest constant and this authority line are deliberately updated in the same change with a new COM-ADR that cites the replacement digest. Evidence URL/metadata-only repairs do not require a digest update. The verifier cannot prevent a total coordinated rewrite of every trust anchor (register, launch workbook, decisions authority line, and verifier constants); code review remains required for that class of change.
<!-- commerce:decisions:end -->

<!-- commerce:verification:start -->
## Verification

Verification is rerunnable evidence, not a planning statement or rendered page.
Never record secrets, customer data, credentials, or private provider payloads.

### Foundation check

```bash
pnpm commerce:verify
```

The check validates:

- `docs/COMMERCE.md`, `docs/REFERENCE.md`, and their relative links;
- all three replacement-source artifact digests and the 114-row transcription;
- requirement and decision IDs;
- 114 selected launch products and 322 selected product/size rows whose sale
  data remains fail-closed until SKU, cost, stock, and approval states pass;
- all 322 owner-supplied integer-paise INR retail prices;
- reference-mapping counts, evidence provenance, and locked identity digest;
- fail-closed legal, packaging, content, media, SKU, cost, and stock states.

It does not prove external URL reachability, legal clearance, merchant approval,
production flags, customer journeys, or a live payment lifecycle.

### Change evidence

For a completed requirement, record:

```text
requirement ID
implementation path or migration
automated command and result
manual/provider evidence when required
commit and artifact checksum when applicable
verification time
residual risk
```

Database, auth, inventory, order, payment, and release changes also require the
relevant unit/integration tests, production build/package proof, browser QA,
accessibility checks, and the deployment smoke in
[Release checklist](#release-checklist).

A requirement remains Proposed or Blocked until every acceptance criterion is
proven. A unit test or page render never substitutes for provider, policy,
legal, or end-to-end evidence.

### Release record

```text
release identifier and Git SHA
artifact filename and SHA-256
database migration and runtime-grant state
catalog publication count
automated and browser results
payment and inventory reconciliation
deployment target and live smoke
rollback procedure
residual risks and verifier
```
<!-- commerce:verification:end -->

<!-- commerce:release-checklist:start -->
## Release checklist

No item is complete until current evidence is recorded through the
[Verification](#verification) protocol and linked from the owning release
record or [`CURRENT_STATE.md`](CURRENT_STATE.md). A green build alone is not a
deployment, payment proof, inventory proof, or customer-journey proof.

### Scope and decisions

- [ ] Launch catalog and featured products approved
- [ ] Public names and reference-fragrance policy legally reviewed
- [ ] India-counsel evidence recorded naming every intended surface reviewed (at minimum: public title, PDP copy, URL/slug, metadata/SEO, search/ads/social, bottle label, outer packaging, invoices/customer messages) with exact wording approved per surface; generic legal signoff is insufficient (TRUST-001)
- [ ] Bottle-label and packaging reference policy remains disabled unless separate owner and India-counsel surface approval exists and is recorded for those surfaces (COM-ADR-022)
- [ ] Disclaimer wording and placement approved for each intended surface; disclaimer is not treated as safe harbor
- [ ] Sizes, prices, SKUs, and stock policy approved
- [ ] Delivery regions, fees, estimates, and provider approved
- [ ] Return, cancellation, refund, privacy, and terms text approved
- [ ] Prepaid UPI methods, refund handling, and reconciliation procedure approved
- [ ] Customer support owner and channels approved
- [ ] Known residual risks accepted by owner

### Catalog and content

- [ ] Every published product passes required catalog validation
- [ ] No `needs_review` row is public
- [ ] Product and variant status agree with storefront visibility
- [ ] Prices use integer paisa internally despite legacy `*Cents` field names and render correctly
- [ ] Availability comes from server-authoritative inventory policy
- [ ] Product images, labels, and alternative text match selected product
- [ ] Notes, ingredients, concentration, longevity, and occasion claims are approved
- [ ] No copied designer asset, description, logo, or misleading affiliation claim
- [ ] No empty public collection or dead finder/search route

### Functional journey

- [ ] Home, shop, collection, search, finder if enabled, and PDP work
- [ ] Size and quantity errors are accessible and block invalid adds
- [ ] Cart persists and revalidates price, availability, and quantity
- [ ] Empty cart has useful, truthful recovery links
- [ ] Anonymous browsing/cart works, while checkout requires a verified customer session and preserves the cart through sign-in
- [ ] Address and delivery validation work
- [ ] Order confirmation is non-enumerable and shows correct snapshot
- [ ] Owner can locate and operate resulting order safely
- [ ] Email/SMS messages, if enabled, match order and policy truth

### Inventory and finance

- [ ] Concurrent reservation cannot oversell
- [ ] Expired, cancelled, and failed reservations release exactly once
- [ ] Confirmed sale creates correct auditable stock movement
- [ ] Order item snapshots remain stable after catalog changes
- [ ] Order-to-invoice transition is idempotent
- [ ] Totals, discounts, delivery, tax if applicable, paid, due, and refunds reconcile
- [ ] Zero-drift reconciliation passes before and after release smoke

### Payments

- [ ] Browser cannot mark order paid
- [ ] Callback/webhook authenticity verified
- [ ] Amount, currency, order, and provider reference matched server-side
- [ ] Duplicate and reordered callbacks are idempotent
- [ ] Pending, failed, cancelled, paid, and refunded paths tested as supported
- [ ] Sandbox success and failure evidence recorded
- [ ] Production credentials exist only in approved provider/runtime secret stores
- [ ] Refund and manual reconciliation runbook tested

### Security and privacy

- [ ] Owner and customer authorization boundaries tested
- [ ] Public sign-up behavior matches accepted decision
- [ ] CSRF/origin and cookie controls verified
- [ ] Rate limiting verified for real client identity or documented safe fallback
- [ ] No secret or private customer data in repo, logs, analytics, artifacts, or docs
- [ ] Dependency/security audits pass at required severity
- [ ] Data retention and deletion responsibilities approved

### Accessibility and performance

- [ ] Keyboard-only journey passes from home through confirmation
- [ ] Focus order, focus restoration, dialogs, errors, and live status pass
- [ ] Screen-reader names and relationships pass
- [ ] Contrast and reduced-motion behavior pass
- [ ] Mobile layouts have no horizontal overflow or covered actions
- [ ] Image sizes and lazy/eager loading match purpose
- [ ] Performance budgets pass on representative mobile profile
- [ ] Third-party scripts have owner, purpose, consent behavior, and measured cost
- [ ] No actionable console, page, or network errors

### SEO and machine-readable data

- [ ] Canonical and robots behavior approved per route
- [ ] Sitemap contains only canonical public routes
- [ ] Product structured data matches visible name, image, price, currency, and availability
- [ ] Open Graph assets use HTTPS and match product
- [ ] Search and agent-facing data expose no private fields

### Build and deployment

- [ ] Exact Node, package-manager, lockfile, and build inputs recorded
- [ ] Full verification command passes on clean checkout
- [ ] Artifact checksum and source commit recorded
- [ ] Artifact contains no environment or owner/customer secret
- [ ] VPS image, entry file, loopback port and root-owned runtime environment verified
- [ ] Database migrations and runtime grants verified in approved order
- [ ] Previous production-known-good artifact retained
- [ ] Rollback steps and operator access confirmed before cutover

### Live smoke

- [ ] TLS and DNS target expected deployment
- [ ] Home, catalog, representative PDP, and real static asset return expected status
- [ ] Cart-safe smoke passes without placing an unintended order
- [ ] Payment health/sandbox route if applicable reports expected state without secrets
- [ ] Auth/session and health routes do not return unexpected `500`
- [ ] Authenticated owner product, inventory, order, invoice, and finance pages render
- [ ] One explicitly authorized end-to-end prepaid transaction reconciles order, payment, stock, invoice, and confirmation
- [ ] Monitoring and support contacts active

### Post-release

- [ ] Reconciliation repeated after authorized smoke
- [ ] Logs checked for auth, payment, order, inventory, and server errors
- [ ] Failed requests and third-party errors reviewed
- [ ] Release evidence recorded through [Verification](#verification) and linked
  from the owning release record or [`CURRENT_STATE.md`](CURRENT_STATE.md)
- [ ] `CURRENT_STATE.md` and each owning document's pending-outcome section updated
- [ ] Rollback decision window closed explicitly

The local Graphify map is not release evidence, is not committed, and never
blocks this checklist.
<!-- commerce:release-checklist:end -->

## Product behavior

Perfume Aura is an India-first fragrance house with a public discovery website
and a private operations app. Persisted money is integer INR paise. Public
money uses `{ currency: "INR", amountMinor: number }` and is always
server-authoritative.

Live SHAs and flags belong in [`CURRENT_STATE.md`](CURRENT_STATE.md); next
actions belong in [`BLOCKERS.md`](../BLOCKERS.md). Commerce ADRs belong in
[`COMMERCE.md`](COMMERCE.md).

### Who uses what

| Surface | Audience | Auth |
|---|---|---|
| `perfumeaura.com` | Visitors | None required. Customer accounts are optional: a separate storefront boundary, open. |
| `www.perfumeaura.com` | Same visitors | Permanent `308` to the matching apex path and query (`apps/storefront/next.config.ts` `redirects()`, not middleware). |
| `app.perfumeaura.com` | Owner and invited staff | Independent Better Auth. Public sign-up is disabled; only the owner address named in the server settings can sign up. |

Customer accounts and operations accounts never share tables, secrets, cookies,
origins, or recovery.

### Live public routes

Indexable (`index, follow`, in sitemap, `en-IN`): `/`, `/fragrance-guide`,
`/about`, `/faq`, `/contact`, `/guides/perfume-for-hyderabad-weather`,
`/guides/fragrance-families`, `/guides/perfume-for-occasions`. Home JSON-LD is
Organization + WebSite + WebPage + Store. About is AboutPage. FAQ is FAQPage. Guides
are Article. `/fragrance-guide` is a CollectionPage; its filtered views
(`?family=`, `?weather=`, `?moment=`) are `noindex, follow` with the canonical
`/fragrance-guide`. `/llms.txt` is public and follows the catalog and checkout
switches by itself, so opening either needs no edit there.

Reachable, `noindex`, not in sitemap: `/shop`, `/products/[slug]`,
`/collections/[slug]`, `/search`, `/find-your-scent`, `/cart`,
`/wholesale`, `/shipping`, `/returns`, `/privacy`, `/terms`, `/account`,
`/account/sign-in`, `/account/register`, `/account/recover`, `/account/orders`,
`/account/settings`, `/account/delivery`. The last two send signed-out visitors
to sign-in.

HTML `404` while checkout is closed: `/checkout`.

`robots.txt` allows `/` and disallows `/api/`, `/cart`, `/checkout`,
`/order/`. `/account` stays crawlable so its `noindex` is seen. Sitemap
`lastmod` and JSON-LD `dateModified` both come from `discoveryReviewedDates`
in `apps/storefront/lib/seo.ts` (guides: their `reviewedDate`); change a date
only when that page's copy changes. Share previews come from
`createShareMetadata` (full Open Graph/Twitter set per page; the root layout
carries only site name, locale and the default image) and use 1200x630 JPEGs in
`public/images/share/`; add one there with `shareImageFor` for a new WebP. Product and collection URLs enter the sitemap only
after database publication and `STOREFRONT_PUBLIC_RELEASE=true`.

Header: Shop, Scent guide, About, FAQ, Account, cart popover, WhatsApp “Get
scent”. Mobile menu also has Search, Instagram `@perfume.aura.hyd`, and
WhatsApp `+91 95495 49060`. `/find-your-scent` exists and is not in
header/footer. There is no location page. The Store schema carries only the
name, address, phone, map pin and profiles the site already shows; do not
invent hours, ratings, or an open online store.

### Locked vs visible

Discovery listing does **not** require `STOREFRONT_PREVIEW_CATALOG` or
`STOREFRONT_PUBLIC_RELEASE`. Those flags gate preview carts and database-published
sellable products.

| Flag | Visitor/staff effect while false |
|---|---|
| `STOREFRONT_PUBLIC_RELEASE` | Workbook listing, not the database projection. Shop/product stay `noindex`. No Product JSON-LD; it gains an Offer per size only while checkout is open. |
| `STOREFRONT_PREVIEW_CATALOG` | Add to cart disabled. Cart lines empty, subtotal zero, checkout unavailable. Also true automatically in local `development`. |
| `STOREFRONT_CUSTOMER_AUTH_ENABLED` (true in production) | `/api/customer-auth/*` returns `404` before Better Auth or the database. `/account` and `/account/sign-in` still render “not open yet”. Register/recover are `404`. |
| `STOREFRONT_CHECKOUT_RELEASE_APPROVED` and DB `checkout_enabled` | `/checkout` is `404`. Either plane false keeps checkout locked. |
| `STOREFRONT_INQUIRIES_ENABLED` | Contact and wholesale forms replaced by call and WhatsApp links. Posted inquiries return `503`. |
| `OPS_TWO_FACTOR_REQUIRED` / `OPS_STAFF_INVITES_ENABLED` | Ops login works; mandatory 2FA and staff invites stay off. |

Customer wording follows the same check as checkout (`loadApprovedCommercePolicy`):
the home, About and FAQ text switches by itself when checkout opens. A published
size that cannot be bought reads "Sold out". A saved cart item that can no longer
be bought (sold out, fewer left, not sold any more) stays listed with its reason
and a Remove button, and checkout waits until it is gone. A page that fails keeps the header
and cart, and tells a customer who was paying to check their orders first.

The floating WhatsApp button hides while an element marked
`data-floating-action-avoid` is in its corner; mark each page's main button that
can sit there.

WhatsApp is the live order/contact path while checkout is closed. Product pages
can still build a prefilled WhatsApp message with selected size and quantity.

### Catalog presentation

Source: `data/catalog/launch-products.csv` + `launch-variants.csv` →
`apps/storefront/lib/listing-workbook-data.ts`. This is listing identity, not
legal clearance, import approval, or sale approval.

| Collection | Count | Sizes | Titles |
|---|---:|---|---|
| Inspired | 79 | 30 / 50 / 100 ml | `Inspired by <brand> <reference>` |
| Unknown | 15 | 30 / 50 / 100 ml | Exact supplied names; no invented brand |
| Signature | 20 | 50 / 105 ml | In-house names, no “Inspired by” prefix |

114 products, 322 variants, 39 Inspired brands. Shop query: `q`, `collection`,
`brand`, `size`, `sort`.

Prices: Ops owns them (COM-ADR-037). `launch-variants.csv` holds the starting
prices. `STOREFRONT_OPS_PRICES` is on, so the website shows only Ops prices: a size with no active Ops price shows "Price pending", never
the file price, and a short database outage keeps the last prices read. A size
added by hand or resized in Ops does not appear on the listing. The dated review
packets and intake workbooks keep the earlier prices. Starting prices
(owner-supplied; COM-ADR-036):

- Main-list rows 1–16 (includes Unknown Heaven Rose and Rose Elegance):
  ₹700 / ₹1,000 / ₹1,500
- Main-list rows 17–94: ₹480 / ₹680 / ₹1,200
- Signature: ₹1,200 / ₹2,200 except Oud of Dubai and Visionnaire at
  ₹1,800 / ₹3,000

SKU, cost, opening stock, media, and structured scent copy are incomplete.
Composition shows the reference notes on Inspired pages (COM-ADR-043) and
“Details coming soon” elsewhere. 10 ml and discovery sets stay out of
public commerce until a separate sample format is approved. COD is not offered.

When `STOREFRONT_PUBLIC_RELEASE=true`, the storefront switches to the database
projection and unpublished products must `404`. Until then the homepage does
not feature the 114 workbook products; the hero is Inspired + Signature bottle
slides plus editorial studies.

### Shop and product UX invariants

- Signature cards use the clear-glass bottle; Inspired and Unknown share the
  matte-black bottle. Desktop hover reveal; touch layouts use viewport
  activation. Reduced motion keeps transforms static.
- “Inspired by” uses Londrina Outline; the reference name stays solid.
- Filters expose labeled dropdowns. Horizontal carousels must not steal
  vertical page scrolling. Closed menus restore focus.
- `/shop` filters are Collection, Wearer (all or Inspired only), Brand, Sizes
  and Sort. On phones they stay one row and their menus open from that row.
- The homepage Men/Women/Unisex rails and the Shop Wearer filter read
  `apps/storefront/lib/scent-audience.ts`. The Scent guide's family, warm/cool
  weather and day/evening tags read `lib/scent-profile.ts`. Both describe each
  Inspired reference perfume from public sources and resolve on the server.
  Signature, Unknown and held slugs stay untagged until the owner decides; never
  add these tags to the catalog CSV.
- Every product page shares one notes section, `components/product-scent-notes.tsx`,
  fed by `lib/product-scent.ts`: a published product shows its own record, an
  Inspired listing shows `lib/inspired-notes.ts`, and Signature shows none.
  Each note must be in `data/catalog/inspired-notes-evidence.json` with its
  source page. Never use a fragrance database whose terms forbid business use,
  and never fill a gap from memory; hold the slug as pending instead.
- Persistent labels, visible focus, inert closed drawers, 44px targets.
- Cart cookie `pa_storefront_cart`. Quantity 0–10. Browser mutations require
  the exact storefront `Origin`; cross-site Fetch Metadata is `403`.
- Policy pages (`/terms`, `/shipping`, `/returns`, `/privacy`) are public,
  approved by the owner on 2026-12-24. `STOREFRONT_POLICIES_PUBLISHED` (Compose)
  and `STOREFRONT_OPERATOR_LEGAL_NAME` (as on PAN, runtime env, never committed)
  open them; without both they fall back to shells. They render
  the India-wide, by-PIN text in `lib/policy-content.ts`, including ₹99/₹2,000. `/contact` adds the operator, email and Grievance Officer, and the
  FAQ states the delivery charge. Change `policyEffectiveDate` with the text.
  Publication is separate from checkout: Cashfree reviews these pages before
  approval, and checkout keeps its own flags and DB approvals
  ([Operating policies](#operating-policies)). Publishing is not counsel or CA
  approval.

Deployed and waiting to be switched on: verified checkout, Google
One Tap, Cashfree UPI, an address book of up to 10 saved addresses, reviews,
and 7-day returns. See [`COMMERCE.md`](COMMERCE.md).

### Operations screens

Auth: `/login`, `/sign-up` (owner only, closed by default), `/forgot-password`, `/reset-password`, `/two-factor`.

Inventory: `/dashboard`, `/products`, `/series`, `/stock`, `/stock/oil`,
`/stock/supplies`, `/stock/low`, `/finance`, `/reports`. Sales: `/sales/new`, `/customers`, `/invoices`,
`/invoices/ar`, `/payments`. Commerce: `/commerce`, `/commerce/catalog`,
`/commerce/orders`, `/commerce/orders/[orderNumber]`, `/commerce/promotions`,
`/commerce/reviews`, `/commerce/support`, `/commerce/settings`. Settings:
`/settings/security`, `/settings/staff`.

Website overview (`/commerce`): each tile counts something to do and links to
exactly those rows (To pack, Delivery problems, Refunds to send, On the way,
Waiting for payment, New messages, Returns, Reviews). A count and its list
share one SQL condition; refund counts need `commerce.refunds.manage`.

Orders: the list shows 25 orders a page with items, delivery status and one
next step per row; payment and total are null from the query without
`commerce.refunds.manage`. It filters by stage (To pack, Packed, With courier,
Delivery problem, Delivered, Cancelled, Returned, Waiting for payment) and, with
that capability, by payment. A delivery problem is a failed delivery, or a
parcel coming back that nobody has received. Search covers order number, name,
phone and email inside the chosen tab; the text is bounded, `%` and `_` are
literal, and it is kept in a 10-minute cookie, never in the URL or a log.
Invoice and customer search work the same way.
Anyone with `commerce.view` sees how many paid orders wait to be packed on the
dashboard and in the sidebar; the count refreshes every minute while the page is
open and announces a rise. It is in-app only: no email is sent.

The order page shows the status and the single next action, the steps Paid →
Packed → With courier → Out for delivery → Delivered, items, what the order was
made from (`commerce_order` stock, oil and supply movements; cost only with
`stock.view-cost`), delivery, address, returns, customer emails by state (never
their text) and one history, newest first, of order, parcel, payment and refund
events. Payment state, prices, totals, and payment or refund history and emails
are read only with `commerce.refunds.manage`. Fulfilment
(`commerce.shipments.update`) is one write path: the next-step buttons offer only
legal steps, and "Correct details" saves the rest. Steps: pending →
packed → booked → shipped → out for delivery ⇄ delivery failed → delivered,
with RTO from shipped onwards (and after delivery) and cancel only before
shipping; a new shipment starts as pending, packed, booked or cancelled. Any
other move is refused. The courier is a partner name or "Own rider". Shipped
and later need courier and AWB; own rider needs only the courier and keeps no
tracking link. The tracking link is optional and must be a public `https` URL
(no credentials, port, IP address or local host; 2048 characters at most); a new
AWB without a new link drops the old link. Delivery failed needs a reason (280
characters at most). A blank courier or AWB field keeps the saved value; "Remove
courier and tracking" (also clears the link) is the only way to remove them and is
refused once shipped. Each save or clear sends the shipment's `updated_at` as
rendered; if the row changed since, it is refused and staff refresh. Every
write to a shipment therefore moves `updated_at` forward
(`nextShipmentUpdateTime`), never back or not at all. Payment and order-status
rules apply only when the status changes: every step needs `paid` or
`partially_refunded`, and a parcel already shipped keeps moving after a full
refund too. Packed moves
a confirmed order to processing, shipped to shipped, delivered to delivered and
RTO to returned; out for delivery and delivery failed leave the order status as
is. Correcting courier, AWB, link or failure reason is always possible.
Refusals return their reason to the form. Each change, in one transaction
after locking the order row, writes a `shipment_events` row (`source`
`manual`, staff actor, from/to status, courier, AWB), an `ops_audit_events`
row (`target_type` `commerce_shipment`: `commerce.shipment.status_updated`,
`.cancelled`, `.tracking_updated` or `.tracking_cleared`, with order number,
statuses, previous and new courier/AWB and the link's host only), and, for a
step, an order event named after the step. A save that leaves the shipment
unchanged writes nothing. The same transaction queues the customer's
email in `notification_outbox`: shipped, out for delivery, delivery failed,
returning to us, delivered. Emails carry the courier, AWB and checked tracking
link, never the staff failure reason; nothing is sent until the maintenance
job that sends them is on. Without
`commerce.refunds.manage`, order history names only order and fulfilment
milestones and never says that money moved.

Changing a price (`catalog.manage-commercials`, owners only): the product page
and Website perfumes save the same single price. Ops shows the old and
new price and asks once; that confirmed save is the approval. It sets the shop,
new-invoice and website price together, and issued invoices never change.
"For sale on the website" off keeps the price in Ops and shows "Price pending" on the
website. A size on sale cannot be ₹0. A form opened before someone else changed
the bottle or its stock is refused and asks for a reload.

Website perfumes (`/commerce/catalog`): search and the tabs On website, Ready to
publish, Needs work and All. `lib/commerce-website-state.ts` decides the state
and names what is missing, by the same rules as the storefront's
`loadPublishedProducts`; change both together. Publishing refuses a perfume with
no 30, 50, 100 or 105 ml size, because the site would not show it. While catalog publication is off
the public site shows its fixed list of 114 perfumes, and the page says so. Until staff save
their own, the form offers the perfume's Ops name and web address, which are the
ones the fixed list uses; keep the address, or links people saved stop working.

Publishing a product (`catalog.manage-commercials`): staff choose a
photo from their device (or give the path of a WebP the storefront already
serves, `/images/….webp`); Ops reads its real size and saves it as the main
photo, unapproved. An uploaded photo has a public address from then on, though
no page shows it before approval and publication. Changing a photo removes
its approval, so the product leaves sale until it is approved again. Publishing
is refused with the full list of what is missing: public text, price, cost,
opening stock, main photo or an approval. A product already on sale may sell
out. Publishing also puts it on its series page (`/collections/signature` or
`/collections/inspired`), moves it when its series
changes, and takes it off when it has no series.

Shiprocket booking (`commerce.shipments.update`, shown only when connected):
staff enter a packed parcel's weight and size, see road couriers with prices,
choose one and book. Only a paid, unshipped order whose PIN is active for
`shiprocket` can be booked; air couriers are never offered, and a
courier other than the chosen one is cancelled at once. Booking saves courier,
AWB and link and moves the parcel to booked; then staff request the pickup and
open the label. An unanswered call leaves an unfinished booking that the next
try finishes with the same weight and size, so no parcel is booked twice. While
Shiprocket holds a booking, cancelling the order or shipment, changing the AWB
or taking a manual step from packed is refused until "Cancel booking"
succeeds; that ends a booked shipment as cancelled, and staff mark it packed to
book again. Courier updates (`source` `webhook`, or `poll` for "Refresh
tracking") are read back from Shiprocket, move a parcel forward only and are
saved once. While an Ops tab is open, up to ten parcels on their way are also
asked about every half hour, in case a webhook never arrived. A report we cannot
act on (lost, damaged, cancelled by the courier) is kept in shipment history and
changes nothing.

Cancelling (`commerce.refunds.manage`): a paid order can be cancelled with a
reason until it ships. One transaction cancels the order and its shipment, puts
every bottle back in stock, saves a refund of whatever is still unrefunded and
queues the `order_cancelled` email; Cashfree is called after it commits. It is
refused while Ops has no Cashfree keys and money is due. A promotion use is not
given back, and oil and packaging already used to make a bottle stay used.
Unpaid checkouts still close only by themselves.

Refunded before it left: from the moment staff ask for a refund of everything
that was paid, the order leaves To pack, reads "Do not send", and packing,
booking, pickup and shipping are refused (`commerce-refund-cover.ts`). If the
refund fails, it can be sent again. Whoever manages payments sees "Cancel order"
as the next step, which puts the bottles back in stock. A courier's own report is
always saved, because the parcel has then already left.

Refunds (`commerce.refunds.manage`): full or partial, up to what is left of the
captured payment. Each is saved with its actor before Cashfree is called and
keeps one key and one reference (`cashfreeRefundReference`) for life, so a
repeated click or a lost answer never pays twice. If Cashfree does not confirm,
the amount stays reserved, the order page warns, and "Send again" repeats the
same request. If Cashfree refuses the request and a lookup confirms it has no
such refund, the refund is marked failed (`REFUSED`) at once and a new one can be
made; the customer is not emailed about it. A refund still marked `requested` 10 minutes after it was saved
was left behind by a crash: the storefront maintenance job looks it up at
Cashfree and, only if Cashfree has none, sends that same request once. The
storefront reconciliation decides whether a refund succeeded or failed; a
failed one frees its amount for a new refund, also on a cancelled order. The
"Refund to send" filter, its tile and the order's payment state cover cancelled
orders whose money has no refund on its way, refunds Cashfree has not confirmed
receiving, and late payments Cashfree has not confirmed (listed for 14 days;
check those in Cashfree). Once Cashfree has a refund, the order shows "Refund on
its way".
A late payment is never refunded automatically.

Paid twice: when Cashfree reports a second payment on an order already paid,
whoever manages payments sees "The customer paid twice" on the order page and a
line in its history. Cashfree normally sends that payment back by itself; staff
check that in its dashboard, because Refund in Ops is for the order's own money.

Coming back: marking a return received (`commerce.support.manage`) or receiving
an RTO parcel (`commerce.shipments.update`, once per order) asks how many
bottles of each item are fit to sell and restocks only those. Neither sends a
refund; that stays a separate `commerce.refunds.manage` action.

Sending again (`commerce.shipments.update`): once an RTO parcel is received
back, staff may send the same order again while all of the customer's money is
still here, no refund or return is open and enough ready bottles are on the
shelf. A part-refunded order cannot be sent again: every bottle would go out.
The bottles leave stock at once, the order goes back to processing with an
empty shipment, and the customer gets the shipping emails again. It can be
repeated. The earlier trip stays in the history.

Returns: the customer picks which bottles and how many, once per order, within
seven days of delivery. The request emails the customer and alerts
`CUSTOMER_INQUIRY_NOTIFICATION_TO`; each answer (approved, received, not
approved, cancelled) emails the customer with staff's "Message to the
customer", which the order page also shows. A return already received can still be
refused, for a bottle that came back used, unless its refund was already sent.
Staff can mark a return refunded once Cashfree confirms the full refund, or a
partial refund made after the request.

Messages, returns and reviews filter by status and page through every row.
Website settings has three tabs: checkout rules, delivery areas (`?tab=areas`)
and Before you open (`?tab=open`), which lists what `openingSteps` still finds
missing. Promotions is reachable by URL only: checkout cannot use discounts.

Every action above locks the order row first and writes `ops_audit_events` with
the staff actor in the same transaction: `commerce.order.cancelled`,
`commerce.order.parcel_received`, `commerce.refund.requested`,
`commerce.refund.resent` and `commerce.return.status_updated`. So do
`invoice.voided`, `catalog.variant.prices_set`,
`catalog.variant.prices_updated` and `catalog.series_size.price_updated`; a save
that leaves the price unchanged writes none.

Customers (`/account/orders/[orderNumber]` and `/order/[token]`) see a
friendly status, a timeline of allow-listed order events with times, and the
courier, AWB and tracking link (re-validated before it is shown; own rider shows
as "Perfume Aura delivery rider" with no link). They never see the failure
reason, internal notes, staff identities, cost, stock or raw payloads; the
storefront role cannot read `shipment_events`.

Paying online: checkout and the order page both open Cashfree through
`openCashfreeCheckout`. Cashfree returns the customer to
`/account/orders/[orderNumber]?payment=return`, which asks Cashfree for the
result (at most once every 30 seconds per order) and then shows one of five
notices: paid, being confirmed (asks them not to pay again and refreshes by
itself for two minutes), not completed (order closed, stock released), closed
with a refund coming, or still payable until the session expires, with the same payment to resume. Checkout
points a customer whose cart already has an open payment to their orders. The
order list shows ten per page. An unpaid order that closes sends the
"payment not completed" email, not "order cancelled"; an email that can never
be sent is marked failed and not retried. A payment that lands after the order
closed never reopens it: nothing is sent, the customer is told a refund is
coming, and support is emailed to make it. Until dispatch the order page offers
"Ask to cancel this order", an email to support; nothing cancels by itself.

Stock flow: add oil in ml, litres or 1 kg bottles (1 kg is 1000 ml; at most
1,000 litres an entry), base and packaging. Each series sets its oil share and
the bottle and box for each size; a shop sale makes missing bottles from those
materials. Online checkout uses the same recipe and holds the materials while
the customer pays. "Add bottles" asks where they came from: "Filled here" takes
their oil and packaging off, "Already filled" does not.

- Oil (`/stock/oil`): litres left, held and used, and the same in 1 kg bottles,
  for each perfume. Owners correct a count, a spill or a test, down to what is
  held and never above what was added.
- Bottles (`/stock`): ready, held and free bottles, and how many more each size
  can make with what runs out first. "Can make" is never added up: sizes share
  the same oil.
- What to buy (`/stock/low`) and Home list oil, base, packaging and ready
  bottles whose free amount is at or below the reorder level
  (`apps/ops/lib/low-stock.ts`). Perfumes that never had oil are only counted,
  and ready bottles of a series perfume count only when a reorder level is set,
  because they are made at sale.

Money: Home, Reports and Profit split sales into Shop and Website (rules in
[Engineering](ENGINEERING.md#data-database-and-auth-contracts)). Profit uses the
cost saved with each sale; a cost of ₹0 counts as missing and is warned about.
Returned bottles give back their cost. Money given back for a shop return is not
recorded, so profit does not include it. Invoices have no due date, so one
counts as due from the day it was issued. Only owners record payments, and a
draft invoice cannot be cancelled or deleted.

Customers: a phone number another customer already has asks before a second
customer is made. Changing a customer to a phone number another customer has
asks too.

Roles are exact `owner`, `staff`, or `user`. Staff see no costs, profit or
website payment amounts. They can update shipment state
and receive returns and RTO parcels, and cannot cancel paid orders or manage
refunds, costs, finance, promotions, publication, or staff.
Cookie proxy covers dashboard routes; `/reports` and `/sales` still
authenticate in the dashboard layout.

Staff 2FA/invites open after owner TOTP/recovery and the staff denial journey in
[`OPERATIONS.md`](OPERATIONS.md#staff-operations-release-procedure).
Migrations and grants for that schema are already on production; the remaining
gate is owner/provider acceptance, not “apply `0010`”.

### Pending outcome

Customer accounts are open. Open inquiries, catalog publication and checkout in
the [opening order](../BLOCKERS.md#5-opening-order), each once its
[launch gates](#launch-gates) pass and with its own authorized release decision.

## Launch gates

No gate is complete yet. Completing one does not by itself authorize opening a
release flag. Record approval references, never privileged advice or secret values.

| Gate | Owner | Required acceptance |
|---|---|---|
| B01 Legal | Owner / India counsel | Exact 114 names, 79 Inspired references, disclaimer wording/placement, SEO/ads/social, separate label/packaging approval, privacy/retention and policies |
| B02 Catalog | Owner | Reviewed SKU, cost, stock, reorder levels, copy, scent facts, media/rights/alt text; deterministic import digest; separate import/publication authorization |
| B03 Operations | Owner / CA / counsel / logistics | GST/entity/HSN, inclusive prices and rounding, invoices/credit notes, fees/refunds, PIN serviceability, delivery estimates, shipping/returns/cancellations, support staffing and wholesale terms |
| B04 Providers | Owner / providers | Production Google OAuth (published 2026-12-24; real sign-up proven the same day) + One Tap fallback; SMTP delivery (done 2026-12-24); Cashfree KYC (approved 2026-12-30), UPI intent/QR, sandbox success/pending/failure/cancel/duplicate/reordered webhook/expiry/refund/reconciliation; 20-minute payment TTL |
| B05 Staff security | Owner | SMTP, owner TOTP and recovery, mandatory 2FA denial checks, then one invited staff journey and direct owner-only action denials |
| B06 Telemetry/jobs | Engineering / owner | Correct Sentry release/readable stack and privacy-safe PostHog events for both apps; same maintenance secret on runtime/Actions; four order workers and the contact-mail worker accepted after B04 |
| B07 Activation | Owner | B01–B06 (accounts opened ahead of them on the owner's yes, 2026-12-24); separately authorize catalog, inquiries, dual-plane checkout; desktop/mobile journeys; separately authorized low-value UPI purchase/refund and zero-drift reconciliation |

Counsel input: [114-name review](review-packets/2026-08-29-b01-114-name-review.csv)
and [legal surfaces](review-packets/2026-08-29-b01-114-name-legal-surface-inventory.md).
Catalog input: [intake workbook](review-packets/2026-08-29-b02-114-product-catalog-intake.xlsx)
and [identity reconciliation](review-packets/2026-08-29-b03-49-name-reconciliation.md).
Tax input: [CA review](review-packets/2026-08-20-ca-gst-commerce-review.md).
These are current input/evidence attachments, not approvals.

Deferred SEO work: confirm hours, category, accessibility,
parking and photos; recover the existing Google Business Profile (no duplicate);
submit the eight-URL sitemap in Search Console/Bing and inspect URLs.
Merchant Center and product indexing require the approved sellable catalog and
truthful, accepted checkout/shipping/tax/returns. Submission never guarantees ranking.

## Operating policies

This register is locked fail-closed and is **not an approval**. Every evidence
row below is still Pending. Locked ₹99/₹2,000, per-PIN delivery-day, seven-day return, and
`support@perfumeaura.com` values are implementation inputs, not CA, counsel, or
owner sign-off.

Empty evidence means the related public claim, inquiry channel, catalog
publication, delivery route, or checkout gate must remain disabled. Record
references only; never paste credentials, customer data, private provider
payloads, or legal advice into this file.

The dated approval templates are
[`2026-08-20-india-counsel-commerce-review.md`](review-packets/2026-08-20-india-counsel-commerce-review.md)
and [`2026-08-20-ca-gst-commerce-review.md`](review-packets/2026-08-20-ca-gst-commerce-review.md).
They are requests for professional review, not approvals.

### Versioned customer inquiry consent

| Field | Locked value |
|---|---|
| Consent version | Pending owner privacy approval |
| Purpose | Respond to the submitted contact or wholesale inquiry only |
| Required public link | `/privacy` |
| Notification recipient | Pending approved support mailbox |
| Retention and deletion owner | Pending |
| Response-time claim | Disabled until staffing and evidence are approved |

`STOREFRONT_INQUIRY_CONSENT_VERSION` must match the approved version recorded
here before `STOREFRONT_INQUIRIES_ENABLED` may become true. Inquiries must also
remain disabled until the active reverse proxy is proven to replace the configured IP header so it cannot be
client-spoofed; once inquiries are enabled, a missing or invalid trusted IP
fails the submission endpoint closed instead of bypassing IP throttling.

### Catalog publication evidence

The import templates under `data/catalog/templates/` are intentionally empty.
Every populated row requires an owner-reviewed evidence reference. A product
may not advance to `approved` or `published` unless:

- its public identity, copy, legal treatment, and media each have a recorded
  approval reference;
- every active variant has an approved INR-paise price: the import row's
  reference, or an owner's confirmed save in Ops;
- each imported media row has an approved asset reference and accessible alt
  text;
- SKU, cost, reorder level, size, and reviewed opening stock are supplied by
  the owner;
- opening stock is received once through the importer's append-only,
  idempotent `receive` stock movement; every later change uses the normal
  audited inventory workflow.

Inspired references remain disabled on bottle labels and outer packaging
unless the separate surface approvals in `docs/COMMERCE.md` are complete.

### Delivery and support policy evidence

| Decision | Evidence reference | State |
|---|---|---|
| Shiprocket account and courier-partner serviceability by road across India | Pending | Locked |
| CA's written answer on selling to other states without GST registration | Pending | Locked |
| Own-rider (`manual`) delivery process for nearby PIN codes | Pending | Locked |
| Reviewed all-India PIN list from the India Post directory (GODL-India) | Pending | Locked |
| PIN-code delivery estimates | Pending | Locked |
| Flat shipping fee and free-shipping threshold | COM-ADR-038, project owner, 2026-12-23 | ₹99, free from ₹2,000; still to be saved in Ops |
| Tax treatment | Pending | Locked |
| Returns policy | Pending | Locked |
| Cancellation policy | Pending | Locked |
| Refund support ownership | Pending | Locked |
| Customer support mailbox and staffing | Mailbox receives and sends, tested 2026-12-24; staffing pending | Locked |
| Wholesale minimums, territories, terms, and response ownership | Pending | Locked |

The owner UI stores approved PIN codes and evidence-backed commerce settings.
Deactivation replaces deletion so prior operating decisions remain auditable.

The storefront reads these values through one fail-closed policy projection.
It emits no shipping, cancellation, or return promise unless both storefront
release planes, checkout, every approval field, ₹99/₹2,000, and
`support@perfumeaura.com` match this register. The implemented customer return
path also requires a recorded delivery inside the locked seven-day window;
these controls do not convert pending professional or owner evidence into
approval.

### Deterministic catalog intake

Load `CATALOG_MANIFEST_SIGNING_SECRET` from the approved secret store or a
protected environment file, never as an inline shell value. Run the planner:

```bash
pnpm catalog:import -- --dry-run
```

It validates and hashes the four review templates without connecting to a
database. Applying reviewed rows requires an owner/direct database connection
and an exact confirmation phrase. Load `DATABASE_URL_DIRECT` through the same
protected environment mechanism before applying; never put credentials in
shell history or command-capture logs:

```bash
CONFIRM_CATALOG_IMPORT=APPLY_REVIEWED_CATALOG \
  CONFIRM_CATALOG_DIGEST='<reviewed-digest>' \
  CONFIRM_CATALOG_SIGNATURE='<reviewed-signature>' \
  pnpm catalog:import -- --apply
```

If any row requests immediate `published` status, the separate
`CONFIRM_CATALOG_PUBLICATION=ALLOW_REVIEWED_PUBLICATION` confirmation is also
required. The importer applies opening balances only once through an
idempotent stock movement and otherwise never adjusts stock, release flags,
checkout settings, or provider configuration.
