import { Card } from "@astryxdesign/core/Card";
import { VStack } from "@astryxdesign/core/VStack";
import { CustomerForm } from "@/components/customers/customer-form";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { requireCapability } from "@/lib/session";

export const metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  await requireCapability("customers.create", { redirectToLogin: true });

  return (
    <VStack gap={6} className="mx-auto w-full max-w-2xl">
      <PageHeader
        title="New customer"
        breadcrumbs={<PageBreadcrumbs items={[{ label: "Customers", href: "/customers" }, { label: "New customer" }]} />}
      />
      <Card>
        <CustomerForm mode="create" />
      </Card>
    </VStack>
  );
}
