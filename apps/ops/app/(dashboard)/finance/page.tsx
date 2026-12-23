import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/VStack";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { PeriodTabs } from "@/components/reports/period-tabs";
import { ProfitStatement } from "@/components/reports/profit-statement";
import { safeDbQuery } from "@/lib/db-safe";
import { getFinanceSummary, type FinanceSummary } from "@/lib/finance";
import { formatInr, formatQty } from "@/lib/money";
import { parseReportPeriod } from "@/lib/report-period";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profit and stock value" };

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  await requireCapability("finance.view", { redirectToLogin: true });
  const days = parseReportPeriod((await searchParams).days);
  const { data: summary, error } = await safeDbQuery(() => getFinanceSummary(days));

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Profit and stock value" />
      <PeriodTabs
        pathname="/finance"
        days={days}
        range={summary ? { from: new Date(summary.from), to: new Date(summary.to) } : undefined}
      />
      {error || !summary ? (
        <DbUnavailableState message={error ?? undefined} />
      ) : (
        <>
          <MissingCosts summary={summary} />
          <ProfitStatement summary={summary} />
          <VStack gap={3}>
            <Heading level={2}>Stock value now</Heading>
            <StockValueTiles stock={summary.stock} />
          </VStack>
        </>
      )}
    </VStack>
  );
}

function MissingCosts({ summary }: { summary: FinanceSummary }) {
  const sold = summary.bottlesSoldWithoutCost;
  const back = summary.returned.withoutCost;
  if (sold === 0 && back === 0) return null;
  return (
    <Banner
      status="warning"
      title={
        sold > 0
          ? "Profit looks higher than it really is"
          : "Profit looks lower than it really is"
      }
      description={[
        sold > 0
          ? `${bottles(sold)} sold in this period had no cost price. Add cost prices so that new sales are counted right.`
          : null,
        back > 0
          ? `${bottles(back)} came back without a sale to read the cost from.`
          : null,
      ].filter(Boolean).join(" ")}
      endContent={
        sold > 0 ? (
          <Button label="Open perfumes" href="/products" variant="secondary" size="sm" />
        ) : undefined
      }
    />
  );
}

function StockValueTiles({ stock }: { stock: FinanceSummary["stock"] }) {
  const missingOil = stock.oilPurchasesWithoutCost;
  const bottleHint = [
    bottles(stock.bottles),
    stock.bottlesWithoutCost > 0
      ? `cost missing for ${formatQty(stock.bottlesWithoutCost)}`
      : null,
  ].filter(Boolean).join(", ");
  return (
    <StatGrid>
      <StatTile
        label="Ready bottles, at cost"
        value={formatInr(stock.bottlesCostCents)}
        hint={bottleHint}
        href="/stock"
      />
      <StatTile
        label="Ready bottles, at selling price"
        value={formatInr(stock.bottlesRetailCents)}
        hint={
          stock.archivedBottles > 0
            ? `Leaves out ${bottles(stock.archivedBottles)} in archived sizes`
            : "If every bottle sells at full price"
        }
        href="/stock"
      />
      <StatTile
        label="Oil left, at what you paid"
        value={formatInr(stock.oilCostCents)}
        hint={
          missingOil > 0
            ? `Cost missing for ${formatQty(missingOil)} ${missingOil === 1 ? "purchase" : "purchases"}`
            : "Every purchase has a cost"
        }
        href="/stock/oil"
      />
    </StatGrid>
  );
}

function bottles(total: number): string {
  return `${formatQty(total)} ${total === 1 ? "bottle" : "bottles"}`;
}
