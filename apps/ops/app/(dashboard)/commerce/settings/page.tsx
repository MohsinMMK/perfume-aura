import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { CommerceSettingsForm } from "@/components/commerce/commerce-settings-form";
import { ShippingServiceabilityForm } from "@/components/commerce/shipping-serviceability-form";
import { ShippingServiceabilityImport } from "@/components/commerce/shipping-serviceability-import";
import { ShippingServiceabilitySearch } from "@/components/commerce/shipping-serviceability-search";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { getCommerceSettings, listShippingServiceability } from "@/lib/commerce";
import { safeDbQuery } from "@/lib/db-safe";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";
export default async function CommerceSettingsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ pin?: string }> }>) {
  await requireCapability("commerce.release-gates.manage", { redirectToLogin: true });
  const { pin } = await searchParams;
  const result = await safeDbQuery(async () => ({ settings: await getCommerceSettings(), serviceability: await listShippingServiceability(pin) }));
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Checkout release gates"
        description="No shipping fee, threshold, policy, tax, support, or delivery claim is invented by the application."
      />
      {result.error || !result.data ? <DbUnavailableState message={result.error ?? "No data returned."} /> : (
        <>
          <CommerceSettingsForm settings={result.data.settings} />
          <section>
            <VStack gap={4}>
              <VStack gap={1}>
                <Heading level={2}>Delivery area: Telangana PIN codes</Heading>
                <Text as="p" color="secondary">
                  Checkout delivers only to active Telangana PIN codes with a courier and an approved business-day range.
                  {` ${result.data.serviceability.summary.deliverable} of ${result.data.serviceability.summary.total} saved PIN codes are deliverable.`}
                </Text>
              </VStack>
              <ShippingServiceabilityImport />
              <Heading level={3}>Add or edit one PIN code</Heading>
              <ShippingServiceabilityForm value={{ postalCode: "", stateCode: "TS", district: null, courier: "shiprocket", deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 5, active: true, expectedUpdatedAt: "missing" }} />
              <ShippingServiceabilitySearch prefix={result.data.serviceability.prefix} />
              <Text as="p" color="secondary">
                {result.data.serviceability.matching === 0
                  ? "No saved PIN codes match."
                  : `Showing ${result.data.serviceability.rows.length} of ${result.data.serviceability.matching} ${result.data.serviceability.prefix ? `PIN codes starting ${result.data.serviceability.prefix}` : "saved PIN codes"}.`}
              </Text>
              {result.data.serviceability.rows.map((row) => <ShippingServiceabilityForm key={row.postalCode} value={{ postalCode: row.postalCode, stateCode: row.stateCode, district: row.district, courier: row.courier, deliveryMinBusinessDays: row.deliveryMinBusinessDays, deliveryMaxBusinessDays: row.deliveryMaxBusinessDays, active: row.active, expectedUpdatedAt: row.updatedAt.toISOString() }} />)}
            </VStack>
          </section>
        </>
      )}
    </VStack>
  );
}
