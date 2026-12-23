import { redirect } from "next/navigation";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog } from "@/components/astryx/form-dialog";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { OilCorrectForm } from "@/components/stock/oil-correct-form";
import { ReceiveOilForm } from "@/components/stock/receive-oil-form";
import { safeDbQuery } from "@/lib/db-safe";
import { formatQty } from "@/lib/money";
import {
  getOilOverview,
  listOilHistory,
  listOilPerfumeOptions,
  listOilPerfumes,
  listOilPurchases,
} from "@/lib/oil";
import type { OilFilter, OilOverview, OilPerfumeOption } from "@/lib/oil-reads";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { parseSort, type Sort } from "@/lib/table-sort";
import { formatKgBottles, formatVolume } from "@/lib/volume";
import { OilByPerfume } from "./oil-by-perfume";
import { OilHistory } from "./oil-history";
import { OilPurchases } from "./oil-purchases";

export const dynamic = "force-dynamic";
export const metadata = { title: "Oil" };

type SearchParams = {
  view?: string;
  filter?: string;
  q?: string;
  sort?: string;
  page?: string;
  add?: string;
};

type View = "perfumes" | "purchases" | "history";

const views: { value: View; label: string }[] = [
  { value: "perfumes", label: "Oil by perfume" },
  { value: "purchases", label: "Purchases" },
  { value: "history", label: "History" },
];

function parseView(raw: string | undefined): View {
  return raw === "purchases" || raw === "history" ? raw : "perfumes";
}

function parseFilter(raw: string | undefined): OilFilter {
  return raw === "low" || raw === "none" || raw === "all" ? raw : "with";
}

/** Only the view on screen is read. */
async function loadView(
  view: View,
  page: number,
  filter: OilFilter,
  q: string,
  sort: Sort<"oil"> | undefined,
) {
  if (view === "purchases") return { view, result: await listOilPurchases({ page }) };
  if (view === "history") return { view, result: await listOilHistory({ page }) };
  return { view, result: await listOilPerfumes({ page, filter, q, sort }) };
}

export default async function OilPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireCapability("stock.view", { redirectToLogin: true });
  const canAdd = hasOpsCapability(session.user.role, "stock.receive");
  const canCorrect = hasOpsCapability(session.user.role, "stock.adjust");
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");
  const params = await searchParams;
  const view = parseView(params.view);
  const filter = parseFilter(params.filter);
  const q = params.q?.trim() ?? "";
  const sort = parseSort("oil", params.sort);

  const loaded = await safeDbQuery(() =>
    Promise.all([
      getOilOverview(),
      canAdd || canCorrect ? listOilPerfumeOptions() : [],
      loadView(view, parsePage(params.page), filter, q, sort),
    ]),
  );
  if (loaded.error || !loaded.data) {
    return (
      <VStack gap={6} className="mx-auto w-full max-w-6xl">
        <PageHeader title="Oil" />
        <DbUnavailableState message={loaded.error ?? "No data returned."} />
      </VStack>
    );
  }

  const [overview, perfumes, shown] = loaded.data;
  const { page, totalPages, total } = shown.result;
  const lastPage = canonicalPage(page, totalPages, total);
  if (lastPage) {
    redirect(
      paginationHref("/stock/oil", lastPage, {
        view: params.view,
        filter: params.filter,
        q: q || undefined,
        sort,
      }),
    );
  }

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Oil"
        actions={
          <>
            {canCorrect ? <CorrectOilButton perfumes={perfumes} /> : null}
            {canAdd ? (
              <AddOilButton perfumes={perfumes} add={params.add} canViewCost={canViewCost} />
            ) : null}
          </>
        }
      />
      <OilTiles overview={overview} />
      <FilterTabs
        label="Oil pages"
        value={view}
        tabs={views.map(({ value, label }) => ({
          value,
          label,
          href: value === "perfumes" ? "/stock/oil" : `/stock/oil?view=${value}`,
        }))}
      />
      {shown.view === "purchases" ? (
        <OilPurchases result={shown.result} canViewCost={canViewCost} />
      ) : shown.view === "history" ? (
        <OilHistory result={shown.result} />
      ) : (
        <OilByPerfume
          result={shown.result}
          filter={filter}
          q={q}
          sort={sort}
          canAdd={canAdd}
          canCorrect={canCorrect}
          canViewCost={canViewCost}
        />
      )}
    </VStack>
  );
}

function OilTiles({ overview }: { overview: OilOverview }) {
  const held = overview.heldMl > 0 ? `, ${formatVolume(overview.heldMl)} held` : "";
  return (
    <StatGrid>
      <StatTile
        label="Oil left"
        value={formatVolume(overview.leftMl)}
        hint={`= ${formatKgBottles(overview.leftMl)}${held}`}
        href="/stock/oil"
      />
      <StatTile
        label="Used in 30 days"
        value={formatVolume(overview.usedLast30DaysMl)}
        hint="To fill bottles, sold or kept ready"
        href="/stock/oil?view=history"
      />
      <StatTile
        label="Perfumes running low"
        value={formatQty(overview.perfumesLow)}
        hint={overview.perfumesLow > 0 ? "Buy these soon" : "Nothing to buy"}
        href="/stock/oil?filter=low"
      />
      <StatTile
        label="No oil yet"
        value={formatQty(overview.perfumesNeverBought)}
        hint="Perfumes you never bought oil for"
        href="/stock/oil?filter=none"
      />
    </StatGrid>
  );
}

function AddOilButton({
  perfumes,
  add,
  canViewCost,
}: {
  perfumes: OilPerfumeOption[];
  add: string | undefined;
  canViewCost: boolean;
}) {
  const options = perfumes
    .filter((row) => !row.isArchived)
    .map(({ id, name, seriesName }) => ({ id, name, seriesName }));
  // A link such as /stock/oil?add=<perfume> lands with the form open.
  const linked = options.find((row) => row.id === add)?.id;
  return (
    <FormDialog
      key={linked}
      label="Add oil"
      title="Add oil"
      variant="primary"
      defaultOpen={linked !== undefined}
    >
      <ReceiveOilForm perfumes={options} perfumeId={linked} canViewCost={canViewCost} />
    </FormDialog>
  );
}

function CorrectOilButton({ perfumes }: { perfumes: OilPerfumeOption[] }) {
  const options = perfumes
    .filter((row) => row.hasPurchases)
    .map(({ id, name, seriesName, leftMl, heldMl }) => ({ id, name, seriesName, leftMl, heldMl }));
  return (
    <FormDialog label="Correct count" title="Correct count">
      <OilCorrectForm perfumes={options} />
    </FormDialog>
  );
}
