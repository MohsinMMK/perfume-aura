import { redirect } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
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
import { indianStateNames } from "@perfume-aura/db";
import { FormDialog } from "@/components/astryx/form-dialog";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { CommerceSettingsForm } from "@/components/commerce/commerce-settings-form";
import { ShippingServiceabilityForm, type ShippingServiceabilityValue } from "@/components/commerce/shipping-serviceability-form";
import { ShippingServiceabilityImport } from "@/components/commerce/shipping-serviceability-import";
import { ShippingServiceabilitySearch } from "@/components/commerce/shipping-serviceability-search";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { getCheckoutReadiness, getCommerceSettings, listShippingServiceability } from "@/lib/commerce";
import { openingSteps } from "@/lib/commerce-checkout-gates";
import { safeDbQuery } from "@/lib/db-safe";
import { formatQty } from "@/lib/money";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";

export const metadata = { title: "Website settings" };
export const dynamic = "force-dynamic";

const SETTINGS_PATH = "/commerce/settings";
const TABS = [
  { value: "rules", label: "Checkout rules", href: SETTINGS_PATH },
  { value: "areas", label: "Delivery areas", href: `${SETTINGS_PATH}?tab=areas` },
  { value: "open", label: "Before you open", href: `${SETTINGS_PATH}?tab=open` },
] as const;

const NEW_PIN: ShippingServiceabilityValue = {
  postalCode: "", stateCode: null, district: null, courier: "shiprocket",
  deliveryMinBusinessDays: 2, deliveryMaxBusinessDays: 5, active: true, expectedUpdatedAt: "missing",
};

type PinRow = Awaited<ReturnType<typeof listShippingServiceability>>["rows"][number];

const courierName = (courier: string | null) => (courier === "manual" ? "Own rider" : courier === "shiprocket" ? "Shiprocket" : "Not chosen");
const stateName = (row: PinRow) => (row.stateCode ? indianStateNames[row.stateCode] : "Not chosen");
const daysText = (row: PinRow) => (row.deliveryMinBusinessDays === row.deliveryMaxBusinessDays
  ? `${row.deliveryMinBusinessDays}`
  : `${row.deliveryMinBusinessDays} to ${row.deliveryMaxBusinessDays}`);

function DeliversText({ row }: Readonly<{ row: PinRow }>) {
  const delivers = row.active && row.stateCode !== null;
  return <StatusText label={delivers ? "Delivers" : "No delivery"} tone={delivers ? "success" : "neutral"} />;
}

function EditPin({ row }: Readonly<{ row: PinRow }>) {
  return (
    <FormDialog label="Edit" accessibleLabel={`Edit PIN code ${row.postalCode}`} title={`PIN code ${row.postalCode}`} width={480}>
      <ShippingServiceabilityForm
        value={{
          postalCode: row.postalCode,
          stateCode: row.stateCode,
          district: row.district,
          courier: row.courier,
          deliveryMinBusinessDays: row.deliveryMinBusinessDays,
          deliveryMaxBusinessDays: row.deliveryMaxBusinessDays,
          active: row.active,
          expectedUpdatedAt: row.updatedAt.toISOString(),
        }}
      />
    </FormDialog>
  );
}

function PinRows({ rows }: Readonly<{ rows: readonly PinRow[] }>) {
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell>PIN code</TableHeaderCell>
              <TableHeaderCell>State</TableHeaderCell>
              <TableHeaderCell>District</TableHeaderCell>
              <TableHeaderCell>Courier</TableHeaderCell>
              <TableHeaderCell className="text-right">Working days</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell className="text-right">Action</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.postalCode}>
                <TableCell className="font-medium tabular-nums">{row.postalCode}</TableCell>
                <TableCell>{stateName(row)}</TableCell>
                <TableCell>{row.district ?? "Not written"}</TableCell>
                <TableCell>{courierName(row.courier)}</TableCell>
                <TableCell className="text-right tabular-nums">{daysText(row)}</TableCell>
                <TableCell><DeliversText row={row} /></TableCell>
                <TableCell className="text-right"><EditPin row={row} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="md:hidden">
        <List hasDividers>
          {rows.map((row) => (
            <ListItem
              key={row.postalCode}
              align="start"
              label={row.district ? `${row.postalCode} · ${row.district}` : row.postalCode}
              description={(
                <VStack gap={0.5}>
                  <DeliversText row={row} />
                  <Text type="supporting">{stateName(row)}</Text>
                  <Text type="supporting">{courierName(row.courier)}, {daysText(row)} working days</Text>
                </VStack>
              )}
              endContent={<EditPin row={row} />}
            />
          ))}
        </List>
      </div>
    </>
  );
}

async function DeliveryAreas({ pin, page }: Readonly<{ pin: string | undefined; page: string | undefined }>) {
  const result = await safeDbQuery(() => listShippingServiceability(pin, page));
  if (result.error || !result.data) return <DbUnavailableState message={result.error ?? undefined} />;
  const { rows, summary, prefix, matching, totalPages } = result.data;
  const filters = { tab: "areas", pin: prefix ?? undefined };
  const canonical = canonicalPage(result.data.page, totalPages, matching);
  if (canonical) redirect(paginationHref(SETTINGS_PATH, canonical, filters));
  return (
    <VStack gap={4}>
      <ShippingServiceabilitySearch prefix={prefix} />
      <SectionCard
        title="PIN codes"
        description={`You deliver to ${formatQty(summary.deliverable)} of ${formatQty(summary.total)} saved PIN codes.`}
        actions={(
          <>
            <FormDialog label="Import a list" title="Import PIN codes" width={720}><ShippingServiceabilityImport /></FormDialog>
            <FormDialog label="Add PIN code" title="Add PIN code" variant="primary" width={480}><ShippingServiceabilityForm value={NEW_PIN} /></FormDialog>
          </>
        )}
      >
        {rows.length === 0 ? (
          <EmptyState
            title={prefix ? "No PIN codes found" : "No PIN codes yet"}
            description={prefix ? "Try fewer digits, or add this PIN code." : "Add the PIN codes you deliver to. Customers elsewhere cannot order."}
          />
        ) : <PinRows rows={rows} />}
        <PaginationNav pathname={SETTINGS_PATH} page={result.data.page} totalPages={totalPages} total={matching} search={filters} />
      </SectionCard>
    </VStack>
  );
}

async function CheckoutRules() {
  const result = await safeDbQuery(() => getCommerceSettings());
  if (result.error) return <DbUnavailableState message={result.error} />;
  // A new key after each save, so the form never holds older rules.
  return <CommerceSettingsForm key={result.data?.updatedAt.toISOString()} settings={result.data} />;
}

async function BeforeYouOpen() {
  const result = await safeDbQuery(async () => {
    const [settings, readiness] = await Promise.all([getCommerceSettings(), getCheckoutReadiness()]);
    return { steps: openingSteps(settings, readiness), isOn: settings?.checkoutEnabled ?? false };
  });
  if (result.error || !result.data) return <DbUnavailableState message={result.error ?? undefined} />;
  const { steps, isOn } = result.data;
  const left = steps.filter((step) => !step.isDone).length;
  return (
    <VStack gap={6}>
      <Banner
        status={left > 0 ? "warning" : "info"}
        title={left > 0
          ? `${left} of ${steps.length} steps are left before customers can order.`
          : isOn ? "Every step is done and checkout is on." : "Every step is done. You can turn checkout on under Checkout rules."}
      />
      <SectionCard title="Steps in Ops">
        <List hasDividers>
          {steps.map((step) => (
            <ListItem
              key={step.label}
              align="start"
              label={step.label}
              description={step.isDone ? undefined : (
                <VStack gap={0}>
                  <Text>{step.todo}</Text>
                  <HStack>
                    <Link href={step.href} className="inline-flex min-h-11 items-center" aria-label={`Do this now: ${step.label}`}>Do this now</Link>
                  </HStack>
                </VStack>
              )}
              endContent={<StatusText label={step.isDone ? "Done" : "To do"} tone={step.isDone ? "success" : "warning"} />}
            />
          ))}
        </List>
      </SectionCard>
      <SectionCard title="Steps Ops cannot check" description="Tick these off yourself before you let customers order.">
        <List hasDividers>
          <ListItem label="Cashfree account" description="Cashfree has approved the account and pays into your bank." />
          <ListItem label="Test orders" description="Pay, cancel and refund a test order, and follow one parcel to the end." />
          <ListItem label="Public website" description="The website needs its own switch before it sells. Whoever looks after the website turns it on." />
        </List>
      </SectionCard>
    </VStack>
  );
}

export default async function WebsiteSettingsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ tab?: string; pin?: string; page?: string }> }>) {
  await requireCapability("commerce.release-gates.manage", { redirectToLogin: true });
  const { tab: asked, pin, page } = await searchParams;
  const tab = TABS.find(({ value }) => value === asked)?.value ?? "rules";
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Website settings" />
      <FilterTabs label="Website settings" value={tab} tabs={TABS} />
      {tab === "rules" ? <CheckoutRules /> : null}
      {tab === "areas" ? <DeliveryAreas pin={pin} page={page} /> : null}
      {tab === "open" ? <BeforeYouOpen /> : null}
    </VStack>
  );
}
