import Link from "next/link";
import { redirect } from "next/navigation";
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
import { StatusText } from "@/components/astryx/status-text";
import { OrderNextStep } from "@/components/commerce/order-next-step";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { ListSearch } from "@/components/navigation/list-search";
import { SortHeader } from "@/components/navigation/sort-header";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDateTime } from "@/lib/business-date";
import { listCommerceOrders, searchOrdersAction, type CommerceOrderRow } from "@/lib/commerce";
import {
  ORDER_PAYMENT_FILTER_LABELS,
  ORDER_PAYMENT_FILTERS,
  ORDER_STAGE_LABELS,
  ORDER_STAGES,
  orderItemsText,
  orderPaymentWord,
  orderStatusWord,
  parseOrderPaymentFilter,
  parseOrderStage,
} from "@/lib/commerce-fulfilment";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { readPrivateSearch } from "@/lib/private-search";
import { requireCapability } from "@/lib/session";
import { parseSort } from "@/lib/table-sort";

export const metadata = { title: "Online orders" };
export const dynamic = "force-dynamic";

const ORDERS_PATH = "/commerce/orders";

type SearchParams = Promise<{ stage?: string; payment?: string; search?: string; sort?: string; page?: string }>;

function OrderLink({ orderNumber }: Readonly<{ orderNumber: string }>) {
  return (
    <Link
      href={`${ORDERS_PATH}/${encodeURIComponent(orderNumber)}`}
      className="inline-flex min-h-11 items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
    >
      {orderNumber}
    </Link>
  );
}

function OrderItems({ items }: Readonly<{ items: CommerceOrderRow["items"] }>) {
  const { first, more } = orderItemsText(items);
  return (
    <VStack gap={0.5}>
      <Text>{first}</Text>
      {more ? <Text type="supporting">{more}</Text> : null}
    </VStack>
  );
}

export default async function CommerceOrdersPage({
  searchParams,
}: Readonly<{ searchParams: SearchParams }>) {
  const session = await requireCapability("commerce.view", { redirectToLogin: true });
  const canManagePayments = hasOpsCapability(session.user.role, "commerce.refunds.manage");
  const canShip = hasOpsCapability(session.user.role, "commerce.shipments.update");
  const params = await searchParams;
  const stage = parseOrderStage(params.stage);
  const payment = canManagePayments ? parseOrderPaymentFilter(params.payment) : undefined;
  const search = await readPrivateSearch("orders", params.search);
  const searchFlag = search ? "1" : undefined;
  const sort = parseSort("orders", params.sort);
  const filters = { stage, payment, search: searchFlag };
  const links = { pathname: ORDERS_PATH, search: filters, sort };
  const result = await safeDbQuery(() => listCommerceOrders({ ...params, search }));
  const canonical = result.data
    ? canonicalPage(result.data.page, result.data.totalPages, result.data.total)
    : null;
  if (canonical) redirect(paginationHref(ORDERS_PATH, canonical, { ...filters, sort }));
  const orders = result.data?.items ?? [];

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Online orders" />
      <VStack gap={3}>
        <ListSearch
          pathname={ORDERS_PATH}
          label="Find an order by number, name, phone or email"
          value={search}
          filters={{ stage, payment, sort }}
          action={searchOrdersAction}
        />
        <FilterTabs
          label="Delivery status"
          value={stage ?? "all"}
          tabs={[
            { value: "all", label: "All", href: paginationHref(ORDERS_PATH, 1, { payment, search: searchFlag, sort }) },
            ...ORDER_STAGES.map((value) => ({
              value,
              label: ORDER_STAGE_LABELS[value],
              href: paginationHref(ORDERS_PATH, 1, { ...filters, stage: value, sort }),
            })),
          ]}
        />
        {canManagePayments ? (
          <FilterTabs
            label="Payment"
            value={payment ?? "all"}
            tabs={[
              { value: "all", label: "Any payment", href: paginationHref(ORDERS_PATH, 1, { stage, search: searchFlag, sort }) },
              ...ORDER_PAYMENT_FILTERS.map((value) => ({
                value,
                label: ORDER_PAYMENT_FILTER_LABELS[value],
                href: paginationHref(ORDERS_PATH, 1, { ...filters, payment: value, sort }),
              })),
            ]}
          />
        ) : null}
      </VStack>
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : orders.length === 0 ? (
        <Card variant="muted">
          {search || stage || payment ? (
            <EmptyState
              headingLevel={2}
              title="No orders found"
              description="Try another word, or look at all orders."
              actions={<Button label="Show all orders" href={ORDERS_PATH} variant="secondary" />}
            />
          ) : (
            <EmptyState
              headingLevel={2}
              title="No online orders yet"
              description="Orders appear here when customers check out on the website. Record shop sales under New sale."
            />
          )}
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <SortHeader links={links} sortKey="date" first="descending">
                    Order
                  </SortHeader>
                  <SortHeader links={links} sortKey="customer">
                    Customer
                  </SortHeader>
                  <TableHeaderCell>Items</TableHeaderCell>
                  <TableHeaderCell>Delivery</TableHeaderCell>
                  {canManagePayments ? <TableHeaderCell>Payment</TableHeaderCell> : null}
                  {canManagePayments ? (
                    <SortHeader links={links} sortKey="total" first="descending" className="text-right">
                      Total
                    </SortHeader>
                  ) : null}
                  <TableHeaderCell>Next step</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell>
                      <VStack>
                        <OrderLink orderNumber={order.orderNumber} />
                        <Text type="supporting" className="whitespace-nowrap">{formatBusinessDateTime(order.placedAt)}</Text>
                      </VStack>
                    </TableCell>
                    <TableCell>
                      <VStack gap={0.5}>
                        <Text>{order.customerName ?? "No name given"}</Text>
                        {order.city ? <Text type="supporting">{order.city}</Text> : null}
                      </VStack>
                    </TableCell>
                    <TableCell><OrderItems items={order.items} /></TableCell>
                    <TableCell><StatusText status={orderStatusWord(order)} /></TableCell>
                    {canManagePayments ? (
                      <TableCell>{order.paymentState ? <StatusText status={orderPaymentWord({ ...order, paymentState: order.paymentState })} /> : null}</TableCell>
                    ) : null}
                    {canManagePayments ? (
                      <TableCell className="text-right tabular-nums">
                        {order.totalAmountMinor === null ? null : formatInr(order.totalAmountMinor)}
                      </TableCell>
                    ) : null}
                    <TableCell><OrderNextStep order={order} canShip={canShip} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {orders.map((order) => (
                <ListItem
                  key={order.id}
                  align="start"
                  label={<OrderLink orderNumber={order.orderNumber} />}
                  description={
                    <VStack gap={1} align="start">
                      <Text>{[order.customerName ?? "No name given", order.city].filter(Boolean).join(", ")}</Text>
                      <OrderItems items={order.items} />
                      <StatusText status={orderStatusWord(order)} />
                      {order.paymentState && order.totalAmountMinor !== null ? (
                        <Text hasTabularNumbers>
                          {formatInr(order.totalAmountMinor)} · {orderPaymentWord({ ...order, paymentState: order.paymentState }).label}
                        </Text>
                      ) : null}
                      <Text type="supporting">{formatBusinessDateTime(order.placedAt)}</Text>
                      <OrderNextStep order={order} canShip={canShip} />
                    </VStack>
                  }
                />
              ))}
            </List>
          </div>
          <PaginationNav
            pathname={ORDERS_PATH}
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            search={{ ...filters, sort }}
          />
        </Card>
      )}
    </VStack>
  );
}
