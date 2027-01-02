import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog } from "@/components/astryx/form-dialog";
import { StatusText } from "@/components/astryx/status-text";
import { InquiryStatusForm } from "@/components/commerce/inquiry-status-form";
import { ReturnStatusForm } from "@/components/commerce/return-status-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDateTime } from "@/lib/business-date";
import { listCustomerMessages, listCustomerReturns } from "@/lib/commerce";
import {
  MESSAGE_STATUSES,
  parseMessageStatus,
  parseReturnFilter,
  type CustomerMessage,
  type CustomerReturn,
} from "@/lib/commerce-inbox";
import { returnStatusTransitions } from "@/lib/commerce-lifecycle";
import { safeDbQuery } from "@/lib/db-safe";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const metadata = { title: "Messages and returns" };
export const dynamic = "force-dynamic";

const SUPPORT_PATH = "/commerce/support";
type Filters = { status?: string; page?: string };

function MessageDetails({ item }: Readonly<{ item: CustomerMessage }>) {
  return (
    <VStack gap={4}>
      <Text as="p" className="whitespace-pre-wrap break-words">{item.message}</Text>
      <Link href={`mailto:${item.email}`} className="inline-flex min-h-11 items-center break-all">Reply to {item.email}</Link>
      {item.status === "archived" ? null : (
        <InquiryStatusForm inquiryId={item.id} status={item.status} updatedAt={item.updatedAt.toISOString()} />
      )}
      <Collapsible trigger="More details" defaultIsOpen={false}>
        <MetadataList>
          <MetadataListItem label="Email to the shop">
            {item.alertStatus ? <StatusText status={statusWord("email", item.alertStatus)} /> : "None"}
          </MetadataListItem>
          <MetadataListItem label="Agreed to privacy notice">{item.consentVersion}</MetadataListItem>
        </MetadataList>
      </Collapsible>
    </VStack>
  );
}

function MessageRow({ item }: Readonly<{ item: CustomerMessage }>) {
  return (
    <ListItem
      align="start"
      label={(
        <HStack gap={3} wrap="wrap">
          <Text weight="medium">{item.businessName ? `${item.name}, ${item.businessName}` : item.name}</Text>
          <StatusText status={statusWord("message", item.status)} />
        </HStack>
      )}
      description={(
        <VStack gap={1}>
          <Text maxLines={2} className="break-words">{item.message}</Text>
          <Text type="supporting">
            {item.kind === "wholesale" ? "Wholesale" : "Question"} · {formatBusinessDateTime(item.createdAt)}
          </Text>
        </VStack>
      )}
      endContent={(
        <FormDialog label="Open" accessibleLabel={`Open the message from ${item.name}`} title={item.name} subtitle={formatBusinessDateTime(item.createdAt)}>
          <MessageDetails item={item} />
        </FormDialog>
      )}
    />
  );
}

function ReturnRow({ item }: Readonly<{ item: CustomerReturn }>) {
  const isOpen = returnStatusTransitions[item.status].some((next) => next !== item.status);
  return (
    <ListItem
      align="start"
      label={(
        <HStack gap={3} align="center" wrap="wrap">
          <Link href={`/commerce/orders/${encodeURIComponent(item.orderNumber)}`} className="inline-flex min-h-11 items-center">{item.orderNumber}</Link>
          <StatusText status={statusWord("customerReturn", item.status)} />
        </HStack>
      )}
      description={(
        <VStack gap={1}>
          <Text>{item.items.map((line) => `${line.quantity} × ${line.productName} ${line.sizeMl} ml`).join(", ")}</Text>
          <Text>{item.reason}</Text>
          {item.customerNotes ? <Text className="whitespace-pre-wrap break-words">{item.customerNotes}</Text> : null}
          {item.resolutionNotes ? <Text type="supporting" className="whitespace-pre-wrap break-words">You told the customer: {item.resolutionNotes}</Text> : null}
          <Text type="supporting">Asked {formatBusinessDateTime(item.requestedAt)}</Text>
        </VStack>
      )}
      endContent={isOpen ? (
        <FormDialog label="Update" accessibleLabel={`Update the return for ${item.orderNumber}`} title={`Return for ${item.orderNumber}`}>
          <ReturnStatusForm returnId={item.id} status={item.status} items={item.items} />
        </FormDialog>
      ) : null}
    />
  );
}

async function MessagesTab({ status: rawStatus, page }: Readonly<Filters>) {
  const status = parseMessageStatus(rawStatus);
  const result = await safeDbQuery(() => listCustomerMessages({ status: rawStatus, page }));
  if (result.error || !result.data) return <DbUnavailableState message={result.error ?? undefined} />;
  const canonical = canonicalPage(result.data.page, result.data.totalPages, result.data.total);
  if (canonical) redirect(paginationHref(SUPPORT_PATH, canonical, { status }));
  return (
    <VStack gap={4}>
      <FilterTabs
        label="Message status"
        value={status ?? "all"}
        tabs={[
          { value: "all", label: "All", href: SUPPORT_PATH },
          ...MESSAGE_STATUSES.map((value) => ({
            value, label: statusWord("message", value).label, href: paginationHref(SUPPORT_PATH, 1, { status: value }),
          })),
        ]}
      />
      {result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={status ? "No messages here" : "No messages yet"}
            description={status ? "Look at all messages instead." : "Messages sent from the website's contact page appear here."}
            actions={status ? <Button label="Show all messages" href={SUPPORT_PATH} variant="secondary" /> : undefined}
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <List hasDividers>{result.data.items.map((item) => <MessageRow key={item.id} item={item} />)}</List>
          <PaginationNav pathname={SUPPORT_PATH} page={result.data.page} totalPages={result.data.totalPages} total={result.data.total} search={{ status }} />
        </Card>
      )}
    </VStack>
  );
}

async function ReturnsTab({ status: rawFilter, page }: Readonly<Filters>) {
  const filter = parseReturnFilter(rawFilter);
  const allReturns = paginationHref(SUPPORT_PATH, 1, { tab: "returns" });
  const result = await safeDbQuery(() => listCustomerReturns({ status: rawFilter, page }));
  if (result.error || !result.data) return <DbUnavailableState message={result.error ?? undefined} />;
  const canonical = canonicalPage(result.data.page, result.data.totalPages, result.data.total);
  if (canonical) redirect(paginationHref(SUPPORT_PATH, canonical, { tab: "returns", status: filter }));
  return (
    <VStack gap={4}>
      <FilterTabs
        label="Return status"
        value={filter ?? "all"}
        tabs={[
          { value: "all", label: "All", href: allReturns },
          { value: "open", label: "To handle", href: paginationHref(SUPPORT_PATH, 1, { tab: "returns", status: "open" }) },
          { value: "finished", label: "Finished", href: paginationHref(SUPPORT_PATH, 1, { tab: "returns", status: "finished" }) },
        ]}
      />
      {result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={filter ? "No returns here" : "No returns yet"}
            description={filter ? "Look at all returns instead." : "When a customer asks to send bottles back, it appears here."}
            actions={filter ? <Button label="Show all returns" href={allReturns} variant="secondary" /> : undefined}
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <List hasDividers>{result.data.items.map((item) => <ReturnRow key={item.id} item={item} />)}</List>
          <PaginationNav pathname={SUPPORT_PATH} page={result.data.page} totalPages={result.data.totalPages} total={result.data.total} search={{ tab: "returns", status: filter }} />
        </Card>
      )}
    </VStack>
  );
}

export default async function CommerceSupportPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Filters & { tab?: string }> }>) {
  await requireCapability("commerce.support.manage", { redirectToLogin: true });
  const { tab, status, page } = await searchParams;
  const isReturns = tab === "returns";
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Messages and returns" />
      <FilterTabs
        label="Messages or returns"
        value={isReturns ? "returns" : "messages"}
        tabs={[
          { value: "messages", label: "Messages", href: SUPPORT_PATH },
          { value: "returns", label: "Returns", href: paginationHref(SUPPORT_PATH, 1, { tab: "returns" }) },
        ]}
      />
      {isReturns ? <ReturnsTab status={status} page={page} /> : <MessagesTab status={status} page={page} />}
    </VStack>
  );
}
