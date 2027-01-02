import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { StatusText } from "@/components/astryx/status-text";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { formatBusinessDate } from "@/lib/business-date";
import { listCommercePromotions } from "@/lib/commerce";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { requireCapability } from "@/lib/session";

export const metadata = { title: "Discount codes" };
export const dynamic = "force-dynamic";

export default async function CommercePromotionsPage() {
  await requireCapability("commerce.promotions.manage", { redirectToLogin: true });
  const result = await safeDbQuery(() => listCommercePromotions());
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Discount codes" description="Website checkout cannot use discount codes yet, so these do nothing." />
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.length === 0 ? (
        <Card variant="muted">
          <EmptyState headingLevel={2} title="No discount codes" description="To charge less, change the price of a perfume instead." />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <List hasDividers>
            {result.data.map((promo) => (
              <ListItem
                key={promo.id}
                label={promo.code}
                description={`${formatBusinessDate(promo.startsAt)} to ${formatBusinessDate(promo.endsAt)}`}
                endContent={(
                  <VStack gap={1} align="end">
                    <Text hasTabularNumbers>
                      {promo.discountAmountMinor ? formatInr(promo.discountAmountMinor) : `${(promo.discountPercentBasisPoints ?? 0) / 100}%`} off
                    </Text>
                    <StatusText label={promo.active ? "On" : "Off"} tone={promo.active ? "success" : "neutral"} />
                  </VStack>
                )}
              />
            ))}
          </List>
        </Card>
      )}
    </VStack>
  );
}
