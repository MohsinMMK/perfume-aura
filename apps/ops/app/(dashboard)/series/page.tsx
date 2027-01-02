import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { recipeForBottles } from "@perfume-aura/db";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { SeriesDialog } from "@/components/series/series-dialog";
import { SeriesSizeDialog } from "@/components/series/series-size-dialog";
import type { SupplyOption } from "@/components/supplies/supply-options";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import {
  listSeries,
  listSupplies,
  type SeriesRow,
  type SeriesSizeRow,
} from "@/lib/production";
import { requireCapability } from "@/lib/session";
import type { StatusWord } from "@/lib/status-words";
import { formatVolume } from "@/lib/volume";

export const dynamic = "force-dynamic";
export const metadata = { title: "Series and sizes" };

export default async function SeriesPage() {
  const session = await requireCapability("catalog.view", { redirectToLogin: true });
  const canManage = hasOpsCapability(session.user.role, "catalog.manage-commercials");
  const canViewStock = hasOpsCapability(session.user.role, "stock.view");
  const loaded = await safeDbQuery(() =>
    Promise.all([listSeries(), canManage && canViewStock ? listSupplies() : []]),
  );

  const packaging = (loaded.data?.[1] ?? [])
    .filter((supply) => supply.status === "active" && supply.kind !== "base")
    .map(({ id, kind, name, sizeMl }) => ({ id, kind, name, sizeMl }));

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Series and sizes"
        description="What goes into each bottle, and what it is packed in."
        actions={
          <>
            {canViewStock ? (
              <Button label="Packaging and base" href="/stock/supplies" variant="secondary" />
            ) : null}
            {canManage ? <SeriesDialog /> : null}
          </>
        }
      />
      {loaded.error || !loaded.data ? (
        <DbUnavailableState message={loaded.error ?? undefined} />
      ) : loaded.data[0].length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title="No series yet"
            description={
              canManage
                ? "Press New series, such as Signature, then add the sizes you sell."
                : "The owner adds series and their sizes."
            }
          />
        </Card>
      ) : (
        loaded.data[0].map((series) => (
          <SeriesCard
            key={series.id}
            series={series}
            packaging={packaging}
            canManage={canManage}
          />
        ))
      )}
    </VStack>
  );
}

function SeriesCard({
  series,
  packaging,
  canManage,
}: {
  series: SeriesRow;
  packaging: SupplyOption[];
  canManage: boolean;
}) {
  const percent = series.oilConcentrationPercent;
  const perfumes = series.productCount === 1 ? "1 perfume" : `${series.productCount} perfumes`;
  const editor = (size: SeriesSizeRow) =>
    canManage ? (
      <SeriesSizeDialog
        seriesId={series.id}
        seriesName={series.name}
        size={size}
        supplies={packaging}
      />
    ) : null;
  return (
    <SectionCard
      title={series.status === "archived" ? `${series.name} (archived)` : series.name}
      description={`${percent}% oil, ${100 - percent}% base · ${perfumes} · reorder oil at ${formatVolume(series.oilReorderLevelMl)}`}
      actions={
        canManage ? (
          <>
            <SeriesSizeDialog
              seriesId={series.id}
              seriesName={series.name}
              supplies={packaging}
            />
            <SeriesDialog series={series} />
          </>
        ) : undefined
      }
    >
      {series.sizes.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title="No sizes yet"
          description="Add the sizes you sell, such as 30, 50 and 100 ml."
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="w-24 text-right">Size</TableHeaderCell>
                  <TableHeaderCell className="w-56">In each bottle</TableHeaderCell>
                  <TableHeaderCell className="min-w-36">Bottle</TableHeaderCell>
                  <TableHeaderCell className="min-w-36">Box</TableHeaderCell>
                  <TableHeaderCell className="w-40 text-right">Price for new</TableHeaderCell>
                  <TableHeaderCell className="w-44">Status</TableHeaderCell>
                  {canManage ? (
                    <TableHeaderCell className="w-32 text-right">
                      <span className="sr-only">Actions</span>
                    </TableHeaderCell>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {series.sizes.map((size) => (
                  <TableRow key={size.id}>
                    <TableCell className="text-right tabular-nums">
                      <Text weight="medium">{size.sizeMl} ml</Text>
                    </TableCell>
                    <TableCell className="tabular-nums">{recipeWords(size, percent)}</TableCell>
                    <TableCell>{size.bottleName ?? "None"}</TableCell>
                    <TableCell>{size.boxName ?? "None"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(size.defaultRetailCents)}
                    </TableCell>
                    <TableCell>
                      <StatusText status={sizeStatus(size)} />
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-right">{editor(size)}</TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {series.sizes.map((size) => (
                <ListItem
                  key={size.id}
                  align="start"
                  label={
                    <Text weight="medium">
                      {size.sizeMl} ml · {formatInr(size.defaultRetailCents)}
                    </Text>
                  }
                  endContent={editor(size)}
                  description={
                    <VStack gap={1}>
                      <Text size="sm" color="secondary">
                        {recipeWords(size, percent)}
                      </Text>
                      <Text size="sm" color="secondary">
                        {size.bottleName ?? "No bottle"} · {size.boxName ?? "No box"}
                      </Text>
                      <StatusText status={sizeStatus(size)} />
                    </VStack>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
    </SectionCard>
  );
}

function recipeWords({ sizeMl }: SeriesSizeRow, percent: number): string {
  const { oilMl, baseMl } = recipeForBottles(sizeMl, 1, percent);
  return `${oilMl} ml oil, ${baseMl} ml base`;
}

/** A size without a bottle cannot be made, so that is said first. */
function sizeStatus(size: SeriesSizeRow): StatusWord {
  if (!size.isActive) return { label: "Not sold", tone: "neutral" };
  if (size.bottleSupplyId === null) return { label: "No bottle linked", tone: "warning" };
  if (size.isBoxArchived) return { label: "Box is archived", tone: "warning" };
  return { label: "Ready to use", tone: "success" };
}
