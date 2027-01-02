import { cache } from "react";
import { notFound } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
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
import { FormDialog } from "@/components/astryx/form-dialog";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import Link from "next/link";
import { CatalogMediaForm, CatalogPriceButton, ProductPhotoForm } from "@/components/commerce/catalog-commercial-controls";
import { CatalogPublicationForm, type CatalogPublicationInitial } from "@/components/commerce/catalog-publication-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { getCommerceCatalogProduct } from "@/lib/commerce";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { requireRouteId } from "@/lib/route-id";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

type Params = Readonly<{ params: Promise<{ productId: string }> }>;
type CatalogProduct = NonNullable<Awaited<ReturnType<typeof getCommerceCatalogProduct>>>;

const readProduct = cache((productId: string) => safeDbQuery(() => getCommerceCatalogProduct(productId)));

export async function generateMetadata({ params }: Params) {
  await requireCapability("catalog.manage-commercials", { redirectToLogin: true });
  const { data } = await readProduct(requireRouteId((await params).productId));
  return { title: data ? `${data.product.internalName} on the website` : "Website perfumes" };
}

function MissingSection({ website }: Readonly<{ website: CatalogProduct["website"] }>) {
  if (!website || website.missing.length === 0) {
    return (
      <Text as="p">
        {website?.state === "ready"
          ? "Nothing is missing. Publish it at the bottom of this page."
          : "Everything the website needs is here."}
      </Text>
    );
  }
  return (
    <SectionCard title="What is missing">
      <List hasDividers>{website.missing.map((line) => <ListItem key={line} label={line} />)}</List>
    </SectionCard>
  );
}

function SizesSection({ product, variants }: Pick<CatalogProduct, "product" | "variants">) {
  const sizes = variants.filter((variant) => variant.status === "active");
  const priceButton = (variant: CatalogProduct["variants"][number]) => (
    <CatalogPriceButton
      value={{
        productId: product.productId,
        variantId: variant.id,
        sizeMl: variant.sizeMl,
        amountMinor: variant.retailCents,
        active: variant.priceActive ?? false,
        version: variant.version,
      }}
    />
  );
  const price = (variant: CatalogProduct["variants"][number]) => (variant.retailCents > 0 ? formatInr(variant.retailCents) : "No price");
  const forSale = (variant: CatalogProduct["variants"][number]) => (
    <StatusText label={variant.priceActive ? "For sale" : "Not for sale"} tone={variant.priceActive ? "success" : "neutral"} />
  );
  return (
    <SectionCard title="Sizes and prices" description="“Can order” is what the website lets customers buy now: free bottles, and bottles you can still make.">
      {sizes.length === 0 ? (
        <EmptyState
          title="No sizes yet"
          description="Add a size on the perfume's own page first."
          actions={<Button label="Open perfume" href={`/products/${product.productId}`} variant="secondary" />}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Size</TableHeaderCell>
                  <TableHeaderCell className="text-right">Price</TableHeaderCell>
                  <TableHeaderCell className="text-right">On hand</TableHeaderCell>
                  <TableHeaderCell className="text-right">Held</TableHeaderCell>
                  <TableHeaderCell className="text-right">Can order</TableHeaderCell>
                  <TableHeaderCell>On the website</TableHeaderCell>
                  <TableHeaderCell className="text-right">Action</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sizes.map((variant) => (
                  <TableRow key={variant.id}>
                    <TableCell className="whitespace-nowrap font-medium tabular-nums">{variant.sizeMl} ml</TableCell>
                    <TableCell className="text-right tabular-nums">{price(variant)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(variant.quantityOnHand)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(variant.qtyReserved)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(variant.canOrder)}</TableCell>
                    <TableCell className="whitespace-nowrap">{forSale(variant)}</TableCell>
                    <TableCell className="text-right">{priceButton(variant)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {sizes.map((variant) => (
                <ListItem
                  key={variant.id}
                  align="start"
                  label={`${variant.sizeMl} ml · ${price(variant)}`}
                  description={(
                    <VStack gap={2}>
                      {forSale(variant)}
                      <Text type="supporting" hasTabularNumbers>
                        {formatQty(variant.quantityOnHand)} on hand, {formatQty(variant.qtyReserved)} held, customers can order {formatQty(variant.canOrder)}
                      </Text>
                      <HStack>{priceButton(variant)}</HStack>
                    </VStack>
                  )}
                />
              ))}
            </List>
          </div>
        </>
      )}
    </SectionCard>
  );
}

function PhotosSection({ product, media }: Pick<CatalogProduct, "product" | "media">) {
  const mainPhoto = media.find((photo) => photo.kind === "pack" && photo.position === 0);
  return (
    <SectionCard
      title="Photos"
      actions={(
        <FormDialog
          label={mainPhoto ? "Replace main photo" : "Add main photo"}
          title={mainPhoto ? "Replace main photo" : "Add main photo"}
          subtitle={product.internalName}
        >
          <ProductPhotoForm
            productId={product.productId}
            currentPath={mainPhoto?.storageKey ?? null}
            currentAltText={mainPhoto?.altText ?? null}
          />
        </FormDialog>
      )}
    >
      {media.length === 0 ? (
        <EmptyState title="No photos yet" description="Add the main photo. The website cannot show a perfume without one." />
      ) : (
        <List hasDividers>
          {media.map((photo) => (
            <ListItem
              key={photo.id}
              align="start"
              label={photo.id === mainPhoto?.id ? "Main photo" : `Photo ${photo.position + 1}`}
              description={(
                <VStack gap={0.5}>
                  <Text>{photo.altText}</Text>
                  {photo.storageKey.startsWith("/") ? (
                    <Link href={`https://perfumeaura.com${photo.storageKey}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center">
                      See the photo<span className="sr-only"> (opens in a new tab)</span>
                    </Link>
                  ) : <Text type="supporting" wordBreak="break-all">{photo.storageKey}</Text>}
                  <StatusText label={photo.approvedAt ? "Approved" : "Needs your approval"} tone={photo.approvedAt ? "success" : "warning"} />
                </VStack>
              )}
              endContent={(
                <FormDialog
                  label={photo.approvedAt ? "Edit" : "Check and approve"}
                  accessibleLabel={`${photo.approvedAt ? "Edit" : "Check and approve"} photo: ${photo.altText}`}
                  title="Photo details"
                  subtitle={product.internalName}
                >
                  <CatalogMediaForm
                    value={{
                      productId: product.productId,
                      mediaId: photo.id,
                      altText: photo.altText,
                      position: photo.position,
                      isApproved: Boolean(photo.approvedAt),
                      approvalReference: photo.approvalReference,
                      expectedUpdatedAt: photo.updatedAt.toISOString(),
                    }}
                  />
                </FormDialog>
              )}
            />
          ))}
        </List>
      )}
    </SectionCard>
  );
}

function publicationInitial(product: CatalogProduct["product"]): CatalogPublicationInitial {
  return {
    productId: product.productId,
    expectedUpdatedAt: product.updatedAt?.toISOString() ?? "missing",
    // Offered until staff save their own. The site already uses this address,
    // so keeping it means saved and shared links still open after publishing.
    publicName: product.publicName ?? product.internalName,
    publicSlug: product.publicSlug ?? product.internalSlug,
    scentFamily: product.scentFamily ?? "",
    audience: product.audience ?? "",
    season: product.season ?? "",
    concentration: product.concentration ?? "",
    topNotes: product.topNotes ?? [],
    heartNotes: product.heartNotes ?? [],
    baseNotes: product.baseNotes ?? [],
    intensity: product.intensity ?? "",
    occasion: product.occasion ?? "",
    longevityGuidance: product.longevityGuidance ?? "",
    sillage: product.sillage ?? "",
    ingredients: product.ingredients ?? "",
    usageInstructions: product.usageInstructions ?? "",
    shortDescription: product.shortDescription ?? "",
    longDescription: product.longDescription ?? "",
    seoTitle: product.seoTitle ?? "",
    seoDescription: product.seoDescription ?? "",
    status: product.status ?? "draft",
    legalApproved: Boolean(product.legalApprovedAt),
    legalApprovalReference: product.legalApprovalReference ?? "",
    contentApproved: Boolean(product.contentApprovedAt),
    contentApprovalReference: product.contentApprovalReference ?? "",
    mediaApproved: Boolean(product.mediaApprovedAt),
    mediaApprovalReference: product.mediaApprovalReference ?? "",
    featuredRank: product.featuredRank,
  };
}

export default async function WebsitePerfumePage({ params }: Params) {
  await requireCapability("catalog.manage-commercials", { redirectToLogin: true });
  const result = await readProduct(requireRouteId((await params).productId));
  if (result.error) return <DbUnavailableState message={result.error} />;
  if (!result.data) notFound();
  const { product, variants, media, website } = result.data;
  const initial = publicationInitial(product);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        breadcrumbs={<PageBreadcrumbs items={[{ label: "Website perfumes", href: "/commerce/catalog" }, { label: product.internalName }]} />}
        title={product.internalName}
        status={website ? <StatusText label={website.label} tone={website.tone} /> : undefined}
        actions={<Button label="Open perfume" href={`/products/${product.productId}`} variant="secondary" className="min-h-11" />}
      />
      <MissingSection website={website} />
      <SizesSection product={product} variants={variants} />
      <PhotosSection product={product} media={media} />
      {/* A save starts the form again from what was saved. */}
      <CatalogPublicationForm key={initial.expectedUpdatedAt} initial={initial} />
    </VStack>
  );
}
