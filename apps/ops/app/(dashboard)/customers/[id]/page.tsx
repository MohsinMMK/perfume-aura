import { notFound, redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { StatusText } from "@/components/astryx/status-text";
import { ArchiveCustomerButton, RestoreCustomerButton } from "@/components/customers/archive-customer-button";
import { EditCustomer } from "@/components/customers/customer-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { InvoiceTable } from "@/components/invoices/invoice-table";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import {
  getCustomer,
  getCustomerOverview,
  listPossibleWebsiteOrders,
} from "@/lib/customers";
import { safeDbQuery } from "@/lib/db-safe";
import { listInvoices } from "@/lib/invoices";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { requireRouteId } from "@/lib/route-id";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customer" };

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const session = await requireCapability("customers.view", { redirectToLogin: true });
  const can = (capability: Parameters<typeof hasOpsCapability>[1]) =>
    hasOpsCapability(session.user.role, capability);
  const [{ id: routeId }, { page }] = await Promise.all([params, searchParams]);
  const id = requireRouteId(routeId);
  const [result, overview, invoiceList, websiteOrders] = await Promise.all([
    safeDbQuery(() => getCustomer(id)),
    safeDbQuery(() => getCustomerOverview(id)),
    can("invoices.view")
      ? safeDbQuery(() => listInvoices({ customerId: id, page: parsePage(page), pageSize: 10 }))
      : Promise.resolve({ data: null, error: null }),
    can("commerce.view")
      ? safeDbQuery(() => listPossibleWebsiteOrders(id))
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (result.error) return <DbUnavailableState message={result.error} />;
  if (!result.data) notFound();
  const customer = result.data;
  if (invoiceList.data) {
    const canonical = canonicalPage(
      invoiceList.data.page,
      invoiceList.data.totalPages,
      invoiceList.data.total,
    );
    if (canonical) redirect(paginationHref(`/customers/${id}`, canonical));
  }
  const summary = overview.data;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title={customer.name}
        status={
          customer.status === "archived" ? (
            <StatusText status={statusWord("record", "archived")} />
          ) : undefined
        }
        breadcrumbs={<PageBreadcrumbs items={[{ label: "Customers", href: "/customers" }, { label: customer.name }]} />}
        actions={
          <>
            {customer.status === "active" && can("customers.archive") ? (
              <ArchiveCustomerButton customerId={customer.id} />
            ) : null}
            {customer.status === "archived" && can("customers.archive") ? (
              <RestoreCustomerButton customerId={customer.id} />
            ) : null}
            {can("customers.update") ? (
              <EditCustomer
                customerId={customer.id}
                updatedAt={customer.updatedAt.toISOString()}
                defaults={{
                  name: customer.name,
                  email: customer.email ?? "",
                  phone: customer.phone ?? "",
                  addressLine: customer.addressLine ?? "",
                  city: customer.city ?? "",
                  notes: customer.notes ?? "",
                }}
              />
            ) : null}
            {customer.status === "active" && can("sales.complete") ? (
              <Button
                label="New sale"
                variant="primary"
                href={`/sales/new?customerId=${customer.id}`}
              />
            ) : null}
          </>
        }
      />

      {overview.error || !summary ? (
        <DbUnavailableState message={overview.error ?? undefined} />
      ) : (
        <StatGrid>
          <StatTile
            label="Invoices"
            value={formatQty(summary.invoiceCount)}
            hint={
              summary.lastPurchaseAt
                ? `Last bought ${formatBusinessDate(summary.lastPurchaseAt)}`
                : "Nothing bought yet"
            }
          />
          {summary.lifetimeValueCents !== null ? (
            <StatTile label="Bought in total" value={formatInr(summary.lifetimeValueCents)} />
          ) : null}
          {summary.amountPaidCents !== null ? (
            <StatTile label="Paid" value={formatInr(summary.amountPaidCents)} />
          ) : null}
          {summary.openBalanceCents !== null ? (
            <StatTile label="Left to pay" value={formatInr(summary.openBalanceCents)} />
          ) : null}
        </StatGrid>
      )}

      <SectionCard title="Details" padded>
        <MetadataList columns="multi">
          <MetadataListItem label="Phone">{customer.phone ?? "Not saved"}</MetadataListItem>
          <MetadataListItem label="Email">{customer.email ?? "Not saved"}</MetadataListItem>
          <MetadataListItem label="Address">
            {[customer.addressLine, customer.city].filter(Boolean).join(", ") || "Not saved"}
          </MetadataListItem>
          {customer.notes ? (
            <MetadataListItem label="Note">
              <span className="whitespace-pre-wrap">{customer.notes}</span>
            </MetadataListItem>
          ) : null}
        </MetadataList>
      </SectionCard>

      {can("invoices.view") ? (
        <SectionCard title="Invoices">
          {invoiceList.error || !invoiceList.data ? (
            <DbUnavailableState message={invoiceList.error ?? undefined} />
          ) : invoiceList.data.items.length === 0 ? (
            <EmptyState title="No invoices yet" description="Make a sale and it shows here." />
          ) : (
            <>
              <InvoiceTable invoices={invoiceList.data.items} showCustomer={false} />
              <PaginationNav
                pathname={`/customers/${id}`}
                page={invoiceList.data.page}
                totalPages={invoiceList.data.totalPages}
                total={invoiceList.data.total}
              />
            </>
          )}
        </SectionCard>
      ) : null}

      {summary && summary.favoriteProducts.length > 0 ? (
        <SectionCard title="Buys most">
          <List hasDividers>
            {summary.favoriteProducts.map((product) => (
              <ListItem
                key={product.description}
                label={<Text>{product.description}</Text>}
                endContent={
                  <Text hasTabularNumbers>
                    {formatQty(product.quantity)} bought
                  </Text>
                }
              />
            ))}
          </List>
        </SectionCard>
      ) : null}

      {can("commerce.view") ? (
        <SectionCard
          title="Website orders that may be theirs"
          description="Same phone or email. Check the name on the order before you rely on it."
        >
          {websiteOrders.error || !websiteOrders.data ? (
            <DbUnavailableState message={websiteOrders.error ?? undefined} />
          ) : websiteOrders.data.length === 0 ? (
            <EmptyState
              title="No matching orders"
              description={
                customer.phone || customer.email
                  ? "No website order uses this phone or email."
                  : "Save a phone or email to look for their website orders."
              }
            />
          ) : (
            <List hasDividers>
              {websiteOrders.data.map((order) => (
                <ListItem
                  key={order.orderNumber}
                  href={`/commerce/orders/${encodeURIComponent(order.orderNumber)}`}
                  label={order.orderNumber}
                  description={
                    <Text size="sm" color="secondary">
                      Possible match · {formatBusinessDate(order.placedAt)}
                    </Text>
                  }
                  endContent={
                    <StatusText
                      status={
                        // A parcel says more than the order, unless the order has ended.
                        order.shipmentStatus &&
                        order.status !== "cancelled" &&
                        order.status !== "returned"
                          ? statusWord("shipment", order.shipmentStatus)
                          : statusWord("order", order.status)
                      }
                    />
                  }
                />
              ))}
            </List>
          )}
        </SectionCard>
      ) : null}
    </VStack>
  );
}
