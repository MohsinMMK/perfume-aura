import Link from "next/link";
import { Card } from "@astryxdesign/core/Card";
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
import { PageHeader } from "@/components/page-header";
import { listCommerceOrders } from "@/lib/commerce";
import { humanizeCode } from "@/lib/commerce-fulfilment";
import { formatBusinessDateTime } from "@/lib/business-date";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";
import { ShipmentUpdateForm } from "@/components/commerce/shipment-update-form";
import { RefundRequestForm } from "@/components/commerce/refund-request-form";

export const dynamic = "force-dynamic";

export default async function CommerceOrdersPage() {
  const session = await requireCapability("commerce.view", {
    redirectToLogin: true,
  });
  const canManagePayments = hasOpsCapability(
    session.user.role,
    "commerce.refunds.manage",
  );
  const result = await safeDbQuery(() => listCommerceOrders());
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Orders & manual fulfillment"
        description="Prepaid payment status and shipment progress remain separate, auditable states."
      />
      {result.error || !result.data ? <DbUnavailableState message={result.error ?? "No data returned."} /> : (
        <Card padding={0} className="overflow-hidden">
          <Table hasHover>
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Customer</TableHeaderCell>
                <TableHeaderCell>Order state</TableHeaderCell>
                {canManagePayments ? <TableHeaderCell>Payment</TableHeaderCell> : null}
                <TableHeaderCell>Shipment</TableHeaderCell>
                {canManagePayments ? <TableHeaderCell className="text-right">Total</TableHeaderCell> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <VStack gap={0.5}>
                      <Link
                        href={`/commerce/orders/${encodeURIComponent(row.orderNumber)}`}
                        className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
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
                      {row.paymentState ?? "—"}
                      {row.paymentState === "paid" || row.paymentState === "partially_refunded" ? <RefundRequestForm orderId={row.id} /> : null}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <VStack gap={0.5}>
                      <Text>{row.shipmentStatus ? humanizeCode(row.shipmentStatus) : "Not created"}</Text>
                      {row.courier || row.trackingNumber ? (
                        <Text type="supporting">{[row.courier, row.trackingNumber].filter(Boolean).join(" · ")}</Text>
                      ) : null}
                    </VStack>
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
                  </TableCell>
                  {canManagePayments ? <TableCell className="text-right tabular-nums">{row.totalAmountMinor === null ? "—" : formatInr(row.totalAmountMinor)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </VStack>
  );
}
