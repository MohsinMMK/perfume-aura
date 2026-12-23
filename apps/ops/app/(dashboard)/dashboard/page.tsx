import type { ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { PageHeader } from "@/components/page-header";
import { ReloadButton } from "@/components/reload-button";
import { countDeliveryProblems, countOrdersToPack, countRefundsDue } from "@/lib/commerce";
import { safeDbQuery } from "@/lib/db-safe";
import { countPastDueInvoices, getHomeToday } from "@/lib/home";
import { formatInr, formatQty } from "@/lib/money";
import { getOilOverview } from "@/lib/oil";
import { hasOpsCapability, type OpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";
import { getBottleTotals, getLowStockCount } from "@/lib/stock";
import { formatKgBottles, formatVolume } from "@/lib/volume";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home" };

const NOT_ALLOWED = { data: null, error: null };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const session = await requireCapability("dashboard.view", { redirectToLogin: true });
  const can = (capability: OpsCapability) => hasOpsCapability(session.user.role, capability);
  function read<T>(capability: OpsCapability, load: () => Promise<T>) {
    return can(capability) ? safeDbQuery(load) : NOT_ALLOWED;
  }

  const { notice } = await searchParams;
  const [toPack, problems, refunds, toBuy, pastDue, today, oil, bottles] = await Promise.all([
    read("commerce.view", countOrdersToPack),
    read("commerce.view", countDeliveryProblems),
    read("commerce.refunds.manage", countRefundsDue),
    read("stock.view", getLowStockCount),
    read("finance.view", countPastDueInvoices),
    read("dashboard.view", getHomeToday),
    read("stock.view", getOilOverview),
    read("stock.view", getBottleTotals),
  ]);
  const hasFailedRead = [toPack, problems, refunds, toBuy, pastDue, today, oil, bottles]
    .some((result) => result.error !== null);

  const jobs: Job[] = [
    {
      count: toPack.data,
      one: "Online order to pack",
      many: "Online orders to pack",
      href: "/commerce/orders?stage=to_pack",
    },
    {
      count: problems.data,
      one: "Delivery problem",
      many: "Delivery problems",
      href: "/commerce/orders?stage=delivery_problem",
    },
    {
      count: refunds.data,
      one: "Refund not sent back",
      many: "Refunds not sent back",
      href: "/commerce/orders?payment=refund_due",
    },
    {
      count: toBuy.data,
      one: "Thing to buy",
      many: "Things to buy",
      href: "/stock/low",
    },
    {
      count: pastDue.data,
      one: "Unpaid invoice from before today",
      many: "Unpaid invoices from before today",
      href: "/invoices/ar",
    },
  ];
  const canCheckEveryJob = [toPack, problems, refunds, toBuy, pastDue]
    .every((result) => result.error === null);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Home" />
      {notice === "no-access" ? (
        <Banner
          status="info"
          title="That page is not open to you"
          description="Ask the owner if you need it."
        />
      ) : null}
      {hasFailedRead ? (
        <Banner
          status="warning"
          title="Some numbers did not load"
          description="They show as —. The rest of the page is right."
          endContent={<ReloadButton />}
        />
      ) : null}

      <ToDoNow jobs={jobs} canCheckEveryJob={canCheckEveryJob} />

      <Region title="Today">
        <StatTile
          label="Bottles sold"
          value={today.data ? formatQty(today.data.bottles.total) : "—"}
          hint={
            today.data
              ? `Shop ${formatQty(today.data.bottles.shop)}, website ${formatQty(today.data.bottles.website)}`
              : undefined
          }
          href={can("finance.view") ? "/reports?days=1" : undefined}
        />
        {can("finance.view") ? (
          <StatTile
            label="Sales"
            value={today.data?.sales ? formatInr(today.data.sales.totalCents) : "—"}
            hint={
              today.data?.sales
                ? `Shop ${formatInr(today.data.sales.shopCents)}, website ${formatInr(today.data.sales.websiteCents)}`
                : undefined
            }
            href="/reports?days=1"
          />
        ) : null}
      </Region>

      {can("stock.view") ? (
        <Region title="Stock">
          <StatTile
            label="Oil left"
            value={oil.data ? formatVolume(oil.data.leftMl) : "—"}
            hint={oil.data ? formatKgBottles(oil.data.leftMl) : undefined}
            href="/stock/oil"
          />
          <StatTile
            label="Ready bottles"
            value={bottles.data ? formatQty(bottles.data.onHand) : "—"}
            hint={
              bottles.data && bottles.data.held > 0
                ? `${formatQty(bottles.data.held)} held for website checkouts`
                : undefined
            }
            href="/stock"
          />
          <StatTile
            label="Things to buy"
            value={toBuy.data === null ? "—" : formatQty(toBuy.data)}
            href="/stock/low"
          />
        </Region>
      ) : null}

      <HStack gap={3} wrap="wrap">
        {can("sales.complete") ? (
          <Button label="New sale" href="/sales/new" variant="primary" />
        ) : null}
        {can("stock.receive") ? (
          <>
            <Button label="Add oil" href="/stock/oil" variant="secondary" />
            <Button label="Add packaging" href="/stock/supplies" variant="secondary" />
          </>
        ) : null}
      </HStack>
    </VStack>
  );
}

/** `count` is null when the viewer may not see it or it did not load. */
type Job = { count: number | null; one: string; many: string; href: string };

function ToDoNow({
  jobs,
  canCheckEveryJob,
}: Readonly<{ jobs: Job[]; canCheckEveryJob: boolean }>) {
  const waiting = jobs.filter((job) => job.count !== null && job.count > 0);
  if (waiting.length === 0) {
    return (
      <SectionCard title="To do now" padded>
        <Text as="p" color="secondary">
          {canCheckEveryJob
            ? "Nothing is waiting. You are up to date."
            : "Could not check everything. Try again in a minute."}
        </Text>
      </SectionCard>
    );
  }
  return (
    <Region title="To do now">
      {waiting.map((job) => (
        <StatTile
          key={job.href}
          label={job.count === 1 ? job.one : job.many}
          value={formatQty(job.count ?? 0)}
          href={job.href}
        />
      ))}
    </Region>
  );
}

function Region({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <VStack gap={3}>
      <Heading level={2}>{title}</Heading>
      <StatGrid>{children}</StatGrid>
    </VStack>
  );
}
