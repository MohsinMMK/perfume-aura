import { Button } from "@astryxdesign/core/Button";
import { Link } from "@astryxdesign/core/Link";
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
import { FormDialog } from "@/components/astryx/form-dialog";
import { SectionCard } from "@/components/astryx/section-card";
import { DbUnavailableState, LowStockClearState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { ReceiveStockForm } from "@/components/stock/receive-stock-form";
import { buyGroups, type BuyGroup, type BuyRow } from "@/lib/buy-list";
import { safeDbQuery } from "@/lib/db-safe";
import { formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { listMaterialAlerts } from "@/lib/production";
import { requireCapability } from "@/lib/session";
import { listLowStock } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "What to buy" };

export default async function WhatToBuyPage() {
  const session = await requireCapability("stock.view", { redirectToLogin: true });
  const canAdd = hasOpsCapability(session.user.role, "stock.receive");
  const loaded = await safeDbQuery(() => Promise.all([listMaterialAlerts(), listLowStock()]));

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="What to buy"
        description="Everything that has fallen to its reorder level."
      />
      {loaded.error || !loaded.data ? (
        <DbUnavailableState message={loaded.error ?? undefined} />
      ) : (
        <>
          <BuyLists groups={buyGroups(...loaded.data)} canAdd={canAdd} />
          {loaded.data[0].oilNeverBought > 0 ? (
            <NoOilYet count={loaded.data[0].oilNeverBought} />
          ) : null}
        </>
      )}
    </VStack>
  );
}

function BuyLists({ groups, canAdd }: { groups: BuyGroup[]; canAdd: boolean }) {
  if (groups.length === 0) return <LowStockClearState />;
  return groups.map((group) => (
    <SectionCard key={group.title} title={`${group.title} (${formatQty(group.rows.length)})`}>
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell className="min-w-40">Name</TableHeaderCell>
              <TableHeaderCell className="w-32 text-right">Free</TableHeaderCell>
              <TableHeaderCell className="w-32 text-right">Reorder at</TableHeaderCell>
              <TableHeaderCell className="w-32 text-right">Short by</TableHeaderCell>
              {canAdd ? (
                <TableHeaderCell className="w-32 text-right">
                  <span className="sr-only">Actions</span>
                </TableHeaderCell>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>
                  <Name row={row} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.free}</TableCell>
                <TableCell className="text-right tabular-nums">{row.reorderAt}</TableCell>
                <TableCell className="text-right tabular-nums">{row.short}</TableCell>
                {canAdd ? (
                  <TableCell className="text-right">
                    <BuyAction row={row} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="md:hidden">
        <List hasDividers>
          {group.rows.map((row) => (
            <ListItem
              key={row.key}
              label={<Name row={row} />}
              description={
                <Text as="p" size="sm" color="secondary">
                  {row.free} free · reorder at {row.reorderAt} · {phoneShort(row.short)}
                </Text>
              }
              endContent={canAdd ? <BuyAction row={row} /> : undefined}
            />
          ))}
        </List>
      </div>
    </SectionCard>
  ));
}

function Name({ row }: { row: BuyRow }) {
  return (
    <VStack gap={0.5}>
      <Text weight="medium">{row.name}</Text>
      {row.detail ? (
        <Text size="sm" color="secondary">
          {row.detail}
        </Text>
      ) : null}
    </VStack>
  );
}

function BuyAction({ row: { action } }: { row: BuyRow }) {
  if (action.kind === "link") {
    return (
      <Button
        label={action.label}
        aria-label={action.accessibleLabel}
        href={action.href}
        variant="secondary"
        size="sm"
        className="pointer-coarse:min-h-11"
      />
    );
  }
  const name = `${action.bottle.productName} ${action.bottle.sizeMl} ml`;
  return (
    <FormDialog
      label="Add"
      accessibleLabel={`Add bottles of ${name}`}
      title="Add bottles"
      subtitle={name}
      size="sm"
      width={480}
    >
      <ReceiveStockForm variantId={action.bottle.variantId} />
    </FormDialog>
  );
}

function NoOilYet({ count }: { count: number }) {
  return (
    <Text as="p" color="secondary">
      {formatQty(count)} {count === 1 ? "perfume has" : "perfumes have"} never had oil.{" "}
      <Link
        href="/stock/oil?filter=none"
        className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        See which
      </Link>
    </Text>
  );
}

/** The table has a "Short by" heading; the phone list has to say it. */
function phoneShort(short: string): string {
  return /^\d/.test(short) ? `short by ${short}` : short.toLowerCase();
}
