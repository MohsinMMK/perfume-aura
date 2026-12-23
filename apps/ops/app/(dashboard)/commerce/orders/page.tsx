import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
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
import { FormField } from "@/components/form-field";
import { FilterTabs } from "@/components/navigation/filter-tabs";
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
import { cleanSearch, ORDER_SEARCH_COOKIE } from "@/lib/commerce-search";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";

export const metadata = { title: "Online orders" };
export const dynamic = "force-dynamic";

const ORDERS_PATH = "/commerce/orders";

type SearchParams = Promise<{ stage?: string; payment?: string; search?: string; page?: string }>;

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
  // The words themselves stay in a short-lived cookie, out of the address bar.
  const search = params.search === "1"
    ? cleanSearch((await cookies()).get(ORDER_SEARCH_COOKIE)?.value)
    : "";
  const searchFlag = search ? "1" : undefined;
  const result = await safeDbQuery(() => listCommerceOrders({ ...params, search }));
  const canonical = result.data
    ? canonicalPage(result.data.page, result.data.totalPages, result.data.total)
    : null;
  if (canonical) redirect(paginationHref(ORDERS_PATH, canonical, { stage, payment, search: searchFlag }));
  const orders = result.data?.items ?? [];

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Online orders" />
      <VStack gap={3}>
        <form action={searchOrdersAction} role="search">
          <input type="hidden" name="stage" value={stage ?? ""} />
          <input type="hidden" name="payment" value={payment ?? ""} />
          <HStack gap={2} align="end" wrap="wrap">
            <FormField
              // A new search must replace what the box was showing.
              key={search}
              id="order-search"
              label="Find an order by number, name, phone or email"
              name="search"
              defaultValue={search}
              autoComplete="off"
              className="w-full max-w-md"
              inputClassName="min-h-11"
            />
            <Button type="submit" label="Search" variant="secondary" className="min-h-11" />
            {search ? (
              <Button
                label="Clear search"
                variant="ghost"
                className="min-h-11"
                href={paginationHref(ORDERS_PATH, 1, { stage, payment })}
              />
            ) : null}
          </HStack>
        </form>
        <FilterTabs
          label="Delivery status"
          value={stage ?? "all"}
          tabs={[
            { value: "all", label: "All", href: paginationHref(ORDERS_PATH, 1, { payment, search: searchFlag }) },
            ...ORDER_STAGES.map((value) => ({
              value,
              label: ORDER_STAGE_LABELS[value],
              href: paginationHref(ORDERS_PATH, 1, { stage: value, payment, search: searchFlag }),
            })),
          ]}
        />
        {canManagePayments ? (
          <FilterTabs
            label="Payment"
            value={payment ?? "all"}
            tabs={[
              { value: "all", label: "Any payment", href: paginationHref(ORDERS_PATH, 1, { stage, search: searchFlag }) },
              ...ORDER_PAYMENT_FILTERS.map((value) => ({
                value,
                label: ORDER_PAYMENT_FILTER_LABELS[value],
                href: paginationHref(ORDERS_PATH, 1, { stage, payment: value, search: searchFlag }),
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
              title="No orders found"
              description="Try another word, or look at all orders."
              actions={<Button label="Show all orders" href={ORDERS_PATH} variant="secondary" />}
            />
          ) : (
            <EmptyState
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
                  <TableHeaderCell>Order</TableHeaderCell>
                  <TableHeaderCell>Customer</TableHeaderCell>
                  <TableHeaderCell>Items</TableHeaderCell>
                  <TableHeaderCell>Delivery</TableHeaderCell>
                  {canManagePayments ? <TableHeaderCell>Payment</TableHeaderCell> : null}
                  {canManagePayments ? <TableHeaderCell className="text-right">Total</TableHeaderCell> : null}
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
            search={{ stage, payment, search: searchFlag }}
          />
        </Card>
      )}
    </VStack>
  );
}
