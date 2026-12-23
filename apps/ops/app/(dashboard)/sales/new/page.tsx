import { VStack } from "@astryxdesign/core/VStack";
import { SaleWizard } from "@/components/sales/sale-wizard";
import { DbUnavailableState } from "@/components/db-empty-state";
import { listActiveCustomersForSelect } from "@/lib/customers";
import { safeDbQuery } from "@/lib/db-safe";
import { hasOpsCapability } from "@/lib/ops-access";
import { listSaleCatalog } from "@/lib/sales";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "New sale" };

export default async function NewSalePage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string }>;
}) {
  const session = await requireCapability("sales.complete", {
    redirectToLogin: true,
  });

  const { customerId } = await searchParams;
  const [customersResult, catalogResult] = await Promise.all([
    safeDbQuery(() => listActiveCustomersForSelect()),
    safeDbQuery(() => listSaleCatalog()),
  ]);

  if (customersResult.error || catalogResult.error) {
    return (
      <DbUnavailableState
        message={customersResult.error ?? catalogResult.error ?? "No data"}
      />
    );
  }

  return (
    <VStack gap={4} className="mx-auto w-full max-w-3xl">
      <SaleWizard
        customers={customersResult.data ?? []}
        initialCustomerId={customerId}
        catalog={catalogResult.data ?? []}
        canRecordPayment={hasOpsCapability(session.user.role, "payments.record")}
        canEditSeries={hasOpsCapability(session.user.role, "catalog.manage-commercials")}
      />
    </VStack>
  );
}
