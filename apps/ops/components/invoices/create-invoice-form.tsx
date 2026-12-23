"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { createInvoiceDraftAction } from "@/lib/invoices";
import { TextAreaField } from "@/components/form-field";

export function CreateInvoiceForm({
  customers,
  initialCustomerId,
}: {
  customers: { id: string; name: string; phone: string | null }[];
  initialCustomerId?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [customerId, setCustomerId] = useState(
    customers.some((customer) => customer.id === initialCustomerId)
      ? (initialCustomerId ?? "")
      : "",
  );

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    const fd = new FormData(e.currentTarget);
    let result: Awaited<ReturnType<typeof createInvoiceDraftAction>>;
    try {
      result = await createInvoiceDraftAction({
        customerId: String(fd.get("customerId") ?? ""),
        notes: String(fd.get("notes") ?? "").trim(),
      });
    } catch {
      setError("We could not tell if the draft was saved. Check Invoices, Draft, before trying again.");
      setPending(false);
      return;
    }
    if (!result.ok) {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      setPending(false);
      return;
    }
    router.push(`/invoices/${result.data!.invoiceId}`);
    router.refresh();
  }

  const customerError = fieldErrors.customerId?.[0];

  return (
    <form onSubmit={onSubmit} className="w-full">
      <Card>
        <VStack gap={4}>
          <Selector
            label="Customer"
            htmlName="customerId"
            isRequired
            width="100%"
            hasSearch
            searchPlaceholder="Name or phone"
            placeholder="Choose a customer"
            presentation="adaptive"
            value={customerId}
            onChange={setCustomerId}
            options={customers.map((c) => ({
              value: c.id,
              label: c.phone ? `${c.name} · ${c.phone}` : c.name,
            }))}
            status={
              customerError ? { type: "error", message: customerError } : undefined
            }
          />
          <TextAreaField
            label="Note"
            name="notes"
            hint="Printed on the invoice."
            error={fieldErrors.notes?.[0]}
          />
          {error ? <Banner status="error" title={error} role="alert" /> : null}
          <HStack justify="end" gap={2}>
            <Button
              type="submit"
              label="Start draft"
              variant="primary"
              isLoading={pending}
              isDisabled={customers.length === 0}
            />
          </HStack>
        </VStack>
      </Card>
    </form>
  );
}
