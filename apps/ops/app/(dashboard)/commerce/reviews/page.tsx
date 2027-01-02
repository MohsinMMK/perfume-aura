import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { StatusText } from "@/components/astryx/status-text";
import { ReviewModerationForm } from "@/components/commerce/review-moderation-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { listCommerceReviews } from "@/lib/commerce";
import { parseReviewStatus, REVIEW_STATUSES, type CustomerReview } from "@/lib/commerce-inbox";
import { safeDbQuery } from "@/lib/db-safe";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const metadata = { title: "Reviews" };
export const dynamic = "force-dynamic";

const REVIEWS_PATH = "/commerce/reviews";

function ReviewRow({ review }: Readonly<{ review: CustomerReview }>) {
  const perfume = `${review.productName} ${review.sizeMl} ml`;
  return (
    <ListItem
      align="start"
      label={(
        <HStack gap={3} align="center" wrap="wrap">
          <Text weight="semibold" hasTabularNumbers>{review.rating} out of 5</Text>
          {review.productId ? (
            <Link href={`/products/${review.productId}`} className="inline-flex min-h-11 items-center">{perfume}</Link>
          ) : <Text>{perfume}</Text>}
          <StatusText status={statusWord("review", review.status)} />
        </HStack>
      )}
      description={(
        <VStack gap={2}>
          {review.title ? <Text weight="medium" className="break-words">{review.title}</Text> : null}
          <Text className="whitespace-pre-wrap break-words">{review.body}</Text>
          <HStack gap={2} align="center" wrap="wrap">
            <Text type="supporting">{formatBusinessDate(review.createdAt)}, from order</Text>
            <Link href={`/commerce/orders/${encodeURIComponent(review.orderNumber)}`} className="inline-flex min-h-11 items-center">{review.orderNumber}</Link>
          </HStack>
          <ReviewModerationForm reviewId={review.id} status={review.status} about={`${review.rating} out of 5 for ${perfume}`} />
        </VStack>
      )}
    />
  );
}

export default async function CommerceReviewsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ status?: string; page?: string }> }>) {
  await requireCapability("commerce.reviews.moderate", { redirectToLogin: true });
  const params = await searchParams;
  const status = parseReviewStatus(params.status);
  const result = await safeDbQuery(() => listCommerceReviews(params));
  const canonical = result.data ? canonicalPage(result.data.page, result.data.totalPages, result.data.total) : null;
  if (canonical) redirect(paginationHref(REVIEWS_PATH, canonical, { status }));
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Reviews" description="Only customers who received the perfume can write one." />
      <FilterTabs
        label="Review status"
        value={status ?? "all"}
        tabs={[
          { value: "all", label: "All", href: REVIEWS_PATH },
          ...REVIEW_STATUSES.map((value) => ({
            value, label: statusWord("review", value).label, href: paginationHref(REVIEWS_PATH, 1, { status: value }),
          })),
        ]}
      />
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={status ? "No reviews here" : "No reviews yet"}
            description={status ? "Look at all reviews instead." : "New reviews wait here until you show or hide them."}
            actions={status ? <Button label="Show all reviews" href={REVIEWS_PATH} variant="secondary" /> : undefined}
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <List hasDividers>{result.data.items.map((review) => <ReviewRow key={review.id} review={review} />)}</List>
          <PaginationNav pathname={REVIEWS_PATH} page={result.data.page} totalPages={result.data.totalPages} total={result.data.total} search={{ status }} />
        </Card>
      )}
    </VStack>
  );
}
