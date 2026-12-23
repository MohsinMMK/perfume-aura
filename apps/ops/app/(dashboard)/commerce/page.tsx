import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { StatusText } from "@/components/astryx/status-text";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { getCommerceOverview } from "@/lib/commerce";
import { safeDbQuery } from "@/lib/db-safe";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const metadata = { title: "Website overview" };
export const dynamic = "force-dynamic";

type Tile = Readonly<{ label: string; value: number | null; hint: string; href: string }>;

/** A null value is a list this person may not open, so it has no tile. */
function TileSection({ title, tiles }: Readonly<{ title: string; tiles: readonly Tile[] }>) {
  const shown = tiles.filter((tile) => tile.value !== null);
  if (shown.length === 0) return null;
  return (
    <VStack gap={3} as="section">
      <Heading level={2}>{title}</Heading>
      <StatGrid>
        {shown.map((tile) => (
          <StatTile key={tile.label} label={tile.label} value={String(tile.value)} hint={tile.hint} href={tile.href} />
        ))}
      </StatGrid>
    </VStack>
  );
}

export default async function CommercePage() {
  await requireCapability("commerce.view", { redirectToLogin: true });
  const result = await safeDbQuery(() => getCommerceOverview());
  if (result.error || !result.data) return <DbUnavailableState message={result.error ?? undefined} />;
  const { perfumes, isCheckoutOn, ...counts } = result.data;

  return (
    <VStack gap={8} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Website overview"
        status={isCheckoutOn === null ? undefined : (
          <StatusText label={isCheckoutOn ? "Checkout is on" : "Checkout is off"} tone={isCheckoutOn ? "success" : "neutral"} />
        )}
      />
      {isCheckoutOn === false ? (
        <Text as="p">
          Customers cannot order on the website yet.{" "}
          <Link
            href="/commerce/settings?tab=open"
            className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          >
            See what is left before you open
          </Link>
        </Text>
      ) : null}
      <TileSection
        title="Orders"
        tiles={[
          { label: "To pack", value: counts.toPack, hint: "Paid, not packed", href: "/commerce/orders?stage=to_pack" },
          { label: "Delivery problems", value: counts.deliveryProblems, hint: "Failed or coming back", href: "/commerce/orders?stage=delivery_problem" },
          { label: "Refunds to send", value: counts.refundsDue, hint: "Money not sent back yet", href: "/commerce/orders?payment=refund_due" },
          { label: "On the way", value: counts.onTheWay, hint: "With the courier", href: "/commerce/orders?stage=with_courier" },
          { label: "Waiting for payment", value: counts.waitingForPayment, hint: "Do not pack yet", href: "/commerce/orders?stage=awaiting_payment" },
        ]}
      />
      <TileSection
        title="Customers"
        tiles={[
          { label: "New messages", value: counts.newMessages, hint: "Not answered yet", href: "/commerce/support?status=new" },
          { label: "Returns", value: counts.openReturns, hint: "Not finished yet", href: "/commerce/support?tab=returns&status=open" },
          { label: "Reviews", value: counts.pendingReviews, hint: "Waiting for you", href: "/commerce/reviews?status=pending" },
        ]}
      />
      {perfumes ? (
        <TileSection
          title="Perfumes"
          tiles={[
            { label: statusWord("website", "on_website").label, value: perfumes.on_website, hint: "Published here", href: "/commerce/catalog?state=on_website" },
            { label: statusWord("website", "ready").label, value: perfumes.ready, hint: "Nothing is missing", href: "/commerce/catalog?state=ready" },
            { label: statusWord("website", "needs_work").label, value: perfumes.needs_work, hint: "Something is missing", href: "/commerce/catalog?state=needs_work" },
          ]}
        />
      ) : null}
    </VStack>
  );
}
