import { notFound } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog } from "@/components/astryx/form-dialog";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { StatusText } from "@/components/astryx/status-text";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { ProductActions } from "@/components/products/product-actions";
import { ProductSeriesForm } from "@/components/products/product-series-form";
import { readWebsiteState, type WebsiteState } from "@/lib/commerce-website-state";
import { safeDbQuery } from "@/lib/db-safe";
import { formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import type { PerfumeActivity } from "@/lib/perfume-summary";
import {
  listActiveSeriesOptions,
  listBottleMaterialCosts,
  listVariantCapacity,
} from "@/lib/production";
import { getPerfumeActivity, getProduct, type ProductDetail } from "@/lib/products";
import { requireRouteId } from "@/lib/route-id";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";
import { formatVolume } from "@/lib/volume";
import { OilSection, OrdersSection, SoldSection } from "./perfume-activity";
import { SizeTable } from "./size-table";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perfume" };

const crumbs = (name: string) => [{ label: "Perfumes", href: "/products" }, { label: name }];

async function loadPerfume(id: string, canViewCost: boolean) {
  const product = await getProduct(id);
  if (!product) return null;
  const sizeIds = product.variants.map((size) => size.id);
  const [capacity, materialCosts, seriesOptions, activity, website] = await Promise.all([
    listVariantCapacity(sizeIds),
    canViewCost ? listBottleMaterialCosts(sizeIds) : {},
    listActiveSeriesOptions(),
    getPerfumeActivity(id),
    readWebsiteState(id),
  ]);
  return { product, capacity, materialCosts, seriesOptions, activity, website };
}

export default async function PerfumePage({ params }: { params: Promise<{ id: string }> }) {
  // `readWebsiteState` relies on this check.
  const session = await requireCapability("catalog.view", { redirectToLogin: true });
  const can = (capability: Parameters<typeof hasOpsCapability>[1]) =>
    hasOpsCapability(session.user.role, capability);
  const id = requireRouteId((await params).id);
  const loaded = await safeDbQuery(() => loadPerfume(id, can("stock.view-cost")));
  if (loaded.error) {
    return (
      <VStack gap={6} className="mx-auto w-full max-w-6xl">
        <PageHeader title="Perfume" breadcrumbs={<PageBreadcrumbs items={crumbs("Perfume")} />} />
        <DbUnavailableState message={loaded.error} />
      </VStack>
    );
  }
  if (!loaded.data) notFound();
  const { product, capacity, materialCosts, seriesOptions, activity, website } = loaded.data;
  const canManage = can("catalog.manage-commercials");
  const isInSeries = product.seriesId !== null;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title={product.name}
        breadcrumbs={<PageBreadcrumbs items={crumbs(product.name)} />}
        status={<StatusText status={statusWord("record", product.status)} />}
        description={
          [product.seriesName ?? "No series", product.brand, product.category]
            .filter(Boolean)
            .join(" · ")
        }
        actions={
          <>
            <ProductActions
              product={{
                id: product.id,
                name: product.name,
                brand: product.brand,
                category: product.category,
                description: product.description,
                status: product.status,
                seriesId: product.seriesId,
                updatedAt: product.updatedAt.toISOString(),
              }}
              seriesOptions={seriesOptions}
              canEdit={can("catalog.edit-content")}
              canManage={canManage}
            />
            {product.status !== "active" ? null : isInSeries ? (
              can("stock.receive") ? (
                <Button label="Add oil" href={`/stock/oil?add=${product.id}`} variant="primary" />
              ) : null
            ) : canManage ? (
              <FormDialog
                label="Choose series"
                title="Choose series"
                subtitle={product.name}
                variant="primary"
                width={480}
              >
                <ProductSeriesForm
                  productId={product.id}
                  seriesId={null}
                  options={seriesOptions}
                />
              </FormDialog>
            ) : null}
          </>
        }
      />
      <PerfumeTiles
        product={product}
        activity={activity}
        website={website}
        canManage={canManage}
        canViewStock={can("stock.view")}
      />
      <SizeTable
        product={product}
        capacity={capacity}
        materialCosts={materialCosts}
        access={{
          canAdd: can("stock.receive"),
          canCorrect: can("stock.adjust"),
          canManage,
        }}
      />
      <Grid columns={{ minWidth: 320, max: 2 }} gap={6}>
        {isInSeries || activity.oil.purchases.length > 0 ? (
          <OilSection oil={activity.oil} productName={product.name} />
        ) : null}
        <VStack gap={6}>
          <SoldSection activity={activity} />
          {activity.recentOrders ? <OrdersSection orders={activity.recentOrders} /> : null}
        </VStack>
      </Grid>
    </VStack>
  );
}

function PerfumeTiles({
  product,
  activity,
  website,
  canManage,
  canViewStock,
}: {
  product: ProductDetail;
  activity: PerfumeActivity;
  website: WebsiteState | null;
  canManage: boolean;
  canViewStock: boolean;
}) {
  const ready = product.variants
    .filter((size) => size.status === "active")
    .reduce((total, size) => total + size.quantityOnHand, 0);
  const { shop, website: online } = activity.soldInPeriod;
  const byName = new URLSearchParams({ q: product.name });
  return (
    <StatGrid>
      <StatTile
        label="Oil left"
        value={formatVolume(activity.oil.leftMl)}
        hint={activity.oil.heldMl > 0 ? `${formatVolume(activity.oil.heldMl)} held` : undefined}
        href={canViewStock ? `/stock/oil?filter=all&${byName}` : undefined}
      />
      <StatTile
        label="Ready bottles"
        value={formatQty(ready)}
        hint="All sizes"
        href={canViewStock ? `/stock?${byName}` : undefined}
      />
      <StatTile
        label="Sold in 30 days"
        value={formatQty(shop + online)}
        hint={`Shop ${formatQty(shop)}, website ${formatQty(online)}`}
      />
      <StatTile
        label="On website"
        value={website?.state === "on_website" ? "Yes" : "No"}
        hint={websiteHint(website)}
        href={canManage ? `/commerce/catalog/${product.id}` : undefined}
      />
    </StatGrid>
  );
}

function websiteHint(website: WebsiteState | null): string | undefined {
  if (!website || website.state === "on_website") return undefined;
  if (website.missing.length === 0) return website.label;
  const more = website.missing.length - 1;
  return more > 0 ? `${website.missing[0]}, and ${more} more` : website.missing[0];
}
