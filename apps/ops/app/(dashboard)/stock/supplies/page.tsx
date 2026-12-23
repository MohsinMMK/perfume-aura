import { redirect } from "next/navigation";
import { VStack } from "@astryxdesign/core/VStack";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { ChangeHistory } from "@/components/stock/change-history";
import { SupplyDialog } from "@/components/supplies/supply-dialog";
import { formatSupply } from "@/components/supplies/supply-options";
import { AddSupplyOnArrival } from "@/components/supplies/supply-row-actions";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import {
  canonicalPage,
  paginationHref,
  parsePage,
  type PaginatedResult,
} from "@/lib/pagination";
import {
  listSupplies,
  listSupplyHistory,
  listSupplyUsage,
  type SupplyHistoryRow,
  type SupplyKind,
  type SupplyRow,
} from "@/lib/production";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";
import { SupplyList } from "./supply-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "Packaging and base" };

const PATH = "/stock/supplies";

type SearchParams = { view?: string; page?: string; add?: string };

/** Only the view on screen is read. */
async function loadView(params: SearchParams) {
  if (params.view === "history") {
    const result = await listSupplyHistory({ page: parsePage(params.page) });
    return { view: "history" as const, result };
  }
  return { view: "list" as const, usage: await listSupplyUsage() };
}

export default async function SuppliesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireCapability("stock.view", { redirectToLogin: true });
  const access = {
    canAdd: hasOpsCapability(session.user.role, "stock.receive"),
    canCorrect: hasOpsCapability(session.user.role, "stock.adjust"),
    canViewCost: hasOpsCapability(session.user.role, "stock.view-cost"),
  };
  const params = await searchParams;
  const loaded = await safeDbQuery(() => Promise.all([listSupplies(), loadView(params)]));
  if (loaded.error || !loaded.data) {
    return (
      <VStack gap={6} className="mx-auto w-full max-w-6xl">
        <PageHeader title="Packaging and base" />
        <DbUnavailableState message={loaded.error ?? undefined} />
      </VStack>
    );
  }
  const [supplies, shown] = loaded.data;
  if (shown.view === "history") {
    const { page, totalPages, total } = shown.result;
    const lastPage = canonicalPage(page, totalPages, total);
    if (lastPage) redirect(paginationHref(PATH, lastPage, { view: "history" }));
  }
  // A link such as /stock/supplies?add=<item> lands with its form open.
  const linked = access.canAdd
    ? supplies.find((row) => row.id === params.add && row.status === "active")
    : undefined;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Packaging and base"
        description="What you fill and pack perfume with. Sales take it off for you."
        actions={
          <>
            {linked ? (
              <AddSupplyOnArrival
                key={linked.id}
                supply={linked}
                canViewCost={access.canViewCost}
              />
            ) : null}
            {access.canCorrect ? <SupplyDialog /> : null}
          </>
        }
      />
      <SupplyTiles supplies={supplies} />
      <FilterTabs
        label="Packaging pages"
        value={shown.view}
        tabs={[
          { value: "list", label: "On the shelf", href: PATH },
          { value: "history", label: "History", href: `${PATH}?view=history` },
        ]}
      />
      {shown.view === "history" ? (
        <SupplyHistory result={shown.result} canViewCost={access.canViewCost} />
      ) : (
        <SupplyList supplies={supplies} usage={shown.usage} access={access} />
      )}
    </VStack>
  );
}

function SupplyTiles({ supplies }: { supplies: SupplyRow[] }) {
  const active = supplies.filter((row) => row.status === "active");
  const onHand = (kind: SupplyKind) =>
    formatSupply(
      kind,
      active
        .filter((row) => row.kind === kind)
        .reduce((total, row) => total + row.quantityOnHand, 0),
    );
  const low = active.filter((row) => row.isLow).length;
  return (
    <StatGrid>
      <StatTile label="Empty bottles" value={onHand("bottle")} hint="All sizes" />
      <StatTile label="Boxes" value={onHand("box")} hint="All sizes" />
      <StatTile label="Base" value={onHand("base")} />
      <StatTile
        label="Items running low"
        value={formatQty(low)}
        hint={low > 0 ? "Buy these soon" : "Nothing to buy"}
        href="/stock/low"
      />
    </StatGrid>
  );
}

function SupplyHistory({
  result,
  canViewCost,
}: {
  result: PaginatedResult<SupplyHistoryRow>;
  canViewCost: boolean;
}) {
  return (
    <ChangeHistory
      nameLabel="Item"
      costLabel={canViewCost ? "Paid" : undefined}
      emptyDescription="Packaging you add, use or correct shows here."
      rows={result.items.map((row) => ({
        id: row.id,
        when: row.createdAt,
        name: row.supplyName,
        what:
          row.type === "sale"
            ? { label: "Used", tone: "accent" }
            : statusWord("movement", row.type),
        // Sales write their own note; the link already says it.
        detail: row.source
          ? null
          : [row.supplierName ? `From ${row.supplierName}` : null, row.note]
              .filter(Boolean)
              .join(". ") || null,
        change: `${row.quantityDelta > 0 ? "+" : ""}${formatSupply(row.kind, row.quantityDelta)}`,
        after: formatSupply(row.kind, row.quantityAfter),
        cost: row.totalCostCents === null ? null : formatInr(row.totalCostCents),
        source: row.source,
      }))}
    >
      <PaginationNav
        pathname={PATH}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ view: "history" }}
      />
    </ChangeHistory>
  );
}
