"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { FormField } from "@/components/form-field";
import {
  perfumeDetails,
  PerfumeDetailsFields,
} from "@/components/products/perfume-details-fields";
import { formNumber } from "@/lib/price-change";
import { createProductAction } from "@/lib/products";
import { suggestItemCode } from "@/lib/slug";

/** A perfume sold only as filled bottles, with its first size. */
export function CreateProductForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const sizeMl = formNumber(form.get("sizeMl"));
    try {
      const result = await createProductAction({
        ...perfumeDetails(form),
        name,
        withVariant: true,
        sku: String(form.get("sku") ?? "").trim() || suggestItemCode(name, sizeMl),
        barcode: String(form.get("barcode") ?? "").trim(),
        sizeMl,
        cost: formNumber(form.get("cost")),
        retail: formNumber(form.get("retail")),
        reorderLevel: formNumber(form.get("reorderLevel")),
      });
      if (!result.ok || !result.data) {
        setError(result.ok ? "This was not saved. Try again." : result.error);
        setFieldErrors(result.ok ? {} : (result.fieldErrors ?? {}));
        setPending(false);
        return;
      }
      router.push(`/products/${result.data.productId}`);
    } catch {
      setError("We could not tell if this was saved. Check Perfumes before you try again.");
      setPending(false);
    }
  }

  const fieldError = (name: string) => fieldErrors[name]?.[0];

  return (
    <Card>
      <form onSubmit={onSubmit}>
        <FormLayout>
          <FormField
            label="Name"
            name="name"
            required
            placeholder="Oud Absolute"
            error={fieldError("name")}
            inputClassName="min-h-11"
          />
          <Heading level={2}>First size</Heading>
          <FormField
            label="Size (ml)"
            name="sizeMl"
            type="number"
            required
            min={1}
            step={1}
            placeholder="50"
            error={fieldError("sizeMl")}
            inputClassName="min-h-11"
          />
          <FormField
            label="Price (₹)"
            name="retail"
            type="number"
            required
            min={0}
            step="0.01"
            error={fieldError("retail")}
            inputClassName="min-h-11"
          />
          <FormField
            label="Cost each (₹)"
            name="cost"
            type="number"
            required
            min={0}
            step="0.01"
            hint="What one filled bottle costs you."
            error={fieldError("cost")}
            inputClassName="min-h-11"
          />
          <FormField
            label="Reorder at"
            name="reorderLevel"
            type="number"
            required
            min={0}
            step={1}
            defaultValue={2}
            hint="It joins What to buy when this many are left."
            error={fieldError("reorderLevel")}
            inputClassName="min-h-11"
          />
          <Heading level={2}>Extra details, if you want them</Heading>
          <FormField
            label="Item code"
            name="sku"
            hint="Leave empty and Ops makes one."
            error={fieldError("sku")}
            inputClassName="min-h-11"
          />
          <FormField
            label="Barcode"
            name="barcode"
            error={fieldError("barcode")}
            inputClassName="min-h-11"
          />
          <PerfumeDetailsFields fieldError={fieldError} />
          {error ? <Banner role="alert" status="error" title={error} /> : null}
          <HStack justify="end" gap={2} wrap="wrap">
            <Button label="Cancel" href="/products" variant="secondary" className="min-h-11" />
            <Button
              type="submit"
              label="Add perfume"
              variant="primary"
              isLoading={pending}
              className="min-h-11"
            />
          </HStack>
        </FormLayout>
      </form>
    </Card>
  );
}
