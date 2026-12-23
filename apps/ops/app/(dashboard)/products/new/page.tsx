import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { CreateProductForm } from "@/components/products/create-product-form";
import { CreateSeriesProductForm } from "@/components/products/create-series-product-form";
import { safeDbQuery } from "@/lib/db-safe";
import { listSeriesForProductCreate } from "@/lib/production";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "New perfume" };

export default async function NewPerfumePage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  await requireCapability("catalog.manage-commercials", { redirectToLogin: true });
  const { mode } = await searchParams;
  const { data: series, error } = await safeDbQuery(() => listSeriesForProductCreate());
  const hasSeries = (series?.length ?? 0) > 0;
  const isCustom = mode === "custom" || !hasSeries;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="New perfume"
        breadcrumbs={<PageBreadcrumbs items={[{ label: "Perfumes", href: "/products" }, { label: "New perfume" }]} />}
        description={
          isCustom
            ? "Without a series, you can only sell bottles that are already filled."
            : "Filled from oil and base when it sells."
        }
        actions={
          hasSeries ? (
            <Button
              label={isCustom ? "Use a series" : "Without a series"}
              href={isCustom ? "/products/new" : "/products/new?mode=custom"}
              variant="secondary"
            />
          ) : undefined
        }
      />
      {error || !series ? (
        <DbUnavailableState message={error ?? undefined} />
      ) : isCustom ? (
        <CreateProductForm />
      ) : (
        <CreateSeriesProductForm series={series} />
      )}
    </VStack>
  );
}
