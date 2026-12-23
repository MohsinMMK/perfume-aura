import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { ChangeHistory } from "@/components/stock/change-history";
import { signedQty } from "@/lib/bottle-status";
import type { BottleFilter } from "@/lib/bottles";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import {
  canonicalPage,
  paginationHref,
  parsePage,
  type PaginatedResult,
} from "@/lib/pagination";
import { listVariantCapacity } from "@/lib/production";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";
import { parseSort } from "@/lib/table-sort";
import {
  getBottleTotals,
  listBottleHistory,
  listBottles,
  type BottleHistoryRow,
  type BottleTotals,
} from "@/lib/stock";
import { BottleList } from "./bottle-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bottles" };

type SearchParams = { view?: string; show?: string; q?: string; sort?: string; page?: string };

function parseShow(raw: string | undefined): BottleFilter {
  return raw === "in" || raw === "low" ? raw : "all";
}

/** Only the view on screen is read. */
async function loadView(params: SearchParams, show: BottleFilter, q: string) {
  const page = parsePage(params.page);
  if (params.view === "history") {
    return { view: "history" as const, result: await listBottleHistory({ page }) };
  }
  const result = await listBottles({ q, show, sort: parseSort("bottles", params.sort), page });
  const capacity = await listVariantCapacity(result.items.map((row) => row.variantId));
  return { view: "bottles" as const, result, capacity };
}

export default async function BottlesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireCapability("stock.view", { redirectToLogin: true });
  const { role } = session.user;
  const params = await searchParams;
  const show = parseShow(params.show);
  const q = params.q?.trim() ?? "";

  const loaded = await safeDbQuery(() =>
    Promise.all([getBottleTotals(), loadView(params, show, q)]),
  );
  if (loaded.error || !loaded.data) {
    return (
      <VStack gap={6} className="mx-auto w-full max-w-6xl">
        <PageHeader title="Bottles" />
        <DbUnavailableState message={loaded.error ?? undefined} />
      </VStack>
    );
  }
  const [totals, shown] = loaded.data;
  const { page, totalPages, total } = shown.result;
  const lastPage = canonicalPage(page, totalPages, total);
  if (lastPage) {
    redirect(
      paginationHref("/stock", lastPage, {
        view: params.view,
        show: params.show,
        q: q || undefined,
        sort: params.sort,
      }),
    );
  }

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Bottles"
        description="Filled and ready to sell, and how many more you can make."
        actions={<Button label="What to buy" href="/stock/low" variant="secondary" />}
      />
      <BottleTiles totals={totals} />
      <FilterTabs
        label="Bottle pages"
        value={shown.view}
        tabs={[
          { value: "bottles", label: "Bottles", href: "/stock" },
          { value: "history", label: "History", href: "/stock?view=history" },
        ]}
      />
      {shown.view === "history" ? (
        <BottleHistory
          result={shown.result}
          canViewCost={hasOpsCapability(role, "stock.view-cost")}
        />
      ) : (
        <BottleList
          result={shown.result}
          capacity={shown.capacity}
          show={show}
          q={q}
          sort={parseSort("bottles", params.sort)}
          hasHeld={totals.held > 0}
          access={{
            canAdd: hasOpsCapability(role, "stock.receive"),
            canCorrect: hasOpsCapability(role, "stock.adjust"),
          }}
        />
      )}
    </VStack>
  );
}

function BottleTiles({ totals }: { totals: BottleTotals }) {
  return (
    <StatGrid>
      <StatTile
        label="Ready bottles"
        value={formatQty(totals.onHand)}
        hint="All perfumes and sizes"
        href="/stock?show=in"
      />
      {totals.held > 0 ? (
        <>
          <StatTile
            label="Held"
            value={formatQty(totals.held)}
            hint="For website checkouts"
          />
          <StatTile
            label="Can sell"
            value={formatQty(totals.onHand - totals.held)}
            hint="Ready and not held"
          />
        </>
      ) : null}
      <StatTile
        label="Sizes running low"
        value={formatQty(totals.lowSizes)}
        hint={totals.lowSizes > 0 ? "Refill these soon" : "Nothing to refill"}
        href="/stock?show=low"
      />
    </StatGrid>
  );
}

function BottleHistory({
  result,
  canViewCost,
}: {
  result: PaginatedResult<BottleHistoryRow>;
  canViewCost: boolean;
}) {
  return (
    <ChangeHistory
      nameLabel="Perfume and size"
      costLabel={canViewCost ? "Cost each" : undefined}
      emptyDescription="Bottles you add, sell or correct show here."
      rows={result.items.map((row) => ({
        id: row.id,
        when: row.createdAt,
        name: `${row.productName} ${row.sizeMl} ml`,
        what:
          row.refType === "fill"
            ? { label: "Made for a sale", tone: "neutral" }
            : statusWord("movement", row.refType === "bottle_fill" ? "filled" : row.type),
        // Sales write their own note; the link already says it.
        detail: row.source ? null : row.note,
        change: signedQty(row.quantityDelta),
        after: formatQty(row.quantityAfter),
        cost: row.unitCostCents === null ? null : formatInr(row.unitCostCents),
        source: row.source,
      }))}
    >
      <PaginationNav
        pathname="/stock"
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ view: "history" }}
      />
    </ChangeHistory>
  );
}
