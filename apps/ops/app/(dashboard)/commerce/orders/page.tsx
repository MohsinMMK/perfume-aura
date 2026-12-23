import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { listCommerceOrders } from "@/lib/commerce";
import {
  humanizeCode,
  ORDER_PAYMENT_FILTER_LABELS,
  ORDER_PAYMENT_FILTERS,
  ORDER_STAGE_LABELS,
  ORDER_STAGES,
  parseOrderPaymentFilter,
  parseOrderStage,
} from "@/lib/commerce-fulfilment";
import { formatBusinessDateTime } from "@/lib/business-date";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { ShipmentUpdateForm } from "@/components/commerce/shipment-update-form";
import { RefundRequestForm } from "@/components/commerce/refund-request-form";

export const dynamic = "force-dynamic";

const ORDERS_PATH = "/commerce/orders";

type SearchParams = Promise<{ stage?: string; payment?: string; page?: string }>;

export default async function CommerceOrdersPage({
  searchParams,
}: Readonly<{ searchParams: SearchParams }>) {
  const session = await requireCapability("commerce.view", {
    redirectToLogin: true,
  });
  const canManagePayments = hasOpsCapability(
    session.user.role,
    "commerce.refunds.manage",
  );
  const params = await searchParams;
  const stage = parseOrderStage(params.stage);
  const payment = canManagePayments ? parseOrderPaymentFilter(params.payment) : undefined;
  const result = await safeDbQuery(() => listCommerceOrders(params));
  const canonical = result.data
    ? canonicalPage(result.data.page, result.data.totalPages, result.data.total)
    : null;
  if (canonical) redirect(paginationHref(ORDERS_PATH, canonical, { stage, payment }));

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Orders & manual fulfillment"
        description="Prepaid payment status and shipment progress remain separate, auditable states."
      />
      <VStack gap={3}>
        <FilterTabs
          label="Order stage"
          value={stage ?? "all"}
          tabs={[
            { value: "all", label: "All", href: paginationHref(ORDERS_PATH, 1, { payment }) },
            ...ORDER_STAGES.map((value) => ({
              value,
              label: ORDER_STAGE_LABELS[value],
              href: paginationHref(ORDERS_PATH, 1, { stage: value, payment }),
            })),
          ]}
        />
        {canManagePayments ? (
          <FilterTabs
            label="Payment"
            value={payment ?? "all"}
            tabs={[
              { value: "all", label: "Any payment", href: paginationHref(ORDERS_PATH, 1, { stage }) },
              ...ORDER_PAYMENT_FILTERS.map((value) => ({
                value,
                label: ORDER_PAYMENT_FILTER_LABELS[value],
                href: paginationHref(ORDERS_PATH, 1, { stage, payment: value }),
              })),
            ]}
          />
        ) : null}
      </VStack>
      {result.error || !result.data ? <DbUnavailableState message={result.error ?? "No data returned."} /> : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            title="No orders"
            description={stage || payment ? "No orders match these filters." : "Storefront orders appear here once customers check out."}
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <Table hasHover>
            <TableHeader>
              <TableRow isHeaderRow>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Customer</TableHeaderCell>
                <TableHeaderCell>Order state</TableHeaderCell>
                {canManagePayments ? <TableHeaderCell>Payment</TableHeaderCell> : null}
                <TableHeaderCell>Shipment</TableHeaderCell>
                {canManagePayments ? <TableHeaderCell className="text-right">Total</TableHeaderCell> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <VStack gap={0.5}>
                      <Link
                        href={`/commerce/orders/${encodeURIComponent(row.orderNumber)}`}
                        className="inline-flex min-h-11 items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {row.orderNumber}
                      </Link>
                      <Text type="supporting">{formatBusinessDateTime(row.placedAt)}</Text>
                    </VStack>
                  </TableCell>
                  <TableCell>
                    <VStack gap={0.5}>
                      <Text>{row.guestEmail ?? "Account customer"}</Text>
                      {row.phoneMasked ? <Text type="supporting">Phone {row.phoneMasked}</Text> : null}
                    </VStack>
                  </TableCell>
                  <TableCell><Token size="sm" label={humanizeCode(row.status)} color="gray" /></TableCell>
                  {canManagePayments ? (
                    <TableCell>
                      {row.paymentState ? humanizeCode(row.paymentState) : "—"}
                      {row.paymentState === "paid" || row.paymentState === "partially_refunded" ? <RefundRequestForm orderId={row.id} requestKey={randomUUID()} /> : null}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <VStack gap={0.5}>
                      <Text>{row.shipmentStatus ? humanizeCode(row.shipmentStatus) : "Not created"}</Text>
                      {row.courier || row.trackingNumber ? (
                        <Text type="supporting">{[row.courier, row.trackingNumber].filter(Boolean).join(" · ")}</Text>
                      ) : null}
                    </VStack>
                    {row.status === "cancelled" ? null : (
                      <ShipmentUpdateForm
                        shipment={{
                          orderId: row.id,
                          orderNumber: row.orderNumber,
                          shipmentStatus: row.shipmentStatus,
                          courier: row.courier,
                          trackingNumber: row.trackingNumber,
                          updatedAt: row.shipmentUpdatedAt?.toISOString() ?? null,
                        }}
                      />
                    )}
                  </TableCell>
                  {canManagePayments ? <TableCell className="text-right tabular-nums">{row.totalAmountMinor === null ? "—" : formatInr(row.totalAmountMinor)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <PaginationNav
            pathname={ORDERS_PATH}
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            search={{ stage, payment }}
          />
        </Card>
      )}
    </VStack>
  );
}
